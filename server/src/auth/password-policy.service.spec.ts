import { BadRequestException } from '@nestjs/common';
import { createHash } from 'node:crypto';
import { PasswordPolicyService } from './password-policy.service';

describe('PasswordPolicyService', () => {
  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('rejects passwords that do not meet the complexity policy', async () => {
    const fetch = jest.spyOn(global, 'fetch');
    const service = new PasswordPolicyService();

    await expect(service.check('alllowercasepassword')).rejects.toBeInstanceOf(
      BadRequestException,
    );
    expect(fetch).not.toHaveBeenCalled();
  });

  it('rejects passwords longer than the provider limit without checking HIBP', async () => {
    const fetch = jest.spyOn(global, 'fetch');
    const service = new PasswordPolicyService();

    await expect(
      service.check(`Aa1!${'a'.repeat(125)}`),
    ).rejects.toBeInstanceOf(BadRequestException);
    expect(fetch).not.toHaveBeenCalled();
  });

  it('rejects a password found by the HIBP k-anonymity range check', async () => {
    const password = 'Password123!';
    const hash = createHash('sha1')
      .update(password)
      .digest('hex')
      .toUpperCase();
    const response = {
      ok: true,
      text: jest.fn().mockResolvedValue(`${hash.slice(5)}:1`),
    } as unknown as Response;
    jest.spyOn(global, 'fetch').mockResolvedValue(response);
    const service = new PasswordPolicyService();

    await expect(service.check(password)).rejects.toBeInstanceOf(
      BadRequestException,
    );
    expect(global.fetch).toHaveBeenCalledWith(
      `https://api.pwnedpasswords.com/range/${hash.slice(0, 5)}`,
      expect.objectContaining({
        headers: { 'Add-Padding': 'true' },
      }),
    );
  });

  it('accepts a strong password that has no breach match', async () => {
    jest.spyOn(global, 'fetch').mockResolvedValue({
      ok: true,
      text: jest.fn().mockResolvedValue('AABBCCDDEEFF0011223344556677889900:0'),
    } as unknown as Response);
    const service = new PasswordPolicyService();

    await expect(service.check('UniqueStrongPassword9!')).resolves.toEqual({
      allowed: true,
    });
  });
});
