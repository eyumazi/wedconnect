import 'dotenv/config';
import { ConfigService } from '@nestjs/config';
import { PrismaService } from '../src/prisma.service';
import { SecurityAuditService } from '../src/security-audit/security-audit.service';

async function main(): Promise<void> {
  const prisma = new PrismaService();
  try {
    await prisma.$connect();
    const audit = new SecurityAuditService(
      prisma,
      new ConfigService(process.env),
    );
    const before = await prisma.securityAuditEvent.count();
    await audit.record({
      eventType: 'audit.verification',
      action: 'verify encrypted audit database write',
      resource: 'security-audit:self-test',
      outcome: 'success',
      details: { synthetic: true },
    });
    const selfTestCount = await prisma.securityAuditEvent.count({
      where: { eventType: 'audit.verification' },
    });
    const after = await prisma.securityAuditEvent.count();
    const integrity = await audit.verifyIntegrity();
    console.log(
      JSON.stringify({
        eventCountBefore: before,
        eventCountAfter: after,
        selfTestEventCount: selfTestCount,
        writeStored: after === before + 1 && selfTestCount > 0,
        integrity,
      }),
    );
    if (!integrity.valid || after !== before + 1 || selfTestCount === 0) {
      process.exitCode = 1;
    }
  } finally {
    await prisma.$disconnect();
  }
}

void main().catch((error: unknown) => {
  console.error(
    JSON.stringify({
      verificationFailed: true,
      errorType: error instanceof Error ? error.name : 'unknown',
    }),
  );
  process.exitCode = 1;
});
