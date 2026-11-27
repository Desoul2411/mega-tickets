import { createHash } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { TokenPairSchema } from '@mega/contracts';
import { verify } from 'jsonwebtoken';
import request from 'supertest';
import { TokenService } from '../src/auth/token.service';
import { PrismaService } from '../src/prisma/prisma.service';
import { createFixture, type TestFixture } from './fixture';

describe('refresh', () => {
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

  async function register() {
    const response = await request(fixture.app.getHttpServer()).post('/auth/register')
      .send({ email: 'buyer@example.com', password: 'password1' }).expect(201);
    return TokenPairSchema.parse(response.body);
  }

  function digest(value: string): string {
    return createHash('sha256').update(value).digest('hex');
  }

  it('AC-4: rotates once, persists replay revocation and rejects the newest successor', async () => {
    const first = await register();
    const response = await request(fixture.app.getHttpServer()).post('/auth/refresh')
      .send({ refreshToken: first.refreshToken }).expect(200);
    const second = TokenPairSchema.parse(response.body);
    expect(second.refreshToken).not.toBe(first.refreshToken);
    expect(second.accessToken).not.toBe(first.accessToken);
    const oldRow = await prisma.refreshToken.findUniqueOrThrow({ where: { tokenHash: digest(first.refreshToken) } });
    expect(oldRow.usedAt).not.toBeNull();
    const newRow = await prisma.refreshToken.findUniqueOrThrow({ where: { tokenHash: digest(second.refreshToken) } });
    expect(newRow.familyId).toBe(oldRow.familyId);
    expect(newRow.usedAt).toBeNull();

    await request(fixture.app.getHttpServer()).post('/auth/refresh')
      .send({ refreshToken: first.refreshToken }).expect(401);
    expect((await prisma.refreshFamily.findUniqueOrThrow({ where: { id: oldRow.familyId } })).revokedAt).not.toBeNull();
    await request(fixture.app.getHttpServer()).post('/auth/refresh')
      .send({ refreshToken: second.refreshToken }).expect(401);
  });

  it('AC-4: replaying an expired ancestor after two rotations revokes the family', async () => {
    const first = await register();
    const second = TokenPairSchema.parse((await request(fixture.app.getHttpServer())
      .post('/auth/refresh').send({ refreshToken: first.refreshToken }).expect(200)).body);
    const third = TokenPairSchema.parse((await request(fixture.app.getHttpServer())
      .post('/auth/refresh').send({ refreshToken: second.refreshToken }).expect(200)).body);
    await prisma.refreshToken.update({
      where: { tokenHash: digest(first.refreshToken) },
      data: { expiresAt: new Date('2020-01-01T00:00:00Z') },
    });
    await request(fixture.app.getHttpServer()).post('/auth/refresh')
      .send({ refreshToken: first.refreshToken }).expect(401);
    await request(fixture.app.getHttpServer()).post('/auth/refresh')
      .send({ refreshToken: third.refreshToken }).expect(401);
  });

  it('AC-4: rejects unknown, expired and revoked refresh tokens', async () => {
    const first = await register();
    await request(fixture.app.getHttpServer()).post('/auth/refresh')
      .send({ refreshToken: 'unknown' }).expect(401);
    const row = await prisma.refreshToken.update({
      where: { tokenHash: digest(first.refreshToken) },
      data: { expiresAt: new Date('2020-01-01T00:00:00Z') },
    });
    await request(fixture.app.getHttpServer()).post('/auth/refresh')
      .send({ refreshToken: first.refreshToken }).expect(401);
    await prisma.refreshToken.update({
      where: { id: row.id },
      data: { expiresAt: new Date('2100-01-01T00:00:00Z') },
    });
    await prisma.refreshFamily.update({ where: { id: row.familyId }, data: { revokedAt: new Date() } });
    await request(fixture.app.getHttpServer()).post('/auth/refresh')
      .send({ refreshToken: first.refreshToken }).expect(401);
  });

  it('AC-4: retains the token when issuing a successor fails', async () => {
    const first = await register();
    const spy = jest.spyOn(fixture.app.get(TokenService), 'issue').mockImplementationOnce(() => {
      throw new Error('issuance failed');
    });
    try {
      await request(fixture.app.getHttpServer()).post('/auth/refresh')
        .send({ refreshToken: first.refreshToken }).expect(500);
      const row = await prisma.refreshToken.findUniqueOrThrow({ where: { tokenHash: digest(first.refreshToken) } });
      expect(row.usedAt).toBeNull();
      expect(await prisma.refreshToken.count()).toBe(1);
    } finally {
      spy.mockRestore();
    }
    await request(fixture.app.getHttpServer()).post('/auth/refresh')
      .send({ refreshToken: first.refreshToken }).expect(200);
  });

  it('AC-4: uses the current account role when refreshing', async () => {
    const first = await register();
    await prisma.user.update({ where: { email: 'buyer@example.com' }, data: { role: 'ADMIN' } });
    const pair = TokenPairSchema.parse((await request(fixture.app.getHttpServer()).post('/auth/refresh')
      .send({ refreshToken: first.refreshToken }).expect(200)).body);
    const key = Buffer.from(process.env.JWT_ACCESS_SECRET ?? '', 'base64');
    expect(verify(pair.accessToken, key, { algorithms: ['HS256'] }))
      .toEqual(expect.objectContaining({ role: 'ADMIN' }));
  });

  it('AC-6: logout revokes one family and leaves another device and access JWT active', async () => {
    const first = await register();
    const second = TokenPairSchema.parse((await request(fixture.app.getHttpServer()).post('/auth/login')
      .send({ email: 'buyer@example.com', password: 'password1' }).expect(200)).body);
    const response = await request(fixture.app.getHttpServer()).post('/auth/logout')
      .send({ refreshToken: first.refreshToken }).expect(204);

    expect(response.text).toBe('');
    await request(fixture.app.getHttpServer()).post('/auth/refresh')
      .send({ refreshToken: first.refreshToken }).expect(401);
    await request(fixture.app.getHttpServer()).post('/auth/refresh')
      .send({ refreshToken: second.refreshToken }).expect(200);
    const key = Buffer.from(process.env.JWT_ACCESS_SECRET ?? '', 'base64');
    const claims = verify(first.accessToken, key, { algorithms: ['HS256'] });
    if (typeof claims === 'string' || claims.iat === undefined || claims.exp === undefined) {
      throw new Error('Expected JWT claims with expiry');
    }
    expect(claims.exp - claims.iat).toBe(900);
  });

  it('AC-6: logout accepts a used token, revokes its successor and is repeatable', async () => {
    const first = await register();
    const next = TokenPairSchema.parse((await request(fixture.app.getHttpServer()).post('/auth/refresh')
      .send({ refreshToken: first.refreshToken }).expect(200)).body);
    await request(fixture.app.getHttpServer()).post('/auth/logout')
      .send({ refreshToken: first.refreshToken }).expect(204);
    await request(fixture.app.getHttpServer()).post('/auth/logout')
      .send({ refreshToken: first.refreshToken }).expect(204);
    await request(fixture.app.getHttpServer()).post('/auth/refresh')
      .send({ refreshToken: next.refreshToken }).expect(401);
  });

  it('AC-6: logout rejects an unknown token', async () => {
    await request(fixture.app.getHttpServer()).post('/auth/logout')
      .send({ refreshToken: 'unknown' }).expect(401);
  });

});
