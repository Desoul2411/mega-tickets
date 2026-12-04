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


## Release image and migrations

The release image targets `linux/amd64` and requires Docker Buildx plus an amd64 Docker engine or emulation. Build from the repository root. The full revision is embedded in the `org.opencontainers.image.revision` label; a local build with working-tree changes is not evidence of a clean release revision. No database, developer environment file, host dependency tree or runtime secret is needed for this build.

```sh
REVISION="$(git rev-parse HEAD)"
docker buildx build --load --platform linux/amd64 --provenance=false \
  --build-arg REVISION="$REVISION" -f apps/auth-service/Dockerfile \
  -t "mega-auth:$REVISION" .
```

The following disposable example starts a fresh PostgreSQL 16 database on an isolated network, applies the image's committed migrations, and starts the service. Run it in the same shell as the build. It uses generated local-only credentials and a unique resource prefix; it does not read an `.env` file. The published image uses the same migration and server entry points.

```sh
AUTH_TEST_ID="auth-demo-$(node -e "process.stdout.write(require('node:crypto').randomBytes(6).toString('hex'))")"
AUTH_TEST_PASSWORD="$(node -e "process.stdout.write(require('node:crypto').randomBytes(20).toString('hex'))")"
AUTH_TEST_KEY="$(node -e "process.stdout.write(require('node:crypto').randomBytes(32).toString('base64'))")"
AUTH_TEST_URL="postgresql://smoke:${AUTH_TEST_PASSWORD}@${AUTH_TEST_ID}-db:5432/smoke"
docker network create "$AUTH_TEST_ID"
docker volume create "$AUTH_TEST_ID"
docker run -d --name "${AUTH_TEST_ID}-db" --network "$AUTH_TEST_ID" \
  -e POSTGRES_USER=smoke -e "POSTGRES_PASSWORD=$AUTH_TEST_PASSWORD" -e POSTGRES_DB=smoke \
  -v "$AUTH_TEST_ID:/var/lib/postgresql/data" postgres:16
for attempt in $(seq 1 60); do
  if docker exec "${AUTH_TEST_ID}-db" pg_isready -U smoke -d smoke >/dev/null 2>&1; then break; fi
  sleep 1
done
docker exec "${AUTH_TEST_ID}-db" pg_isready -U smoke -d smoke
docker run --rm --platform linux/amd64 --network "$AUTH_TEST_ID" \
  -e "DATABASE_URL=$AUTH_TEST_URL" "mega-auth:$REVISION" \
  node node_modules/prisma/build/index.js migrate deploy
docker run -d --name "${AUTH_TEST_ID}-auth" --network "$AUTH_TEST_ID" \
  -p 127.0.0.1::3001 -e "DATABASE_URL=$AUTH_TEST_URL" \
  -e "JWT_ACCESS_SECRET=$AUTH_TEST_KEY" -e AUTH_JOBS_ENABLED=false "mega-auth:$REVISION"
AUTH_TEST_PORT="$(docker port "${AUTH_TEST_ID}-auth" 3001/tcp | sed -n 's/^127.0.0.1://p')"
for attempt in $(seq 1 60); do
  if curl --fail --silent "http://127.0.0.1:$AUTH_TEST_PORT/health/ready" >/dev/null; then break; fi
  sleep 1
done
curl --fail --silent "http://127.0.0.1:$AUTH_TEST_PORT/health/ready"
```

Apply migrations explicitly before starting or updating the service; neither the build nor server startup runs them. The migration command is safe to repeat on an already migrated database. At runtime provide `DATABASE_URL` and `JWT_ACCESS_SECRET` (canonical base64 for at least 32 bytes). `PORT` defaults to 3001; if changed, also update the container port mapping. `AUTH_JOBS_ENABLED` defaults to `false`. For enabled jobs, provide the Redis and SMTP settings in the table below; their hosts must be reachable from the container network. Keep runtime credentials environment-specific and out of build arguments.

Remove only the resources created by this example when finished:

```sh
docker rm -f "${AUTH_TEST_ID}-auth" "${AUTH_TEST_ID}-db"
docker network rm "$AUTH_TEST_ID"
docker volume rm "$AUTH_TEST_ID"
```

For the complete local release smoke test, run this against the already built image. It creates and cleans its own disposable PostgreSQL, Redis and Mailpit resources and checks migrations twice, authentication, outage recovery, email delivery, image contents and shutdown. It does not rebuild the service image or require an external mail service.

```sh
node scripts/test-auth-image.mjs "mega-auth:$REVISION"
```

## Private GHCR publication and retrieval

The release repository is `ghcr.io/desoul2411/mega-tickets/auth-service`. The owner must confirm repository Actions permissions permit package writes, link the package to this repository, and grant intended consumers package read access. Initial package visibility is private; do not make it public as part of this workflow. On a trusted push to `main`, GitHub Actions runs workspace verification and image smoke, then uses Docker CLI to publish the tested image with the publication job's scoped `GITHUB_TOKEN`. Publishing needs no personal access token or manual `docker push`. Pull requests have read-only permissions and do not publish.

A successful main run records the full revision, `sha-<full-revision>` tag, `linux/amd64`, smoke outcome and pullable manifest digest in its summary. The image archive checksum verifies transfer bytes between jobs. The local engine's image ID binds the smoke test to the saved image within the build job and can differ between Docker stores. The registry manifest digest identifies the pullable release.

An authorized private-package reader can authenticate with an existing read-only registry credential, then pull by the digest recorded in that run. Replace placeholders without placing a credential in a shell command or repository file:

```sh
printf '%s' "$GHCR_READ_TOKEN" | docker login ghcr.io --username "$GHCR_USERNAME" --password-stdin
docker pull --platform linux/amd64 ghcr.io/desoul2411/mega-tickets/auth-service@sha256:<manifest-digest>
node scripts/test-auth-image.mjs ghcr.io/desoul2411/mega-tickets/auth-service@sha256:<manifest-digest>
```

Use the matching revision of this repository for the smoke script. The per-revision publication group serializes this workflow's writers. A later verified run for the same revision can update its SHA tag, so retain the digest reference from the run whose image you intend to deploy or roll back to. Hosted PR/main run links and a digest pull remain separate evidence after the owner pushes and merges.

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
