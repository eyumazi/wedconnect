import { Body, Controller, Post, Req, UseGuards } from '@nestjs/common';
import { Request } from 'express';
import { FirebaseTokenPayload } from './auth.types';
import { JwtAuthGuard } from './guards/jwt-auth.guard';
import { MfaTokenDto } from './dto/mfa-token.dto';
import { MfaService } from './mfa.service';

@Controller('auth/mfa')
@UseGuards(JwtAuthGuard)
export class MfaController {
  constructor(private readonly mfa: MfaService) {}

  @Post('enroll')
  enroll(@Req() request: Request & { user: FirebaseTokenPayload }) {
    return this.mfa.enroll(request.user.databaseUserId);
  }

  @Post('confirm')
  confirm(
    @Req() request: Request & { user: FirebaseTokenPayload },
    @Body() dto: MfaTokenDto,
  ) {
    return this.mfa.confirm(request.user.databaseUserId, dto.token);
  }

  @Post('verify')
  verify(
    @Req() request: Request & { user: FirebaseTokenPayload },
    @Body() dto: MfaTokenDto,
  ) {
    return this.mfa.verify(request.user.databaseUserId, dto.token);
  }
}
