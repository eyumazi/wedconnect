"use strict";
var __createBinding = (this && this.__createBinding) || (Object.create ? (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    var desc = Object.getOwnPropertyDescriptor(m, k);
    if (!desc || ("get" in desc ? !m.__esModule : desc.writable || desc.configurable)) {
      desc = { enumerable: true, get: function() { return m[k]; } };
    }
    Object.defineProperty(o, k2, desc);
}) : (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    o[k2] = m[k];
}));
var __setModuleDefault = (this && this.__setModuleDefault) || (Object.create ? (function(o, v) {
    Object.defineProperty(o, "default", { enumerable: true, value: v });
}) : function(o, v) {
    o["default"] = v;
});
var __importStar = (this && this.__importStar) || (function () {
    var ownKeys = function(o) {
        ownKeys = Object.getOwnPropertyNames || function (o) {
            var ar = [];
            for (var k in o) if (Object.prototype.hasOwnProperty.call(o, k)) ar[ar.length] = k;
            return ar;
        };
        return ownKeys(o);
    };
    return function (mod) {
        if (mod && mod.__esModule) return mod;
        var result = {};
        if (mod != null) for (var k = ownKeys(mod), i = 0; i < k.length; i++) if (k[i] !== "default") __createBinding(result, mod, k[i]);
        __setModuleDefault(result, mod);
        return result;
    };
})();
Object.defineProperty(exports, "__esModule", { value: true });
exports.loginWithLockout = void 0;
const node_crypto_1 = require("node:crypto");
const app_1 = require("firebase-admin/app");
const auth_1 = require("firebase-admin/auth");
const firestore_1 = require("firebase-admin/firestore");
const params_1 = require("firebase-functions/params");
const https_1 = require("firebase-functions/v2/https");
const logger = __importStar(require("firebase-functions/logger"));
const firebaseWebApiKey = (0, params_1.defineString)("FIREBASE_WEB_API_KEY");
const maxFailedAttempts = 5;
const lockoutDurationMs = 5 * 60 * 1000;
if ((0, app_1.getApps)().length === 0) {
    (0, app_1.initializeApp)();
}
const firestore = (0, firestore_1.getFirestore)();
function lockoutDocumentId(email) {
    return (0, node_crypto_1.createHash)("sha256").update(email).digest("hex");
}
function isCredentialFailure(errorCode) {
    return [
        "EMAIL_NOT_FOUND",
        "INVALID_PASSWORD",
        "INVALID_LOGIN_CREDENTIALS",
        "INVALID_EMAIL",
    ].includes(errorCode);
}
function sendJson(response, status, body) {
    response.set("Cache-Control", "no-store");
    response.status(status).json(body);
}
function logLoginEvent(request, eventType, outcome, email, details = {}) {
    logger.write({
        severity: outcome === "success" ? "INFO" : "WARNING",
        message: eventType,
        source: "wedconnect-login-gateway",
        eventType,
        outcome,
        occurredAt: new Date().toISOString(),
        emailFingerprint: lockoutDocumentId(email),
        ipAddress: request.ip,
        ...details,
    });
}
exports.loginWithLockout = (0, https_1.onRequest)({ region: "us-central1", cors: true, timeoutSeconds: 30 }, async (request, response) => {
    if (request.method !== "POST") {
        logger.write({
            severity: "WARNING",
            message: "security.request_denied",
            source: "wedconnect-login-gateway",
            eventType: "security.request_denied",
            outcome: "denied",
            occurredAt: new Date().toISOString(),
            ipAddress: request.ip,
            method: request.method,
        });
        sendJson(response, 405, { error: "method-not-allowed" });
        return;
    }
    const email = typeof request.body?.email === "string"
        ? request.body.email.trim().toLowerCase()
        : "";
    const password = typeof request.body?.password === "string" ? request.body.password : "";
    if (email.length === 0 || password.length === 0) {
        logger.write({
            severity: "WARNING",
            message: "authentication.failure",
            source: "wedconnect-login-gateway",
            eventType: "authentication.failure",
            outcome: "failure",
            occurredAt: new Date().toISOString(),
            ipAddress: request.ip,
            reason: "invalid_request",
        });
        sendJson(response, 400, { error: "invalid-request" });
        return;
    }
    const lockoutRef = firestore
        .collection("loginLockouts")
        .doc(lockoutDocumentId(email));
    const now = Date.now();
    const currentLockout = await firestore.runTransaction(async (transaction) => {
        const snapshot = await transaction.get(lockoutRef);
        const lockout = snapshot.data();
        if (lockout?.lockedUntil && lockout.lockedUntil > now) {
            return lockout;
        }
        if (lockout?.lockedUntil && lockout.lockedUntil <= now) {
            transaction.delete(lockoutRef);
        }
        return undefined;
    });
    if (currentLockout?.lockedUntil && currentLockout.lockedUntil > now) {
        const retryAfterSeconds = Math.ceil((currentLockout.lockedUntil - now) / 1000);
        logLoginEvent(request, "security.account_lockout", "denied", email, {
            retryAfterSeconds,
        });
        sendJson(response, 423, {
            error: "account-locked",
            retryAfterSeconds,
        });
        return;
    }
    let firebaseResponse;
    try {
        firebaseResponse = await fetch(`https://identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=${firebaseWebApiKey.value()}`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
                email,
                password,
                returnSecureToken: true,
            }),
        });
    }
    catch (error) {
        logger.error("Firebase login request failed", {
            source: "wedconnect-login-gateway",
            eventType: "authentication.service_failure",
            outcome: "failure",
            occurredAt: new Date().toISOString(),
            emailFingerprint: lockoutDocumentId(email),
            ipAddress: request.ip,
            errorType: error instanceof Error ? error.name : "unknown",
        });
        sendJson(response, 503, { error: "authentication-unavailable" });
        return;
    }
    if (!firebaseResponse.ok) {
        const errorBody = (await firebaseResponse.json());
        const errorCode = errorBody.error?.message ?? "AUTHENTICATION_FAILED";
        if (isCredentialFailure(errorCode)) {
            const lockout = await firestore.runTransaction(async (transaction) => {
                const snapshot = await transaction.get(lockoutRef);
                const current = snapshot.data() ?? {};
                const failedAttempts = (current.failedAttempts ?? 0) + 1;
                const lockedUntil = failedAttempts >= maxFailedAttempts
                    ? Date.now() + lockoutDurationMs
                    : undefined;
                transaction.set(lockoutRef, {
                    failedAttempts,
                    ...(lockedUntil ? { lockedUntil } : {}),
                    updatedAt: firestore_1.FieldValue.serverTimestamp(),
                }, { merge: true });
                return { failedAttempts, lockedUntil };
            });
            logLoginEvent(request, "authentication.failure", "failure", email, {
                failedAttempts: lockout.failedAttempts,
            });
            if (lockout.lockedUntil) {
                const retryAfterSeconds = Math.ceil((lockout.lockedUntil - Date.now()) / 1000);
                logLoginEvent(request, "security.account_lockout", "denied", email, { failedAttempts: lockout.failedAttempts, retryAfterSeconds });
                sendJson(response, 423, {
                    error: "account-locked",
                    retryAfterSeconds,
                });
                return;
            }
        }
        if (!isCredentialFailure(errorCode)) {
            logLoginEvent(request, "authentication.failure", "failure", email, {
                reason: "firebase_rejected_login",
            });
        }
        sendJson(response, 401, { error: "invalid-credentials" });
        return;
    }
    const login = (await firebaseResponse.json());
    const customToken = await (0, auth_1.getAuth)().createCustomToken(login.localId);
    await lockoutRef.delete();
    logLoginEvent(request, "authentication.success", "success", email);
    sendJson(response, 200, { customToken });
});
