import { Module } from '@nestjs/common';
import { LegacyController } from './legacy.controller';
import { LegacyService } from './legacy.service';
import { AuthModule } from '../auth/auth.module';

@Module({
  imports: [AuthModule],
  controllers: [LegacyController],
  providers: [LegacyService],
})
export class LegacyModule {}
