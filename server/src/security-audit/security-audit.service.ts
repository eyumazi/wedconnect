import {
  createCipheriv,
  createDecipheriv,
  createHmac,
  hkdfSync,
  randomBytes,
} from 'node:crypto';
import {
  Injectable,
  Logger,
  ServiceUnavailableException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { PrismaService } from '../prisma.service';

const GENESIS_HASH = '0'.repeat(64);
const ADVISORY_LOCK_NAMESPACE = 728341;
const ADVISORY_LOCK_ID = 15027;
const CONFIG_KEYS = [
  'NODE_ENV',
  'FIREBASE_PROJECT_ID',
  'FIREBASE_WEB_API_KEY',
  'DATABASE_URL',
  'DIRECT_URL',
  'FIREBASE_CLIENT_EMAIL',
  'FIREBASE_PRIVATE_KEY',
  'JWT_ACCESS_SECRET',
  'JWT_REFRESH_SECRET',
  'ACCESS_TOKEN_TTL',
  'REFRESH_TOKEN_TTL_DAYS',
  'MFA_ENCRYPTION_KEY',
  'AUDIT_LOG_MASTER_KEY',
  'AUDIT_RETENTION_DAYS',
  'SECURITY_ALERT_WEBHOOK_URL',
  'CORS_ORIGINS',
  'PORT',
  'B2_ENDPOINT',
  'B2_REGION',
  'B2_ACCESS_KEY_ID',
  'B2_SECRET_ACCESS_KEY',
  'B2_BUCKET_NAME',
  'B2_PUBLIC_URL',
];

export type SecurityAuditInput = {
  eventType: string;
  action: string;
  resource: string;
  outcome: 'success' | 'failure' | 'denied' | 'observed';
  severity?: 'info' | 'warning' | 'error' | 'critical';
  actorUserId?: string;
  username?: string;
  ipAddress?: string;
  userAgent?: string;
  requestId?: string;
  details?: Record<string, unknown>;
  configurationFingerprint?: string;
};

type EncryptedPayload = {
  version: 1;
  occurredAt: string;
  eventType: string;
  action: string;
  resource: string;
  outcome: SecurityAuditInput['outcome'];
  actorUserId: string | null;
  username: string | null;
  ipAddress: string | null;
  userAgent: string | null;
  requestId: string | null;
  details: Record<string, unknown>;
};

@Injectable()
export class SecurityAuditService {
  private readonly logger = new Logger(SecurityAuditService.name);
  private readonly masterKey: Buffer;
  private readonly encryptionKey: Buffer;
  private readonly integrityKey: Buffer;

  constructor(
    private readonly prisma: PrismaService,
    private readonly config: ConfigService,
  ) {
    const key = this.config.get<string>('AUDIT_LOG_MASTER_KEY');
    if (!key) {
      throw new Error('AUDIT_LOG_MASTER_KEY is required');
    }
    try {
      this.masterKey = Buffer.from(key, 'base64');
    } catch {
      throw new Error('AUDIT_LOG_MASTER_KEY must be base64 encoded');
    }
    if (this.masterKey.length !== 32) {
      throw new Error('AUDIT_LOG_MASTER_KEY must decode to 32 bytes');
    }
    const salt = Buffer.from('wedconnect-security-audit-v1', 'utf8');
    this.encryptionKey = Buffer.from(
      hkdfSync('sha256', this.masterKey, salt, Buffer.from('aes-256-gcm'), 32),
    );
    this.integrityKey = Buffer.from(
      hkdfSync('sha256', this.masterKey, salt, Buffer.from('hmac-sha256'), 32),
    );
  }

  async record(input: SecurityAuditInput): Promise<void> {
    const occurredAt = new Date();
    const severity = input.severity ?? 'info';
    try {
      const result = await this.prisma.$transaction(async (tx) => {
        await tx.$queryRaw`SELECT pg_advisory_xact_lock(${ADVISORY_LOCK_NAMESPACE}::integer, ${ADVISORY_LOCK_ID}::integer)::text`;
        const lastEvent = await tx.securityAuditEvent.findFirst({
          orderBy: { sequence: 'desc' },
          select: { integrityHash: true },
        });
        const checkpoint = lastEvent
          ? null
          : await tx.securityAuditCheckpoint.findFirst({
              orderBy: { throughSequence: 'desc' },
              select: { throughHash: true },
            });
        const previousHash =
          lastEvent?.integrityHash ?? checkpoint?.throughHash ?? GENESIS_HASH;
        const payload: EncryptedPayload = {
          version: 1,
          occurredAt: occurredAt.toISOString(),
          eventType: input.eventType,
          action: input.action,
          resource: input.resource,
          outcome: input.outcome,
          actorUserId: input.actorUserId ?? null,
          username: input.username ?? null,
          ipAddress: input.ipAddress ?? null,
          userAgent: input.userAgent ?? null,
          requestId: input.requestId ?? null,
          details: input.details ?? {},
        };
        const nonce = randomBytes(12);
        const cipher = createCipheriv('aes-256-gcm', this.encryptionKey, nonce);
        cipher.setAAD(Buffer.from(`${input.eventType}:v1`, 'utf8'));
        const ciphertext = Buffer.concat([
          cipher.update(JSON.stringify(payload), 'utf8'),
          cipher.final(),
        ]);
        const authTag = cipher.getAuthTag();
        const nonceText = nonce.toString('base64');
        const authTagText = authTag.toString('base64');
        const ciphertextText = ciphertext.toString('base64');
        const integrityHash = this.eventHash({
          eventType: input.eventType,
          severity,
          outcome: input.outcome,
          configurationFingerprint: input.configurationFingerprint ?? null,
          actorFingerprint: this.identityFingerprint(
            'actor',
            input.actorUserId ?? input.username,
          ),
          ipFingerprint: this.identityFingerprint('ip', input.ipAddress),
          occurredAt: occurredAt.toISOString(),
          nonce: nonceText,
          authTag: authTagText,
          ciphertext: ciphertextText,
          previousHash,
        });
        await tx.securityAuditEvent.create({
          data: {
            occurredAt,
            eventType: input.eventType,
            severity,
            outcome: input.outcome,
            configurationFingerprint: input.configurationFingerprint,
            actorFingerprint: this.identityFingerprint(
              'actor',
              input.actorUserId ?? input.username,
            ),
            ipFingerprint: this.identityFingerprint('ip', input.ipAddress),
            nonce: nonceText,
            authTag: authTagText,
            ciphertext: ciphertextText,
            previousHash,
            integrityHash,
          },
        });
        return { integrityHash };
      });

      const line = {
        source: 'wedconnect-api',
        category: 'security_event',
        eventType: input.eventType,
        severity,
        outcome: input.outcome,
        at: occurredAt.toISOString(),
        requestId: input.requestId,
        ...(typeof input.details?.statusCode === 'number'
          ? { statusCode: input.details.statusCode }
          : {}),
        ...(typeof input.details?.exceptionType === 'string'
          ? { exceptionType: input.details.exceptionType }
          : {}),
        ...(typeof input.details?.failureCode === 'string'
          ? { failureCode: input.details.failureCode }
          : {}),
        integrityHash: result.integrityHash,
      };
      if (severity === 'error' || severity === 'critical') {
        this.logger.error(JSON.stringify(line));
      } else if (severity === 'warning') {
        this.logger.warn(JSON.stringify(line));
      } else {
        this.logger.log(JSON.stringify(line));
      }
      await this.maybeAlert(input, occurredAt);
    } catch (error) {
      this.logger.error(
        JSON.stringify({
          source: 'wedconnect-api',
          category: 'audit_write_failure',
          at: occurredAt.toISOString(),
          eventType: input.eventType,
          errorType: error instanceof Error ? error.name : 'unknown',
          errorCode:
            error instanceof Error && 'code' in error
              ? String(error.code)
              : undefined,
          databaseCode:
            error instanceof Error &&
            'meta' in error &&
            typeof error.meta === 'object' &&
            error.meta &&
            'code' in error.meta
              ? String(error.meta.code)
              : undefined,
          databaseMessage:
            error instanceof Error &&
            'meta' in error &&
            typeof error.meta === 'object' &&
            error.meta &&
            'message' in error.meta
              ? String(error.meta.message).slice(0, 180)
              : undefined,
        }),
      );
    }
  }

  async verifyIntegrity(): Promise<{
    valid: boolean;
    checkedEvents: number;
    lastSequence: string | null;
    error?: string;
  }> {
    const checkpoint = await this.prisma.securityAuditCheckpoint.findFirst({
      orderBy: { throughSequence: 'desc' },
    });
    let previousHash = GENESIS_HASH;
    let afterSequence = 0n;
    if (checkpoint) {
      const expected = this.checkpointSignature(
        checkpoint.throughSequence,
        checkpoint.throughHash,
        checkpoint.createdAt,
      );
      if (expected !== checkpoint.signature) {
        return {
          valid: false,
          checkedEvents: 0,
          lastSequence: checkpoint.throughSequence.toString(),
          error: 'checkpoint_signature_mismatch',
        };
      }
      previousHash = checkpoint.throughHash;
      afterSequence = checkpoint.throughSequence;
    }

    const events = await this.prisma.securityAuditEvent.findMany({
      where: { sequence: { gt: afterSequence } },
      orderBy: { sequence: 'asc' },
    });
    let lastSequence = checkpoint?.throughSequence ?? null;
    for (const event of events) {
      if (event.previousHash !== previousHash) {
        return {
          valid: false,
          checkedEvents: events.length,
          lastSequence: event.sequence.toString(),
          error: 'chain_link_mismatch',
        };
      }
      const expected = this.eventHash({
        eventType: event.eventType,
        severity: event.severity,
        outcome: event.outcome as SecurityAuditInput['outcome'],
        configurationFingerprint: event.configurationFingerprint,
        actorFingerprint: event.actorFingerprint,
        ipFingerprint: event.ipFingerprint,
        occurredAt: event.occurredAt.toISOString(),
        nonce: event.nonce,
        authTag: event.authTag,
        ciphertext: event.ciphertext,
        previousHash: event.previousHash,
      });
      if (expected !== event.integrityHash) {
        return {
          valid: false,
          checkedEvents: events.length,
          lastSequence: event.sequence.toString(),
          error: 'event_integrity_mismatch',
        };
      }
      try {
        this.decrypt(event);
      } catch {
        return {
          valid: false,
          checkedEvents: events.length,
          lastSequence: event.sequence.toString(),
          error: 'event_decryption_failed',
        };
      }
      previousHash = event.integrityHash;
      lastSequence = event.sequence;
    }
    return {
      valid: true,
      checkedEvents: events.length,
      lastSequence: lastSequence?.toString() ?? null,
    };
  }

  async pruneExpired(): Promise<number> {
    const rawDays = this.config.get<string>('AUDIT_RETENTION_DAYS') ?? '365';
    const retentionDays = Number(rawDays);
    if (!Number.isInteger(retentionDays) || retentionDays < 30) {
      throw new ServiceUnavailableException(
        'AUDIT_RETENTION_DAYS must be an integer of at least 30',
      );
    }
    const cutoff = new Date(Date.now() - retentionDays * 24 * 60 * 60 * 1000);
    return this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT pg_advisory_xact_lock(${ADVISORY_LOCK_NAMESPACE}::integer, ${ADVISORY_LOCK_ID}::integer)::text`;
      const boundary = await tx.securityAuditEvent.findFirst({
        where: { occurredAt: { lt: cutoff } },
        orderBy: { sequence: 'desc' },
        select: { sequence: true, integrityHash: true },
      });
      if (!boundary) return 0;
      const createdAt = new Date();
      await tx.securityAuditCheckpoint.create({
        data: {
          throughSequence: boundary.sequence,
          throughHash: boundary.integrityHash,
          createdAt,
          signature: this.checkpointSignature(
            boundary.sequence,
            boundary.integrityHash,
            createdAt,
          ),
        },
      });
      const result = await tx.securityAuditEvent.deleteMany({
        where: { sequence: { lte: boundary.sequence } },
      });
      return result.count;
    });
  }

  configurationFingerprint(): string {
    const values = CONFIG_KEYS.map(
      (name) => `${name}=${process.env[name] ?? ''}`,
    )
      .sort()
      .join('\n');
    return createHmac('sha256', this.integrityKey).update(values).digest('hex');
  }

  private eventHash(value: {
    eventType: string;
    severity: string;
    outcome: string;
    configurationFingerprint: string | null;
    actorFingerprint: string | null;
    ipFingerprint: string | null;
    occurredAt: string;
    nonce: string;
    authTag: string;
    ciphertext: string;
    previousHash: string;
  }): string {
    return createHmac('sha256', this.integrityKey)
      .update(JSON.stringify(['v1', value]))
      .digest('hex');
  }

  private checkpointSignature(
    sequence: bigint,
    hash: string,
    createdAt: Date,
  ): string {
    return createHmac('sha256', this.integrityKey)
      .update(`checkpoint:v1:${sequence}:${hash}:${createdAt.toISOString()}`)
      .digest('hex');
  }

  private decrypt(event: {
    eventType: string;
    nonce: string;
    authTag: string;
    ciphertext: string;
  }): EncryptedPayload {
    const decipher = createDecipheriv(
      'aes-256-gcm',
      this.encryptionKey,
      Buffer.from(event.nonce, 'base64'),
    );
    decipher.setAAD(Buffer.from(`${event.eventType}:v1`, 'utf8'));
    decipher.setAuthTag(Buffer.from(event.authTag, 'base64'));
    return JSON.parse(
      Buffer.concat([
        decipher.update(Buffer.from(event.ciphertext, 'base64')),
        decipher.final(),
      ]).toString('utf8'),
    ) as EncryptedPayload;
  }

  private async maybeAlert(
    input: SecurityAuditInput,
    occurredAt: Date,
  ): Promise<void> {
    let alert =
      input.severity === 'critical' ||
      input.eventType === 'security.account_lockout' ||
      input.eventType === 'system.failure' ||
      input.eventType === 'security.configuration_changed' ||
      input.eventType === 'administrative.action';
    let count: number | undefined;
    if (
      input.eventType === 'authentication.failure' ||
      input.eventType === 'authorization.denied' ||
      input.eventType === 'security.rate_limit'
    ) {
      const ipFingerprint = this.identityFingerprint('ip', input.ipAddress);
      const actorFingerprint = this.identityFingerprint(
        'actor',
        input.actorUserId ?? input.username,
      );
      count = await this.prisma.securityAuditEvent.count({
        where: {
          eventType: input.eventType,
          occurredAt: { gte: new Date(occurredAt.getTime() - 5 * 60_000) },
          ...(ipFingerprint
            ? { ipFingerprint }
            : actorFingerprint
              ? { actorFingerprint }
              : {}),
        },
      });
      alert = count >= 10 && count % 10 === 0;
    } else if (input.eventType === 'sensitive.access') {
      const actorFingerprint = this.identityFingerprint(
        'actor',
        input.actorUserId ?? input.username,
      );
      const ipFingerprint = this.identityFingerprint('ip', input.ipAddress);
      count = await this.prisma.securityAuditEvent.count({
        where: {
          eventType: 'sensitive.access',
          occurredAt: { gte: new Date(occurredAt.getTime() - 5 * 60_000) },
          ...(actorFingerprint ? { actorFingerprint } : {}),
          ...(ipFingerprint ? { ipFingerprint } : {}),
        },
      });
      alert =
        Boolean(actorFingerprint || ipFingerprint) &&
        count >= 20 &&
        count % 20 === 0;
    }
    if (!alert) return;

    const message = {
      source: 'wedconnect-api',
      category: 'security_alert',
      eventType: input.eventType,
      severity: input.severity ?? 'warning',
      at: occurredAt.toISOString(),
      count,
      windowMinutes: count === undefined ? undefined : 5,
    };
    const url = this.config.get<string>('SECURITY_ALERT_WEBHOOK_URL')?.trim();
    if (!url) {
      this.logger.warn(JSON.stringify(message));
      return;
    }
    const destination = new URL(url);
    if (destination.protocol !== 'https:') {
      this.logger.error(
        JSON.stringify({ ...message, error: 'alert_webhook_must_use_https' }),
      );
      return;
    }
    const signature = createHmac('sha256', this.integrityKey)
      .update(JSON.stringify(message))
      .digest('hex');
    try {
      const response = await fetch(destination, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          'x-wedconnect-signature': `sha256=${signature}`,
        },
        body: JSON.stringify(message),
        signal: AbortSignal.timeout(3000),
      });
      if (!response.ok) {
        this.logger.error(
          JSON.stringify({
            ...message,
            error: 'alert_webhook_rejected',
            status: response.status,
          }),
        );
      }
    } catch (error) {
      this.logger.error(
        JSON.stringify({
          ...message,
          error: 'alert_webhook_delivery_failed',
          errorType: error instanceof Error ? error.name : 'unknown',
        }),
      );
    }
  }

  private identityFingerprint(
    kind: 'actor' | 'ip',
    value: string | undefined | null,
  ): string | null {
    const normalized = value?.trim().toLowerCase();
    if (!normalized) return null;
    return createHmac('sha256', this.integrityKey)
      .update(`${kind}:v1:${normalized}`)
      .digest('hex');
  }
}
