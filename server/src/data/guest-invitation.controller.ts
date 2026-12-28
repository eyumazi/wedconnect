import {
  Body,
  Controller,
  HttpCode,
  HttpStatus,
  Post,
  UseGuards,
} from '@nestjs/common';
import { AppCheckGuard } from '../auth/guards/app-check.guard';
import { PublicRateLimitGuard } from '../auth/guards/public-rate-limit.guard';
import { GuestInvitationService } from './guest-invitation.service';

@Controller('guest-invitations')
@UseGuards(AppCheckGuard, PublicRateLimitGuard)
export class GuestInvitationController {
  constructor(private readonly invitations: GuestInvitationService) {}

  @Post('scan')
  @HttpCode(HttpStatus.OK)
  scan(@Body('token') token: string) {
    return this.invitations.scan(token);
  }
}
