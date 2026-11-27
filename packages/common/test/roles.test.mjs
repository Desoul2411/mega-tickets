import 'reflect-metadata';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ForbiddenException, UnauthorizedException } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { Roles, RolesGuard } from '@mega/common';

class Fixture {
  admin() {}
  user() {}
  public() {}
}

Roles('ADMIN')(Fixture);
Roles('USER')(Fixture.prototype, 'user', Object.getOwnPropertyDescriptor(Fixture.prototype, 'user'));

function context(handler, user, target = Fixture) {
  return {
    getHandler: () => handler,
    getClass: () => target,
    switchToHttp: () => ({ getRequest: () => ({ user }) }),
  };
}

test('AC-9 and AC-10: roles guard allows matching role and rejects others', () => {
  const guard = new RolesGuard(new Reflector());
  assert.equal(guard.canActivate(context(Fixture.prototype.admin, { role: 'ADMIN' })), true);
  assert.throws(() => guard.canActivate(context(Fixture.prototype.admin, { role: 'USER' })), ForbiddenException);
  assert.throws(() => guard.canActivate(context(Fixture.prototype.admin)), UnauthorizedException);
});

test('AC-9 and AC-10: method metadata overrides class metadata', () => {
  const guard = new RolesGuard(new Reflector());
  assert.equal(guard.canActivate(context(Fixture.prototype.user, { role: 'USER' })), true);
  assert.throws(() => guard.canActivate(context(Fixture.prototype.user, { role: 'ADMIN' })), ForbiddenException);
});

test('AC-11: routes without role metadata have no additional restriction', () => {
  class PublicFixture {}
  const guard = new RolesGuard(new Reflector());
  assert.equal(guard.canActivate(context(Fixture.prototype.public, undefined, PublicFixture)), true);
});
