import { Inject, Injectable, Logger, Optional, type OnModuleDestroy, type OnModuleInit } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Queue, UnrecoverableError, Worker, type Job } from 'bullmq';
import Redis from 'ioredis';
import { PrismaService } from '../prisma/prisma.service';
import {
  CLEANUP_REFRESH_TOKENS_JOB,
  CLEANUP_SCHEDULER_ID,
  CLEANUP_TIMEZONE,
  DEFAULT_CLEANUP_CRON,
  EMAIL_QUEUE,
  MAINTENANCE_QUEUE,
  RELAY_INTERVAL_MS,
  WELCOME_EMAIL_JOB,
} from './queues';
import { RefreshCleanupService, type CleanupResult } from './refresh-cleanup.service';
import { createWelcomeSender, WelcomeEmailService, type WelcomeSender } from './welcome-email.service';
import { createWelcomeRelayProducer, WelcomeRelayService, type RelayResult } from './welcome-relay.service';

const PRODUCER_TIMEOUT_MS = 2000;
const SHUTDOWN_TIMEOUT_MS = 15000;
const ERROR_LOG_INTERVAL_MS = 60000;

export const JOBS_RUNTIME_DEPENDENCIES = Symbol('JOBS_RUNTIME_DEPENDENCIES');

export type RuntimeJob = Pick<Job<unknown>, 'id' | 'name' | 'data' | 'attemptsMade'>;

export interface RuntimeWorker {
  pause(): Promise<void>;
  close(): Promise<void>;
  disconnect(): void;
}

export interface SchedulerProducer {
  upsert(
    id: string,
    repeat: { pattern: string; tz: string },
    template: { name: string; data: Record<string, never> },
  ): Promise<void>;
  disconnect(): void;
  close(): Promise<void>;
}

export interface JobsRuntimeDependencies {
  createSender(): WelcomeSender;
  createRelay(): { runOnce(): Promise<RelayResult>; cancel(): void };
  createWorker(
    queueName: string,
    processor: (job: RuntimeJob) => Promise<void>,
    onReady: () => void,
    onError: () => void,
  ): RuntimeWorker;
  createScheduler(): SchedulerProducer;
  send(sender: WelcomeSender, job: RuntimeJob): Promise<void>;
  cleanup(signal: AbortSignal): Promise<CleanupResult>;
}

function productionDependencies(config: ConfigService, prisma: PrismaService): JobsRuntimeDependencies {
  const host = config.getOrThrow<string>('REDIS_HOST');
  const port = config.getOrThrow<number>('REDIS_PORT');
  const cleanup = new RefreshCleanupService(prisma);

  return {
    createSender: () => createWelcomeSender(
      config.getOrThrow<string>('SMTP_HOST'),
      config.getOrThrow<number>('SMTP_PORT'),
      config.getOrThrow<string>('SMTP_FROM'),
    ),
    createRelay: () => new WelcomeRelayService(prisma, () => createWelcomeRelayProducer(host, port)),
    createWorker(queueName, processor, onReady, onError) {
      // Let BullMQ wait for the ready event across retries when Redis is offline at startup.
      const connection = new Redis({ host, port, maxRetriesPerRequest: null });
      connection.on('error', onError);
      connection.on('ready', onReady);
      let worker: Worker;
      try {
        worker = new Worker(queueName, processor, { connection, autorun: false, concurrency: 1 });
        worker.on('error', onError);
        void worker.run().catch(onError);
      } catch (error) {
        connection.disconnect();
        throw error;
      }
      return {
        pause: () => worker.pause(true),
        close: async () => {
          try {
            await worker.close();
          } finally {
            connection.disconnect();
          }
        },
        disconnect: () => {
          connection.disconnect();
          void worker.disconnect().catch(() => undefined);
        },
      };
    },
    createScheduler() {
      const connection = new Redis({
        host,
        port,
        lazyConnect: true,
        enableOfflineQueue: false,
        maxRetriesPerRequest: 1,
        connectTimeout: PRODUCER_TIMEOUT_MS,
        commandTimeout: PRODUCER_TIMEOUT_MS,
        retryStrategy: () => null,
      });
      connection.on('error', () => undefined);
      let queue: Queue;
      try {
        queue = new Queue(MAINTENANCE_QUEUE, { connection, skipMetasUpdate: true });
        queue.on('error', () => undefined);
      } catch (error) {
        connection.disconnect();
        throw error;
      }
      return {
        async upsert(id, repeat, template) {
          await queue.upsertJobScheduler(id, repeat, template);
        },
        disconnect: () => connection.disconnect(),
        close: () => queue.close(),
      };
    },
    send: (sender, job) => new WelcomeEmailService(prisma, sender).process(job),
    cleanup: async (signal) => {
      try {
        return await cleanup.run(new Date(), undefined, signal);
      } catch {
        throw new Error('REFRESH_CLEANUP_FAILED');
      }
    },
  };
}

