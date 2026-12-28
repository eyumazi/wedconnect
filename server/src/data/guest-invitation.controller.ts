import {
  Body,
  Controller,
  Get,
  Headers,
  HttpCode,
  HttpStatus,
  Param,
  Post,
  Res,
  UseGuards,
} from '@nestjs/common';
import type { Response } from 'express';
import { AppCheckGuard } from '../auth/guards/app-check.guard';
import { PublicRateLimitGuard } from '../auth/guards/public-rate-limit.guard';
import { StorageService } from '../storage/storage.service';
import { GuestInvitationService } from './guest-invitation.service';

@Controller('guest-invitations')
@UseGuards(AppCheckGuard, PublicRateLimitGuard)
export class GuestInvitationController {
  constructor(
    private readonly invitations: GuestInvitationService,
    private readonly storage: StorageService,
  ) {}

  @Post('scan')
  @HttpCode(HttpStatus.OK)
  scan(@Body('token') token: string) {
    return this.invitations.scan(token);
  }

  @Get('me')
  me(@Headers('x-guest-invitation') token: string) {
    return this.invitations.guestDetails(token);
  }

  @Get('memories')
  memories(@Headers('x-guest-invitation') token: string) {
    return this.invitations.memories(token);
  }

  @Get('sign-board-wishes')
  wishes(@Headers('x-guest-invitation') token: string) {
    return this.invitations.wishes(token);
  }

  @Get('storage/*key')
  async download(
    @Param('key') rawKey: string | string[],
    @Headers('x-guest-invitation') token: string,
    @Res() response: Response,
  ) {
    // Express/Nest versions may expose a wildcard as a string or segment list.
    const key = Array.isArray(rawKey) ? rawKey.join('/') : rawKey;
    if (!key || !(await this.invitations.canReadStorageObject(token, key))) {
      response.status(HttpStatus.NOT_FOUND).json({ message: 'File not found' });
      return;
    }
    const signedUrl = await this.storage.getPresignedDownloadUrl(key);
    response.redirect(HttpStatus.FOUND, signedUrl);
  }
}
