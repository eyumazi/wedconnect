import { HttpException, UnauthorizedException } from '@nestjs/common';
import { PrismaService } from '../prisma.service';
import { FirebaseAuthService } from './firebase-auth.service';
import { LoginService } from './login.service';

jest.mock('./firebase-auth.service', () => ({
  FirebaseAuthService: class FirebaseAuthService {},
}));

describe('LoginService', () => {
  const registeredUser = {
    id: 'user-1',
    email: 'person@example.com',
    status: 'ACTIVE',
    lockedUntil: null,
  };
  let service: LoginService;
  let user: {
    findUnique: jest.Mock;
    upsert: jest.Mock;
    update: jest.Mock;
  };
  let firebaseAuth: {
    findUserByEmail: jest.Mock;
    createCustomToken: jest.Mock;
  };
  let fetchSpy: jest.SpyInstance;

  beforeEach(() => {
    user = {
      findUnique: jest.fn().mockResolvedValue(registeredUser),
      upsert: jest.fn(),
      update: jest.fn(),
    };
    firebaseAuth = {
      findUserByEmail: jest.fn(),
      createCustomToken: jest.fn().mockResolvedValue('custom-token'),
    };
    const prisma = { user } as unknown as PrismaService;
    process.env.FIREBASE_WEB_API_KEY = 'firebase-web-api-key';
    service = new LoginService(
      prisma,
      firebaseAuth as unknown as FirebaseAuthService,
    );
    fetchSpy = jest.spyOn(global, 'fetch');
  });

  afterEach(() => {
    fetchSpy.mockRestore();
    delete process.env.FIREBASE_WEB_API_KEY;
  });

  it('returns a Firebase custom token and resets failures on valid credentials', async () => {
    fetchSpy.mockResolvedValue(
      new Response(JSON.stringify({ localId: 'firebase-uid' }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      }),
    );

    await expect(
      service.login(' Person@Example.com ', 'correct-password'),
    ).resolves.toEqual({ customToken: 'custom-token' });
    expect(firebaseAuth.createCustomToken).toHaveBeenCalledWith('firebase-uid');
    expect(user.update).toHaveBeenCalledWith({
      where: { id: 'user-1' },
      data: { failedAttempts: 0, lockedUntil: null },
    });
  });

  it('counts an invalid password and returns 401 before the fifth attempt', async () => {
    fetchSpy.mockResolvedValue(
      new Response(
        JSON.stringify({ error: { message: 'INVALID_LOGIN_CREDENTIALS' } }),
        { status: 400, headers: { 'content-type': 'application/json' } },
      ),
    );
    user.update.mockResolvedValue({ failedAttempts: 4 });

    await expect(
      service.login('person@example.com', 'wrong-password'),
    ).rejects.toBeInstanceOf(UnauthorizedException);
    expect(user.update).toHaveBeenCalledTimes(1);
    expect(user.update).toHaveBeenCalledWith({
      where: { id: 'user-1' },
      data: { failedAttempts: { increment: 1 } },
      select: { failedAttempts: true },
    });
  });

  it('locks for five minutes on the fifth consecutive failure', async () => {
    fetchSpy.mockResolvedValue(
      new Response(
        JSON.stringify({ error: { message: 'INVALID_LOGIN_CREDENTIALS' } }),
        { status: 400, headers: { 'content-type': 'application/json' } },
      ),
    );
    user.update
      .mockResolvedValueOnce({ failedAttempts: 5 })
      .mockResolvedValueOnce({});

    const error = await service
      .login('person@example.com', 'wrong-password')
      .then(
        () => {
          throw new Error(
            'Expected the fifth failed attempt to lock the account',
          );
        },
        (caught: unknown) => caught as HttpException,
      );

    expect(error).toBeInstanceOf(HttpException);
    expect(error.getStatus()).toBe(423);
    const response = error.getResponse() as { retryAfterSeconds: number };
    expect(response.retryAfterSeconds).toBeGreaterThanOrEqual(299);
    expect(response.retryAfterSeconds).toBeLessThanOrEqual(300);
    expect(user.update).toHaveBeenCalledTimes(2);
  });

  it('rejects attempts during an active lock without contacting Firebase', async () => {
    user.findUnique.mockResolvedValue({
      ...registeredUser,
      lockedUntil: new Date(Date.now() + 5 * 60 * 1000),
    });

    const error = await service
      .login('person@example.com', 'any-password')
      .then(
        () => {
          throw new Error('Expected the active lockout to reject login');
        },
        (caught: unknown) => caught as HttpException,
      );

    expect(error.getStatus()).toBe(423);
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('returns a distinct safe code when the Firebase web API key is missing', async () => {
    delete process.env.FIREBASE_WEB_API_KEY;

    const error = await service.login('person@example.com', 'password').then(
      () => {
        throw new Error('Expected missing Firebase configuration to fail');
      },
      (caught: unknown) => caught as HttpException,
    );

    expect(error.getStatus()).toBe(503);
    expect(error.getResponse()).toMatchObject({
      code: 'FIREBASE_WEB_API_KEY_MISSING',
    });
    expect(fetchSpy).not.toHaveBeenCalled();
  });
});
