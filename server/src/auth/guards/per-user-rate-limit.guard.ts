import {
  CanActivate,
  ExecutionContext,
  HttpException,
  HttpStatus,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import type { Request } from 'express';
import { FirebaseTokenPayload } from '../auth.types';

type AuthenticatedRequest = Request & { user?: FirebaseTokenPayload };
type RateWindow = { startedAt: number; count: number };

@Injectable()
export class PerUserRateLimitGuard implements CanActivate {
  private readonly windows = new Map<string, RateWindow>();
  private readonly generalLimit = 120;
  private readonly sensitiveLimit = 10;
  private readonly windowMs = 60_000;

  canActivate(context: ExecutionContext): boolean {
    const request = context.switchToHttp().getRequest<AuthenticatedRequest>();
    const userId = request.user?.uid;
    if (!userId) {
      throw new UnauthorizedException('Authenticated user is required');
    }

    const path = request.path ?? '';
    const isSensitiveEndpoint =
      /\/auth\/mfa\/(?:enroll|confirm|verify)$/.test(path) ||
      path.endsWith('/auth/logout-all');
    const limit = isSensitiveEndpoint
      ? this.sensitiveLimit
      : this.generalLimit;
    const key = isSensitiveEndpoint ? `${userId}:${path}` : `${userId}:api`;
    const now = Date.now();
    const current = this.windows.get(key);
    if (!current || now - current.startedAt >= this.windowMs) {
      this.windows.set(key, { startedAt: now, count: 1 });
      this.pruneExpired(now);
      return true;
    }
    if (current.count >= limit) {
      const retryAfterSeconds = Math.ceil(
        (this.windowMs - (now - current.startedAt)) / 1000,
      );
      throw new HttpException(
        { message: 'Rate limit exceeded', retryAfterSeconds },
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }

    current.count += 1;
    return true;
  }

  private pruneExpired(now: number): void {
    if (this.windows.size < 10_000) return;
    for (const [key, window] of this.windows) {
      if (now - window.startedAt >= this.windowMs) this.windows.delete(key);
    }
  }
}
