import { getNextMillis } from 'bullmq';
import { z } from 'zod';
import { CLEANUP_TIMEZONE, DEFAULT_CLEANUP_CRON } from './jobs/queues';

const databaseUrl = z.url().refine((value) => {
  if (!URL.canParse(value)) return false;
  const protocol = new URL(value).protocol;
  return protocol === 'postgres:' || protocol === 'postgresql:';
});

const signingKey = z.string().refine((value) => {
  if (!/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/.test(value)) {
    return false;
  }
  const decoded = Buffer.from(value, 'base64');
  return decoded.length >= 32 && decoded.toString('base64') === value;
});

const enableFlag = z.union([z.boolean(), z.enum(['true', 'false'])])
  .default(false)
  .transform((value) => value === true || value === 'true');

const configSchema = z.object({
  DATABASE_URL: databaseUrl,
  JWT_ACCESS_SECRET: signingKey,
  PORT: z.coerce.number().int().min(1).max(65535).default(3001),
  AUTH_JOBS_ENABLED: enableFlag,
});

const host = z.string().trim().min(1);
const port = z.coerce.number().int().min(1).max(65535);
const jobsSchema = z.object({
  REDIS_HOST: host.default('127.0.0.1'),
  REDIS_PORT: port.default(6379),
  SMTP_HOST: host.default('127.0.0.1'),
  SMTP_PORT: port.default(1025),
  SMTP_FROM: z.email().default('welcome@megatickets.test'),
  REFRESH_CLEANUP_CRON: z.string().default(DEFAULT_CLEANUP_CRON).refine((value) => {
    if (value.trim().split(/\s+/).length !== 6) return false;
    try {
      return getNextMillis(Date.UTC(2026, 0, 1), { pattern: value, tz: CLEANUP_TIMEZONE }) !== undefined;
    } catch {
      return false;
    }
  }),
});

export function validateConfig(config: Record<string, unknown>): Record<string, unknown> {
  const result = configSchema.safeParse(config);
  if (!result.success) {
    throw new Error('Invalid auth-service configuration');
  }
  if (!result.data.AUTH_JOBS_ENABLED) {
    return { ...config, ...result.data };
  }
  const jobs = jobsSchema.safeParse(config);
  if (!jobs.success) {
    throw new Error('Invalid auth-service configuration');
  }
  return { ...config, ...result.data, ...jobs.data };
}
