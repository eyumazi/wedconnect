import {
  Injectable,
  NotFoundException,
  UnauthorizedException,
} from '@nestjs/common';
import { generateSecret, generateURI, verify } from 'otplib';
import * as argon2 from 'argon2';
import { randomInt } from 'node:crypto';
import { PrismaService } from '../prisma.service';

@Injectable()
export class MfaService {
  constructor(
    private readonly prisma: PrismaService,
  ) {}

  async enroll(userId: string): Promise<{ secret: string; uri: string }> {
    const secret = generateSecret();
    const uri = generateURI({
      issuer: 'WedConnect',
      label: userId,
      secret,
    });
    await this.prisma.mfaFactor.upsert({
      where: { userId_type: { userId, type: 'TOTP' } },
      update: { secret, lastVerified: null },
      create: { userId, type: 'TOTP', secret },
    });
    return { secret, uri };
  }

  async confirm(
    userId: string,
    token: string,
  ): Promise<{ recoveryCodes: string[] }> {
    const factor = await this.factor(userId);
    if (!(await verify({ secret: factor.secret, token }))) {
      throw new UnauthorizedException('Invalid MFA token');
    }
    const recoveryCodes = Array.from({ length: 8 }, () =>
      `${randomInt(10000000, 99999999)}`,
    );
    const recoveryCodeRecords = await Promise.all(
      recoveryCodes.map(async (code) => ({
        userId,
        codeHash: await argon2.hash(code),
      })),
    );
    await this.prisma.$transaction([
      this.prisma.mfaFactor.update({
        where: { id: factor.id },
        data: { lastVerified: new Date() },
      }),
      this.prisma.mfaRecoveryCode.deleteMany({ where: { userId } }),
      ...recoveryCodeRecords.map((data) =>
        this.prisma.mfaRecoveryCode.create({
          data,
        }),
      ),
    ]);
    return { recoveryCodes };
  }

  async verify(userId: string, token: string): Promise<{ verified: true }> {
    const factor = await this.factor(userId);
    if (!(await verify({ secret: factor.secret, token }))) {
      throw new UnauthorizedException('Invalid MFA token');
    }
    await this.prisma.mfaFactor.update({
      where: { id: factor.id },
      data: { lastVerified: new Date() },
    });
    return { verified: true };
  }

  private async factor(userId: string) {
    const factor = await this.prisma.mfaFactor.findUnique({
      where: { userId_type: { userId, type: 'TOTP' } },
    });
    if (!factor) throw new NotFoundException('MFA is not enrolled');
    return factor;
  }
}
