import { createHash } from 'node:crypto';
import { Injectable, UnauthorizedException } from '@nestjs/common';
import { PrismaService } from '../prisma.service';

@Injectable()
export class GuestInvitationService {
  constructor(private readonly prisma: PrismaService) {}

  private async findGuest(token: string) {
    if (typeof token !== 'string' || !/^[A-Za-z0-9_-]{43}$/.test(token)) {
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
    return guest;
  }

  async guestDetails(token: string) {
    const guest = await this.findGuest(token);
    return {
      id: guest.id,
      guest_name: guest.guestName,
      guest_photo_url: guest.guestPhotoUrl,
    };
  }

  async memories(token: string) {
    const guest = await this.findGuest(token);
    const rows = await this.prisma.memory.findMany({
      where: { guest: { userId: guest.userId } },
      orderBy: { createdAt: 'desc' },
      include: {
        guest: {
          select: { guestName: true, guestPhotoUrl: true, userId: true },
        },
      },
    });
    return rows.map((memory) => ({
      id: memory.id,
      guest_id: memory.guestId,
      image_url: memory.imageUrl,
      caption: memory.caption,
      created_at: memory.createdAt,
      updated_at: memory.updatedAt,
      guests: {
        guest_name: memory.guest?.guestName ?? null,
        guest_photo_url: memory.guest?.guestPhotoUrl ?? null,
        user_id: memory.guest?.userId ?? null,
      },
    }));
  }

  async wishes(token: string) {
    const guest = await this.findGuest(token);
    const rows = await this.prisma.signBoardWish.findMany({
      where: { guest: { userId: guest.userId } },
      orderBy: { createdAt: 'desc' },
      include: {
        guest: {
          select: { guestName: true, guestPhotoUrl: true, userId: true },
        },
      },
    });
    return rows.map((wish) => ({
      id: wish.id,
      guest_id: wish.guestId,
      message: wish.message,
      image_url: wish.imageUrl,
      created_at: wish.createdAt,
      updated_at: wish.updatedAt,
      guests: {
        guest_name: wish.guest.guestName,
        guest_photo_url: wish.guest.guestPhotoUrl,
        user_id: wish.guest.userId,
      },
    }));
  }

  async canReadStorageObject(token: string, requestedKey: string): Promise<boolean> {
    const guest = await this.findGuest(token);
    const [memories, wishes, guests, weddings] = await Promise.all([
      this.prisma.memory.findMany({
        where: { guest: { userId: guest.userId } },
        select: { imageUrl: true },
      }),
      this.prisma.signBoardWish.findMany({
        where: { guest: { userId: guest.userId } },
        select: { imageUrl: true },
      }),
      this.prisma.guest.findMany({
        where: { userId: guest.userId },
        select: { guestPhotoUrl: true },
      }),
      this.prisma.wedding.findMany({
        where: { userId: guest.userId },
        select: { coverImageUrl: true },
      }),
    ]);
    const references = [
      ...memories.map((row) => row.imageUrl),
      ...wishes.map((row) => row.imageUrl),
      ...guests.map((row) => row.guestPhotoUrl),
      ...weddings.map((row) => row.coverImageUrl),
    ];
    return references.some((reference) => this.storageKey(reference) === requestedKey);
  }

  private storageKey(raw: string | null | undefined): string | null {
    if (!raw) return null;
    try {
      // DB rows can contain absolute URLs or legacy root-relative URLs.
      const parsed = new URL(raw, 'https://wedconnect.invalid');
      const path = parsed.pathname;
      for (const marker of ['/storage/download/', '/storage/presigned-download/']) {
        const index = path.indexOf(marker);
        if (index >= 0) return decodeURIComponent(path.slice(index + marker.length));
      }
      return decodeURIComponent(path.replace(/^\/+/, ''));
    } catch {
      try {
        return decodeURIComponent(raw.replace(/^\/+/, ''));
      } catch {
        return raw.replace(/^\/+/, '');
      }
    }
  }

  async scan(token: string) {
    const guest = await this.findGuest(token);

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
