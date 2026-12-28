import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { createHash, randomBytes } from 'node:crypto';
import { Guest, Memory, Profile, SignBoardWish, Wedding } from '@prisma/client';
import { PrismaService } from '../prisma.service';

const requiredString = (
  data: Record<string, unknown>,
  field: string,
): string => {
  const value = data[field];
  if (typeof value !== 'string' || value.trim().length === 0) {
    throw new BadRequestException(`${field} is required`);
  }
  return value.trim();
};

const nullableString = (
  data: Record<string, unknown>,
  field: string,
): string | null | undefined => {
  const value = data[field];
  if (value === undefined) return undefined;
  if (value === null) return null;
  if (typeof value !== 'string') {
    throw new BadRequestException(`${field} must be a string`);
  }
  return value;
};

const dateValue = (value: unknown, field: string): Date => {
  const date = value instanceof Date ? value : new Date(String(value));
  if (Number.isNaN(date.getTime())) {
    throw new BadRequestException(`${field} must be a valid date`);
  }
  return date;
};

const nullableNumber = (
  data: Record<string, unknown>,
  field: string,
): number | undefined => {
  const value = data[field];
  if (value === undefined || value === null) return undefined;
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    throw new BadRequestException(`${field} must be a finite number`);
  }
  return value;
};

const profileRecord = (profile: Profile) => ({
  id: profile.id,
  role: profile.role,
  profile_image: profile.profileImage,
  created_at: profile.createdAt,
  updated_at: profile.updatedAt,
});

const weddingRecord = (wedding: Wedding) => ({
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
});

const guestRecord = (guest: Guest) => ({
  id: guest.id,
  user_id: guest.userId,
  guest_name: guest.guestName,
  phone_number: guest.phoneNumber,
  guest_photo_url: guest.guestPhotoUrl,
  created_at: guest.createdAt,
  is_arrived: guest.isArrived,
  arrival_time: guest.arrivalTime,
  qr_code_data: guest.qrCodeData,
  invitation_token: guest.invitationToken,
  invitation_sent: guest.invitationSent,
  invitation_expiry: guest.invitationExpiry,
  guest_access: guest.guestAccess,
  updated_at: guest.updatedAt,
});

const memoryRecord = (memory: Memory) => ({
  id: memory.id,
  guest_id: memory.guestId,
  image_url: memory.imageUrl,
  caption: memory.caption,
  created_at: memory.createdAt,
  updated_at: memory.updatedAt,
});

const wishRecord = (wish: SignBoardWish) => ({
  id: wish.id,
  guest_id: wish.guestId,
  message: wish.message,
  image_url: wish.imageUrl,
  created_at: wish.createdAt,
  updated_at: wish.updatedAt,
});

@Injectable()
export class DataService {
  constructor(private readonly prisma: PrismaService) {}

  async profiles(userId: string) {
    const profile = await this.prisma.profile.findUnique({
      where: { id: userId },
    });
    return profile ? [profileRecord(profile)] : [];
  }

  async upsertProfile(userId: string, data: Record<string, unknown>) {
    const role = nullableString(data, 'role');
    if (role != null && role !== 'groom' && role !== 'bride') {
      throw new BadRequestException('role must be groom or bride');
    }
    const profileImage =
      data.profile_image !== undefined
        ? nullableString(data, 'profile_image')
        : nullableString(data, 'photo_url');

    return this.prisma.$transaction(async (tx) => {
      const profile = await tx.profile.upsert({
        where: { id: userId },
        create: {
          id: userId,
          role: role ?? null,
          profileImage: profileImage ?? null,
        },
        update: {
          ...(role !== undefined ? { role } : {}),
          ...(profileImage !== undefined ? { profileImage } : {}),
          updatedAt: new Date(),
        },
      });
      return profileRecord(profile);
    });
  }

  async weddings(userId: string) {
    const rows = await this.prisma.wedding.findMany({
      where: { userId },
      orderBy: { createdAt: 'desc' },
    });
    return rows.map(weddingRecord);
  }

  async createWedding(userId: string, data: Record<string, unknown>) {
    const wedding = await this.prisma.wedding.create({
      data: {
        userId,
        groomName: requiredString(data, 'groom_name'),
        brideName: requiredString(data, 'bride_name'),
        weddingName: requiredString(data, 'wedding_name'),
        weddingDate: dateValue(data.wedding_date, 'wedding_date'),
        venueName: nullableString(data, 'venue_name'),
        venuePlaceId: nullableString(data, 'venue_place_id'),
        venueLat: nullableNumber(data, 'venue_lat'),
        venueLng: nullableNumber(data, 'venue_lng'),
        venueMapImage: nullableString(data, 'venue_map_image'),
        coverImageUrl: nullableString(data, 'cover_image_url'),
        thankYouText: nullableString(data, 'thank_you_text'),
      },
    });
    return weddingRecord(wedding);
  }

