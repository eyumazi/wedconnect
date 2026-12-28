import {
  HttpException,
  HttpStatus,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { PrismaService } from '../prisma.service';
import { FirebaseAuthService } from './firebase-auth.service';

const MAX_FAILED_ATTEMPTS = 5;
const LOCKOUT_DURATION_MS = 5 * 60 * 1000;
const CREDENTIAL_FAILURES = new Set([
  'EMAIL_NOT_FOUND',
  'INVALID_PASSWORD',
  'INVALID_LOGIN_CREDENTIALS',
  'INVALID_EMAIL',
  'MISSING_PASSWORD',
]);

type PasswordLoginResult = { customToken: string };

@Injectable()
export class LoginService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly firebaseAuth: FirebaseAuthService,
  ) {}

  async login(
    emailInput: string,
    password: string,
  ): Promise<PasswordLoginResult> {
    const email = emailInput.trim().toLowerCase();
    let user = await this.prisma.user.findUnique({ where: { email } });

    if (!user) {
      const firebaseUser = await this.firebaseAuth.findUserByEmail(email);
      if (firebaseUser) {
        user = await this.prisma.user.upsert({
          where: { firebaseUid: firebaseUser.uid },
          update: {
            email,
            ...(firebaseUser.disabled ? { status: 'DISABLED' as const } : {}),
          },
          create: {
            firebaseUid: firebaseUser.uid,
            email,
            status: firebaseUser.disabled
              ? 'DISABLED'
              : firebaseUser.emailVerified
                ? 'ACTIVE'
                : 'PENDING_VERIFICATION',
            emailVerifiedAt: firebaseUser.emailVerified ? new Date() : null,
          },
        });
      }
    }

    if (user?.status === 'DISABLED' || user?.status === 'LOCKED') {
      throw new UnauthorizedException('Email or password is incorrect');
    }

    const now = new Date();
    if (user?.lockedUntil && user.lockedUntil > now) {
      this.throwLocked(user.lockedUntil, now);
    }
    if (user?.lockedUntil && user.lockedUntil <= now) {
      await this.prisma.user.update({
        where: { id: user.id },
        data: { failedAttempts: 0, lockedUntil: null },
      });
    }

    const apiKey = process.env.FIREBASE_WEB_API_KEY?.trim();
    if (!apiKey) {
      this.unavailable(
        'FIREBASE_WEB_API_KEY_MISSING',
        'Firebase password sign-in is not configured on the API',
      );
    }

    let response: Response;
    try {
      response = await fetch(
        `https://identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=${apiKey}`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ email, password, returnSecureToken: true }),
          signal: AbortSignal.timeout(15_000),
        },
      );
    } catch {
      this.unavailable(
        'FIREBASE_IDENTITY_TOOLKIT_UNREACHABLE',
        'Firebase authentication is temporarily unavailable',
      );
    }

    let payload: {
      localId?: string;
      error?: { message?: string };
    };
    try {
      payload = (await response.json()) as typeof payload;
    } catch {
      this.unavailable(
        'FIREBASE_IDENTITY_TOOLKIT_INVALID_RESPONSE',
        'Firebase authentication returned an invalid response',
      );
    }

    if (!response.ok) {
      const firebaseCode = payload.error?.message ?? 'AUTHENTICATION_FAILED';
      if (CREDENTIAL_FAILURES.has(firebaseCode)) {
        if (user) {
          const updated = await this.prisma.user.update({
            where: { id: user.id },
            data: { failedAttempts: { increment: 1 } },
            select: { failedAttempts: true },
          });
          if (updated.failedAttempts >= MAX_FAILED_ATTEMPTS) {
            const lockedUntil = new Date(Date.now() + LOCKOUT_DURATION_MS);
            await this.prisma.user.update({
              where: { id: user.id },
              data: { lockedUntil },
            });
            this.throwLocked(lockedUntil, new Date());
          }
        }
        throw new UnauthorizedException('Email or password is incorrect');
      }
      if (firebaseCode === 'TOO_MANY_ATTEMPTS_TRY_LATER') {
        throw new HttpException(
          'Too many sign-in attempts. Try again later.',
          HttpStatus.TOO_MANY_REQUESTS,
        );
      }
      throw new UnauthorizedException('Email or password is incorrect');
    }

    if (!payload.localId) {
      this.unavailable(
        'FIREBASE_IDENTITY_TOOLKIT_MISSING_UID',
        'Firebase authentication returned no user identifier',
      );
    }

    if (user) {
      await this.prisma.user.update({
        where: { id: user.id },
        data: { failedAttempts: 0, lockedUntil: null },
      });
    }
    return {
      customToken: await this.firebaseAuth.createCustomToken(payload.localId),
    };
  }

  private unavailable(code: string, message: string): never {
    throw new HttpException({ code, message }, HttpStatus.SERVICE_UNAVAILABLE);
  }

  private throwLocked(lockedUntil: Date, now: Date): never {
    const retryAfterSeconds = Math.max(
      1,
      Math.ceil((lockedUntil.getTime() - now.getTime()) / 1000),
    );
    throw new HttpException(
      { message: 'Account temporarily locked', retryAfterSeconds },
      HttpStatus.LOCKED,
    );
  }
}
