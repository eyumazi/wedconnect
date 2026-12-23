import { ExecutionContext, Injectable } from '@nestjs/common';
import type { Request } from 'express';
import { FirebaseTokenPayload } from '../auth.types';
import { FirebaseAppCheckService } from '../firebase-app-check.service';
import { FirebaseAuthService } from '../firebase-auth.service';
import { MfaService } from '../mfa.service';
import { FirebaseAuthGuard } from './firebase-auth.guard';

@Injectable()
export class JwtAuthGuard extends FirebaseAuthGuard {
  constructor(
    firebaseAuth: FirebaseAuthService,
    appCheck: FirebaseAppCheckService,
    private readonly mfa: MfaService,
  ) {
    super(firebaseAuth, appCheck);
  }

  async canActivate(context: ExecutionContext): Promise<boolean> {
    await super.canActivate(context);
    const request = context
      .switchToHttp()
      .getRequest<Request & { user: FirebaseTokenPayload }>();
    await this.mfa.assertActiveSession(request.user);
    return true;
  }
}
