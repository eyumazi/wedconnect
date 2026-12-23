import {
  ExecutionContext,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import type { Request } from 'express';
import { FirebaseAppCheckService } from '../firebase-app-check.service';
import { FirebaseAuthService } from '../firebase-auth.service';
import { AppCheckGuard } from './app-check.guard';

@Injectable()
export class FirebaseAuthGuard extends AppCheckGuard {
  constructor(
    private readonly firebaseAuth: FirebaseAuthService,
    appCheck: FirebaseAppCheckService,
  ) {
    super(appCheck);
  }

  async canActivate(context: ExecutionContext): Promise<boolean> {
    await super.canActivate(context);
    const request = context
      .switchToHttp()
      .getRequest<Request & { user?: unknown }>();
    const authorization = request.headers.authorization;
    if (!authorization?.startsWith('Bearer ')) {
      throw new UnauthorizedException('Firebase ID token required');
    }
    const idToken = authorization.slice(7).trim();
    if (!idToken) {
      throw new UnauthorizedException('Firebase ID token required');
    }

    request.user = await this.firebaseAuth.verifyAndSync(idToken);
    return true;
  }
}
