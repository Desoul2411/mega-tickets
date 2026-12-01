export const EMAIL_QUEUE = 'email';
export const MAINTENANCE_QUEUE = 'maintenance';
export const WELCOME_EMAIL_JOB = 'welcome-email';
export const CLEANUP_REFRESH_TOKENS_JOB = 'cleanup-refresh-tokens';
export const CLEANUP_SCHEDULER_ID = 'cleanup-refresh-tokens-daily';
export const DEFAULT_CLEANUP_CRON = '0 0 0 * * *';
export const CLEANUP_TIMEZONE = 'UTC';

export const WELCOME_JOB_OPTIONS = {
  attempts: 5,
  backoff: { type: 'exponential' as const, delay: 1000 },
  removeOnComplete: { age: 86400 },
  removeOnFail: { age: 2592000 },
};

export const RELAY_BATCH_SIZE = 25;
export const RELAY_CLAIM_MS = 60000;
export const RELAY_INTERVAL_MS = 5000;
export const RELAY_CONCURRENCY = 4;
export const CLEANUP_BATCH_SIZE = 50;
export const SMTP_SEND_TIMEOUT_MS = 5000;
