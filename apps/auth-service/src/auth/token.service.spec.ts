import { createHash } from 'node:crypto';
import { describe, expect, it } from '@jest/globals';
import { ConfigService } from '@nestjs/config';
import { verify } from 'jsonwebtoken';
import { TokenService } from './token.service';

describe('TokenService', () => {
  it('AC-1 and AC-3: signs claims and issues distinct 30-day refresh secrets', () => {
    const key = Buffer.alloc(32, 1);
    const service = new TokenService(new ConfigService({ JWT_ACCESS_SECRET: key.toString('base64') }));
    const now = new Date('2026-01-01T00:00:00Z');
    const principal = { sub: '550e8400-e29b-41d4-a716-446655440000', role: 'USER' as const };
    const first = service.issue(principal, now);
    const second = service.issue(principal, now);
    const claims = verify(first.accessToken, key, {
      algorithms: ['HS256'],
      clockTimestamp: Math.floor(now.getTime() / 1000),
    });

    expect(claims).toEqual(expect.objectContaining({
      ...principal,
      iat: Math.floor(now.getTime() / 1000),
      exp: Math.floor(now.getTime() / 1000) + 900,
    }));
    expect(first.accessToken).not.toEqual(second.accessToken);
    expect(first.refreshToken).not.toEqual(second.refreshToken);
    expect(Buffer.from(first.refreshToken, 'base64url')).toHaveLength(48);
    expect(first.refreshHash).toBe(createHash('sha256').update(first.refreshToken).digest('hex'));
    expect(first.expiresAt.toISOString()).toBe('2026-01-31T00:00:00.000Z');
    expect(() => verify(first.accessToken, Buffer.alloc(32, 2), { algorithms: ['HS256'] })).toThrow();
  });
});
