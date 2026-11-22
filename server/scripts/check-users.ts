import 'dotenv/config';
import { PrismaClient } from '@prisma/client';

const prisma = new PrismaClient({
  datasources: { db: { url: process.env.DIRECT_URL } },
});

async function main() {
  const uid = '7n8FrCOK5YPXAsHmFgwp9A7JnRX2';
  console.log('=== DATA FOR USER:', uid, '===');

  const profile = await prisma.$queryRawUnsafe<any[]>(
    'SELECT * FROM public.profiles WHERE id = $1',
    uid
  );
  console.log('PROFILE:', JSON.stringify(profile, null, 2));

  const wedding = await prisma.$queryRawUnsafe<any[]>(
    'SELECT * FROM public.weddings WHERE user_id = $1',
    uid
  );
  console.log('WEDDING:', JSON.stringify(wedding, null, 2));

  const guests = await prisma.$queryRawUnsafe<any[]>(
    'SELECT * FROM public.guests WHERE user_id = $1',
    uid
  );
  console.log('GUESTS count:', guests.length);
  console.log('GUESTS:', JSON.stringify(guests, null, 2));

  const guestIds = guests.map(g => g.id);
  console.log('Guest IDs:', guestIds);

  if (guestIds.length > 0) {
    const memories = await prisma.$queryRawUnsafe<any[]>(
      `SELECT * FROM public.memories WHERE guest_id::text = ANY($1)`,
      guestIds
    );
    console.log('MEMORIES count:', memories.length);
    console.log('MEMORIES:', JSON.stringify(memories, null, 2));

    const wishes = await prisma.$queryRawUnsafe<any[]>(
      `SELECT * FROM public.sign_board_wishes WHERE guest_id::text = ANY($1)`,
      guestIds
    );
    console.log('WISHES count:', wishes.length);
    console.log('WISHES:', JSON.stringify(wishes, null, 2));
  }
}

main()
  .catch(console.error)
  .finally(() => prisma.$disconnect());
