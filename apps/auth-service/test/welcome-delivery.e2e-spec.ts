import { randomUUID } from 'node:crypto';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from '@jest/globals';
import { QueueEvents, Worker } from 'bullmq';
import { EMAIL_QUEUE, WELCOME_EMAIL_JOB, WELCOME_JOB_OPTIONS } from '../src/jobs/queues';
import { createWelcomeSender, WelcomeEmailService, type WelcomeSender } from '../src/jobs/welcome-email.service';
import { createJobsFixture, type JobsFixture } from './jobs.fixture';
import { SMTP_PRIVATE_MARKER, startSmtpFixture } from './smtp.fixture';

describe('002 welcome delivery', () => {
  let fixture: JobsFixture;
  let smtp: Awaited<ReturnType<typeof startSmtpFixture>> | undefined;
  let sender: WelcomeSender | undefined;
  let events: QueueEvents | undefined;
  let worker: Worker | undefined;

  beforeAll(async () => {
    fixture = await createJobsFixture();
  }, 120000);

  beforeEach(async () => {
    await fixture.queue.obliterate({ force: true });
    await fixture.prisma.user.deleteMany();
    smtp = await startSmtpFixture();
    sender = createWelcomeSender(smtp.host, smtp.port, 'welcome@megatickets.test');
    const delivery = new WelcomeEmailService(fixture.prisma, sender);
    const connection = { host: fixture.redis.getHost(), port: fixture.redis.getPort(), maxRetriesPerRequest: null };
    events = new QueueEvents(EMAIL_QUEUE, { connection });
    events.on('error', () => undefined);
    await events.waitUntilReady();
    worker = new Worker(EMAIL_QUEUE, (job) => delivery.process(job), { connection, concurrency: 2 });
    worker.on('error', () => undefined);
    await worker.waitUntilReady();
  }, 15000);

  afterEach(async () => {
    try {
      await worker?.close();
    } finally {
      try {
        await events?.close();
      } finally {
        sender?.close();
        await smtp?.close();
        worker = undefined;
        events = undefined;
        sender = undefined;
        smtp = undefined;
      }
    }
  }, 20000);

  afterAll(async () => {
    await fixture?.close();
  }, 120000);

  function inbox() {
    if (!smtp) throw new Error('SMTP fixture is not running');
    return smtp;
  }

  function queueEvents(): QueueEvents {
    if (!events) throw new Error('Queue events are not running');
    return events;
  }

  async function makeReceipt() {
    const userId = randomUUID();
    const email = `${userId}@example.com`;
    await fixture.prisma.user.create({
      data: { id: userId, email, passwordHash: 'synthetic-private-hash', welcomeEmail: { create: {} } },
    });
    return { userId, email };
  }

  function submit(userId: string, jobId = `welcome-${userId}`) {
    return fixture.queue.add(WELCOME_EMAIL_JOB, { userId }, { ...WELCOME_JOB_OPTIONS, jobId });
  }

  it('002 AC-3: serializes concurrent sends and suppresses redelivery after job removal', async () => {
    const { userId, email } = await makeReceipt();
    const original = await submit(userId);
    const duplicate = await submit(userId);
    const concurrent = await submit(userId, `welcome-${userId}-concurrent`);

    expect(duplicate.id).toBe(original.id);
    await Promise.all([original, concurrent].map((job) => job.waitUntilFinished(queueEvents(), 10000)));
    expect(inbox().attempts).toBe(1);
    expect(inbox().accepted).toEqual([
      { recipients: [email], content: expect.stringContaining('Welcome to MegaTickets') },
    ]);
    const receipt = await fixture.prisma.welcomeEmail.findUniqueOrThrow({ where: { userId } });
    expect(receipt.state).toBe('SENT');
    expect(receipt.finishedAt).not.toBeNull();

    await original.remove();
    const redelivery = await submit(userId);
    await redelivery.waitUntilFinished(queueEvents(), 10000);
    expect(inbox().attempts).toBe(1);
    expect(inbox().accepted).toHaveLength(1);
  }, 20000);

  it('002 AC-3: retries a transient SMTP refusal and records a single acceptance', async () => {
    inbox().refuse(1);
    const { userId } = await makeReceipt();
    const job = await submit(userId);
    await job.waitUntilFinished(queueEvents(), 12000);

    expect(inbox().attempts).toBe(2);
    expect(inbox().accepted).toHaveLength(1);
    expect((await fixture.prisma.welcomeEmail.findUniqueOrThrow({ where: { userId } })).state).toBe('SENT');
    const completed = await fixture.queue.getJob(`welcome-${userId}`);
    expect(completed?.attemptsMade).toBe(2);
    expect(completed?.opts.backoff).toEqual({ type: 'exponential', delay: 1000 });
  }, 20000);

  it('002 AC-3: retains a sanitized failure after exactly five SMTP attempts', async () => {
    inbox().refuse(5);
    const { userId, email } = await makeReceipt();
    const job = await submit(userId);
    await expect(job.waitUntilFinished(queueEvents(), 35000)).rejects.toThrow(/^WELCOME_SMTP_ERROR$/);

    const failed = await fixture.queue.getJob(`welcome-${userId}`);
    expect(await failed?.getState()).toBe('failed');
    expect(failed?.attemptsMade).toBe(5);
    expect(failed?.data).toEqual({ userId });
    const receipt = await fixture.prisma.welcomeEmail.findUniqueOrThrow({ where: { userId } });
    expect(receipt.state).toBe('FAILED');
    expect(receipt.finishedAt).not.toBeNull();
    expect(inbox().attempts).toBe(5);
    expect(inbox().accepted).toHaveLength(0);
    const diagnostics = JSON.stringify([failed?.data, failed?.failedReason, failed?.stacktrace, fixture.auth.logs]);
    for (const privateValue of [SMTP_PRIVATE_MARKER, email, 'synthetic-private-hash']) {
      expect(diagnostics).not.toContain(privateValue);
    }
  }, 45000);
});
