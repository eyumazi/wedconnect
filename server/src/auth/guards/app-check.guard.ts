import { CanActivate, ExecutionContext, Injectable } from '@nestjs/common';
import type { Request } from 'express';
import { FirebaseAppCheckService } from '../firebase-app-check.service';

@Injectable()
export class AppCheckGuard implements CanActivate {
  constructor(private readonly appCheck: FirebaseAppCheckService) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest<Request>();
    const token = request.headers['x-firebase-appcheck'];
    await this.appCheck.verify(Array.isArray(token) ? token[0] : token);
    return true;
  }
}
