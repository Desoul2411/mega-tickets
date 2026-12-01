import { Queue } from 'bullmq';
import { RedisContainer, type StartedRedisContainer } from '@testcontainers/redis';
import { EMAIL_QUEUE } from '../src/jobs/queues';
import { PrismaService } from '../src/prisma/prisma.service';
import { createFixture, type TestFixture } from './fixture';

export interface JobsFixture {
  auth: TestFixture;
  prisma: PrismaService;
  redis: StartedRedisContainer;
  queue: Queue;
  close(): Promise<void>;
}

export async function createJobsFixture(): Promise<JobsFixture> {
  const auth = await createFixture();
  let redis: StartedRedisContainer | undefined;
  try {
    redis = await new RedisContainer('redis:7').start();
    const queue = new Queue(EMAIL_QUEUE, {
      connection: { host: redis.getHost(), port: redis.getPort(), maxRetriesPerRequest: 1 },
    });
    queue.on('error', () => undefined);
    await queue.waitUntilReady();
    const startedRedis = redis;
    return {
      auth,
      prisma: auth.app.get(PrismaService),
      redis: startedRedis,
      queue,
      async close() {
        try {
          await queue.close();
        } finally {
          try {
            await startedRedis.stop();
          } finally {
            await auth.close();
          }
        }
      },
    };
  } catch (error) {
    try {
      await redis?.stop();
    } finally {
      await auth.close();
    }
    throw error;
  }
}
