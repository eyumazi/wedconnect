import { createHash } from "node:crypto";
import { getApps, initializeApp } from "firebase-admin/app";
import { getAuth } from "firebase-admin/auth";
import { getFirestore, FieldValue } from "firebase-admin/firestore";
import { defineString } from "firebase-functions/params";
import { onRequest } from "firebase-functions/v2/https";
import * as logger from "firebase-functions/logger";
import type { Request, Response as ExpressResponse } from "express";

const firebaseWebApiKey = defineString("FIREBASE_WEB_API_KEY");
const maxFailedAttempts = 5;
const lockoutDurationMs = 5 * 60 * 1000;

if (getApps().length === 0) {
  initializeApp();
}

const firestore = getFirestore();

interface LoginLockout {
  failedAttempts?: number;
  lockedUntil?: number;
}

interface FirebasePasswordLoginResponse {
  idToken: string;
  localId: string;
}

function lockoutDocumentId(email: string): string {
  return createHash("sha256").update(email).digest("hex");
}

function isCredentialFailure(errorCode: string): boolean {
  return [
    "EMAIL_NOT_FOUND",
    "INVALID_PASSWORD",
    "INVALID_LOGIN_CREDENTIALS",
    "INVALID_EMAIL",
  ].includes(errorCode);
}

function sendJson(
  response: ExpressResponse,
  status: number,
  body: Record<string, unknown>,
): void {
  response.set("Cache-Control", "no-store");
  response.status(status).json(body);
}

function logLoginEvent(
  request: Request,
  eventType: string,
  outcome: "success" | "failure" | "denied",
  email: string,
  details: Record<string, unknown> = {},
): void {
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

export const loginWithLockout = onRequest(
  { region: "us-central1", cors: true, timeoutSeconds: 30 },
  async (request, response) => {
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

    const email =
      typeof request.body?.email === "string"
        ? request.body.email.trim().toLowerCase()
        : "";
    const password =
      typeof request.body?.password === "string" ? request.body.password : "";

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
      const lockout = snapshot.data() as LoginLockout | undefined;

      if (lockout?.lockedUntil && lockout.lockedUntil > now) {
        return lockout;
      }

      if (lockout?.lockedUntil && lockout.lockedUntil <= now) {
        transaction.delete(lockoutRef);
      }

      return undefined;
    });

    if (currentLockout?.lockedUntil && currentLockout.lockedUntil > now) {
      const retryAfterSeconds = Math.ceil(
        (currentLockout.lockedUntil - now) / 1000,
      );
      logLoginEvent(request, "security.account_lockout", "denied", email, {
        retryAfterSeconds,
      });
      sendJson(response, 423, {
        error: "account-locked",
        retryAfterSeconds,
      });
      return;
    }

    let firebaseResponse: Response;
    try {
      firebaseResponse = await fetch(
        `https://identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=${firebaseWebApiKey.value()}`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            email,
            password,
            returnSecureToken: true,
          }),
        },
      );
    } catch (error) {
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
      const errorBody = (await firebaseResponse.json()) as {
        error?: { message?: string };
      };
      const errorCode = errorBody.error?.message ?? "AUTHENTICATION_FAILED";

      if (isCredentialFailure(errorCode)) {
        const lockout = await firestore.runTransaction(async (transaction) => {
          const snapshot = await transaction.get(lockoutRef);
          const current = (snapshot.data() as LoginLockout | undefined) ?? {};
          const failedAttempts = (current.failedAttempts ?? 0) + 1;
          const lockedUntil =
            failedAttempts >= maxFailedAttempts
              ? Date.now() + lockoutDurationMs
              : undefined;

          transaction.set(
            lockoutRef,
            {
              failedAttempts,
              ...(lockedUntil ? { lockedUntil } : {}),
              updatedAt: FieldValue.serverTimestamp(),
            },
            { merge: true },
          );

          return { failedAttempts, lockedUntil };
        });

        logLoginEvent(request, "authentication.failure", "failure", email, {
          failedAttempts: lockout.failedAttempts,
        });

        if (lockout.lockedUntil) {
          const retryAfterSeconds = Math.ceil(
            (lockout.lockedUntil - Date.now()) / 1000,
          );
          logLoginEvent(
            request,
            "security.account_lockout",
            "denied",
            email,
            { failedAttempts: lockout.failedAttempts, retryAfterSeconds },
          );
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

    const login = (await firebaseResponse.json()) as FirebasePasswordLoginResponse;
    const customToken = await getAuth().createCustomToken(login.localId);
    await lockoutRef.delete();
    logLoginEvent(request, "authentication.success", "success", email);

    sendJson(response, 200, { customToken });
  },
);
