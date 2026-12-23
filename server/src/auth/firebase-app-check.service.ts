import {
  Injectable,
  ServiceUnavailableException,
  UnauthorizedException,
} from '@nestjs/common';
import { getApps } from 'firebase-admin/app';
import { getAppCheck } from 'firebase-admin/app-check';

@Injectable()
export class FirebaseAppCheckService {
  async verify(token: string | undefined): Promise<void> {
    if (!token) {
      throw new UnauthorizedException('Firebase App Check token required');
    }
    if (!getApps().length) {
      throw new ServiceUnavailableException(
        'Firebase Admin SDK credentials are not configured',
      );
    }

    try {
      await getAppCheck().verifyToken(token);
    } catch {
      throw new UnauthorizedException('Invalid or expired App Check token');
    }
  }
}
