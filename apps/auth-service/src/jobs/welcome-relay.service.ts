import { Queue, type JobsOptions } from 'bullmq';
import Redis from 'ioredis';
import { PrismaService } from '../prisma/prisma.service';
import {
  EMAIL_QUEUE,
  RELAY_BATCH_SIZE,
  RELAY_CLAIM_MS,
  RELAY_CONCURRENCY,
  WELCOME_EMAIL_JOB,
  WELCOME_JOB_OPTIONS,
} from './queues';

const REDIS_TIMEOUT_MS = 2000;

interface RelayJob {
  getState(): Promise<string>;
}

export interface RelayProducer {
  getJob(id: string): Promise<RelayJob | undefined>;
  add(name: string, data: { userId: string }, options: JobsOptions): Promise<unknown>;
  disconnect(): void;
  close(): Promise<void>;
}

export function createWelcomeRelayProducer(host: string, port: number): RelayProducer {
  const redis = new Redis({
    host,
    port,
    lazyConnect: true,
    enableOfflineQueue: false,
    maxRetriesPerRequest: 1,
    connectTimeout: REDIS_TIMEOUT_MS,
    commandTimeout: REDIS_TIMEOUT_MS,
    retryStrategy: () => null,
  });
  redis.on('error', () => undefined);
  let queue: Queue;
  try {
    queue = new Queue(EMAIL_QUEUE, { connection: redis, skipMetasUpdate: true });
    queue.on('error', () => undefined);
  } catch (error) {
    redis.disconnect();
    throw error;
  }
  return {
    getJob: (id) => queue.getJob(id),
    add: (name, data, options) => queue.add(name, data, options),
    disconnect: () => redis.disconnect(),
    close: () => queue.close(),
  };
}

export interface RelayResult {
  claimed: number;
  failed: number;
}

export class WelcomeRelayService {
  private activeProducer: RelayProducer | undefined;

  cancel(): void {
    this.activeProducer?.disconnect();
  }

  constructor(
    private readonly prisma: PrismaService,
    private readonly createProducer: () => RelayProducer,
  ) {}

  async runOnce(): Promise<RelayResult> {
    const claimed = await this.prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SET LOCAL lock_timeout = '2s'`;
      await tx.$executeRaw`SET LOCAL statement_timeout = '2s'`;
      return tx.$queryRaw<Array<{ userId: string }>>`
        UPDATE "WelcomeEmail" AS receipt
        SET "nextDispatchAt" = CURRENT_TIMESTAMP + (${RELAY_CLAIM_MS} * INTERVAL '1 millisecond')
        FROM (
          SELECT "userId" FROM "WelcomeEmail"
          WHERE "state" = 'PENDING' AND "nextDispatchAt" <= CURRENT_TIMESTAMP
          ORDER BY "nextDispatchAt", "userId"
          LIMIT ${RELAY_BATCH_SIZE}
          FOR UPDATE SKIP LOCKED
        ) AS claimed
        WHERE receipt."userId" = claimed."userId"
        RETURNING receipt."userId"
      `;
    }, { isolationLevel: 'ReadCommitted', maxWait: 2000, timeout: 5000 });

    if (claimed.length === 0) return { claimed: 0, failed: 0 };
    let producer: RelayProducer;
    try {
      producer = this.createProducer();
    } catch {
      return { claimed: claimed.length, failed: claimed.length };
    }
    this.activeProducer = producer;
    let failures = 0;
    try {
      for (let index = 0; index < claimed.length; index += RELAY_CONCURRENCY) {
        const batch = claimed.slice(index, index + RELAY_CONCURRENCY);
        const results = await Promise.all(batch.map(({ userId }) => this.dispatch(producer, userId)));
        failures += results.filter((success) => !success).length;
      }
    } finally {
      producer.disconnect();
      let closeTimer: ReturnType<typeof setTimeout> | undefined;
      try {
        await Promise.race([
          producer.close().catch(() => undefined),
          new Promise<void>((resolve) => { closeTimer = setTimeout(resolve, REDIS_TIMEOUT_MS); }),
        ]);
      } finally {
        if (closeTimer) clearTimeout(closeTimer);
        this.activeProducer = undefined;
      }
    }
    return { claimed: claimed.length, failed: failures };
  }

  private async dispatch(producer: RelayProducer, userId: string): Promise<boolean> {
    const jobId = `welcome-${userId}`;
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      const failed = await Promise.race([
        (async () => {
          const existing = await producer.getJob(jobId);
          if (existing && await existing.getState() === 'failed') return true;
          await producer.add(WELCOME_EMAIL_JOB, { userId }, { ...WELCOME_JOB_OPTIONS, jobId });
          return false;
        })(),
        new Promise<never>((_, reject) => {
          timer = setTimeout(() => {
            producer.disconnect();
            reject(new Error('Welcome dispatch timed out'));
          }, REDIS_TIMEOUT_MS);
        }),
      ]);
      if (timer) clearTimeout(timer);
      timer = undefined;

      if (failed) {
        await this.prisma.$transaction(async (tx) => {
          await tx.$executeRaw`SET LOCAL lock_timeout = '2s'`;
          await tx.$executeRaw`SET LOCAL statement_timeout = '2s'`;
          await tx.welcomeEmail.updateMany({
            where: { userId, state: 'PENDING' },
            data: { state: 'FAILED', finishedAt: new Date() },
          });
        }, { isolationLevel: 'ReadCommitted', maxWait: 2000, timeout: 5000 });
      }
      return true;
    } catch {
      // The lease expires and the pending receipt becomes eligible for another pass.
      return false;
    } finally {
      if (timer) clearTimeout(timer);
    }
  }
}
