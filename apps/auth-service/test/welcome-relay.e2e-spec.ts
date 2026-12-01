import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from '@jest/globals';
import { QueueEvents, Worker } from 'bullmq';
import { EMAIL_QUEUE, WELCOME_EMAIL_JOB } from '../src/jobs/queues';
import {
  createWelcomeRelayProducer,
  WelcomeRelayService,
  type RelayProducer,
} from '../src/jobs/welcome-relay.service';
import { createJobsFixture, type JobsFixture } from './jobs.fixture';

describe('002 welcome relay', () => {
  let fixture: JobsFixture;

  beforeAll(async () => {
    fixture = await createJobsFixture();
  }, 120000);

  beforeEach(async () => {
    await fixture.queue.obliterate({ force: true });
    await fixture.prisma.refreshToken.deleteMany();
    await fixture.prisma.refreshFamily.deleteMany();
    await fixture.prisma.user.deleteMany();
  });

  afterAll(async () => {
    await fixture?.close();
  }, 120000);

  function relay(): WelcomeRelayService {
    return new WelcomeRelayService(
      fixture.prisma,
      () => createWelcomeRelayProducer(fixture.redis.getHost(), fixture.redis.getPort()),
    );
  }

  async function makeReceipt(nextDispatchAt = new Date('2020-01-01T00:00:00Z')): Promise<string> {
    const id = randomUUID();
    await fixture.prisma.user.create({
      data: {
        id,
        email: `${id}@example.com`,
        passwordHash: 'fixture',
        welcomeEmail: { create: { nextDispatchAt } },
      },
    });
    return id;
  }

  it('002 AC-1 and AC-3: repeated dispatch creates one stable job with the approved options', async () => {
    const userId = await makeReceipt();
    expect(await relay().runOnce()).toEqual({ claimed: 1, failed: 0 });
    await fixture.prisma.welcomeEmail.update({ where: { userId }, data: { nextDispatchAt: new Date(0) } });
    expect(await relay().runOnce()).toEqual({ claimed: 1, failed: 0 });
    const jobs = await fixture.queue.getJobs(['waiting', 'active', 'delayed', 'completed', 'failed']);

    expect(jobs).toHaveLength(1);
    expect(jobs[0].id).toBe(`welcome-${userId}`);
    expect(jobs[0].name).toBe(WELCOME_EMAIL_JOB);
    expect(jobs[0].data).toEqual({ userId });
    expect(jobs[0].opts).toEqual(expect.objectContaining({
      attempts: 5,
      backoff: { type: 'exponential', delay: 1000 },
      removeOnComplete: { age: 86400 },
      removeOnFail: { age: 2592000 },
    }));
  });

  it('002 AC-2: a failed add remains pending and is retried after its lease expires', async () => {
    const userId = await makeReceipt();
    const failed: RelayProducer = {
      getJob: async () => undefined,
      add: async () => { throw new Error('synthetic redis failure'); },
      disconnect: () => undefined,
      close: async () => undefined,
    };
    expect(await new WelcomeRelayService(fixture.prisma, () => failed).runOnce()).toEqual({ claimed: 1, failed: 1 });
    const receipt = await fixture.prisma.welcomeEmail.findUniqueOrThrow({ where: { userId } });
    expect(receipt.state).toBe('PENDING');
    expect(receipt.nextDispatchAt.getTime()).toBeGreaterThan(Date.now());
    expect(await fixture.queue.getJob(`welcome-${userId}`)).toBeUndefined();

    await fixture.prisma.welcomeEmail.update({ where: { userId }, data: { nextDispatchAt: new Date(0) } });
    expect(await relay().runOnce()).toEqual({ claimed: 1, failed: 0 });
    expect(await fixture.queue.getJob(`welcome-${userId}`)).toBeDefined();
  });

  it('002 AC-2: an unavailable Redis producer fails boundedly and the next pass recovers', async () => {
    const userId = await makeReceipt();
    const unavailable = new WelcomeRelayService(fixture.prisma, () => createWelcomeRelayProducer('127.0.0.1', 1));
    const started = Date.now();

    expect(await unavailable.runOnce()).toEqual({ claimed: 1, failed: 1 });
    expect(Date.now() - started).toBeLessThan(10000);
    expect((await fixture.prisma.welcomeEmail.findUniqueOrThrow({ where: { userId } })).state).toBe('PENDING');

    await fixture.prisma.welcomeEmail.update({ where: { userId }, data: { nextDispatchAt: new Date(0) } });
    expect(await relay().runOnce()).toEqual({ claimed: 1, failed: 0 });
    expect(await fixture.queue.getJob(`welcome-${userId}`)).toBeDefined();
  }, 15000);

  it('002 AC-2: a later due receipt is reached while older rows are locked', async () => {
    const older = await Promise.all(Array.from({ length: 25 }, () => makeReceipt()));
    const later = await makeReceipt(new Date('2021-01-01T00:00:00Z'));
    let release: () => void = () => undefined;
    let acquired: () => void = () => undefined;
    const released = new Promise<void>((resolve) => { release = resolve; });
    const locked = new Promise<void>((resolve) => { acquired = resolve; });
    const holder = fixture.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT "userId" FROM "WelcomeEmail" WHERE "userId" <> ${later}::uuid FOR UPDATE`;
      acquired();
      await released;
    }, { timeout: 15000 });

    try {
      await locked;
      expect(older).toHaveLength(25);
      expect(await relay().runOnce()).toEqual({ claimed: 1, failed: 0 });
      expect(await fixture.queue.getJob(`welcome-${later}`)).toBeDefined();
    } finally {
      release();
      await holder;
    }
  }, 30000);

  it('002 AC-1: two concurrent relays create one job for the same receipt', async () => {
    const userId = await makeReceipt();
    const counts = await Promise.all([relay().runOnce(), relay().runOnce()]);
    expect(counts.reduce((sum, result) => sum + result.claimed, 0)).toBe(1);
    expect(counts.every((result) => result.failed === 0)).toBe(true);
    expect(await fixture.queue.getJobCounts('waiting', 'active', 'delayed', 'failed', 'completed'))
      .toEqual(expect.objectContaining({ waiting: 1, active: 0, delayed: 0, failed: 0, completed: 0 }));
    expect(await fixture.queue.getJob(`welcome-${userId}`)).toBeDefined();
  });

  it('002 AC-3: retained failed jobs set the receipt FAILED without resetting attempts', async () => {
    const userId = await makeReceipt();
    const connection = { host: fixture.redis.getHost(), port: fixture.redis.getPort(), maxRetriesPerRequest: null };
    const events = new QueueEvents(EMAIL_QUEUE, { connection });
    events.on('error', () => undefined);
    const worker = new Worker(EMAIL_QUEUE, async () => { throw new Error('synthetic failure'); }, { connection });
    worker.on('error', () => undefined);
    try {
      await events.waitUntilReady();
      await worker.waitUntilReady();
      const job = await fixture.queue.add(WELCOME_EMAIL_JOB, { userId }, {
        jobId: `welcome-${userId}`, attempts: 1, removeOnFail: false,
      });
      await expect(job.waitUntilFinished(events, 10000)).rejects.toThrow();
      await worker.close();
      const failed = await fixture.queue.getJob(`welcome-${userId}`);
      expect(await failed?.getState()).toBe('failed');
      expect(failed?.attemptsMade).toBe(1);

      expect(await relay().runOnce()).toEqual({ claimed: 1, failed: 0 });
      const receipt = await fixture.prisma.welcomeEmail.findUniqueOrThrow({ where: { userId } });
      const after = await fixture.queue.getJob(`welcome-${userId}`);
      expect(receipt.state).toBe('FAILED');
      expect(receipt.finishedAt).not.toBeNull();
      expect(await after?.getState()).toBe('failed');
      expect(after?.attemptsMade).toBe(1);
    } finally {
      await worker.close();
      await events.close();
    }
  }, 30000);
});
