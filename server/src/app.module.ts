import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { AuthModule } from './auth/auth.module';
import { PrismaModule } from './prisma.module';
import { StorageModule } from './storage/storage.module';
import { DataModule } from './data/data.module';
import { HealthController } from './health.controller';
import { SecurityAuditModule } from './security-audit/security-audit.module';

@Module({
  controllers: [HealthController],
  imports: [
    ConfigModule.forRoot({ isGlobal: true, cache: true }),
    PrismaModule,
    AuthModule,
    StorageModule,
    DataModule,
    SecurityAuditModule,
  ],
})
export class AppModule {}