  async updateWedding(
    userId: string,
    id: string,
    data: Record<string, unknown>,
  ) {
    const existing = await this.prisma.wedding.findFirst({
      where: { id, userId },
      select: { id: true },
    });
    if (!existing) throw new ForbiddenException('Wedding not found');

    const wedding = await this.prisma.wedding.update({
      where: { id },
      data: {
        ...(data.groom_name !== undefined
          ? { groomName: requiredString(data, 'groom_name') }
          : {}),
        ...(data.bride_name !== undefined
          ? { brideName: requiredString(data, 'bride_name') }
          : {}),
        ...(data.wedding_name !== undefined
          ? { weddingName: requiredString(data, 'wedding_name') }
          : {}),
        ...(data.wedding_date !== undefined
          ? { weddingDate: dateValue(data.wedding_date, 'wedding_date') }
          : {}),
        ...(data.venue_name !== undefined
          ? { venueName: nullableString(data, 'venue_name') }
          : {}),
        ...(data.venue_lat !== undefined
          ? { venueLat: nullableNumber(data, 'venue_lat') }
          : {}),
        ...(data.venue_lng !== undefined
          ? { venueLng: nullableNumber(data, 'venue_lng') }
          : {}),
        ...(data.venue_map_image !== undefined
          ? { venueMapImage: nullableString(data, 'venue_map_image') }
          : {}),
        ...(data.cover_image_url !== undefined
          ? { coverImageUrl: nullableString(data, 'cover_image_url') }
          : {}),
        ...(data.thank_you_text !== undefined
          ? { thankYouText: nullableString(data, 'thank_you_text') }
          : {}),
        updatedAt: new Date(),
      },
    });
    return weddingRecord(wedding);
  }

  async guests(userId: string) {
    const rows = await this.prisma.guest.findMany({
      where: { userId },
      orderBy: { createdAt: 'desc' },
    });
    return rows.map(guestRecord);
  }

  async createGuest(userId: string, data: Record<string, unknown>) {
    return this.prisma.$transaction(async (tx) => {
      const guest = await tx.guest.create({
        data: {
          userId,
          guestName: requiredString(data, 'guest_name'),
          phoneNumber: nullableString(data, 'phone_number'),
          guestPhotoUrl: nullableString(data, 'guest_photo_url'),
          qrCodeData: nullableString(data, 'qr_code_data'),
          invitationToken: nullableString(data, 'invitation_token'),
          invitationSent:
            typeof data.invitation_sent === 'boolean'
              ? data.invitation_sent
              : undefined,
          invitationExpiry:
            data.invitation_expiry == null
              ? undefined
              : dateValue(data.invitation_expiry, 'invitation_expiry'),
          guestAccess:
            typeof data.guest_access === 'boolean'
              ? data.guest_access
              : undefined,
        },
      });
      return guestRecord(guest);
    });
  }

  async updateGuest(userId: string, id: string, data: Record<string, unknown>) {
    const existing = await this.prisma.guest.findFirst({
      where: { id, userId },
      select: { id: true },
    });
    if (!existing) throw new ForbiddenException('Guest not found');

    const guest = await this.prisma.guest.update({
      where: { id },
      data: {
        ...(data.guest_name !== undefined
          ? { guestName: requiredString(data, 'guest_name') }
          : {}),
        ...(data.phone_number !== undefined
          ? { phoneNumber: nullableString(data, 'phone_number') }
          : {}),
        ...(data.guest_photo_url !== undefined
          ? { guestPhotoUrl: nullableString(data, 'guest_photo_url') }
          : {}),
        ...(data.is_arrived !== undefined
          ? { isArrived: Boolean(data.is_arrived) }
          : {}),
        ...(typeof data.invitation_sent === 'boolean'
          ? { invitationSent: data.invitation_sent }
          : {}),
        ...(data.invitation_expiry !== undefined
          ? {
              invitationExpiry:
                data.invitation_expiry === null
                  ? null
                  : dateValue(data.invitation_expiry, 'invitation_expiry'),
            }
          : {}),
        ...(typeof data.guest_access === 'boolean'
          ? { guestAccess: data.guest_access }
          : {}),
        updatedAt: new Date(),
      },
    });
    return guestRecord(guest);
  }

  async deleteGuest(userId: string, id: string): Promise<void> {
    const guest = await this.prisma.guest.findFirst({
      where: { id, userId },
      select: { id: true },
    });
    if (!guest) throw new ForbiddenException('Guest not found');
    await this.prisma.guest.delete({ where: { id } });
  }

