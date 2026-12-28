import {
  Injectable,
  ServiceUnavailableException,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import {
  applicationDefault,
  cert,
  getApps,
  initializeApp,
} from 'firebase-admin/app';
import { getAuth, DecodedIdToken } from 'firebase-admin/auth';
import { PrismaService } from '../prisma.service';
import { FirebaseTokenPayload } from './auth.types';

@Injectable()
export class FirebaseAuthService {
  constructor(
    private readonly config: ConfigService,
    private readonly prisma: PrismaService,
  ) {
    if (!getApps().length) {
      const projectId = this.config.get<string>('FIREBASE_PROJECT_ID');
      const clientEmail = this.config.get<string>('FIREBASE_CLIENT_EMAIL');
      const privateKey = this.config
        .get<string>('FIREBASE_PRIVATE_KEY')
        ?.replace(/\\n/g, '\n');

      if (projectId && clientEmail && privateKey) {
        initializeApp({
          credential: cert({ projectId, clientEmail, privateKey }),
          projectId,
        });
      } else if (this.config.get<string>('GOOGLE_APPLICATION_CREDENTIALS')) {
        initializeApp({ credential: applicationDefault() });
      }
    }
  }

  async verifyAndSync(idToken: string): Promise<FirebaseTokenPayload> {
    if (!getApps().length) {
      throw new ServiceUnavailableException({
        code: 'FIREBASE_ADMIN_NOT_CONFIGURED',
        message: 'Firebase Admin SDK credentials are not configured',
      });
    }

    let decoded: DecodedIdToken;
    try {
      decoded = await getAuth().verifyIdToken(idToken, true);
    } catch {
      throw new UnauthorizedException(
        'Invalid, expired, revoked, disabled, or deleted Firebase account',
      );
    }

    if (!decoded.email_verified) {
      throw new UnauthorizedException('Email verification is required');
    }

    const uid = decoded.uid;
    if (!uid) {
      throw new UnauthorizedException('Firebase ID token is missing uid');
    }

    let user = await this.prisma.user.findUnique({
      where: { firebaseUid: uid },
      include: {
        roles: {
          include: {
            role: {
              include: { permissions: { include: { permission: true } } },
            },
          },
        },
      },
    });

    if (!user) {
      const email = typeof decoded.email === 'string' ? decoded.email : null;
      if (email) {
        user = await this.prisma.user.findFirst({
          where: { email },
          include: {
            roles: {
              include: {
                role: {
                  include: { permissions: { include: { permission: true } } },
                },
              },
            },
          },
        });
        if (user) {
          user = await this.prisma.user.update({
            where: { id: user.id },
            data: {
              firebaseUid: uid,
              emailVerifiedAt: decoded.email_verified
                ? new Date()
                : user.emailVerifiedAt,
            },
            include: {
              roles: {
                include: {
                  role: {
                    include: { permissions: { include: { permission: true } } },
                  },
                },
              },
            },
          });
        }
      }

      if (!user) {
        const profile = await this.prisma.$queryRawUnsafe<
          Array<{ id: string }>
        >('SELECT id FROM public.profiles WHERE id = $1 LIMIT 1', uid);

        user = await this.prisma.user.create({
          data: {
            firebaseUid: uid,
            email,
            status: 'ACTIVE',
            emailVerifiedAt: decoded.email_verified ? new Date() : null,
          },
          include: {
            roles: {
              include: {
                role: {
                  include: { permissions: { include: { permission: true } } },
                },
              },
            },
          },
        });
      }
    }

    if (
      user &&
      decoded.email_verified &&
      (!user.emailVerifiedAt || user.status === 'PENDING_VERIFICATION')
    ) {
      user = await this.prisma.user.update({
        where: { id: user.id },
        data: {
          emailVerifiedAt: user.emailVerifiedAt ?? new Date(),
          status: 'ACTIVE',
        },
        include: {
          roles: {
            include: {
              role: {
                include: { permissions: { include: { permission: true } } },
              },
            },
          },
        },
      });
    }

    if (user.status === 'DISABLED' || user.status === 'LOCKED') {
      throw new UnauthorizedException('Account unavailable');
    }

    const roles = user.roles.map(({ role }) => role.name);
    const permissions = [
      ...new Set(
        user.roles.flatMap(({ role }) =>
          role.permissions.map(({ permission }) => permission.name),
        ),
      ),
    ];

    return {
      sub: uid,
      uid,
      email: typeof decoded.email === 'string' ? decoded.email : undefined,
      emailVerified: Boolean(decoded.email_verified),
      authTime: decoded.auth_time,
      databaseUserId: user.id,
      roles,
      permissions,
    };
  }

  async revokeRefreshTokens(uid: string): Promise<void> {
    try {
      await getAuth().revokeRefreshTokens(uid);
    } catch {
      throw new ServiceUnavailableException(
        'Could not revoke Firebase refresh tokens',
      );
    }
  }

  async findUserByEmail(email: string): Promise<{
    uid: string;
    emailVerified: boolean;
    disabled: boolean;
  } | null> {
    if (!getApps().length) {
      throw new ServiceUnavailableException({
        code: 'FIREBASE_ADMIN_NOT_CONFIGURED',
        message: 'Firebase Admin SDK credentials are not configured',
      });
    }
    try {
      const user = await getAuth().getUserByEmail(email);
      return {
        uid: user.uid,
        emailVerified: user.emailVerified,
        disabled: user.disabled,
      };
    } catch (error) {
      if (
        error instanceof Error &&
        'code' in error &&
        error.code === 'auth/user-not-found'
      ) {
        return null;
      }
      throw new ServiceUnavailableException({
        code: 'FIREBASE_ADMIN_USER_LOOKUP_FAILED',
        message: 'Could not check the Firebase account',
      });
    }
  }

  async createCustomToken(uid: string): Promise<string> {
    if (!getApps().length) {
      throw new ServiceUnavailableException({
        code: 'FIREBASE_ADMIN_NOT_CONFIGURED',
        message: 'Firebase Admin SDK credentials are not configured',
      });
    }
    try {
      return await getAuth().createCustomToken(uid);
    } catch {
      throw new ServiceUnavailableException({
        code: 'FIREBASE_CUSTOM_TOKEN_CREATION_FAILED',
        message: 'Could not create a Firebase sign-in token',
      });
    }
  }
}
