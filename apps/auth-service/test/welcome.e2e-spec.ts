import { createHash, randomUUID } from 'node:crypto';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from '@jest/globals';
import { TokenPairSchema } from '@mega/contracts';
import request from 'supertest';
import { WELCOME_EMAIL_JOB, WELCOME_JOB_OPTIONS } from '../src/jobs/queues';
import { createJobsFixture, type JobsFixture } from './jobs.fixture';
import { startJobsProcess, startRedisGate, waitFor } from './jobs-process.fixture';
import { startSmtpFixture } from './smtp.fixture';

describe('002 welcome email from registration', () => {
  let fixture: JobsFixture;
  let smtp: Awaited<ReturnType<typeof startSmtpFixture>>;
  let service: Awaited<ReturnType<typeof startJobsProcess>> | undefined;
  let gate: Awaited<ReturnType<typeof startRedisGate>> | undefined;

  beforeAll(async () => {
    fixture = await createJobsFixture();
  }, 120000);

  beforeEach(async () => {
    await fixture.queue.obliterate({ force: true });
    await fixture.prisma.refreshToken.deleteMany();
    await fixture.prisma.refreshFamily.deleteMany();
    await fixture.prisma.user.deleteMany();
    smtp = await startSmtpFixture();
  });

  afterEach(async () => {
    try {
      await service?.stop();
    } finally {
      try {
        await gate?.close();
      } finally {
        await smtp?.close();
        service = undefined;
        gate = undefined;
      }
    }
  }, 45000);

  afterAll(async () => {
    await fixture?.close();
  }, 120000);

  async function start() {
    service = await startJobsProcess({
      redisHost: gate?.host ?? fixture.redis.getHost(),
      redisPort: gate?.port ?? fixture.redis.getPort(),
      smtpHost: smtp.host,
      smtpPort: smtp.port,
    });
    return service;
  }

  async function register(url: string) {
    const input = { email: `${randomUUID()}@example.com`, password: 'password1' };
    const response = await request(url).post('/auth/register').send(input).expect(201);
    const pair = TokenPairSchema.parse(response.body);
    const user = await fixture.prisma.user.findUniqueOrThrow({ where: { email: input.email } });
    return { user, input, pair };
  }

  it('002 AC-1 and AC-3: decouples signup from delivery and handles duplicate scheduling', async () => {
    await fixture.queue.pause();
    const app = await start();
    const { user, input, pair } = await register(app.url);
    const jobId = `welcome-${user.id}`;
    await waitFor(async () => Boolean(await fixture.queue.getJob(jobId)), 18000);
    expect((await fixture.queue.getJob(jobId))?.data).toEqual({ userId: user.id });
    expect(smtp.attempts).toBe(0);

    await request(app.url).post('/auth/register').send(input).expect(409);
    await request(app.url).post('/auth/login').send(input).expect(200);
    await fixture.queue.add(WELCOME_EMAIL_JOB, { userId: user.id }, { ...WELCOME_JOB_OPTIONS, jobId });
    expect(await fixture.prisma.welcomeEmail.count()).toBe(1);
    expect(await fixture.queue.getWaitingCount()).toBe(1);

    await fixture.queue.resume();
    const completed = () => fixture.queue.getJobState(jobId).then((state) => state === 'completed');
    await waitFor(completed, 18000);
    expect(smtp.accepted).toEqual([
      { recipients: [input.email], content: expect.stringContaining('Welcome to MegaTickets') },
    ]);
    expect((await fixture.prisma.welcomeEmail.findUniqueOrThrow({ where: { userId: user.id } })).state)
      .toBe('SENT');

    await fixture.queue.remove(jobId);
    await fixture.queue.add(WELCOME_EMAIL_JOB, { userId: user.id }, { ...WELCOME_JOB_OPTIONS, jobId });
    await waitFor(completed, 18000);
    expect(smtp.attempts).toBe(1);
    const diagnostics = app.logs.join('\n');
    const tokenHash = createHash('sha256').update(pair.refreshToken).digest('hex');
    for (const value of [input.email, input.password, user.passwordHash, pair.accessToken, pair.refreshToken, tokenHash]) {
      expect(diagnostics).not.toContain(value);
    }
  }, 90000);

  it('002 AC-2: recovers a pending welcome email after restarting with Redis unreachable', async () => {
    gate = await startRedisGate(fixture.redis.getHost(), fixture.redis.getPort());
    const first = await start();
    const { user, input } = await register(first.url);
    const where = { userId: user.id };
    expect((await fixture.prisma.welcomeEmail.findUniqueOrThrow({ where })).state).toBe('PENDING');

    await first.stop();
    service = undefined;
    const restarted = await start();
    await request(restarted.url).get('/health').expect(200);
    await waitFor(async () => {
      const receipt = await fixture.prisma.welcomeEmail.findUniqueOrThrow({ where });
      return receipt.state === 'PENDING' && receipt.nextDispatchAt.getTime() > Date.now();
    }, 18000);
    expect(await fixture.queue.getJob(`welcome-${user.id}`)).toBeUndefined();
    expect(smtp.attempts).toBe(0);

    gate.setOpen(true);
    // Expire the observed lease so the real relay can retry without a wall-clock wait.
    await fixture.prisma.welcomeEmail.update({ where, data: { nextDispatchAt: new Date(0) } });

    await waitFor(async () => {
      const receipt = await fixture.prisma.welcomeEmail.findUniqueOrThrow({ where });
      return receipt.state === 'SENT';
    }, 18000);
    expect(await fixture.prisma.user.count()).toBe(1);
    expect(smtp.accepted.map((mail) => mail.recipients)).toEqual([[input.email]]);
    expect(smtp.attempts).toBe(1);
    expect([...first.logs, ...restarted.logs].join('\n')).not.toContain(input.email);
  }, 140000);
});
