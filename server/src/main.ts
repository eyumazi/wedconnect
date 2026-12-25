import { NestFactory } from '@nestjs/core';
import { ValidationPipe } from '@nestjs/common';
import helmet from 'helmet';
import rateLimit from 'express-rate-limit';
import * as bodyParser from 'body-parser';
import { randomUUID } from 'node:crypto';
import { AppModule } from './app.module';
import { SecurityAuditService } from './security-audit/security-audit.service';

async function bootstrap() {
  const app = await NestFactory.create(AppModule);
  const audit = app.get(SecurityAuditService);
  app.use(helmet());
  app.getHttpAdapter().getInstance().set('trust proxy', 1);

  // Increase JSON body limit to 10 MB to accommodate base64 venue map images
  // and other large payloads sent from Flutter.
  app.use(bodyParser.json({ limit: '10mb' }));
  app.use(bodyParser.urlencoded({ limit: '10mb', extended: true }));

  app.use(
    rateLimit({
      windowMs: 60_000,
      limit: 300, // 300 requests per minute per IP — enough for normal app use
      standardHeaders: 'draft-7',
      legacyHeaders: false,
      message: { error: 'rate-limit-exceeded' },
      handler: async (request, response, _next, options) => {
        const supplied = request.get('x-request-id')?.trim();
        await audit.record({
          eventType: 'security.rate_limit',
          action: `rate limit ${request.method.toUpperCase()} ${request.path}`,
          resource: request.path.slice(0, 240),
          outcome: 'denied',
          severity: 'warning',
          ipAddress: request.ip ?? request.socket.remoteAddress,
          userAgent: request.get('user-agent'),
          requestId:
            supplied && /^[a-zA-Z0-9._:-]{1,100}$/.test(supplied)
              ? supplied
              : randomUUID(),
          details: { statusCode: options.statusCode },
        });
        response.status(options.statusCode).json(options.message);
      },
    }),
  );
  const allowedOrigins = (process.env.CORS_ORIGINS ?? '')
    .split(',')
    .map((origin) => origin.trim())
    .filter(Boolean);
  app.enableCors({ origin: allowedOrigins.length ? allowedOrigins : false });
  app.useGlobalPipes(
    new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true }),
  );
  app.setGlobalPrefix('api');
  app.enableShutdownHooks();
  await app.listen(process.env.PORT ?? 3000);
}
bootstrap();
