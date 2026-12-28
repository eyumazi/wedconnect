import { createHash } from 'node:crypto';
import { Injectable, UnauthorizedException } from '@nestjs/common';
import { PrismaService } from '../prisma.service';

@Injectable()
export class GuestInvitationService {
  constructor(private readonly prisma: PrismaService) {}

  async scan(token: string) {
    if (!/^[A-Za-z0-9_-]{43}$/.test(token)) {
      throw new UnauthorizedException('Invalid guest invitation');
    }

    const tokenHash = createHash('sha256').update(token).digest('hex');
    const guest = await this.prisma.guest.findUnique({
      where: { invitationToken: tokenHash },
      select: {
        id: true,
        userId: true,
        guestName: true,
        guestPhotoUrl: true,
        invitationExpiry: true,
        guestAccess: true,
      },
    });
    if (
      !guest ||
      guest.guestAccess !== true ||
      !guest.invitationExpiry ||
      guest.invitationExpiry <= new Date()
    ) {
      throw new UnauthorizedException('Invalid or expired guest invitation');
    }

    const now = new Date();
    await this.prisma.guest.update({
      where: { id: guest.id },
      data: { isArrived: true, arrivalTime: now, updatedAt: now },
    });
    const wedding = await this.prisma.wedding.findFirst({
      where: { userId: guest.userId },
      orderBy: { createdAt: 'desc' },
      select: {
        id: true,
        userId: true,
        groomName: true,
        brideName: true,
        weddingName: true,
        weddingDate: true,
        venueName: true,
        venuePlaceId: true,
        venueLat: true,
        venueLng: true,
        venueMapImage: true,
        createdAt: true,
        coverImageUrl: true,
        thankYouText: true,
        updatedAt: true,
      },
    });

    return {
      guestId: guest.id,
      guestName: guest.guestName,
      guestPhotoUrl: guest.guestPhotoUrl,
      arrivedAt: now,
      wedding: wedding
        ? {
            id: wedding.id,
            user_id: wedding.userId,
            groom_name: wedding.groomName,
            bride_name: wedding.brideName,
            wedding_name: wedding.weddingName,
            wedding_date: wedding.weddingDate,
            venue_name: wedding.venueName,
            venue_place_id: wedding.venuePlaceId,
            venue_lat: wedding.venueLat,
            venue_lng: wedding.venueLng,
            venue_map_image: wedding.venueMapImage,
            created_at: wedding.createdAt,
            cover_image_url: wedding.coverImageUrl,
            thank_you_text: wedding.thankYouText,
            updated_at: wedding.updatedAt,
          }
        : null,
    };
  }
}