@Injectable()
export class JobsRuntimeService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(JobsRuntimeService.name);
  private readonly abort = new AbortController();
  private readonly activeJobs = new Set<Promise<void>>();
  private dependencies?: JobsRuntimeDependencies;
  private sender?: WelcomeSender;
  private relay?: ReturnType<JobsRuntimeDependencies['createRelay']>;
  private emailWorker?: RuntimeWorker;
  private maintenanceWorker?: RuntimeWorker;
  private scheduler?: SchedulerProducer;
  private relayTimer?: ReturnType<typeof setTimeout>;
  private schedulerTimer?: ReturnType<typeof setTimeout>;
  private relayFlight?: Promise<void>;
  private schedulerFlight?: Promise<void>;
  private scheduleReady = false;
  private stopped = false;
  private lastErrorLog = -Infinity;

  constructor(
    private readonly config: ConfigService,
    private readonly prisma: PrismaService,
    @Optional() @Inject(JOBS_RUNTIME_DEPENDENCIES) private readonly supplied?: JobsRuntimeDependencies,
  ) {}

  onModuleInit(): void {
    if (!this.config.get<boolean>('AUTH_JOBS_ENABLED', false)) return;
    this.dependencies = this.supplied ?? productionDependencies(this.config, this.prisma);
    this.startWorkers();
    this.startRelayPass();
    this.startSchedulerPass();
  }

  private reportError(): void {
    const now = Date.now();
    if (now - this.lastErrorLog >= ERROR_LOG_INTERVAL_MS) {
      this.lastErrorLog = now;
      this.logger.warn('Background job infrastructure error');
    }
  }

  private startWorkers(): void {
    if (this.stopped || !this.dependencies) return;
    try {
      this.sender ??= this.dependencies.createSender();
      this.relay ??= this.dependencies.createRelay();
      const ready = (): void => {
        if (this.stopped) return;
        this.scheduleReady = false;
        this.startSchedulerPass();
      };
      const error = (): void => this.reportError();
      this.emailWorker ??= this.dependencies.createWorker(
        EMAIL_QUEUE,
        (job) => this.runJob(job, WELCOME_EMAIL_JOB),
        ready,
        error,
      );
      this.maintenanceWorker ??= this.dependencies.createWorker(
        MAINTENANCE_QUEUE,
        (job) => this.runJob(job, CLEANUP_REFRESH_TOKENS_JOB),
        ready,
        error,
      );
    } catch {
      this.reportError();
    }
  }

  private runJob(job: RuntimeJob, name: string): Promise<void> {
    if (!this.dependencies || !this.sender || job.name !== name) {
      return Promise.reject(new UnrecoverableError('INVALID_BACKGROUND_JOB'));
    }
    const dependencies = this.dependencies;
    const sender = this.sender;
    const jobId = typeof job.id === 'string'
      && /^(?:welcome-[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}|repeat:cleanup-refresh-tokens-daily:[0-9]+)$/i.test(job.id)
      ? job.id
      : 'unavailable';
    const attempt = Number.isSafeInteger(job.attemptsMade) && job.attemptsMade >= 0
      ? job.attemptsMade + 1
      : 1;
    const label = `job=${name} id=${jobId} attempt=${attempt}`;
    const work = (async () => {
      this.logger.log(`${label} status=started`);
      try {
        if (name === WELCOME_EMAIL_JOB) {
          await dependencies.send(sender, job);
          this.logger.log(`${label} status=completed`);
        } else {
          const counts = await dependencies.cleanup(this.abort.signal);
          this.logger.log(`${label} status=completed families=${counts.families} tokens=${counts.tokens}`);
        }
      } catch (error) {
        this.logger.warn(`${label} status=failed`);
        throw error;
      }
    })();
    this.activeJobs.add(work);
    void work.finally(() => this.activeJobs.delete(work)).catch(() => undefined);
    return work;
  }

  private startRelayPass(): void {
    if (this.stopped || this.relayFlight) return;
    this.startWorkers();
    const flight = (async () => {
      try {
        const result = await this.relay?.runOnce();
        if (result && result.failed > 0) this.reportError();
      } catch {
        this.reportError();
      }
    })();
    this.relayFlight = flight;
    void flight.finally(() => {
      this.relayFlight = undefined;
      if (!this.stopped) this.relayTimer = setTimeout(() => this.startRelayPass(), RELAY_INTERVAL_MS);
    }).catch(() => this.reportError());
  }

  private startSchedulerPass(): void {
    if (this.stopped || this.schedulerFlight) return;
    if (this.schedulerTimer) {
      clearTimeout(this.schedulerTimer);
      this.schedulerTimer = undefined;
    }
    const flight = this.upsertSchedule();
    this.schedulerFlight = flight;
    void flight.finally(() => {
      this.schedulerFlight = undefined;
      if (!this.stopped && !this.scheduleReady) {
        this.schedulerTimer = setTimeout(() => this.startSchedulerPass(), RELAY_INTERVAL_MS);
      }
    }).catch(() => this.reportError());
  }

  private async upsertSchedule(): Promise<void> {
    if (!this.dependencies || this.scheduleReady) return;
    let timeout: ReturnType<typeof setTimeout> | undefined;
    try {
      this.scheduler = this.dependencies.createScheduler();
      const scheduler = this.scheduler;
      await Promise.race([
        scheduler.upsert(
          CLEANUP_SCHEDULER_ID,
          { pattern: this.config.get<string>('REFRESH_CLEANUP_CRON', DEFAULT_CLEANUP_CRON), tz: CLEANUP_TIMEZONE },
          { name: CLEANUP_REFRESH_TOKENS_JOB, data: {} },
        ),
        new Promise<never>((_, reject) => {
          timeout = setTimeout(() => {
            reject(new Error('Scheduler deadline exceeded'));
            scheduler.disconnect();
          }, PRODUCER_TIMEOUT_MS);
        }),
      ]);
      if (!this.stopped) this.scheduleReady = true;
    } catch {
      this.reportError();
    } finally {
      if (timeout) clearTimeout(timeout);
      const scheduler = this.scheduler;
      this.scheduler = undefined;
      if (scheduler) {
        scheduler.disconnect();
        await this.boundedClose(scheduler.close(), PRODUCER_TIMEOUT_MS);
      }
    }
  }

  private async boundedClose(work: Promise<unknown>, timeoutMs: number): Promise<void> {
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      await Promise.race([
        work.catch(() => undefined),
        new Promise<void>((resolve) => { timer = setTimeout(resolve, timeoutMs); }),
      ]);
    } finally {
      if (timer) clearTimeout(timer);
    }
  }

  async onModuleDestroy(): Promise<void> {
    if (this.stopped) return;
    this.stopped = true;
    if (this.relayTimer) clearTimeout(this.relayTimer);
    if (this.schedulerTimer) clearTimeout(this.schedulerTimer);
    this.abort.abort();
    this.relay?.cancel();
    this.scheduler?.disconnect();

    const workers = [this.emailWorker, this.maintenanceWorker].filter((worker) => worker !== undefined);
    await this.boundedClose(Promise.allSettled(workers.map((worker) => worker.pause())), PRODUCER_TIMEOUT_MS);
    await this.boundedClose(Promise.allSettled([
      ...workers.map((worker) => worker.close()),
      ...this.activeJobs,
      ...(this.relayFlight ? [this.relayFlight] : []),
      ...(this.schedulerFlight ? [this.schedulerFlight] : []),
    ]), SHUTDOWN_TIMEOUT_MS);
    for (const worker of workers) worker.disconnect();
    this.sender?.close();
  }
}
