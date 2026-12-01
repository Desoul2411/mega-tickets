import { describe, expect, it, jest } from '@jest/globals';
const argon2 = jest.requireActual<typeof import('argon2')>('argon2');
import { PasswordService } from './password.service';

describe('PasswordService', () => {
  it('AC-3 and AC-7: hashes the full case-sensitive Unicode password with independent salts', async () => {
    const service = new PasswordService();
    const password = 'я'.repeat(126) + '𐐀1';
    const [first, second] = await Promise.all([service.hash(password), service.hash(password)]);

    expect(first).toMatch(/^\$argon2id\$v=19\$m=19456,t=2,p=1\$[A-Za-z0-9+/]{22}\$[A-Za-z0-9+/]{43}$/);
    expect(first.split('$')[4]).not.toEqual(second.split('$')[4]);
    expect(await service.verify(password, first)).toBe(true);
    expect(await service.verify('Я' + password.slice(1), first)).toBe(false);
    expect(await service.verify(password.slice(0, -1) + '2', first)).toBe(false);
  }, 30000);

  it('AC-3: rejects legacy, malformed, noncanonical and unsupported hashes', async () => {
    const service = new PasswordService();
    const valid = await service.hash('password1');
    for (const hash of [
      'scrypt$v1$131072$8$1$old$hash', 'broken',
      valid.replace('argon2id', 'argon2i'), valid.replace('v=19', 'v=16'),
      valid.replace('m=19456', 'm=19457'), valid.replace('t=2', 't=3'),
      valid.replace('p=1', 'p=2'), valid + '=', valid + '$extra',
      valid.replace(/\$([^$]{22})\$/, '$$$1=$'),
    ]) {
      expect(await service.verify('password1', hash)).toBe(false);
    }
  }, 30000);

  it('AC-3: performs the valid dummy derivation but never authenticates it', async () => {
    const service = new PasswordService();
    const spy = jest.spyOn(argon2, 'verify');
    try {
      expect(await service.verify('dummy-password', null)).toBe(false);
      expect(spy).toHaveBeenCalledTimes(1);
      expect(spy.mock.calls[0][0]).toMatch(/^\$argon2id\$v=19\$m=19456,t=2,p=1\$/);
    } finally {
      spy.mockRestore();
    }
  }, 30000);

  it('AC-3: propagates native errors and releases slots to queued derivations', async () => {
    const service = new PasswordService();
    const hash = await service.hash('password1');
    const original = argon2.verify;
    const failure = new Error('native failure');
    const spy = jest.spyOn(argon2, 'verify').mockImplementationOnce(async () => { throw failure; })
      .mockImplementation(original);
    try {
      const results = await Promise.allSettled(
        Array.from({ length: 5 }, () => service.verify('password1', hash)),
      );
      expect(results[0]).toEqual({ status: 'rejected', reason: failure });
      expect(results.slice(1)).toEqual(Array.from({ length: 4 }, () => ({ status: 'fulfilled', value: true })));
    } finally {
      spy.mockRestore();
    }
  }, 30000);
});
