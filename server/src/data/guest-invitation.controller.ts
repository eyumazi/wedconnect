import {
  Body,
  BadRequestException,
  Controller,
  Delete,
  Get,
  Headers,
  HttpCode,
  HttpStatus,
  Param,
  Patch,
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

  @Post('memories')
  createMemory(
    @Headers('x-guest-invitation') token: string,
    @Body() input: Record<string, unknown>,
  ) {
    return this.invitations.createMemory(token, input);
  }

  @Patch('memories/:id')
  updateMemory(
    @Headers('x-guest-invitation') token: string,
    @Param('id') id: string,
    @Body() input: Record<string, unknown>,
  ) {
    return this.invitations.updateMemory(token, id, input);
  }

  @Delete('memories/:id')
  deleteMemory(
    @Headers('x-guest-invitation') token: string,
    @Param('id') id: string,
  ) {
    return this.invitations.deleteMemory(token, id);
  }

  @Post('sign-board-wishes')
  createWish(
    @Headers('x-guest-invitation') token: string,
    @Body() input: Record<string, unknown>,
  ) {
    return this.invitations.createWish(token, input);
  }

  @Patch('sign-board-wishes/:id')
  updateWish(
    @Headers('x-guest-invitation') token: string,
    @Param('id') id: string,
    @Body() input: Record<string, unknown>,
  ) {
    return this.invitations.updateWish(token, id, input);
  }

  @Delete('sign-board-wishes/:id')
  deleteWish(
    @Headers('x-guest-invitation') token: string,
    @Param('id') id: string,
  ) {
    return this.invitations.deleteWish(token, id);
  }

  @Post('storage-upload')
  async upload(
    @Headers('x-guest-invitation') token: string,
    @Body() input: { key?: string; contentType?: string },
  ) {
    if (!input.key || !input.contentType) {
      throw new BadRequestException('key and contentType are required');
    }
    await this.invitations.assertGuestUploadKey(token, input.key);
    const url = await this.storage.getPresignedUploadUrl(input.key, input.contentType);
    return { url, key: input.key };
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

  @Delete('storage/*key')
  async deleteStorage(
    @Param('key') rawKey: string | string[],
    @Headers('x-guest-invitation') token: string,
  ) {
    const key = Array.isArray(rawKey) ? rawKey.join('/') : rawKey;
    await this.invitations.assertGuestDeleteKey(token, key);
    await this.storage.deleteFile(key);
    return { deleted: true };
  }
}
