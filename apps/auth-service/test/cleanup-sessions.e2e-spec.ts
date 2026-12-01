import { createHash, randomUUID } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from '@jest/globals';
import { TokenPairSchema } from '@mega/contracts';
import request from 'supertest';
import { RefreshCleanupService } from '../src/jobs/refresh-cleanup.service';
import { PrismaService } from '../src/prisma/prisma.service';
import { createFixture, type TestFixture } from './fixture';

const cutoff = new Date('2026-01-01T00:00:00Z');
const unexpired = new Date('2100-01-01T00:00:00Z');

function digest(secret: string): string {
  return createHash('sha256').update(secret).digest('hex');
}

describe('002 refresh cleanup', () => {
  let fixture: TestFixture;
  let prisma: PrismaService;
  let cleanup: RefreshCleanupService;

  beforeAll(async () => {
    fixture = await createFixture();
    prisma = fixture.app.get(PrismaService);
    cleanup = new RefreshCleanupService(prisma);
  }, 120000);

  async function clearSessions() {
    await prisma.refreshToken.deleteMany();
    await prisma.refreshFamily.deleteMany();
    await prisma.user.deleteMany();
  }

  beforeEach(clearSessions);

  afterAll(async () => {
    await fixture?.close();
  }, 120000);

  async function addExpiredFamily(revokedAt: Date | null = null) {
    const account = await prisma.user.create({
      data: { email: `${randomUUID()}@example.com`, passwordHash: 'fixture' },
    });
    return prisma.refreshFamily.create({
      data: {
        userId: account.id,
        revokedAt,
        tokens: { create: [{ tokenHash: digest(randomUUID()), expiresAt: cutoff }] },
      },
    });
  }

  async function register() {
    const response = await request(fixture.app.getHttpServer()).post('/auth/register')
      .send({ email: `${randomUUID()}@example.com`, password: 'password1' }).expect(201);
    return TokenPairSchema.parse(response.body);
  }

  function refresh(refreshToken: string) {
    return request(fixture.app.getHttpServer()).post('/auth/refresh').send({ refreshToken });
  }

  function logout(refreshToken: string) {
    return request(fixture.app.getHttpServer()).post('/auth/logout').send({ refreshToken });
  }

  it('002 AC-4: removes fully expired revoked and unrevoked families in multiple batches', async () => {
    await addExpiredFamily();
    await addExpiredFamily(cutoff);
    await addExpiredFamily();
    const active = await register();

    expect(await cleanup.run(cutoff, 1)).toEqual({ families: 3, tokens: 3 });
    expect(await cleanup.run(cutoff, 1)).toEqual({ families: 0, tokens: 0 });
    expect(await prisma.user.count()).toBe(4);
    expect(await prisma.refreshFamily.count()).toBe(1);
    expect(await prisma.refreshToken.count()).toBe(1);
    await refresh(active.refreshToken).expect(200);
  }, 20000);

  it('002 AC-5: preserves a used ancestor for detecting replay while the successor is live', async () => {
    const original = await register();
    const successor = TokenPairSchema.parse((await refresh(original.refreshToken).expect(200)).body);
    const independent = await register();
    const ancestor = await prisma.refreshToken.update({
      where: { tokenHash: digest(original.refreshToken) },
      data: { expiresAt: cutoff },
    });
    await addExpiredFamily();

    expect(await cleanup.run(cutoff, 1)).toEqual({ families: 1, tokens: 1 });
    expect(await prisma.refreshToken.count({ where: { familyId: ancestor.familyId } })).toBe(2);
    await refresh(original.refreshToken).expect(401);
    await refresh(successor.refreshToken).expect(401);
    await refresh(independent.refreshToken).expect(200);
  }, 20000);

  it('002 AC-6: repeats competing cleanup alongside refresh and logout', async () => {
    for (let round = 0; round < 3; round += 1) {
      await clearSessions();
      await addExpiredFamily();
      const renewing = await register();
      const leaving = await register();

      const [cleanups, renewed] = await Promise.all([
        Promise.allSettled(Array.from({ length: 8 }, () => cleanup.run(cutoff, 1))),
        refresh(renewing.refreshToken).expect(200),
        logout(leaving.refreshToken).expect(204),
      ]);
      const counts = cleanups.map((result) => {
        if (result.status === 'rejected') throw result.reason;
        return result.value;
      });
      expect(counts.reduce((sum, result) => sum + result.families, 0)).toBe(1);
      expect(counts.reduce((sum, result) => sum + result.tokens, 0)).toBe(1);
      expect(await prisma.user.count()).toBe(3);
      expect(await prisma.refreshToken.count()).toBe(3);
      expect(await prisma.refreshFamily.count()).toBe(2);
      await refresh(TokenPairSchema.parse(renewed.body).refreshToken).expect(200);
      await refresh(leaving.refreshToken).expect(401);
    }
  }, 60000);

  it('002 AC-6: skips a locked family and preserves its history after a live child commits', async () => {
    const family = await addExpiredFamily();
    await addExpiredFamily();
    let signalLocked: () => void = () => undefined;
    let release: () => void = () => undefined;
    const locked = new Promise<void>((resolve) => { signalLocked = resolve; });
    const released = new Promise<void>((resolve) => { release = resolve; });
    const holder = prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT "id" FROM "RefreshFamily" WHERE "id" = ${family.id}::uuid FOR UPDATE`;
      signalLocked();
      await released;
      await tx.refreshToken.create({
        data: { familyId: family.id, tokenHash: digest(randomUUID()), expiresAt: unexpired },
      });
    }, { timeout: 12000 });

    try {
      await Promise.race([locked, holder]);
      expect(await cleanup.run(cutoff, 1)).toEqual({ families: 1, tokens: 1 });
    } finally {
      release();
      await holder;
    }

    expect(await cleanup.run(cutoff, 1)).toEqual({ families: 0, tokens: 0 });
    expect(await prisma.refreshToken.count({ where: { familyId: family.id } })).toBe(2);
  }, 20000);
});
