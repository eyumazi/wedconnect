import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Patch,
  Post,
  Query,
  Req,
  UseGuards,
} from '@nestjs/common';
import { Request } from 'express';
import { FirebaseTokenPayload } from '../auth/auth.types';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { PerUserRateLimitGuard } from '../auth/guards/per-user-rate-limit.guard';
import { DataDto } from './dto/data.dto';
import { DataService } from './data.service';

type AuthenticatedRequest = Request & { user: FirebaseTokenPayload };

@Controller()
@UseGuards(JwtAuthGuard, PerUserRateLimitGuard)
export class DataController {
  constructor(private readonly data: DataService) {}

  @Get('profiles')
  profiles(@Req() req: AuthenticatedRequest) {
    return this.data.profiles(req.user.sub);
  }

  @Post('profiles')
  profile(@Req() req: AuthenticatedRequest, @Body() dto: DataDto) {
    return this.data.upsertProfile(req.user.sub, dto.data);
  }

  @Get('weddings')
  weddings(@Req() req: AuthenticatedRequest) {
    return this.data.weddings(req.user.sub);
  }

  @Post('weddings')
  wedding(@Req() req: AuthenticatedRequest, @Body() dto: DataDto) {
    return this.data.createWedding(req.user.sub, dto.data);
  }

  @Patch('weddings/:id')
  updateWedding(
    @Req() req: AuthenticatedRequest,
    @Param('id') id: string,
    @Body() dto: DataDto,
  ) {
    return this.data.updateWedding(req.user.sub, id, dto.data);
  }

  @Get('guests')
  guests(@Req() req: AuthenticatedRequest) {
    return this.data.guests(req.user.sub);
  }

  @Post('guests')
  guest(@Req() req: AuthenticatedRequest, @Body() dto: DataDto) {
    return this.data.createGuest(req.user.sub, dto.data);
  }

  @Patch('guests/:id')
  updateGuest(
    @Req() req: AuthenticatedRequest,
    @Param('id') id: string,
    @Body() dto: DataDto,
  ) {
    return this.data.updateGuest(req.user.sub, id, dto.data);
  }

  @Delete('guests/:id')
  async deleteGuest(@Req() req: AuthenticatedRequest, @Param('id') id: string) {
    await this.data.deleteGuest(req.user.sub, id);
    return { deleted: true };
  }

  @Post('guests/:id/invitation')
  issueGuestInvitation(
    @Req() req: AuthenticatedRequest,
    @Param('id') id: string,
  ) {
    return this.data.issueGuestInvitation(req.user.sub, id);
  }

  @Get('memories')
  memories(
    @Req() req: AuthenticatedRequest,
    @Query('guestId') guestId: string,
  ) {
    return this.data.memories(req.user.sub, guestId);
  }

  /** Returns all memories for the authenticated host's guests, with guest info embedded. */
  @Get('memories/host')
  memoriesForHost(@Req() req: AuthenticatedRequest) {
    return this.data.memoriesForHost(req.user.sub);
  }

  @Post('memories')
  memory(@Req() req: AuthenticatedRequest, @Body() dto: DataDto) {
    return this.data.createMemory(req.user.sub, dto.guestId!, dto.data);
  }

  @Delete('memories/:id')
  async deleteMemory(
    @Req() req: AuthenticatedRequest,
    @Param('id') id: string,
  ) {
    await this.data.deleteMemory(req.user.sub, id);
    return { deleted: true };
  }

  @Get('sign-board-wishes')
  wishes(@Req() req: AuthenticatedRequest, @Query('guestId') guestId: string) {
    return this.data.wishes(req.user.sub, guestId);
  }

  /** Returns all wishes for the authenticated host's guests, with guest info embedded. */
  @Get('sign-board-wishes/host')
  wishesForHost(@Req() req: AuthenticatedRequest) {
    return this.data.wishesForHost(req.user.sub);
  }

  @Post('sign-board-wishes')
  wish(@Req() req: AuthenticatedRequest, @Body() dto: DataDto) {
    return this.data.createWish(req.user.sub, dto.guestId!, dto.data);
  }

  @Patch('sign-board-wishes/:id')
  updateWish(
    @Req() req: AuthenticatedRequest,
    @Param('id') id: string,
    @Body() dto: DataDto,
  ) {
    return this.data.updateWish(req.user.sub, id, dto.data);
  }

  @Delete('sign-board-wishes/:id')
  async deleteWish(@Req() req: AuthenticatedRequest, @Param('id') id: string) {
    await this.data.deleteWish(req.user.sub, id);
    return { deleted: true };
  }
}
