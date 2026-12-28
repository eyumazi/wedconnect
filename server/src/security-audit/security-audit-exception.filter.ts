import {
  ArgumentsHost,
  Catch,
  ExceptionFilter,
  HttpException,
  HttpStatus,
} from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import type { Request, Response } from 'express';
import { FirebaseTokenPayload } from '../auth/auth.types';
import { SecurityAuditService } from './security-audit.service';

type RequestWithUser = Request & { user?: FirebaseTokenPayload };

@Catch()
export class SecurityAuditExceptionFilter implements ExceptionFilter {
  constructor(private readonly audit: SecurityAuditService) {}

  async catch(exception: unknown, host: ArgumentsHost): Promise<void> {
    const http = host.switchToHttp();
    const request = http.getRequest<RequestWithUser>();
    const response = http.getResponse<Response>();
    const statusCode =
      exception instanceof HttpException
        ? exception.getStatus()
        : HttpStatus.INTERNAL_SERVER_ERROR;
    const route = request.route?.path;
    const resource =
      `${request.baseUrl ?? ''}${typeof route === 'string' ? route : request.path}`.slice(
        0,
        240,
      );
    const eventType =
      statusCode === HttpStatus.UNAUTHORIZED
        ? 'authentication.failure'
        : statusCode === HttpStatus.FORBIDDEN
          ? 'authorization.denied'
          : statusCode === HttpStatus.LOCKED
            ? 'security.account_lockout'
            : statusCode === HttpStatus.TOO_MANY_REQUESTS
              ? 'security.rate_limit'
              : statusCode >= 500
                ? 'system.failure'
                : 'api.request.failure';
    const message =
      exception instanceof HttpException
        ? exception.getResponse()
        : { message: 'Internal server error' };
    const failureCode =
      typeof message === 'object' &&
      message !== null &&
      'code' in message &&
      typeof message.code === 'string' &&
      /^[A-Z0-9_]{1,80}$/.test(message.code)
        ? message.code
        : undefined;
    const requestId = this.requestId(request);

    await this.audit.record({
      eventType,
      action: `${request.method.toUpperCase()} ${resource}`,
      resource,
      outcome:
        statusCode === HttpStatus.FORBIDDEN || statusCode === HttpStatus.LOCKED
          ? 'denied'
          : 'failure',
      severity: statusCode >= 500 ? 'error' : 'warning',
      actorUserId: request.user?.databaseUserId,
      username: this.username(request),
      ipAddress: request.ip ?? request.socket.remoteAddress,
      userAgent: request.get('user-agent'),
      requestId,
      details: {
        statusCode,
        exceptionType: exception instanceof Error ? exception.name : 'unknown',
        ...(failureCode ? { failureCode } : {}),
      },
    });

    response.status(statusCode).json(message);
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
