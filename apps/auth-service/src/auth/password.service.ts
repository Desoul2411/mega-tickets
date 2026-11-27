import { randomBytes, scrypt, timingSafeEqual } from 'node:crypto';
import { Injectable } from '@nestjs/common';

const SCRYPT_OPTIONS = { N: 131072, r: 8, p: 1, maxmem: 268435456 };
const HASH_PREFIX = 'scrypt$v1$131072$8$1';
const DUMMY_HASH = HASH_PREFIX + '$AQEBAQEBAQEBAQEBAQEBAQ$VjKpjCQo-d3H_4MoR7k2llRizGZzZS0Pgly4w-HjEpdykKJSbPQf4lE6GR4C4vKWBQGZHoOPnil-to6hMe0j3w';
const MAX_DERIVATIONS = 2;
let activeDerivations = 0;
const waiting: Array<() => void> = [];

async function derive(password: string, salt: Buffer): Promise<Buffer> {
  if (activeDerivations >= MAX_DERIVATIONS) {
    await new Promise<void>((resolve) => waiting.push(resolve));
  } else {
    activeDerivations += 1;
  }

  try {
    return await new Promise<Buffer>((resolve, reject) => {
      scrypt(password, salt, 64, SCRYPT_OPTIONS, (error, key) => {
        if (error) reject(error);
        else resolve(key);
      });
    });
  } finally {
    const next = waiting.shift();
    if (next) next();
    else activeDerivations -= 1;
  }
}

@Injectable()
export class PasswordService {
  async hash(password: string): Promise<string> {
    const salt = randomBytes(16);
    const key = await derive(password, salt);
    return `${HASH_PREFIX}$${salt.toString('base64url')}$${key.toString('base64url')}`;
  }

  async verify(password: string, encodedHash: string | null): Promise<boolean> {
    const hash = encodedHash ?? DUMMY_HASH;
    const parts = hash.split('$');
    if (parts.length !== 7 || parts.slice(0, 5).join('$') !== HASH_PREFIX) {
      return false;
    }
    const salt = Buffer.from(parts[5], 'base64url');
    const expected = Buffer.from(parts[6], 'base64url');
    if (salt.length !== 16 || expected.length !== 64
      || salt.toString('base64url') !== parts[5]
      || expected.toString('base64url') !== parts[6]) {
      return false;
    }

    const actual = await derive(password, salt);
    return timingSafeEqual(actual, expected) && encodedHash !== null;
  }
}
