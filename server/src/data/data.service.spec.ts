import { BadRequestException } from '@nestjs/common';
import { PrismaService } from '../prisma.service';
import { DataService } from './data.service';

describe('DataService', () => {
  it('stores the host role when creating a profile', async () => {
    const profile = {
      id: 'firebase-host-id',
      role: 'bride',
      profileImage: null,
      createdAt: new Date(),
      updatedAt: new Date(),
    };
    let profileCreate: { id: string; role: string | null } | undefined;
    const tx = {
      profile: {
        findUnique: jest.fn().mockResolvedValue(null),
        upsert: jest.fn(
          (args: { create: { id: string; role: string | null } }) => {
            profileCreate = {
              id: args.create.id,
              role: args.create.role,
            };
            return Promise.resolve(profile);
          },
        ),
      },
    };
    const prisma = {
      $transaction: jest.fn(
        (callback: (client: typeof tx) => Promise<unknown>) => callback(tx),
      ),
    } as unknown as PrismaService;
    const service = new DataService(prisma);

    await service.upsertProfile('firebase-host-id', { role: 'bride' });

    expect(profileCreate).toEqual({ id: 'firebase-host-id', role: 'bride' });
  });

  it('rejects profile roles outside groom and bride', async () => {
    const service = new DataService({} as PrismaService);

    await expect(
      service.upsertProfile('firebase-host-id', {
        role: 'guest',
      }),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it('creates a guest for its authenticated host', async () => {
    const guest = {
      id: 'guest-uuid',
      userId: 'firebase-host-id',
      guestName: 'Guest',
      phoneNumber: null,
      guestPhotoUrl: null,
      createdAt: new Date(),
      isArrived: false,
      arrivalTime: null,
      qrCodeData: null,
      invitationToken: null,
      invitationSent: false,
      invitationExpiry: null,
      guestAccess: false,
      updatedAt: new Date(),
    };
    let guestData: { userId: string; guestName: string } | undefined;
    const tx = {
      guest: {
        create: jest.fn(
          (args: { data: { userId: string; guestName: string } }) => {
            guestData = {
              userId: args.data.userId,
              guestName: args.data.guestName,
            };
            return Promise.resolve(guest);
          },
        ),
      },
    };
    const prisma = {
      $transaction: jest.fn(
        (callback: (client: typeof tx) => Promise<unknown>) => callback(tx),
      ),
    } as unknown as PrismaService;
    const service = new DataService(prisma);

    await service.createGuest('firebase-host-id', { guest_name: 'Guest' });

    expect(guestData).toEqual({
      userId: 'firebase-host-id',
      guestName: 'Guest',
    });
  });
});
