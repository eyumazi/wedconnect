import { UnauthorizedException } from '@nestjs/common';
import { createHash } from 'node:crypto';
import { PrismaService } from '../prisma.service';
import { GuestInvitationService } from './guest-invitation.service';

describe('GuestInvitationService', () => {
  const rawToken = 'A'.repeat(43);
  const guest = {
    id: 'guest-1',
    userId: 'host-1',
    guestName: 'Guest One',
    guestPhotoUrl: null,
    invitationExpiry: new Date(Date.now() + 60_000),
    guestAccess: true,
  };
  const wedding = {
    id: 'wedding-1',
    userId: 'host-1',
    groomName: 'Groom',
    brideName: 'Bride',
    weddingName: 'Wedding',
    weddingDate: null,
    venueName: null,
    venuePlaceId: null,
    venueLat: null,
    venueLng: null,
    venueMapImage: null,
    createdAt: new Date(),
    coverImageUrl: null,
    thankYouText: 'Thank you',
    updatedAt: new Date(),
  };
  let findUnique: jest.Mock;
  let update: jest.Mock;
  let findFirst: jest.Mock;
  let service: GuestInvitationService;

  beforeEach(() => {
    findUnique = jest.fn().mockResolvedValue(guest);
    update = jest.fn().mockResolvedValue({});
    findFirst = jest.fn().mockResolvedValue(wedding);
    service = new GuestInvitationService({
      guest: { findUnique, update },
      wedding: { findFirst },
    } as unknown as PrismaService);
  });

  it('hashes the invitation, marks only that guest arrived, and returns wedding details', async () => {
    const result = await service.scan(rawToken);

    expect(findUnique).toHaveBeenCalledWith({
      where: {
        invitationToken: createHash('sha256').update(rawToken).digest('hex'),
      },
      select: expect.objectContaining({ id: true, userId: true }),
    });
    expect(update).toHaveBeenCalledWith({
      where: { id: 'guest-1' },
      data: expect.objectContaining({
        isArrived: true,
        arrivalTime: expect.any(Date),
      }),
    });
    expect(findFirst).toHaveBeenCalledWith(
      expect.objectContaining({ where: { userId: 'host-1' } }),
    );
    expect(result).toMatchObject({
      guestId: 'guest-1',
      guestName: 'Guest One',
      wedding: { id: 'wedding-1', wedding_name: 'Wedding' },
    });
  });

  it('rejects malformed and expired invitation tokens without marking arrival', async () => {
    await expect(service.scan('guest-1')).rejects.toBeInstanceOf(
      UnauthorizedException,
    );
    expect(findUnique).not.toHaveBeenCalled();

    findUnique.mockResolvedValue({
      ...guest,
      invitationExpiry: new Date(Date.now() - 1),
    });
    await expect(service.scan(rawToken)).rejects.toBeInstanceOf(
      UnauthorizedException,
    );
    expect(update).not.toHaveBeenCalled();
  });
});
