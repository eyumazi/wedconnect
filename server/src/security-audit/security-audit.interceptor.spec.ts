import { lastValueFrom, of } from 'rxjs';
import type { Request } from 'express';
import type { FirebaseTokenPayload } from '../auth/auth.types';
import type { SecurityAuditService } from './security-audit.service';
import { SecurityAuditInterceptor } from './security-audit.interceptor';

describe('SecurityAuditInterceptor session logout events', () => {
  it.each([
    ['/api/auth/mfa', '/logout', 'session.logout', 'current'],
    ['/api/auth', '/logout-all', 'session.logout_all', 'all'],
  ])('records %s%s as a session logout', async (baseUrl, routePath, eventType, logoutScope) => {
    const user: FirebaseTokenPayload = {
      sub: 'firebase-user',
      uid: 'firebase-user',
      email: 'person@example.com',
      emailVerified: true,
      authTime: Math.floor(Date.now() / 1000),
      databaseUserId: 'database-user',
      roles: [],
      permissions: [],
    };
    const request = {
      method: 'POST',
      baseUrl,
      route: { path: routePath },
      path: `${baseUrl}${routePath}`,
      originalUrl: `${baseUrl}${routePath}`,
      ip: '192.0.2.10',
      socket: { remoteAddress: '192.0.2.10' },
      user,
      get: jest.fn((name: string) =>
        name.toLowerCase() === 'user-agent' ? 'audit-test' : undefined,
      ),
    } as unknown as Request & { user: FirebaseTokenPayload };
    const response = { statusCode: 200 };
    const context = {
      switchToHttp: () => ({
        getRequest: () => request,
        getResponse: () => response,
      }),
    };
    const audit = { record: jest.fn().mockResolvedValue(undefined) };
    const interceptor = new SecurityAuditInterceptor(
      audit as unknown as SecurityAuditService,
    );

    await lastValueFrom(
      interceptor.intercept(context as never, { handle: () => of({ loggedOut: true }) }),
    );

    expect(audit.record).toHaveBeenCalledWith(
      expect.objectContaining({
        eventType,
        outcome: 'success',
        actorUserId: 'database-user',
        username: 'person@example.com',
        details: expect.objectContaining({ logoutScope }),
      }),
    );
  });
});
