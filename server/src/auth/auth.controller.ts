import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Post,
  Req,
  UseGuards,
} from '@nestjs/common';
import { Request } from 'express';
import { AuthService } from './auth.service';
import { FirebaseAuthService } from './firebase-auth.service';
import { FirebaseTokenPayload } from './auth.types';
import { FirebaseAuthGuard } from './guards/firebase-auth.guard';
import { JwtAuthGuard } from './guards/jwt-auth.guard';
import { PerUserRateLimitGuard } from './guards/per-user-rate-limit.guard';
import { MfaService } from './mfa.service';
import { LoginService } from './login.service';
import { PasswordLoginDto } from './dto/password-login.dto';
import { AppCheckGuard } from './guards/app-check.guard';
import { PublicRateLimitGuard } from './guards/public-rate-limit.guard';

@Controller('auth')
export class AuthController {
  constructor(
    private readonly auth: AuthService,
    private readonly firebaseAuth: FirebaseAuthService,
    private readonly mfa: MfaService,
    private readonly login: LoginService,
  ) {}

  @Post('login')
  @HttpCode(HttpStatus.OK)
  @UseGuards(AppCheckGuard, PublicRateLimitGuard)
  passwordLogin(@Body() dto: PasswordLoginDto) {
    return this.login.login(dto.email, dto.password);
  }

  @Get('me')
  @UseGuards(JwtAuthGuard, PerUserRateLimitGuard)
  me(@Req() request: Request & { user: FirebaseTokenPayload }) {
    return this.auth.currentFirebaseUser(request.user);
  }

  @Post('logout-all')
  // Self-revocation must remain available when password reauthentication refreshes auth_time.
  @UseGuards(FirebaseAuthGuard, PerUserRateLimitGuard)
  async logoutAll(
    @Req() request: Request & { user: FirebaseTokenPayload },
  ): Promise<{ loggedOut: true }> {
    await this.firebaseAuth.revokeRefreshTokens(request.user.uid);
    await this.mfa.revokeAllSessions(request.user.databaseUserId);
    return { loggedOut: true };
  }
}
