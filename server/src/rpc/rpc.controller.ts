import {
  Body,
  Controller,
  NotFoundException,
  Post,
  UseGuards,
} from '@nestjs/common';
import { PrismaService } from '../prisma.service';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';

@Controller('rpc')
@UseGuards(JwtAuthGuard)
export class RpcController {
  constructor(private readonly prisma: PrismaService) {}

  @Post('mark_guest_arrived_by_id')
  async markById(@Body('guest_id_param') guestId: string) {
    return this.markGuest(guestId);
  }

  @Post('mark_guest_arrived')
  async markByQr(@Body('qr_data_param') qrData: string) {
    const rows = await this.prisma.$queryRawUnsafe(
      'SELECT id, guest_name FROM public."guests" WHERE invitation_token = $1 OR qr_code_data = $1 LIMIT 1',
      qrData,
    );
    const guest = (rows as Array<{ id: string; guest_name: string }>)[0];
    if (!guest) return { success: false, message: 'Guest not found' };
    await this.markGuest(guest.id);
    return {
      success: true,
      message: 'Guest marked as arrived',
      guest_name: guest.guest_name,
    };
  }

  private async markGuest(guestId: string) {
    const result = await this.prisma.$executeRawUnsafe(
      'UPDATE public."guests" SET is_arrived = true, arrival_time = NOW(), updated_at = NOW() WHERE id = $1',
      guestId,
    );
    if (!result) throw new NotFoundException('Guest not found');
    return { success: true };
  }
}
