import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { ConfigService } from '@nestjs/config';
import { PrismaService } from '../prisma/prisma.service';
import { JobsRuntimeService, type JobsRuntimeDependencies } from './jobs-runtime.service';
import {
  CLEANUP_REFRESH_TOKENS_JOB,
  CLEANUP_SCHEDULER_ID,
  DEFAULT_CLEANUP_CRON,
  EMAIL_QUEUE,
  MAINTENANCE_QUEUE,
  RELAY_INTERVAL_MS,
  WELCOME_EMAIL_JOB,
} from './queues';

function makeHarness(enabled = true, cron = DEFAULT_CLEANUP_CRON) {
  const config = new ConfigService({
    AUTH_JOBS_ENABLED: enabled,
    REDIS_HOST: '127.0.0.1',
    REDIS_PORT: 6379,
    SMTP_HOST: '127.0.0.1',
    SMTP_PORT: 1025,
    SMTP_FROM: 'welcome@megatickets.test',
    REFRESH_CLEANUP_CRON: cron,
  });
  const prisma = new PrismaService(new ConfigService({ DATABASE_URL: 'postgresql://unused' }));
  const sender = { send: jest.fn(async () => undefined), close: jest.fn() };
  const relay = {
    runOnce: jest.fn(async () => ({ claimed: 0, failed: 0 })),
    cancel: jest.fn(),
  };
  const worker = {
    pause: jest.fn(async () => undefined),
    disconnect: jest.fn(),
    close: jest.fn(async () => undefined),
  };
  const scheduler = {
    upsert: jest.fn<ReturnType<JobsRuntimeDependencies['createScheduler']>['upsert']>()
      .mockResolvedValue(undefined),
    disconnect: jest.fn(),
    close: jest.fn(async () => undefined),
  };
  const dependencies = {
    createSender: jest.fn(() => sender),
    createRelay: jest.fn(() => relay),
    createWorker: jest.fn<JobsRuntimeDependencies['createWorker']>(() => worker),
    createScheduler: jest.fn(() => scheduler),
    send: jest.fn<JobsRuntimeDependencies['send']>().mockResolvedValue(undefined),
    cleanup: jest.fn(async () => ({ families: 0, tokens: 0 })),
  } satisfies JobsRuntimeDependencies;
  const runtime = new JobsRuntimeService(config, prisma, dependencies);
  return { runtime, prisma, dependencies, scheduler, worker, relay, sender };
}

