# Auth service

The service provides account registration, login and rotating refresh sessions. It listens on port 3001 by default and owns the `auth_db` PostgreSQL database.

## Local setup

Use Node.js 26, the pnpm 11 version specified in the root `package.json`, and Docker with Compose. Run these commands from the repository root.

```sh
pnpm install --frozen-lockfile
docker compose up -d --wait postgres
```

The local Compose database listens on `127.0.0.1:5432`. For a new setup, set its development URL and generate a base64 signing key in the current shell. If you already have an `apps/auth-service/.env`, keep its existing `DATABASE_URL` and `JWT_ACCESS_SECRET` rather than running the key-generation command again.

```sh
export DATABASE_URL='postgresql://auth:auth_local@localhost:5432/auth_db'
export JWT_ACCESS_SECRET="$(node -e "process.stdout.write(require('node:crypto').randomBytes(32).toString('base64'))")"
```

Keep the signing key stable across service restarts to continue verifying issued access tokens. Alternatively, supply these variables through an `apps/auth-service/.env` file based on `apps/auth-service/.env.example`. Environment variables already set in the shell take precedence. `JWT_ACCESS_SECRET` must be canonical base64 encoding of at least 32 bytes. Set `PORT` if a different port is needed.

Generate the Prisma client, apply migrations and start the service.

```sh
pnpm --filter @mega/auth-service db:generate
pnpm --filter @mega/auth-service db:deploy
pnpm build
pnpm --filter @mega/auth-service start
```

From another terminal, check liveness.

```sh
curl --fail --silent http://localhost:3001/health
```

## HTTP API

All request bodies use JSON. Registration validates case-insensitive email and a password of 8–128 Unicode code points comprising letters and decimal digits, with at least one of each.

| Method and path | Input | Success |
|---|---|---|
| `POST /auth/register` | `email`, `password` | 201 and access/refresh token pair |
| `POST /auth/login` | `email`, `password` | 200 and a new token pair |
| `POST /auth/refresh` | `refreshToken` | 200 and a rotated token pair |
| `POST /auth/logout` | `refreshToken` | 204 with no body |
| `GET /auth/me` | `Authorization: Bearer <access token>` | 200 and `id`, `email`, `role` |
| `GET /health`, `GET /health/live` | none | 200 and `{"status":"ok"}` (liveness) |
| `GET /health/ready` | none | 200 and `{"status":"ok"}` when PostgreSQL is reachable; otherwise 503 and `{"statusCode":503,"message":"Service Unavailable"}` |

Invalid input returns 400. Duplicate registration returns 409 with the message `Email is already registered`. Invalid login credentials, refresh tokens and access tokens return 401. Logout returns 401 for an unknown refresh token. A recognised token can be used to repeat logout, which returns 204.

Each registration and login starts a separate refresh-token family. Refreshing consumes the presented token. Reuse revokes its entire family, so a client must serialize refresh requests for each session. Other device sessions remain independent. Logout revokes one family. Already issued access tokens expire normally.

Readiness checks PostgreSQL only; Redis and SMTP are not checked. Use `/health/live` for liveness and `/health/ready` for readiness; `/health` remains a liveness alias.

Protected endpoints apply `JwtAuthGuard` explicitly. When an endpoint also requires a role, apply `JwtAuthGuard` before `RolesGuard` and declare the permitted roles with `@Roles`.

Password hashing uses asynchronous Argon2id with at most two simultaneous derivations per process. Together they use 38 MiB of working memory, plus process overhead. Existing scrypt accounts can no longer log in with their passwords; register a fresh disposable account. A rollback to the older service also cannot verify new Argon2id passwords. Existing refresh sessions retain their usual lifecycle.

## Background jobs

Add `AUTH_JOBS_ENABLED=true` to the existing `apps/auth-service/.env` alongside the current `DATABASE_URL` and `JWT_ACCESS_SECRET`. If omitted or set to `false`, workers are disabled and registrations still record pending welcome emails. The remaining job settings have local defaults and can be added to the existing file when overrides are needed.

| Setting | Default |
|---|---|
| `REDIS_HOST` / `REDIS_PORT` | `127.0.0.1` / `6379` |
| `SMTP_HOST` / `SMTP_PORT` | `127.0.0.1` / `1025` |
| `SMTP_FROM` | `welcome@megatickets.test` |
| `REFRESH_CLEANUP_CRON` | `0 0 0 * * *` |

Run the local infrastructure, apply migrations and start the service from the repository root.

```sh
docker compose up -d postgres redis mailpit
pnpm --filter @mega/auth-service db:deploy
pnpm build
pnpm --filter @mega/auth-service start
```

Apply the additive migration before enabling jobs in a newly deployed service. The Redis container uses append-only persistence and the `noeviction` policy with a separate named volume. Mailpit accepts local SMTP on port 1025 and provides its inbox at http://localhost:8025.

A successful registration commits a pending welcome receipt alongside the account. The relay recovers pending receipts after Redis outages or service restarts. The email queue identifies a job by `welcome-<account UUID>` and retains only the account ID in its payload. SMTP failures retry up to five total attempts with exponential backoff starting at one second. Successful jobs are eligible for removal after one day and failed jobs after 30 days when BullMQ performs retention cleanup. PostgreSQL retains terminal `SENT` and `FAILED` receipts until account deletion.

After a `SENT` receipt is committed, subsequent scheduling does not send again. SMTP acceptance and the receipt commit are separate operations, so an interruption between them can produce a duplicate. Losing Redis data can reset retry history for a pending job. Restoring Redis persistence preserves queue history and failure diagnostics.

