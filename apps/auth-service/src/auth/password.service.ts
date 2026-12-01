import { Injectable } from '@nestjs/common';
import * as argon2 from 'argon2';

const HASH_PREFIX = '$argon2id$v=19$m=19456,t=2,p=1$';
const DUMMY_HASH = HASH_PREFIX + 'AQEBAQEBAQEBAQEBAQEBAQ$ZEK76hpJa5Y3cFWIVDuTRdEpsacwrIDiLMyedWL5Cko';
const MAX_DERIVATIONS = 2;
let activeDerivations = 0;
const waiting: Array<() => void> = [];

// Share a process-wide concurrency limit across service instances to bound Argon2 memory use.
// Always release the slot or transfer it to the next waiting operation, including on failure.
async function derive<T>(operation: () => Promise<T>): Promise<T> {
  if (activeDerivations >= MAX_DERIVATIONS) {
    await new Promise<void>((resolve) => waiting.push(resolve));
  } else {
    activeDerivations += 1;
  }

  try {
    return await operation();
  } finally {
    const next = waiting.shift();
    if (next) next();
    else activeDerivations -= 1;
  }
}

// Accept only the Argon2id profile we write, preventing unexpected native resource costs.
// Require canonical base64 because Buffer decoding alone tolerates malformed encodings.
function hasValidProfile(hash: string): boolean {
  if (!hash.startsWith(HASH_PREFIX)) return false;
  const parts = hash.slice(HASH_PREFIX.length).split('$');
  if (parts.length !== 2) return false;
  return parts.every((part, index) => {
    const bytes = Buffer.from(part, 'base64');
    return bytes.length === (index === 0 ? 16 : 32)
      && bytes.toString('base64').replace(/=+$/, '') === part;
  });
}

@Injectable()
export class PasswordService {
  async hash(password: string): Promise<string> {
    return derive(() => argon2.hash(password, {
      type: argon2.argon2id,
      version: 19,
      memoryCost: 19456,
      timeCost: 2,
      parallelism: 1,
      hashLength: 32,
    }));
  }

  async verify(password: string, encodedHash: string | null): Promise<boolean> {
    const hash = encodedHash ?? DUMMY_HASH;
    if (!hasValidProfile(hash)) return false;
    const valid = await derive(() => argon2.verify(hash, password));
    return valid && encodedHash !== null;
  }
}
