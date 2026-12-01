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

  it('002 AC-1: disables jobs when the flag is omitted or explicitly false', () => {
    expect(validateConfig(valid).AUTH_JOBS_ENABLED).toBe(false);
    expect(validateConfig({ ...valid, AUTH_JOBS_ENABLED: 'false', SMTP_PORT: 'invalid' }).AUTH_JOBS_ENABLED).toBe(false);
    expect(validateConfig({ ...valid, AUTH_JOBS_ENABLED: false }).AUTH_JOBS_ENABLED).toBe(false);
  });

  it('002 AC-1 and AC-4: applies defaults and parses enabled job settings', () => {
    const result = validateConfig({ ...valid, AUTH_JOBS_ENABLED: 'true' });
    expect(result).toEqual(expect.objectContaining({
      AUTH_JOBS_ENABLED: true,
      REDIS_HOST: '127.0.0.1',
      REDIS_PORT: 6379,
      SMTP_HOST: '127.0.0.1',
      SMTP_PORT: 1025,
      SMTP_FROM: 'welcome@megatickets.test',
      REFRESH_CLEANUP_CRON: '0 0 0 * * *',
    }));
    expect(validateConfig({
      ...valid,
      AUTH_JOBS_ENABLED: true,
      REDIS_HOST: 'redis',
      REDIS_PORT: '6380',
      SMTP_HOST: 'smtp',
      SMTP_PORT: '1026',
      SMTP_FROM: 'sender@example.com',
      REFRESH_CLEANUP_CRON: '*/5 * * * * *',
    })).toEqual(expect.objectContaining({
      AUTH_JOBS_ENABLED: true,
      REDIS_PORT: 6380,
      SMTP_PORT: 1026,
      REFRESH_CLEANUP_CRON: '*/5 * * * * *',
    }));
  });

  it('002 AC-1 through AC-4: rejects invalid enabled configuration without exposing values', () => {
    const invalid = [
      { AUTH_JOBS_ENABLED: 'yes' },
      { AUTH_JOBS_ENABLED: 'true', REDIS_HOST: '' },
      { AUTH_JOBS_ENABLED: 'true', REDIS_PORT: '0' },
      { AUTH_JOBS_ENABLED: 'true', SMTP_HOST: ' ' },
      { AUTH_JOBS_ENABLED: 'true', SMTP_PORT: '65536' },
      { AUTH_JOBS_ENABLED: 'true', SMTP_FROM: 'synthetic-invalid-address' },
      { AUTH_JOBS_ENABLED: 'true', REFRESH_CLEANUP_CRON: '* * * * *' },
      { AUTH_JOBS_ENABLED: 'true', REFRESH_CLEANUP_CRON: '99 * * * * *' },
      { AUTH_JOBS_ENABLED: 'true', REFRESH_CLEANUP_CRON: 'synthetic-invalid-cron' },
    ];
    for (const input of invalid) {
      expect(() => validateConfig({ ...valid, ...input }))
        .toThrow(/^Invalid auth-service configuration$/);
    }
  });

});
