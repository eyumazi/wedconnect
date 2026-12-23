import {
  Body,
  Controller,
  NotFoundException,
  Post,
  Req,
  UseGuards,
} from '@nestjs/common';
import { Request } from 'express';
import { FirebaseTokenPayload } from '../auth/auth.types';
import { PrismaService } from '../prisma.service';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { PerUserRateLimitGuard } from '../auth/guards/per-user-rate-limit.guard';

type AuthenticatedRequest = Request & { user: FirebaseTokenPayload };

@Controller('rpc')
@UseGuards(JwtAuthGuard, PerUserRateLimitGuard)
export class RpcController {
  constructor(private readonly prisma: PrismaService) {}

  @Post('mark_guest_arrived_by_id')
  async markById(
    @Body('guest_id_param') guestId: string,
    @Req() req: AuthenticatedRequest,
  ) {
    return this.markGuest(guestId, req.user.databaseUserId);
  }

  @Post('mark_guest_arrived')
  async markByQr(
    @Body('qr_data_param') qrData: string,
    @Req() req: AuthenticatedRequest,
  ) {
    const guest = await this.prisma.guest.findFirst({
      where: {
        OR: [{ invitationToken: qrData }, { qrCodeData: qrData }],
      },
      select: { id: true, guestName: true },
    });
    if (!guest) return { success: false, message: 'Guest not found' };
    await this.markGuest(guest.id, req.user.databaseUserId);
    return {
      success: true,
      message: 'Guest marked as arrived',
      guest_name: guest.guestName,
    };
  }

  private async markGuest(guestId: string, actorUserId: string) {
    const updated = await this.prisma.$transaction(async (tx) => {
      const result = await tx.guest.updateMany({
        where: { id: guestId },
        data: {
          isArrived: true,
          arrivalTime: new Date(),
          updatedAt: new Date(),
        },
      });
      if (!result.count) return false;
      await tx.auditLog.create({
        data: {
          userId: actorUserId,
          action: 'guest.arrived',
          resource: 'guest',
          metadata: { guestId },
        },
      });
      return true;
    });
    if (!updated) throw new NotFoundException('Guest not found');
    return { success: true };
  }
}
