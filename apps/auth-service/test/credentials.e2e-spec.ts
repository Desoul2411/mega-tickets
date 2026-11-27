import { createHash } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { TokenPairSchema } from '@mega/contracts';
import { verify } from 'jsonwebtoken';
import request from 'supertest';
import { PasswordService } from '../src/auth/password.service';
import { TokenService } from '../src/auth/token.service';
import { PrismaService } from '../src/prisma/prisma.service';
import { createFixture, type TestFixture } from './fixture';

describe('registration', () => {
  let fixture: TestFixture;
  let prisma: PrismaService;

  beforeAll(async () => {
    fixture = await createFixture();
    prisma = fixture.app.get(PrismaService);
  }, 120000);

  beforeEach(async () => {
    await prisma.refreshToken.deleteMany();
    await prisma.refreshFamily.deleteMany();
    await prisma.user.deleteMany();
  });

  afterAll(async () => {
    await fixture?.close();
  }, 120000);

  it('AC-1 and AC-3: creates a USER, an initial family and a signed token pair', async () => {
    const response = await request(fixture.app.getHttpServer())
      .post('/auth/register').send({ email: 'Buyer@Example.com', password: 'пароль123' }).expect(201);
    const pair = TokenPairSchema.parse(response.body);
    const user = await prisma.user.findUniqueOrThrow({ where: { email: 'buyer@example.com' } });
    const families = await prisma.refreshFamily.findMany({ include: { tokens: true } });
    const secret = Buffer.from(process.env.JWT_ACCESS_SECRET ?? '', 'base64');
    const claims = verify(pair.accessToken, secret, { algorithms: ['HS256'] });

    expect(claims).toEqual(expect.objectContaining({ sub: user.id, role: 'USER' }));
    if (typeof claims === 'string' || claims.iat === undefined || claims.exp === undefined) {
      throw new Error('Expected JWT claims with expiry');
    }
    expect(claims.exp - claims.iat).toBe(900);
    expect(user.passwordHash).not.toBe('пароль123');
    expect(families).toHaveLength(1);
    expect(families[0].userId).toBe(user.id);
    expect(families[0].tokens).toHaveLength(1);
    expect(families[0].tokens[0].tokenHash).not.toBe(pair.refreshToken);
    expect(Object.keys(response.body).sort()).toEqual(['accessToken', 'refreshToken']);
  });

  it('AC-1 and AC-7: rejects invalid inputs without creating any records', async () => {
    const invalid = [
      { email: 'invalid', password: 'valid123' },
      { email: 'buyer@example.com', password: 'valid123', role: 'ADMIN' },
      ...['abcde12', 'a'.repeat(128) + '1', 'abcdefgh', '12345678', 'abcdef1 ', 'abcdef1!']
        .map((password) => ({ email: 'buyer@example.com', password })),
    ];

    for (const input of invalid) {
      await request(fixture.app.getHttpServer()).post('/auth/register').send(input).expect(400);
      expect(await prisma.user.count()).toBe(0);
      expect(await prisma.refreshFamily.count()).toBe(0);
      expect(await prisma.refreshToken.count()).toBe(0);
    }
  });

  it('AC-7: accepts the two password length boundaries', async () => {
    for (const [email, password] of [
      ['short@example.com', 'абвгдеж1'],
      ['long@example.com', 'a'.repeat(127) + '1'],
    ]) {
      await request(fixture.app.getHttpServer()).post('/auth/register').send({ email, password }).expect(201);
    }
    expect(await prisma.user.count()).toBe(2);
  });

  it('AC-1: rolls back account and session if token issuance fails', async () => {
    const spy = jest.spyOn(fixture.app.get(TokenService), 'issue').mockImplementationOnce(() => {
      throw new Error('issuance failed');
    });
    try {
      await request(fixture.app.getHttpServer()).post('/auth/register')
        .send({ email: 'buyer@example.com', password: 'password1' }).expect(500);
      expect(await prisma.user.count()).toBe(0);
      expect(await prisma.refreshFamily.count()).toBe(0);
      expect(await prisma.refreshToken.count()).toBe(0);
    } finally {
      spy.mockRestore();
    }
  });

  it('AC-2: rejects an email already registered with different casing', async () => {
    await request(fixture.app.getHttpServer()).post('/auth/register')
      .send({ email: 'Buyer@example.com', password: 'password1' }).expect(201);
    await request(fixture.app.getHttpServer()).post('/auth/register')
      .send({ email: 'BUYER@example.com', password: 'password1' })
      .expect(409, { statusCode: 409, message: 'Email is already registered' });
    expect(await prisma.user.count()).toBe(1);
    expect(await prisma.refreshFamily.count()).toBe(1);
  });

  it('AC-3: login creates independent signed sessions and stores only secret digests', async () => {
    const password = 'пароль123';
    const registration = await request(fixture.app.getHttpServer()).post('/auth/register')
      .send({ email: 'Buyer@example.com', password }).expect(201);
    const firstLogin = await request(fixture.app.getHttpServer()).post('/auth/login')
      .send({ email: 'BUYER@EXAMPLE.COM', password }).expect(200);
    const secondLogin = await request(fixture.app.getHttpServer()).post('/auth/login')
      .send({ email: 'buyer@example.com', password }).expect(200);
    const pairs = [registration, firstLogin, secondLogin].map((response) => TokenPairSchema.parse(response.body));
    const user = await prisma.user.findUniqueOrThrow({ where: { email: 'buyer@example.com' } });
    const families = await prisma.refreshFamily.findMany({ include: { tokens: true } });
    const secret = Buffer.from(process.env.JWT_ACCESS_SECRET ?? '', 'base64');

    expect(await fixture.app.get(PasswordService).verify(password, user.passwordHash)).toBe(true);
    expect(await fixture.app.get(PasswordService).verify('wrong', user.passwordHash)).toBe(false);
    expect(families).toHaveLength(3);
    expect(new Set(pairs.map((pair) => pair.accessToken)).size).toBe(3);
    expect(new Set(pairs.map((pair) => pair.refreshToken)).size).toBe(3);
    for (const pair of pairs) {
      expect(verify(pair.accessToken, secret, { algorithms: ['HS256'] }))
        .toEqual(expect.objectContaining({ sub: user.id, role: 'USER' }));
      const hash = createHash('sha256').update(pair.refreshToken).digest('hex');
      const family = families.find((item) => item.tokens[0]?.tokenHash === hash);
      expect(family).toBeDefined();
      expect(family?.userId).toBe(user.id);
      expect(family?.tokens).toHaveLength(1);
      const token = family?.tokens[0];
      expect(token).toBeDefined();
      if (!token) throw new Error('Expected persisted refresh token');
      expect(Math.abs(token.expiresAt.getTime() - token.createdAt.getTime() - 30 * 86400000)).toBeLessThan(5000);
    }
    for (const response of [registration, firstLogin, secondLogin]) {
      expect(Object.keys(response.body).sort()).toEqual(['accessToken', 'refreshToken']);
      const body = JSON.stringify(response.body);
      expect(body).not.toContain(password);
      expect(body).not.toContain(user.passwordHash);
      for (const family of families) expect(body).not.toContain(family.tokens[0].tokenHash);
    }
    const logs = fixture.logs.join('\n');
    for (const sensitive of [password, user.email, user.passwordHash, ...pairs.flatMap((pair) => [pair.accessToken, pair.refreshToken]), ...families.map((family) => family.tokens[0].tokenHash)]) {
      expect(logs).not.toContain(sensitive);
    }
  }, 30000);

  it('AC-3: login gives identical 401 responses for unknown accounts and wrong passwords', async () => {
    await request(fixture.app.getHttpServer()).post('/auth/register')
      .send({ email: 'buyer@example.com', password: 'password1' }).expect(201);
    const wrong = await request(fixture.app.getHttpServer()).post('/auth/login')
      .send({ email: 'buyer@example.com', password: 'wrong' }).expect(401);
    const unknown = await request(fixture.app.getHttpServer()).post('/auth/login')
      .send({ email: 'unknown@example.com', password: 'wrong' }).expect(401);
    expect(wrong.body).toEqual(unknown.body);
    expect(await prisma.refreshFamily.count()).toBe(1);
  }, 30000);

});
