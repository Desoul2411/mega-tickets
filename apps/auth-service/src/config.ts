import { z } from 'zod';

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

const configSchema = z.object({
  DATABASE_URL: databaseUrl,
  JWT_ACCESS_SECRET: signingKey,
  PORT: z.coerce.number().int().min(1).max(65535).default(3001),
});

export function validateConfig(config: Record<string, unknown>): Record<string, unknown> {
  const result = configSchema.safeParse(config);
  if (!result.success) {
    throw new Error('Invalid auth-service configuration');
  }
  return { ...config, ...result.data };
}
