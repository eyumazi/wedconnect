import {
  CallHandler,
  ExecutionContext,
  Inject,
  Injectable,
  NestInterceptor,
} from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { Observable, concatMap } from 'rxjs';
import type { Request } from 'express';
import type { FirebaseTokenPayload } from '../auth/auth.types';
import { SecurityAuditService } from './security-audit.service';

type RequestWithUser = Request & { user?: FirebaseTokenPayload };

@Injectable()
export class SecurityAuditInterceptor implements NestInterceptor {
  constructor(
    @Inject(SecurityAuditService) private readonly audit: SecurityAuditService,
  ) {}

  intercept(context: ExecutionContext, next: CallHandler): Observable<unknown> {
    const request = context.switchToHttp().getRequest<RequestWithUser>();
    const response = context.switchToHttp().getResponse<{
      statusCode?: number;
    }>();
    const route = request.route?.path;
    const resource =
      `${request.baseUrl ?? ''}${typeof route === 'string' ? route : request.path}`.slice(
        0,
        240,
      );
    const method = request.method.toUpperCase();
    const requestId = this.requestId(request);
    const username = this.username(request);
    const isAuthenticated = Boolean(request.user);
    const isAdmin =
      request.user?.roles.some((role) => /admin/i.test(role)) ?? false;
    const isMutation = ['POST', 'PUT', 'PATCH', 'DELETE'].includes(method);
    const isSensitiveRead =
      method === 'GET' &&
      (/^\/api\/(auth|storage|data|rpc)(\/|$)/.test(request.originalUrl) ||
        resource.startsWith('/auth/'));
    const isAuthAccepted = resource.endsWith('/auth/me');
    const isPasswordLogin = resource.endsWith('/auth/login');
    const logoutScope = resource.endsWith('/auth/logout-all')
      ? 'all'
      : resource.endsWith('/auth/mfa/logout')
        ? 'current'
        : undefined;
    const eventType =
      logoutScope === 'all'
        ? 'session.logout_all'
        : logoutScope
          ? 'session.logout'
          : isAdmin && (isMutation || isSensitiveRead)
            ? 'administrative.action'
            : isAuthAccepted
              ? 'authentication.success'
              : isPasswordLogin
                ? 'authentication.success'
                : isMutation
                  ? 'data.change'
                  : isSensitiveRead
                    ? 'sensitive.access'
                    : 'api.access';

    return next.handle().pipe(
      concatMap(async (result) => {
        await this.audit.record({
          eventType,
          action: `${method} ${resource}`,
          resource,
          outcome: 'success',
          severity:
            eventType === 'administrative.action' && isMutation
              ? 'warning'
              : 'info',
          actorUserId: request.user?.databaseUserId,
          username,
          ipAddress: request.ip ?? request.socket.remoteAddress,
          userAgent: request.get('user-agent'),
          requestId,
          details: {
            statusCode: response.statusCode ?? 200,
            authorizationDecision: isAuthenticated
              ? 'allowed'
              : 'not_applicable',
            ...(logoutScope ? { logoutScope } : {}),
          },
        });
        return result;
      }),
    );
  }

  private username(request: RequestWithUser): string | undefined {
    const body = request.body as Record<string, unknown> | undefined;
    const value = request.user?.email ?? body?.email ?? body?.username;
    return typeof value === 'string' && value.trim()
      ? value.trim().slice(0, 254)
      : undefined;
  }

  private requestId(request: Request): string {
    const supplied = request.get('x-request-id')?.trim();
    if (supplied && /^[a-zA-Z0-9._:-]{1,100}$/.test(supplied)) return supplied;
    return randomUUID();
  }
}
