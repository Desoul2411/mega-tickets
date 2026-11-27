import { createHash } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from '@jest/globals';
import { TokenPairSchema } from '@mega/contracts';
import request from 'supertest';
import { PrismaService } from '../src/prisma/prisma.service';
import { createFixture, type TestFixture } from './fixture';

describe('concurrent requests', () => {
  let fixture: TestFixture;
  let prisma: PrismaService;

  beforeAll(async () => {
    fixture = await createFixture();
    prisma = fixture.app.get(PrismaService);
  }, 120000);

  async function clear(): Promise<void> {
    await prisma.refreshToken.deleteMany();
    await prisma.refreshFamily.deleteMany();
    await prisma.user.deleteMany();
  }

  beforeEach(clear);

  afterAll(async () => {
    await fixture?.close();
  }, 120000);

  it('AC-2: concurrent case-variant registrations create exactly one account', async () => {
    for (const callers of [2, 10, 10, 10]) {
      await clear();
      const results = await Promise.allSettled(
        Array.from({ length: callers }, (_, index) => request(fixture.app.getHttpServer())
          .post('/auth/register')
          .send({ email: index % 2 === 0 ? 'Buyer@example.com' : 'BUYER@example.com', password: 'password1' })),
      );
      const statuses = results.map((result) => {
        if (result.status === 'rejected') throw result.reason;
        return result.value.status;
      });
      expect(statuses.filter((status) => status === 201)).toHaveLength(1);
      expect(statuses.filter((status) => status === 409)).toHaveLength(callers - 1);
      expect(await prisma.user.count()).toBe(1);
      expect(await prisma.user.findUnique({ where: { email: 'buyer@example.com' } })).not.toBeNull();
      expect(await prisma.refreshFamily.count()).toBe(1);
      expect(await prisma.refreshToken.count()).toBe(1);
    }
  }, 120000);

  it('AC-5: concurrent renewals revoke the successor and leave another session usable', async () => {
    for (const callers of [2, 10, 10, 10]) {
      await clear();
      const first = TokenPairSchema.parse((await request(fixture.app.getHttpServer()).post('/auth/register')
        .send({ email: 'buyer@example.com', password: 'password1' }).expect(201)).body);
      const other = TokenPairSchema.parse((await request(fixture.app.getHttpServer()).post('/auth/login')
        .send({ email: 'buyer@example.com', password: 'password1' }).expect(200)).body);
      const oldHash = createHash('sha256').update(first.refreshToken).digest('hex');
      const old = await prisma.refreshToken.findUniqueOrThrow({ where: { tokenHash: oldHash } });
      const results = await Promise.allSettled(
        Array.from({ length: callers }, () => request(fixture.app.getHttpServer())
          .post('/auth/refresh').send({ refreshToken: first.refreshToken })),
      );
      const responses = results.map((result) => {
        if (result.status === 'rejected') throw result.reason;
        return result.value;
      });
      const successes = responses.filter((response) => response.status === 200);
      expect(successes).toHaveLength(1);
      expect(responses.filter((response) => response.status === 401)).toHaveLength(callers - 1);
      const successor = TokenPairSchema.parse(successes[0].body);
      const successorHash = createHash('sha256').update(successor.refreshToken).digest('hex');
      const family = await prisma.refreshFamily.findUniqueOrThrow({
        where: { id: old.familyId },
        include: { tokens: true },
      });
      expect(family.revokedAt).not.toBeNull();
      expect(family.tokens).toHaveLength(2);
      expect(family.tokens.some((token) => token.tokenHash === successorHash)).toBe(true);
      await request(fixture.app.getHttpServer()).post('/auth/refresh')
        .send({ refreshToken: successor.refreshToken }).expect(401);
      await request(fixture.app.getHttpServer()).post('/auth/refresh')
        .send({ refreshToken: other.refreshToken }).expect(200);
    }
  }, 120000);
});
