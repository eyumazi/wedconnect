import { Body, Controller, Get, Post, Req, UseGuards } from '@nestjs/common';
import { Request } from 'express';
import { FirebaseTokenPayload } from './auth.types';
import { FirebaseAuthGuard } from './guards/firebase-auth.guard';
import { PerUserRateLimitGuard } from './guards/per-user-rate-limit.guard';
import { MfaTokenDto } from './dto/mfa-token.dto';
import { MfaService } from './mfa.service';

type FirebaseAuthenticatedRequest = Request & { user: FirebaseTokenPayload };

@Controller('auth/mfa')
@UseGuards(FirebaseAuthGuard, PerUserRateLimitGuard)
export class MfaController {
  constructor(private readonly mfa: MfaService) {}

  @Get('status')
  status(@Req() request: FirebaseAuthenticatedRequest) {
    return this.mfa.status(request.user);
  }

  @Post('enroll')
  enroll(@Req() request: FirebaseAuthenticatedRequest) {
    return this.mfa.enroll(request.user.databaseUserId);
  }

  @Post('confirm')
  confirm(
    @Req() request: FirebaseAuthenticatedRequest,
    @Body() dto: MfaTokenDto,
  ) {
    return this.mfa.confirm(request.user, dto.token);
  }

  @Post('verify')
  verify(
    @Req() request: FirebaseAuthenticatedRequest,
    @Body() dto: MfaTokenDto,
  ) {
    return this.mfa.verify(request.user, dto.token);
  }

  @Post('logout')
  logout(@Req() request: FirebaseAuthenticatedRequest) {
    return this.mfa.logout(request.user);
  }
}
