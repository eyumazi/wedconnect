import { ExecutionContext, HttpException } from '@nestjs/common';
import { FirebaseTokenPayload } from '../auth.types';
import { PerUserRateLimitGuard } from './per-user-rate-limit.guard';

describe('PerUserRateLimitGuard', () => {
  it('limits sensitive MFA requests to ten per minute', () => {
    const guard = new PerUserRateLimitGuard();
    const request = {
      user: { uid: 'firebase-user' } as FirebaseTokenPayload,
      path: '/api/auth/mfa/verify',
    };
    const context = {
      switchToHttp: () => ({ getRequest: () => request }),
    } as ExecutionContext;

    for (let count = 0; count < 10; count += 1) {
      expect(guard.canActivate(context)).toBe(true);
    }

    try {
      guard.canActivate(context);
      throw new Error('Expected the request limit to be exceeded');
    } catch (error) {
      expect(error).toBeInstanceOf(HttpException);
      expect((error as HttpException).getStatus()).toBe(429);
    }
  });

  it('allows normal authenticated API usage up to 120 requests per minute', () => {
    const guard = new PerUserRateLimitGuard();
    const request = {
      user: { uid: 'firebase-user' } as FirebaseTokenPayload,
      path: '/api/data/profiles',
    };
    const context = {
      switchToHttp: () => ({ getRequest: () => request }),
    } as ExecutionContext;

    for (let count = 0; count < 120; count += 1) {
      expect(guard.canActivate(context)).toBe(true);
    }

    try {
      guard.canActivate(context);
      throw new Error('Expected the request limit to be exceeded');
    } catch (error) {
      expect(error).toBeInstanceOf(HttpException);
      expect((error as HttpException).getStatus()).toBe(429);
    }
  });
});
