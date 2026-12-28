import {
  Body,
  Controller,
  Delete,
  ForbiddenException,
  Get,
  Param,
  Post,
  Res,
  Request,
  UnauthorizedException,
  UploadedFile,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { IsString, Matches, MaxLength, MinLength } from 'class-validator';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { PerUserRateLimitGuard } from '../auth/guards/per-user-rate-limit.guard';
import { FirebaseTokenPayload } from '../auth/auth.types';
import { StorageService } from './storage.service';

class PresignedUploadDto {
  /** Object key — alphanumeric, dots, dashes, underscores and forward slashes only. */
  @IsString()
  @MinLength(1)
  @MaxLength(512)
  @Matches(/^[A-Za-z0-9._/-]+$/, {
    message:
      'key must contain only alphanumeric characters, dots, dashes, underscores and slashes',
  })
  key!: string;

  /** MIME type of the file being uploaded, e.g. image/jpeg */
  @IsString()
  @MinLength(3)
  @MaxLength(128)
  @Matches(/^[a-zA-Z0-9!#$&\-^_]+\/[a-zA-Z0-9!#$&\-^_.+]+$/, {
    message: 'contentType must be a valid MIME type',
  })
  contentType!: string;
}

/**
 * Buckets whose object keys embed the owner's Firebase UID as the second segment.
 * Pattern: {bucket}/{uid}/...
 * Ownership is enforced by comparing key.split('/')[1] to the caller's uid.
 */
const UID_OWNED_BUCKETS = new Set([
  'profile-pictures',
  'wedding-covers',
  'guest-photos',
]);

@Controller('storage')
export class StorageController {
  constructor(private readonly storage: StorageService) {}

  private resolveKey(key: string | string[]): string {
    return Array.isArray(key) ? key.join('/') : key;
  }

  /**
   * Multipart upload directly through the backend (small files / server-side use).
   * Accessible to guests and hosts (no JwtAuthGuard).
   */
  @Post('upload/:folder')
  @UseInterceptors(FileInterceptor('file'))
  upload(
    @UploadedFile() file: Express.Multer.File,
    @Param('folder') folder: string,
  ) {
    if (!file) throw new Error('A file is required');
    return this.storage.uploadFile(file, folder);
  }

  /**
   * Returns a short-lived signed PUT URL so Flutter can upload bytes directly to B2.
   * Accessible to guests (e.g., uploading memories/wishes) and hosts (no JwtAuthGuard).
   */
  @Post('presigned-upload')
  presignedUpload(@Body() dto: PresignedUploadDto) {
    return this.storage
      .getPresignedUploadUrl(dto.key, dto.contentType)
      .then((url) => ({ url, key: dto.key }));
  }

  /**
   * GET endpoint: generates a short-lived presigned GET URL and issues
   * a 302 redirect directly to Backblaze B2.
   *
   * Host access requires Firebase JWT. Guests use the invitation-scoped
   * guest-invitations/storage endpoint instead of this route.
   *
   * Accepts both path forms so existing DB rows with either format work:
   *   - /storage/download/<key>           ← new canonical form
   *   - /storage/presigned-download/<key> ← legacy form stored in older DB rows
   */
  @Get(['download/*key', 'presigned-download/*key'])
  @UseGuards(JwtAuthGuard, PerUserRateLimitGuard)
  async download(
    @Param('key') rawKey: string | string[],
    @Res() res: import('express').Response,
  ) {
    const key = this.resolveKey(rawKey);
    if (!key) throw new UnauthorizedException('Object key is required');
    try {
      const signedUrl = await this.storage.getPresignedDownloadUrl(key);
      return res.redirect(302, signedUrl);
    } catch (err: any) {
      console.error('Storage download error:', { key, err });
      if (!res.headersSent) {
        const status = err?.name === 'NoSuchKey' ? 404 : 500;
        return res
          .status(status)
          .json({ error: err?.message ?? 'Storage error', key });
      }
    }
  }

  /**
   * Returns a signed download URL as JSON (host-only / guarded).
   */
  @Post('presigned-download-url/*key')
  @UseGuards(JwtAuthGuard, PerUserRateLimitGuard)
  presignedDownload(@Param('key') rawKey: string | string[]) {
    const key = this.resolveKey(rawKey);
    return this.storage
      .getPresignedDownloadUrl(key)
      .then((url) => ({ url, key }));
  }

  /**
   * Deletes an object from B2 (host-only / guarded).
   *
   * Ownership enforcement:
   * - For UID-owned buckets (profile-pictures, wedding-covers, guest-photos), the key's
   *   second segment must match the authenticated user's Firebase UID.
   *   Example key: "profile-pictures/{uid}/profile_123.png"
   * - For guest-contributed buckets (wishPostImage, memories), any authenticated host
   *   may delete.
   */
  @Delete('*key')
  @UseGuards(JwtAuthGuard, PerUserRateLimitGuard)
  async delete(
    @Param('key') rawKey: string | string[],
    @Request() req: { user: FirebaseTokenPayload },
  ): Promise<{ deleted: true }> {
    const key = this.resolveKey(rawKey);
    if (!key) throw new UnauthorizedException('Object key is required');

    const segments = key.split('/');
    const bucket = segments[0];
    const keyUid = segments[1];

    if (UID_OWNED_BUCKETS.has(bucket)) {
      const callerUid = req.user.uid;
      if (!keyUid || keyUid !== callerUid) {
        throw new ForbiddenException(
          'You are not authorised to delete this file',
        );
      }
    }

    await this.storage.deleteFile(key);
    return { deleted: true };
  }
}
