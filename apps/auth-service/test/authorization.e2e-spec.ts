import { afterAll, beforeAll, beforeEach, describe, expect, it } from '@jest/globals';
import { sign } from 'jsonwebtoken';
import request from 'supertest';
import { createFixture, type TestFixture } from './fixture';
import { adminCalls, createGuardModule, resetAdminCalls } from './guard-app.fixture';

describe('authorization', () => {
  let fixture: TestFixture;
  const subject = '550e8400-e29b-41d4-a716-446655440000';

  beforeAll(async () => {
    fixture = await createFixture(createGuardModule);
  }, 120000);

  beforeEach(() => {
    resetAdminCalls();
  });

  afterAll(async () => {
    await fixture?.close();
  }, 120000);

  function token(role: string, key = Buffer.from(process.env.JWT_ACCESS_SECRET ?? '', 'base64'), exp = Math.floor(Date.now() / 1000) + 900): string {
    return sign({ sub: subject, role, exp }, key, { algorithm: 'HS256' });
  }

  it('AC-8: authorization rejects missing, malformed, invalid and expired bearer tokens', async () => {
    const key = Buffer.from(process.env.JWT_ACCESS_SECRET ?? '', 'base64');
    const future = Math.floor(Date.now() / 1000) + 900;
    const invalid = [
      undefined,
      'Basic anything',
      'Bearer invalid',
      `Bearer ${token('ADMIN', Buffer.alloc(32, 2))}`,
      `Bearer ${token('ADMIN', undefined, 1)}`,
      `Bearer ${sign({ sub: subject, role: 'ADMIN', exp: future }, key, { algorithm: 'HS384' })}`,
      `Bearer ${sign({ sub: subject, role: 'ADMIN' }, key, { algorithm: 'HS256' })}`,
      `Bearer ${sign({ sub: 'invalid', role: 'ADMIN', exp: future }, key, { algorithm: 'HS256' })}`,
      `Bearer ${token('OTHER')}`,
    ];
    for (const header of invalid) {
      const query = request(fixture.app.getHttpServer()).get('/test/admin');
      if (header !== undefined) query.set('Authorization', header);
      await query.expect(401);
      expect(adminCalls).toBe(0);
    }
  });

  it('AC-9: authorization denies USER before executing the admin handler', async () => {
    await request(fixture.app.getHttpServer()).get('/test/admin')
      .set('Authorization', `Bearer ${token('USER')}`).expect(403);
    expect(adminCalls).toBe(0);
  });

  it('AC-10: authorization allows ADMIN to execute the handler', async () => {
    await request(fixture.app.getHttpServer()).get('/test/admin')
      .set('Authorization', `Bearer ${token('ADMIN')}`).expect(200).expect({ status: 'admin' });
    expect(adminCalls).toBe(1);
  });

  it('AC-11: authorization leaves the public route accessible without credentials', async () => {
    await request(fixture.app.getHttpServer()).get('/test/public').expect(200).expect({ status: 'public' });
    expect(adminCalls).toBe(0);
  });
});

describe('authorization production module isolation', () => {
  let fixture: TestFixture;

  beforeAll(async () => {
    fixture = await createFixture();
  }, 120000);

  afterAll(async () => {
    await fixture?.close();
  }, 120000);

  it('keeps test routes out of the production application', async () => {
    await request(fixture.app.getHttpServer()).get('/test/admin').expect(404);
    await request(fixture.app.getHttpServer()).get('/test/public').expect(404);
  });
});
