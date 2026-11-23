import { Injectable } from '@nestjs/common';
import { PrismaService } from '../prisma.service';
import { FirebaseTokenPayload } from './auth.types';

@Injectable()
export class AuthService {
  constructor(private readonly prisma: PrismaService) {}

  async currentFirebaseUser(payload: FirebaseTokenPayload): Promise<{
    id: string;
    email: string | null;
    emailVerified: boolean;
    roles: string[];
    permissions: string[];
  }> {
    await this.prisma.auditLog.create({
      data: {
        userId: payload.databaseUserId,
        action: 'firebase.session.restored',
        resource: 'profile',
        metadata: { uid: payload.uid },
      },
    });

    return {
      id: payload.uid,
      email: payload.email ?? null,
      emailVerified: payload.emailVerified,
      roles: payload.roles,
      permissions: payload.permissions,
    };
  }
}
