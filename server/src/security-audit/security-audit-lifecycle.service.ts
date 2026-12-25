import {
  Injectable,
  Logger,
  OnApplicationBootstrap,
  OnApplicationShutdown,
} from '@nestjs/common';
import { PrismaService } from '../prisma.service';
import { SecurityAuditService } from './security-audit.service';

@Injectable()
export class SecurityAuditLifecycleService
  implements OnApplicationBootstrap, OnApplicationShutdown
{
  private readonly logger = new Logger(SecurityAuditLifecycleService.name);
  private cleanupTimer?: NodeJS.Timeout;
  private fingerprint = '';

  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: SecurityAuditService,
  ) {}

  async onApplicationBootstrap(): Promise<void> {
    this.fingerprint = this.audit.configurationFingerprint();
    const previous = await this.prisma.securityAuditEvent.findFirst({
      where: { eventType: 'system.startup' },
      orderBy: { sequence: 'desc' },
      select: { configurationFingerprint: true },
    });
    if (
      previous?.configurationFingerprint &&
      previous.configurationFingerprint !== this.fingerprint
    ) {
      await this.audit.record({
        eventType: 'security.configuration_changed',
        action: 'service configuration changed',
        resource: 'system.configuration',
        outcome: 'observed',
        severity: 'critical',
        configurationFingerprint: this.fingerprint,
      });
    }
    await this.audit.record({
      eventType: 'system.startup',
      action: 'service started',
      resource: 'system',
      outcome: 'success',
      configurationFingerprint: this.fingerprint,
      details: { version: process.env.RENDER_GIT_COMMIT ?? 'local' },
    });

    void this.prune();
    this.cleanupTimer = setInterval(() => void this.prune(), 24 * 60 * 60 * 1000);
    this.cleanupTimer.unref?.();
  }

  async onApplicationShutdown(signal?: string): Promise<void> {
    if (this.cleanupTimer) clearInterval(this.cleanupTimer);
    await this.audit.record({
      eventType: 'system.shutdown',
      action: 'service stopped',
      resource: 'system',
      outcome: 'observed',
      details: { signal: signal ?? 'application_shutdown' },
    });
  }

  private async prune(): Promise<void> {
    try {
      const deleted = await this.audit.pruneExpired();
      if (deleted > 0) {
        this.logger.log(
          JSON.stringify({
            source: 'wedconnect-api',
            category: 'audit_retention',
            deletedEvents: deleted,
          }),
        );
      }
    } catch (error) {
      this.logger.error(
        JSON.stringify({
          source: 'wedconnect-api',
          category: 'audit_retention_failure',
          errorType: error instanceof Error ? error.name : 'unknown',
        }),
      );
    }
  }
}
