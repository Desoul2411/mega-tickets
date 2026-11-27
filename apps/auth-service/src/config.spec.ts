import { describe, expect, it } from '@jest/globals';
import { validateConfig } from './config';

const valid = {
  DATABASE_URL: 'postgresql://user:password@localhost:5432/auth_db',
  JWT_ACCESS_SECRET: Buffer.alloc(32, 1).toString('base64'),
};

describe('auth-service configuration', () => {
  it('accepts valid settings and parses the port', () => {
    expect(validateConfig({ ...valid, PORT: '3002' }).PORT).toBe(3002);
    expect(validateConfig(valid).PORT).toBe(3001);
  });

  it('rejects a malformed database URL with only a generic error', () => {
    expect(() => validateConfig({
      ...valid,
      DATABASE_URL: 'synthetic-invalid-url-marker',
    })).toThrow(/^Invalid auth-service configuration$/);
  });

  it('rejects missing or invalid settings without exposing them', () => {
    for (const input of [
      {},
      { ...valid, DATABASE_URL: 'https://example.com' },
      { ...valid, JWT_ACCESS_SECRET: Buffer.alloc(31).toString('base64') },
      { ...valid, JWT_ACCESS_SECRET: 'invalid-secret' },
      { ...valid, PORT: '0' },
      { ...valid, PORT: 'not-a-port' },
    ]) {
      expect(() => validateConfig(input)).toThrow('Invalid auth-service configuration');
    }
  });
});