The maintenance queue uses one scheduler across replicas. Its default six-field cron runs at midnight UTC. Set the same `REFRESH_CLEANUP_CRON` on every replica when overriding it. Each run removes a refresh family and its tokens only after every token has expired. Families with an unexpired token retain their full history for replay detection, and user accounts are preserved.

### Local verification and queue inspection

With the service running and jobs enabled, the following example creates a fresh disposable account each time. It prints only the registration status and the new account UUID, which can be used to inspect the matching job. View the welcome email in Mailpit.

```sh
node <<'NODE'
const { randomBytes, randomUUID } = require('node:crypto');

async function run() {
  const email = `local-${randomUUID()}@example.com`;
  const password = `a1${randomBytes(16).toString('hex')}`;
  const response = await fetch('http://localhost:3001/auth/register', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ email, password }),
  });
  if (response.status !== 201) throw new Error('Registration failed');
  const { accessToken } = await response.json();
  const profile = await fetch('http://localhost:3001/auth/me', {
    headers: { authorization: `Bearer ${accessToken}` },
  });
  if (!profile.ok) throw new Error('Profile lookup failed');
  const { id } = await profile.json();
  if (typeof id !== 'string') {
    throw new Error('Account ID unavailable');
  }
  process.stdout.write(`Registration ${response.status}, account UUID ${id}\n`);
}

run().catch(() => {
  process.stderr.write('Local verification failed\n');
  process.exitCode = 1;
});
NODE
```

Given a known account UUID, inspect the job through BullMQ. Export `REDIS_HOST` and `REDIS_PORT` in this terminal if using overrides. The example prints only the sanitized state and attempt count. A missing job may already have been removed by the retention policy.

```sh
export ACCOUNT_ID='<account UUID>'
node <<'NODE'
const { Queue } = require('./apps/auth-service/node_modules/bullmq');

async function run() {
  const id = process.env.ACCOUNT_ID;
  if (!id || !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id)) {
    throw new Error('Invalid account UUID');
  }
  const queue = new Queue('email', {
    connection: {
      host: process.env.REDIS_HOST || '127.0.0.1',
      port: Number(process.env.REDIS_PORT || 6379),
      connectTimeout: 2000,
      commandTimeout: 2000,
      maxRetriesPerRequest: 1,
      enableOfflineQueue: false,
      retryStrategy: () => null,
    },
  });
  queue.on('error', () => {});
  try {
    const job = await queue.getJob(`welcome-${id}`);
    if (!job) {
      process.stdout.write('state=missing\n');
      return;
    }
    const state = await job.getState();
    const known = ['active', 'completed', 'delayed', 'failed', 'waiting', 'waiting-children'];
    const safeState = known.includes(state) ? state : 'unknown';
    const attempts = Number.isSafeInteger(job.attemptsMade) ? job.attemptsMade : 0;
    process.stdout.write(`state=${safeState} attempts=${attempts}\n`);
  } finally {
    await queue.close();
  }
}

run().catch(() => {
  process.stderr.write('Queue inspection failed\n');
  process.exitCode = 1;
});
NODE
```

## Tests

Unit tests run without Docker. End-to-end tests start isolated PostgreSQL 16 and Redis 7 containers, deploy the service migrations and use a controlled local SMTP server. They require a running Docker engine.

```sh
pnpm --filter @mega/auth-service test
pnpm --filter @mega/auth-service test:e2e
```

## Local administrator

The seed command promotes an existing account selected by `ADMIN_EMAIL`. The address uses the same case-insensitive validation as registration. This setting is required only for the seed. Repeating the command for the same account succeeds. An invalid address or missing account causes a nonzero exit.

Start the service with the setup above. In a second terminal, configure the same `DATABASE_URL` and `JWT_ACCESS_SECRET`, then run this example from the repository root. It registers a fresh local account, runs the seed twice, signs in again and verifies the new JWT with the configured key. It prints only the status and role.

```sh
pnpm build
node <<'NODE'
const { randomBytes, randomUUID } = require('node:crypto');
const { spawnSync } = require('node:child_process');
const { verify } = require('./apps/auth-service/node_modules/jsonwebtoken');

async function run() {
  const email = `seed-${randomUUID()}@example.com`;
  const password = `a1${randomBytes(16).toString('hex')}`;
  const post = (path, body) => fetch(`http://localhost:3001/auth/${path}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });
  const key = Buffer.from(process.env.JWT_ACCESS_SECRET, 'base64');
  const registration = await post('register', { email, password });
  if (registration.status !== 201) throw new Error('Registration failed');
  const initial = await registration.json();
  const subject = verify(initial.accessToken, key, { algorithms: ['HS256'] }).sub;
  process.env.ADMIN_EMAIL = email;
  for (let attempt = 0; attempt < 2; attempt += 1) {
    const seed = spawnSync('pnpm', ['--filter', '@mega/auth-service', 'seed:admin'], {
      env: process.env,
      stdio: 'pipe',
    });
    if (seed.status !== 0) throw new Error('Seed failed');
  }
  const login = await post('login', { email, password });
  if (login.status !== 200) throw new Error('Login failed');
  const pair = await login.json();
  const claims = verify(pair.accessToken, key, { algorithms: ['HS256'] });
  if (claims.sub !== subject || claims.role !== 'ADMIN') throw new Error('Admin verification failed');
  process.stdout.write(`Registration ${registration.status}, seed exits 0/0, login ${login.status}, role ${claims.role}\n`);
}

run().catch(() => {
  process.stderr.write('Local administrator verification failed\n');
  process.exitCode = 1;
});
NODE
```