  async issueGuestInvitation(userId: string, guestId: string) {
    const guest = await this.prisma.guest.findFirst({
      where: { id: guestId, userId },
      select: { id: true, guestName: true },
    });
    if (!guest) throw new NotFoundException('Guest not found');

    const token = randomBytes(32).toString('base64url');
    const invitationExpiry = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000);
    await this.prisma.guest.update({
      where: { id: guest.id },
      data: {
        invitationToken: createHash('sha256').update(token).digest('hex'),
        invitationExpiry,
        invitationSent: false,
        guestAccess: true,
        updatedAt: new Date(),
      },
    });
    return { token, guestName: guest.guestName, expiresAt: invitationExpiry };
  }

  async memories(userId: string, guestId: string) {
    await this.assertGuestOwner(userId, guestId);
    const rows = await this.prisma.memory.findMany({
      where: { guestId },
      orderBy: { createdAt: 'desc' },
      include: {
        guest: {
          select: { guestName: true, guestPhotoUrl: true, userId: true },
        },
      },
    });
    return rows.map((m) => ({
      ...memoryRecord(m),
      guests: {
        guest_name: m.guest?.guestName ?? null,
        guest_photo_url: m.guest?.guestPhotoUrl ?? null,
        user_id: m.guest?.userId ?? null,
      },
    }));
  }

  /** Returns all memories for all guests belonging to this host, with guest info. */
  async memoriesForHost(userId: string) {
    const rows = await this.prisma.memory.findMany({
      where: { guest: { userId } },
      orderBy: { createdAt: 'desc' },
      include: {
        guest: {
          select: { guestName: true, guestPhotoUrl: true, userId: true },
        },
      },
    });
    return rows.map((m) => ({
      ...memoryRecord(m),
      guests: {
        guest_name: m.guest?.guestName ?? null,
        guest_photo_url: m.guest?.guestPhotoUrl ?? null,
        user_id: m.guest?.userId ?? null,
      },
    }));
  }

  async createMemory(
    userId: string,
    guestId: string,
    data: Record<string, unknown>,
  ) {
    await this.assertGuestOwner(userId, guestId);
    const memory = await this.prisma.memory.create({
      data: {
        guestId,
        imageUrl: requiredString(data, 'image_url'),
        caption: nullableString(data, 'caption'),
      },
    });
    return memoryRecord(memory);
  }

  async deleteMemory(userId: string, id: string): Promise<void> {
    const memory = await this.prisma.memory.findUnique({
      where: { id },
      include: { guest: { select: { userId: true } } },
    });
    if (!memory) throw new NotFoundException('Memory not found');
    if (memory.guest?.userId !== userId) {
      throw new ForbiddenException('Guest access denied');
    }
    await this.prisma.memory.delete({ where: { id } });
  }

  async wishes(userId: string, guestId: string) {
    await this.assertGuestOwner(userId, guestId);
    const rows = await this.prisma.signBoardWish.findMany({
      where: { guestId },
      orderBy: { createdAt: 'desc' },
      include: {
        guest: {
          select: { guestName: true, guestPhotoUrl: true, userId: true },
        },
      },
    });
    return rows.map((w) => ({
      ...wishRecord(w),
      guests: {
        guest_name: w.guest?.guestName ?? null,
        guest_photo_url: w.guest?.guestPhotoUrl ?? null,
        user_id: w.guest?.userId ?? null,
      },
    }));
  }

  /** Returns all wishes for all guests belonging to this host, with guest info. */
  async wishesForHost(userId: string) {
    const rows = await this.prisma.signBoardWish.findMany({
      where: { guest: { userId } },
      orderBy: { createdAt: 'desc' },
      include: {
        guest: {
          select: { guestName: true, guestPhotoUrl: true, userId: true },
        },
      },
    });
    return rows.map((w) => ({
      ...wishRecord(w),
      guests: {
        guest_name: w.guest?.guestName ?? null,
        guest_photo_url: w.guest?.guestPhotoUrl ?? null,
        user_id: w.guest?.userId ?? null,
      },
    }));
  }

  async createWish(
    userId: string,
    guestId: string,
    data: Record<string, unknown>,
  ) {
    await this.assertGuestOwner(userId, guestId);
    const wish = await this.prisma.signBoardWish.create({
      data: {
        guestId,
        message: requiredString(data, 'message'),
        imageUrl: nullableString(data, 'image_url'),
      },
    });
    return wishRecord(wish);
  }

  async updateWish(userId: string, id: string, data: Record<string, unknown>) {
    const wish = await this.prisma.signBoardWish.findUnique({
      where: { id },
      include: { guest: { select: { userId: true } } },
    });
    if (!wish) throw new NotFoundException('Wish not found');
    if (wish.guest.userId !== userId) {
      throw new ForbiddenException('Guest access denied');
    }
    const updated = await this.prisma.signBoardWish.update({
      where: { id },
      data: {
        ...(data.message !== undefined
          ? { message: requiredString(data, 'message') }
          : {}),
        ...(data.image_url !== undefined
          ? { imageUrl: nullableString(data, 'image_url') }
          : {}),
        updatedAt: new Date(),
      },
    });
    return wishRecord(updated);
  }

  async deleteWish(userId: string, id: string): Promise<void> {
    const wish = await this.prisma.signBoardWish.findUnique({
      where: { id },
      include: { guest: { select: { userId: true } } },
    });
    if (!wish) throw new NotFoundException('Wish not found');
    if (wish.guest.userId !== userId) {
      throw new ForbiddenException('Guest access denied');
    }
    await this.prisma.signBoardWish.delete({ where: { id } });
  }

  private async assertGuestOwner(
    userId: string,
    guestId: string,
  ): Promise<void> {
    const guest = await this.prisma.guest.findFirst({
      where: { id: guestId, userId },
      select: { id: true },
    });
    if (!guest) throw new ForbiddenException('Guest access denied');
  }
}
