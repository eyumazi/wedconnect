import {
  HttpException,
  INestApplication,
  ValidationPipe,
} from '@nestjs/common';
import { Test } from '@nestjs/testing';
import * as request from 'supertest';
import { AuthController } from './auth.controller';
import { AuthService } from './auth.service';
import { FirebaseAuthService } from './firebase-auth.service';
import { LoginService } from './login.service';
import { MfaService } from './mfa.service';
import { AppCheckGuard } from './guards/app-check.guard';
import { PublicRateLimitGuard } from './guards/public-rate-limit.guard';

jest.mock('./firebase-auth.service', () => ({
  FirebaseAuthService: class FirebaseAuthService {},
}));
jest.mock('./mfa.service', () => ({ MfaService: class MfaService {} }));
jest.mock('./guards/app-check.guard', () => ({
  AppCheckGuard: class AppCheckGuard {
    canActivate() {
      return true;
    }
  },
}));
jest.mock('./guards/public-rate-limit.guard', () => ({
  PublicRateLimitGuard: class PublicRateLimitGuard {
    canActivate() {
      return true;
    }
  },
}));
jest.mock('./guards/firebase-auth.guard', () => ({
  FirebaseAuthGuard: class FirebaseAuthGuard {
    canActivate() {
      return true;
    }
  },
}));
jest.mock('./guards/jwt-auth.guard', () => ({
  JwtAuthGuard: class JwtAuthGuard {
    canActivate() {
      return true;
    }
  },
}));

describe('AuthController password login endpoint', () => {
  let app: INestApplication;
  const login = { login: jest.fn() };

  beforeEach(async () => {
    login.login.mockReset();
    const module = await Test.createTestingModule({
      controllers: [AuthController],
      providers: [
        { provide: AuthService, useValue: {} },
        { provide: FirebaseAuthService, useValue: {} },
        { provide: MfaService, useValue: {} },
        { provide: LoginService, useValue: login },
        { provide: AppCheckGuard, useValue: { canActivate: () => true } },
        {
          provide: PublicRateLimitGuard,
          useValue: { canActivate: () => true },
        },
      ],
    }).compile();
    app = module.createNestApplication();
    app.setGlobalPrefix('api');
    app.useGlobalPipes(
      new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true }),
    );
    await app.init();
  });

  afterEach(async () => app.close());

  it('serves POST /api/auth/login and returns the Firebase custom token', async () => {
    login.login.mockResolvedValue({ customToken: 'custom-token' });

    await request(app.getHttpServer())
      .post('/api/auth/login')
      .send({ email: 'person@example.com', password: 'correct-password' })
      .expect(200)
      .expect({ customToken: 'custom-token' });

    expect(login.login).toHaveBeenCalledWith(
      'person@example.com',
      'correct-password',
    );
  });

  it('rejects malformed login input before calling Firebase', async () => {
    await request(app.getHttpServer())
      .post('/api/auth/login')
      .send({ email: 'not-an-email', password: '' })
      .expect(400);

    expect(login.login).not.toHaveBeenCalled();
  });

  it('returns 423 and retryAfterSeconds for a locked account', async () => {
    login.login.mockRejectedValue(
      new HttpException(
        { message: 'Account temporarily locked', retryAfterSeconds: 300 },
        423,
      ),
    );

    await request(app.getHttpServer())
      .post('/api/auth/login')
      .send({ email: 'person@example.com', password: 'correct-password' })
      .expect(423)
      .expect((response) => {
        expect(response.body.retryAfterSeconds).toBe(300);
      });
  });
});
