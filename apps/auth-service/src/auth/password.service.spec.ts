import { describe, expect, it } from '@jest/globals';
import { PasswordService } from './password.service';

describe('PasswordService', () => {
  it('AC-3 and AC-7: hashes the full case-sensitive Unicode password with independent salts', async () => {
    const service = new PasswordService();
    const password = 'пароль𐐀1';
    const [first, second] = await Promise.all([service.hash(password), service.hash(password)]);

    expect(first).not.toEqual(second);
    expect(await service.verify(password, first)).toBe(true);
    expect(await service.verify('Пароль𐐀1', first)).toBe(false);
    expect(await service.verify('пароль𐐀', first)).toBe(false);
  }, 30000);

  it('AC-3: completes concurrent derivations through the shared limit', async () => {
    const service = new PasswordService();
    const hashes = await Promise.all(
      Array.from({ length: 5 }, () => service.hash('password1')),
    );

    expect(new Set(hashes).size).toBe(5);
    expect(await service.verify('password1', hashes[4])).toBe(true);
  }, 30000);

  it('AC-3: rejects an unknown account and malformed stored hash', async () => {
    const service = new PasswordService();

    expect(await service.verify('dummy-password', null)).toBe(false);
    expect(await service.verify('anything', 'broken')).toBe(false);
  }, 30000);
});
