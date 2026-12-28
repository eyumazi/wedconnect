import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { AuthController } from './auth.controller';
import { AuthService } from './auth.service';
import { FirebaseAuthService } from './firebase-auth.service';
import { FirebaseAppCheckService } from './firebase-app-check.service';
import { PasswordPolicyController } from './password-policy.controller';
import { PasswordPolicyService } from './password-policy.service';
import { AppCheckGuard } from './guards/app-check.guard';
import { FirebaseAuthGuard } from './guards/firebase-auth.guard';
import { JwtAuthGuard } from './guards/jwt-auth.guard';
import { PerUserRateLimitGuard } from './guards/per-user-rate-limit.guard';
import { PublicRateLimitGuard } from './guards/public-rate-limit.guard';
import { MfaController } from './mfa.controller';
import { MfaService } from './mfa.service';
import { LoginService } from './login.service';

@Module({
  imports: [ConfigModule],
  controllers: [AuthController, MfaController, PasswordPolicyController],
  providers: [
    AuthService,
    FirebaseAuthService,
    FirebaseAppCheckService,
    PasswordPolicyService,
    AppCheckGuard,
    FirebaseAuthGuard,
    JwtAuthGuard,
    MfaService,
    LoginService,
    PerUserRateLimitGuard,
    PublicRateLimitGuard,
  ],
  exports: [
    AuthService,
    FirebaseAuthService,
    FirebaseAppCheckService,
    PasswordPolicyService,
    AppCheckGuard,
    FirebaseAuthGuard,
    JwtAuthGuard,
    MfaService,
    PerUserRateLimitGuard,
    PublicRateLimitGuard,
  ],
})
export class AuthModule {}
