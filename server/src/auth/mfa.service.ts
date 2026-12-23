import {
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
  ServiceUnavailableException,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import {
  createCipheriv,
  createDecipheriv,
  randomBytes,
  randomInt,
} from 'node:crypto';
import { generateSecret, generateURI, verify } from 'otplib';
import * as argon2 from 'argon2';
import { PrismaService } from '../prisma.service';
import { FirebaseTokenPayload } from './auth.types';

const SESSION_LIFETIME_MS = 12 * 60 * 60 * 1000;
const IDLE_TIMEOUT_MS = 30 * 60 * 1000;
const ACTIVITY_WRITE_INTERVAL_MS = 5 * 60 * 1000;

@Injectable()
export class MfaService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly config: ConfigService,
  ) {}

  async status(payload: FirebaseTokenPayload): Promise<{
    status: 'enrollment_required' | 'verification_required' | 'verified';
    sessionExpiresAt?: Date;
  }> {
    const factor = await this.prisma.mfaFactor.findUnique({
      where: { userId_type: { userId: payload.databaseUserId, type: 'TOTP' } },
    });
    if (!factor || !factor.lastVerified) {
      return { status: 'enrollment_required' };
    }

    const session = await this.activeSession(payload);
    if (!session) return { status: 'verification_required' };
    return { status: 'verified', sessionExpiresAt: session.expiresAt };
  }

  async enroll(userId: string): Promise<{ secret: string; uri: string }> {
    const existing = await this.prisma.mfaFactor.findUnique({
      where: { userId_type: { userId, type: 'TOTP' } },
    });
    if (existing?.lastVerified) {
      throw new ConflictException('MFA is already enrolled');
    }

    const secret = generateSecret();
    const uri = generateURI({
      issuer: 'WedConnect',
      label: userId,
      secret,
    });
    await this.prisma.mfaFactor.upsert({
      where: { userId_type: { userId, type: 'TOTP' } },
      update: { secret: this.encryptSecret(secret), lastVerified: null },
      create: {
        userId,
        type: 'TOTP',
        secret: this.encryptSecret(secret),
      },
    });
    return { secret, uri };
  }

  async confirm(
    payload: FirebaseTokenPayload,
    token: string,
  ): Promise<{ recoveryCodes: string[]; verified: true }> {
    const factor = await this.factor(payload.databaseUserId);
    if (factor.lastVerified) {
      throw new ConflictException('MFA is already enrolled');
    }
    if (!(await verify({ secret: factor.secret, token }))) {
      throw new UnauthorizedException('Invalid MFA token');
    }

    const recoveryCodes = Array.from(
      { length: 8 },
      () => `${randomInt(10_000_000, 100_000_000)}`,
    );
    const recoveryCodeRecords = await Promise.all(
      recoveryCodes.map(async (code) => ({
        userId: payload.databaseUserId,
        codeHash: await argon2.hash(code),
      })),
    );
    await this.prisma.$transaction([
      this.prisma.mfaFactor.update({
        where: { id: factor.id },
        data: {
          secret: this.encryptSecret(factor.secret),
          lastVerified: new Date(),
        },
      }),
      this.prisma.mfaRecoveryCode.deleteMany({
        where: { userId: payload.databaseUserId },
      }),
      ...recoveryCodeRecords.map((data) =>
        this.prisma.mfaRecoveryCode.create({ data }),
      ),
    ]);

    await this.startSession(payload);
    return { recoveryCodes, verified: true };
  }

  async verify(
    payload: FirebaseTokenPayload,
    token: string,
  ): Promise<{ verified: true; sessionExpiresAt: Date }> {
    const factor = await this.factor(payload.databaseUserId);
    if (!factor.lastVerified) {
      throw new ForbiddenException('MFA enrollment must be confirmed first');
    }

    if (token.length === 6) {
      if (!(await verify({ secret: factor.secret, token }))) {
        throw new UnauthorizedException('Invalid MFA token');
      }
    } else {
      await this.useRecoveryCode(payload.databaseUserId, token);
    }

    await this.prisma.mfaFactor.update({
      where: { id: factor.id },
      data: {
        secret: this.encryptSecret(factor.secret),
        lastVerified: new Date(),
      },
    });
    const session = await this.startSession(payload);
    return { verified: true, sessionExpiresAt: session.expiresAt };
  }

  async assertActiveSession(payload: FirebaseTokenPayload): Promise<void> {
    const factor = await this.prisma.mfaFactor.findUnique({
      where: { userId_type: { userId: payload.databaseUserId, type: 'TOTP' } },
    });
    if (!factor?.lastVerified) {
      throw new ForbiddenException('MFA verification is required');
    }

    const session = await this.activeSession(payload);
    if (!session) throw new ForbiddenException('MFA verification is required');

    const now = new Date();
    if (now.getTime() - session.lastActivityAt.getTime() >= IDLE_TIMEOUT_MS) {
      await this.prisma.mfaSession.update({
        where: { id: session.id },
        data: { revokedAt: now },
      });
      throw new ForbiddenException('Session expired due to inactivity');
    }

    if (
      now.getTime() - session.lastActivityAt.getTime() >=
      ACTIVITY_WRITE_INTERVAL_MS
    ) {
      await this.prisma.mfaSession.update({
        where: { id: session.id },
        data: { lastActivityAt: now },
      });
    }
  }

  async logout(payload: FirebaseTokenPayload): Promise<{ loggedOut: true }> {
    await this.prisma.mfaSession.updateMany({
      where: {
        userId: payload.databaseUserId,
        authTime: new Date(payload.authTime * 1000),
        revokedAt: null,
      },
      data: { revokedAt: new Date() },
    });
    return { loggedOut: true };
  }

  async revokeAllSessions(userId: string): Promise<void> {
    await this.prisma.mfaSession.updateMany({
      where: { userId, revokedAt: null },
      data: { revokedAt: new Date() },
    });
  }

  private async activeSession(payload: FirebaseTokenPayload) {
    const authTime = new Date(payload.authTime * 1000);
    const session = await this.prisma.mfaSession.findUnique({
      where: {
        userId_authTime: {
          userId: payload.databaseUserId,
          authTime,
        },
      },
    });
    if (!session || session.revokedAt || session.expiresAt <= new Date()) {
      return null;
    }
    if (Date.now() - session.lastActivityAt.getTime() >= IDLE_TIMEOUT_MS) {
      await this.prisma.mfaSession.update({
        where: { id: session.id },
        data: { revokedAt: new Date() },
      });
      return null;
    }
    return session;
  }

  private async startSession(payload: FirebaseTokenPayload) {
    const authTime = new Date(payload.authTime * 1000);
    const now = new Date();
    return this.prisma.mfaSession.upsert({
      where: {
        userId_authTime: {
          userId: payload.databaseUserId,
          authTime,
        },
      },
      update: {
        lastActivityAt: now,
        expiresAt: new Date(now.getTime() + SESSION_LIFETIME_MS),
        revokedAt: null,
      },
      create: {
        userId: payload.databaseUserId,
        authTime,
        lastActivityAt: now,
        expiresAt: new Date(now.getTime() + SESSION_LIFETIME_MS),
      },
    });
  }

  private async useRecoveryCode(userId: string, code: string): Promise<void> {
    const recoveryCodes = await this.prisma.mfaRecoveryCode.findMany({
      where: { userId, usedAt: null },
    });
    for (const recoveryCode of recoveryCodes) {
      if (!(await argon2.verify(recoveryCode.codeHash, code))) continue;
      const consumed = await this.prisma.mfaRecoveryCode.updateMany({
        where: { id: recoveryCode.id, usedAt: null },
        data: { usedAt: new Date() },
      });
      if (consumed.count === 1) return;
      break;
    }
    throw new UnauthorizedException('Invalid or already used recovery code');
  }

  private async factor(userId: string) {
    const factor = await this.prisma.mfaFactor.findUnique({
      where: { userId_type: { userId, type: 'TOTP' } },
    });
    if (!factor) throw new NotFoundException('MFA is not enrolled');
    return { ...factor, secret: this.decryptSecret(factor.secret) };
  }

  private encryptSecret(secret: string): string {
    const iv = randomBytes(12);
    const cipher = createCipheriv('aes-256-gcm', this.encryptionKey(), iv);
    const encrypted = Buffer.concat([
      cipher.update(secret, 'utf8'),
      cipher.final(),
    ]);
    return [
      'enc:v1',
      iv.toString('base64'),
      cipher.getAuthTag().toString('base64'),
      encrypted.toString('base64'),
    ].join(':');
  }

  private decryptSecret(value: string): string {
    if (!value.startsWith('enc:v1:')) return value;
    const [, , ivValue, tagValue, encryptedValue] = value.split(':');
    if (!ivValue || !tagValue || !encryptedValue) {
      throw new ServiceUnavailableException('Stored MFA secret is invalid');
    }
    const decipher = createDecipheriv(
      'aes-256-gcm',
      this.encryptionKey(),
      Buffer.from(ivValue, 'base64'),
    );
    decipher.setAuthTag(Buffer.from(tagValue, 'base64'));
    return Buffer.concat([
      decipher.update(Buffer.from(encryptedValue, 'base64')),
      decipher.final(),
    ]).toString('utf8');
  }

  private encryptionKey(): Buffer {
    const value = this.config.get<string>('MFA_ENCRYPTION_KEY');
    if (!value) {
      throw new ServiceUnavailableException(
        'MFA_ENCRYPTION_KEY is not configured',
      );
    }
    const key = Buffer.from(value, 'base64');
    if (key.length !== 32) {
      throw new ServiceUnavailableException(
        'MFA_ENCRYPTION_KEY must be a base64-encoded 32-byte key',
      );
    }
    return key;
  }
}
