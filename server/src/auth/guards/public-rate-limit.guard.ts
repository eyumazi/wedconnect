import {
  CanActivate,
  ExecutionContext,
  HttpException,
  HttpStatus,
  Injectable,
} from '@nestjs/common';
import type { Request } from 'express';

type RateWindow = { startedAt: number; count: number };

@Injectable()
export class PublicRateLimitGuard implements CanActivate {
  private readonly windows = new Map<string, RateWindow>();
  private readonly limit = 10;
  private readonly windowMs = 60_000;

  canActivate(context: ExecutionContext): boolean {
    const request = context.switchToHttp().getRequest<Request>();
    const key = request.ip ?? request.socket.remoteAddress ?? 'unknown';
    const now = Date.now();
    const current = this.windows.get(key);
    if (!current || now - current.startedAt >= this.windowMs) {
      this.windows.set(key, { startedAt: now, count: 1 });
      this.pruneExpired(now);
      return true;
    }
    if (current.count >= this.limit) {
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
    for (const [ip, window] of this.windows) {
      if (now - window.startedAt >= this.windowMs) this.windows.delete(ip);
    }
  }
}
