import { All, Body, Controller, Query, Req, UseGuards } from '@nestjs/common';
import { Request } from 'express';
import { FirebaseTokenPayload } from '../auth/auth.types';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { PerUserRateLimitGuard } from '../auth/guards/per-user-rate-limit.guard';
import { LegacyService } from './legacy.service';

type AuthenticatedRequest = Request & { user: FirebaseTokenPayload };

@Controller('data')
@UseGuards(JwtAuthGuard, PerUserRateLimitGuard)
export class LegacyController {
  constructor(private readonly legacy: LegacyService) {}

  @All(':table')
  handle(
    @Req() req: AuthenticatedRequest,
    @Query() query: Record<string, string>,
    @Body() body: Record<string, unknown>,
  ) {
    const { table } = req.params as { table: string };
    const filters = Object.fromEntries(
      Object.entries(query).filter(([key]) => key.startsWith('filter[')),
    );
    const normalized = Object.fromEntries(
      Object.entries(filters).map(([key, value]) => [key.slice(7, -1), value]),
    );
    if (req.method === 'GET') {
      return this.legacy.query(
        table,
        req.user.sub,
        normalized,
        query.order,
        query.ascending !== 'false',
        query.limit ? Number(query.limit) : undefined,
        query.single === 'true',
      );
    }
    return this.legacy.mutate(
      table,
      req.user.sub,
      req.user.databaseUserId,
      req.method,
      body,
      normalized,
    );
  }
}
