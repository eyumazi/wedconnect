import { Global, Module } from '@nestjs/common';
import { APP_FILTER, APP_INTERCEPTOR } from '@nestjs/core';
import { PrismaModule } from '../prisma.module';
import { SecurityAuditExceptionFilter } from './security-audit-exception.filter';
import { SecurityAuditInterceptor } from './security-audit.interceptor';
import { SecurityAuditLifecycleService } from './security-audit-lifecycle.service';
import { SecurityAuditService } from './security-audit.service';

@Global()
@Module({
  imports: [PrismaModule],
  providers: [
    SecurityAuditService,
    SecurityAuditLifecycleService,
    SecurityAuditInterceptor,
    SecurityAuditExceptionFilter,
    { provide: APP_INTERCEPTOR, useExisting: SecurityAuditInterceptor },
    { provide: APP_FILTER, useExisting: SecurityAuditExceptionFilter },
  ],
  exports: [SecurityAuditService],
})
export class SecurityAuditModule {}
