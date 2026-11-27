import assert from 'node:assert/strict';
import { Buffer } from 'node:buffer';
import { test } from 'node:test';
import { UnauthorizedException } from '@nestjs/common';
import jwt from 'jsonwebtoken';

const { sign } = jwt;
import { JwtAuthGuard, JWT_ACCESS_KEY } from '@mega/common';

const key = Buffer.alloc(32, 1);
const otherKey = Buffer.alloc(32, 2);
const subject = '550e8400-e29b-41d4-a716-446655440000';
const now = Date.parse('2026-01-01T00:00:00Z');
const iat = now / 1000;

function context(header) {
  const request = { headers: { authorization: header } };
  return { request, execution: { switchToHttp: () => ({ getRequest: () => request }) } };
}

test('AC-8 and AC-12: guard verifies HS256 and projects principal', (t) => {
  t.mock.timers.enable({ apis: ['Date'], now });
  const token = sign({ sub: subject, role: 'USER', exp: iat + 900, extra: 'ignored' }, key, { algorithm: 'HS256' });
  const { request, execution } = context(`Bearer ${token}`);
  assert.equal(typeof JWT_ACCESS_KEY, 'symbol');
  assert.equal(new JwtAuthGuard(key).canActivate(execution), true);
  assert.deepEqual(request.user, { sub: subject, role: 'USER' });
});

test('AC-8: guard rejects malformed, invalid and expired credentials', (t) => {
  t.mock.timers.enable({ apis: ['Date'], now });
  const token = (claims, secret = key, algorithm = 'HS256') =>
    sign(claims, secret, { algorithm, noTimestamp: true });
  const validClaims = { sub: subject, role: 'USER', exp: iat + 900 };
  const invalid = [
    undefined,
    '',
    'Basic abc',
    'Bearer',
    'Bearer abc extra',
    `Bearer ${token(validClaims, otherKey)}`,
    `Bearer ${token(validClaims, key, 'HS384')}`,
    `Bearer ${token({ sub: subject, role: 'USER' })}`,
    `Bearer ${token({ ...validClaims, exp: iat })}`,
    `Bearer ${token({ ...validClaims, sub: 'invalid' })}`,
    `Bearer ${token({ ...validClaims, role: 'ADMINISTRATOR' })}`,
  ];

  const guard = new JwtAuthGuard(key);
  for (const header of invalid) {
    const { request, execution } = context(header);
    assert.throws(() => guard.canActivate(execution), UnauthorizedException);
    assert.equal(request.user, undefined);
  }
});
