import { Module } from '@nestjs/common';
import { RpcController } from './rpc.controller';
import { AuthModule } from '../auth/auth.module';

@Module({ imports: [AuthModule], controllers: [RpcController] })
export class RpcModule {}
