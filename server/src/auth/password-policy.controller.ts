import { Body, Controller, Post, UseGuards } from '@nestjs/common';
import { AppCheckGuard } from './guards/app-check.guard';
import { PublicRateLimitGuard } from './guards/public-rate-limit.guard';
import { PasswordPolicyDto } from './dto/password-policy.dto';
import { PasswordPolicyService } from './password-policy.service';

@Controller('auth/password-policy')
export class PasswordPolicyController {
  constructor(private readonly policy: PasswordPolicyService) {}

  @Post('check')
  @UseGuards(AppCheckGuard, PublicRateLimitGuard)
  check(@Body() dto: PasswordPolicyDto) {
    return this.policy.check(dto.password);
  }
}
