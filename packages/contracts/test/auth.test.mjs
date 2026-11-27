import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  AccessPrincipalSchema,
  CurrentAccountSchema,
  EmailSchema,
  LoginSchema,
  RefreshSchema,
  RegisterSchema,
  RoleSchema,
  TokenPairSchema,
} from '@mega/contracts';

const id = '550e8400-e29b-41d4-a716-446655440000';
const email = 'Buyer@Example.com';

test('AC-1 and AC-7: registration validates full Unicode password and strict input', () => {
  for (const password of ['абвгдеж1', 'a'.repeat(127) + '1', '𐐀'.repeat(7) + '١']) {
    assert.deepEqual(RegisterSchema.parse({ email, password }), {
      email: 'buyer@example.com',
      password,
    });
  }

  for (const password of [
    'абвгде1',
    'a'.repeat(128) + '1',
    'abcdefgh',
    '12345678',
    'abcdef1 ',
    ' abcdef1',
    'abc def1',
    'abcdef1\n',
    'abcdef1!',
    'abcdef1\ud800',
  ]) {
    assert.equal(RegisterSchema.safeParse({ email, password }).success, false);
  }

  assert.equal(RegisterSchema.safeParse({ email: 'invalid', password: 'abcdefg1' }).success, false);
  assert.equal(RegisterSchema.safeParse({ email, password: 'abcdefg1', role: 'ADMIN' }).success, false);
});

test('AC-3: login canonicalizes valid email and accepts any string password', () => {
  assert.equal(EmailSchema.parse(email), 'buyer@example.com');
  assert.deepEqual(LoginSchema.parse({ email, password: ' wrong\n' }), {
    email: 'buyer@example.com',
    password: ' wrong\n',
  });
  assert.equal(LoginSchema.safeParse({ email, password: 123 }).success, false);
  assert.equal(LoginSchema.safeParse({ email, password: 'x', role: 'ADMIN' }).success, false);
  assert.equal(LoginSchema.safeParse({ email: 'invalid', password: 'x' }).success, false);
});

test('AC-3, AC-4 and AC-6: token request and response contracts have strict shapes', () => {
  assert.deepEqual(RefreshSchema.parse({ refreshToken: 'secret' }), { refreshToken: 'secret' });
  assert.equal(RefreshSchema.safeParse({ refreshToken: '' }).success, false);
  assert.equal(RefreshSchema.safeParse({ refreshToken: 'secret', extra: true }).success, false);
  const pair = { accessToken: 'access', refreshToken: 'refresh' };
  assert.deepEqual(TokenPairSchema.parse(pair), pair);
  assert.equal(TokenPairSchema.safeParse({ ...pair, passwordHash: 'private' }).success, false);
});

test('AC-8 through AC-13: role, principal and account schemas validate public shapes', () => {
  for (const role of ['USER', 'ADMIN']) {
    assert.equal(RoleSchema.parse(role), role);
    assert.deepEqual(AccessPrincipalSchema.parse({ sub: id, role }), { sub: id, role });
    assert.deepEqual(CurrentAccountSchema.parse({ id, email, role }), {
      id,
      email: 'buyer@example.com',
      role,
    });
  }

  assert.equal(RoleSchema.safeParse('OTHER').success, false);
  assert.equal(AccessPrincipalSchema.safeParse({ sub: 'invalid', role: 'USER' }).success, false);
  assert.equal(AccessPrincipalSchema.safeParse({ sub: id, role: 'OTHER' }).success, false);
  assert.equal(AccessPrincipalSchema.safeParse({ sub: id, role: 'USER', extra: true }).success, false);
  assert.equal(CurrentAccountSchema.safeParse({ id, email, role: 'USER', passwordHash: 'private' }).success, false);
  assert.equal(CurrentAccountSchema.safeParse({ id: 'invalid', email, role: 'USER' }).success, false);
});