describe('002 jobs runtime', () => {
  let harness: ReturnType<typeof makeHarness> | undefined;

  beforeEach(() => {
    jest.useFakeTimers();
  });

  afterEach(async () => {
    try {
      await harness?.runtime.onModuleDestroy();
      await harness?.prisma.$disconnect();
    } finally {
      harness = undefined;
      jest.useRealTimers();
    }
  });

  it('002 AC-1: leaves Redis and SMTP idle when jobs are disabled', async () => {
    harness = makeHarness(false);
    harness.runtime.onModuleInit();
    await jest.advanceTimersByTimeAsync(RELAY_INTERVAL_MS * 2);
    const { createWorker, createRelay, createScheduler, createSender } = harness.dependencies;
    expect(createWorker).not.toHaveBeenCalled();
    expect(createRelay).not.toHaveBeenCalled();
    expect(createScheduler).not.toHaveBeenCalled();
    expect(createSender).not.toHaveBeenCalled();
  });

  it.each([DEFAULT_CLEANUP_CRON, '*/5 * * * * *'])(
    '002 AC-4: registers a stable scheduler in UTC for cron %s',
    async (cron) => {
      harness = makeHarness(true, cron);
      harness.runtime.onModuleInit();
      await jest.advanceTimersByTimeAsync(0);
      const maintenance = harness.dependencies.createWorker.mock.calls.find(([name]) => name === MAINTENANCE_QUEUE);
      if (!maintenance) throw new Error('Maintenance worker was not created');
      maintenance[2]();
      await jest.advanceTimersByTimeAsync(RELAY_INTERVAL_MS);
      expect(harness.scheduler.upsert).toHaveBeenCalledWith(
        CLEANUP_SCHEDULER_ID,
        { pattern: cron, tz: 'UTC' },
        { name: CLEANUP_REFRESH_TOKENS_JOB, data: {} },
      );
    },
  );

  it('002 AC-2: avoids overlapping relay passes and cancels an active pass during shutdown', async () => {
    harness = makeHarness();
    let release: (value: { claimed: number; failed: number }) => void = () => undefined;
    const blocked = new Promise<{ claimed: number; failed: number }>((resolve) => { release = resolve; });
    harness.relay.runOnce.mockReturnValueOnce(blocked);
    harness.relay.cancel.mockImplementation(() => { release({ claimed: 0, failed: 0 }); });

    harness.runtime.onModuleInit();
    await jest.advanceTimersByTimeAsync(RELAY_INTERVAL_MS * 3);
    expect(harness.relay.runOnce).toHaveBeenCalledTimes(1);

    await harness.runtime.onModuleDestroy();
    await jest.advanceTimersByTimeAsync(RELAY_INTERVAL_MS * 3);
    expect(harness.relay.cancel).toHaveBeenCalled();
    expect(harness.relay.runOnce).toHaveBeenCalledTimes(1);
    expect(harness.worker.close).toHaveBeenCalled();
    expect(harness.sender.close).toHaveBeenCalled();
  });

  it('002 AC-4: disconnects a stalled scheduler and retries registration', async () => {
    harness = makeHarness();
    let resolveStalled: () => void = () => undefined;
    const stalled = new Promise<void>((resolve) => { resolveStalled = resolve; });
    harness.scheduler.upsert.mockReturnValueOnce(stalled);
    harness.scheduler.disconnect.mockImplementation(resolveStalled);

    harness.runtime.onModuleInit();
    await jest.advanceTimersByTimeAsync(0);
    const maintenance = harness.dependencies.createWorker.mock.calls.find(([name]) => name === MAINTENANCE_QUEUE);
    if (!maintenance) throw new Error('Maintenance worker was not created');
    maintenance[2]();
    await jest.advanceTimersByTimeAsync(RELAY_INTERVAL_MS * 6);

    expect(harness.scheduler.disconnect).toHaveBeenCalled();
    expect(harness.scheduler.upsert.mock.calls.length).toBeGreaterThanOrEqual(2);
    expect(harness.scheduler.close).toHaveBeenCalled();
  });

  it('002 AC-2: drains a valid job acquired just before the worker pauses', async () => {
    harness = makeHarness();
    let finishDelivery: () => void = () => undefined;
    const delivery = new Promise<void>((resolve) => { finishDelivery = resolve; });
    harness.dependencies.send.mockReturnValueOnce(delivery);
    harness.runtime.onModuleInit();
    await jest.advanceTimersByTimeAsync(0);
    const email = harness.dependencies.createWorker.mock.calls.find(([name]) => name === EMAIL_QUEUE);
    if (!email) throw new Error('Email worker was not created');

    harness.worker.pause.mockImplementationOnce(async () => {
      void email[1]({
        id: 'welcome-fixture',
        name: WELCOME_EMAIL_JOB,
        data: { userId: '550e8400-e29b-41d4-a716-446655440000' },
        attemptsMade: 0,
      }).catch(() => undefined);
    });
    const shuttingDown = harness.runtime.onModuleDestroy();
    try {
      await jest.advanceTimersByTimeAsync(0);
      expect(harness.dependencies.send).toHaveBeenCalledTimes(1);
      expect(harness.sender.close).not.toHaveBeenCalled();
    } finally {
      finishDelivery();
      await shuttingDown;
    }
    expect(harness.worker.close).toHaveBeenCalled();
    expect(harness.sender.close).toHaveBeenCalled();
  });
});
