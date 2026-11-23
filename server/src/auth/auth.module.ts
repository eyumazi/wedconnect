import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { AuthController } from './auth.controller';
import { AuthService } from './auth.service';
import { FirebaseAuthService } from './firebase-auth.service';
import { JwtAuthGuard } from './guards/jwt-auth.guard';
import { MfaController } from './mfa.controller';
import { MfaService } from './mfa.service';

@Module({
  imports: [ConfigModule],
  controllers: [AuthController, MfaController],
  providers: [AuthService, FirebaseAuthService, JwtAuthGuard, MfaService],
  exports: [AuthService, FirebaseAuthService, JwtAuthGuard],
})
export class AuthModule {}
