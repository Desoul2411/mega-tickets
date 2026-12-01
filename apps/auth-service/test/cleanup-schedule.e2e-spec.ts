import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from '@jest/globals';
import { Queue } from 'bullmq';
import request from 'supertest';
import {
  CLEANUP_REFRESH_TOKENS_JOB,
  CLEANUP_SCHEDULER_ID,
  DEFAULT_CLEANUP_CRON,
  MAINTENANCE_QUEUE,
} from '../src/jobs/queues';
import { createJobsFixture, type JobsFixture } from './jobs.fixture';
import { startJobsProcess, waitFor } from './jobs-process.fixture';
import { startSmtpFixture } from './smtp.fixture';

describe('002 cleanup scheduler', () => {
  let fixture: JobsFixture;
  let smtp: Awaited<ReturnType<typeof startSmtpFixture>>;
  let maintenance: Queue;
  let first: Awaited<ReturnType<typeof startJobsProcess>> | undefined;
  let second: Awaited<ReturnType<typeof startJobsProcess>> | undefined;

  beforeAll(async () => {
    fixture = await createJobsFixture();
    smtp = await startSmtpFixture();
    maintenance = new Queue(MAINTENANCE_QUEUE, {
      connection: { host: fixture.redis.getHost(), port: fixture.redis.getPort(), maxRetriesPerRequest: 1 },
    });
    maintenance.on('error', () => undefined);
    await maintenance.waitUntilReady();
  }, 120000);

  afterAll(async () => {
    const results = await Promise.allSettled([
      first?.stop(),
      second?.stop(),
    ]);
    try {
      await maintenance?.close();
    } finally {
      try {
        await smtp?.close();
      } finally {
        await fixture?.close();
      }
    }
    expect(results.every((result) => result.status === 'fulfilled')).toBe(true);
  }, 120000);

  function start(cleanupCron?: string) {
    return startJobsProcess({
      redisHost: fixture.redis.getHost(),
      redisPort: fixture.redis.getPort(),
      smtpHost: smtp.host,
      smtpPort: smtp.port,
      cleanupCron,
    });
  }

  it('002 AC-4: maintains one UTC scheduler across replicas and restart and runs cleanup', async () => {
    first = await start();
    await waitFor(async () => (await maintenance.getJobScheduler(CLEANUP_SCHEDULER_ID))?.pattern === DEFAULT_CLEANUP_CRON, 30000);
    const daily = await maintenance.getJobScheduler(CLEANUP_SCHEDULER_ID);
    expect(daily).toEqual(expect.objectContaining({
      key: CLEANUP_SCHEDULER_ID,
      name: CLEANUP_REFRESH_TOKENS_JOB,
      pattern: '0 0 0 * * *',
      tz: 'UTC',
    }));
    expect(await maintenance.getJobSchedulersCount()).toBe(1);

    await first.stop();
    first = undefined;
    const shortCron = '*/2 * * * * *';
    first = await start(shortCron);
    second = await start(shortCron);
    await waitFor(async () => (await maintenance.getJobScheduler(CLEANUP_SCHEDULER_ID))?.pattern === shortCron, 30000);
    expect(await maintenance.getJobSchedulersCount()).toBe(1);
    expect(await maintenance.getJobScheduler(CLEANUP_SCHEDULER_ID)).toEqual(expect.objectContaining({
      key: CLEANUP_SCHEDULER_ID, pattern: shortCron, tz: 'UTC',
    }));

    await first.stop();
    first = await start(shortCron);
    await waitFor(async () => {
      const schedulers = await maintenance.getJobSchedulers();
      return schedulers.length === 1 && schedulers[0].key === CLEANUP_SCHEDULER_ID
        && schedulers[0].pattern === shortCron && schedulers[0].tz === 'UTC';
    }, 30000);

    const startedAt = Date.now();
    const secret = randomBytes(48).toString('base64url');
    const hash = createHash('sha256').update(secret).digest('hex');
    const ids = [randomUUID(), randomUUID(), randomUUID()];
    const families = [randomUUID(), randomUUID(), randomUUID()];
    await fixture.prisma.$transaction(async (tx) => {
      for (let index = 0; index < ids.length; index += 1) {
        await tx.user.create({ data: { id: ids[index], email: `${ids[index]}@example.com`, passwordHash: 'fixture' } });
        await tx.refreshFamily.create({
          data: {
            id: families[index],
            userId: ids[index],
            revokedAt: index === 1 ? new Date('2020-01-01T00:00:00Z') : null,
            tokens: {
              create: {
                tokenHash: index === 2 ? hash : createHash('sha256').update(randomUUID()).digest('hex'),
                expiresAt: index === 2 ? new Date('2100-01-01T00:00:00Z') : new Date('2020-01-01T00:00:00Z'),
              },
            },
          },
        });
      }
    });

    await waitFor(async () => {
      const completed = await maintenance.getJobs(['completed']);
      const actualOccurrence = completed.some((job) =>
        job.name === CLEANUP_REFRESH_TOKENS_JOB
        && job.id?.startsWith(`repeat:${CLEANUP_SCHEDULER_ID}:`)
        && (job.processedOn ?? 0) >= startedAt);
      return actualOccurrence && (await fixture.prisma.refreshFamily.count({ where: { id: { in: families.slice(0, 2) } } })) === 0;
    }, 30000);

    expect(await maintenance.getJobSchedulersCount()).toBe(1);
    expect(await fixture.prisma.user.count({ where: { id: { in: ids } } })).toBe(3);
    expect(await fixture.prisma.refreshFamily.findUnique({ where: { id: families[2] } })).not.toBeNull();
    expect(await fixture.prisma.refreshToken.count({ where: { familyId: { in: families.slice(0, 2) } } })).toBe(0);
    await request(second.url).post('/auth/refresh').send({ refreshToken: secret }).expect(200);
  }, 120000);
});
