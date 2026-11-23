import {
  CanActivate,
  ExecutionContext,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import type { Request } from 'express';
import { FirebaseAuthService } from '../firebase-auth.service';

@Injectable()
export class JwtAuthGuard implements CanActivate {
  constructor(private readonly firebaseAuth: FirebaseAuthService) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest<Request>();
    const authorization = request.headers.authorization;
    if (!authorization?.startsWith('Bearer ')) {
      throw new UnauthorizedException('Firebase ID token required');
    }
    const idToken = authorization.slice(7).trim();
    if (!idToken) {
      throw new UnauthorizedException('Firebase ID token required');
    }
    (request as Request & { user: unknown }).user =
      await this.firebaseAuth.verifyAndSync(idToken);
    return true;
  }
}
