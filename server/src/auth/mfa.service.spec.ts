jest.mock('@nestjs/config', () => ({
  ConfigService: class ConfigService {},
}));
jest.mock('otplib', () => ({
  generateSecret: jest.fn(),
  generateURI: jest.fn(),
  verify: jest.fn(),
}));

import { ForbiddenException } from '@nestjs/common';
import type { ConfigService } from '@nestjs/config';
import { generateSecret } from 'otplib';
import { PrismaService } from '../prisma.service';
import { FirebaseTokenPayload } from './auth.types';
import { MfaService } from './mfa.service';

describe('MfaService', () => {
  it('does not authorize an account before MFA enrollment', async () => {
    const prisma = {
      mfaFactor: { findUnique: jest.fn().mockResolvedValue(null) },
    } as unknown as PrismaService;
    const config = { get: jest.fn() } as unknown as ConfigService;
    const service = new MfaService(prisma, config);
    const payload = {
      databaseUserId: 'database-user',
      authTime: Math.floor(Date.now() / 1000),
    } as FirebaseTokenPayload;

    await expect(service.assertActiveSession(payload)).rejects.toBeInstanceOf(
      ForbiddenException,
    );
  });

  it('requires a current MFA session after enrollment', async () => {
    const prisma = {
      mfaFactor: {
        findUnique: jest.fn().mockResolvedValue({
          lastVerified: new Date(),
        }),
      },
      mfaSession: { findUnique: jest.fn().mockResolvedValue(null) },
    } as unknown as PrismaService;
    const config = { get: jest.fn() } as unknown as ConfigService;
    const service = new MfaService(prisma, config);
    const payload = {
      databaseUserId: 'database-user',
      authTime: Math.floor(Date.now() / 1000),
    } as FirebaseTokenPayload;

    await expect(service.assertActiveSession(payload)).rejects.toBeInstanceOf(
      ForbiddenException,
    );
  });

  it('encrypts the TOTP secret before persisting it', async () => {
    const secret = 'test-totp-secret';
    (generateSecret as jest.Mock).mockReturnValue(secret);
    const upsert = jest.fn().mockResolvedValue({});
    const prisma = {
      mfaFactor: {
        findUnique: jest.fn().mockResolvedValue(null),
        upsert,
      },
    } as unknown as PrismaService;
    const key = Buffer.alloc(32, 7).toString('base64');
    const config = {
      get: jest.fn().mockReturnValue(key),
    } as unknown as ConfigService;
    const service = new MfaService(prisma, config);

    await service.enroll('database-user');

    const storedSecret = upsert.mock.calls[0][0].create.secret as string;
    expect(storedSecret).toMatch(/^enc:v1:/);
    expect(storedSecret).not.toContain(secret);
  });
});
