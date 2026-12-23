import {
  BadRequestException,
  Injectable,
  ServiceUnavailableException,
} from '@nestjs/common';
import { createHash } from 'node:crypto';

@Injectable()
export class PasswordPolicyService {
  async check(password: string): Promise<{ allowed: true }> {
    if (password.length > 128) {
      throw new BadRequestException('Password must be 128 characters or fewer');
    }
    if (
      !/[a-z]/.test(password) ||
      !/[A-Z]/.test(password) ||
      !/\d/.test(password) ||
      !/[^A-Za-z\d]/.test(password)
    ) {
      throw new BadRequestException(
        'Password must include upper, lower, number, and symbol characters',
      );
    }

    const hash = createHash('sha1')
      .update(password)
      .digest('hex')
      .toUpperCase();
    const prefix = hash.slice(0, 5);
    const suffix = hash.slice(5);
    let response: Response;
    try {
      response = await fetch(`https://api.pwnedpasswords.com/range/${prefix}`, {
        headers: { 'Add-Padding': 'true' },
        signal: AbortSignal.timeout(5_000),
      });
    } catch {
      throw new ServiceUnavailableException(
        'Password breach check is temporarily unavailable',
      );
    }
    if (!response.ok) {
      throw new ServiceUnavailableException(
        'Password breach check is temporarily unavailable',
      );
    }

    const range = await response.text();
    const found = range.split(/\r?\n/).some((entry) => {
      const [candidate, count] = entry.split(':');
      return candidate?.trim().toUpperCase() === suffix && Number(count) > 0;
    });
    if (found) {
      throw new BadRequestException(
        'This password has appeared in a data breach. Choose another password.',
      );
    }
    return { allowed: true };
  }
}
