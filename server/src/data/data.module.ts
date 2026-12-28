import { Module } from '@nestjs/common';
import { DataController } from './data.controller';
import { DataService } from './data.service';
import { AuthModule } from '../auth/auth.module';
import { GuestInvitationController } from './guest-invitation.controller';
import { GuestInvitationService } from './guest-invitation.service';
import { StorageModule } from '../storage/storage.module';

@Module({
  imports: [AuthModule, StorageModule],
  controllers: [DataController, GuestInvitationController],
  providers: [DataService, GuestInvitationService],
})
export class DataModule {}
