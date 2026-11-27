# Auth service

The service provides account registration, login and rotating refresh sessions. It listens on port 3001 by default and owns the `auth_db` PostgreSQL database.

## Local setup

Use Node.js 26, the pnpm 11 version specified in the root `package.json`, and Docker with Compose. Run these commands from the repository root.

```sh
pnpm install --frozen-lockfile
docker compose up -d --wait postgres
```

The local Compose database listens on `127.0.0.1:5432`. Set its development URL and generate a base64 signing key in the current shell.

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
| `GET /health` | none | 200 and `{"status":"ok"}` |

Invalid input returns 400. Duplicate registration returns 409 with the message `Email is already registered`. Invalid login credentials, refresh tokens and access tokens return 401. Logout returns 401 for an unknown refresh token. A recognised token can be used to repeat logout, which returns 204.

Each registration and login starts a separate refresh-token family. Refreshing consumes the presented token. Reuse revokes its entire family, so a client must serialize refresh requests for each session. Other device sessions remain independent. Logout revokes one family. Already issued access tokens expire normally.

Protected endpoints apply `JwtAuthGuard` explicitly. When an endpoint also requires a role, apply `JwtAuthGuard` before `RolesGuard` and declare the permitted roles with `@Roles`.

Password hashing uses asynchronous scrypt with at most two simultaneous derivations per process. Each derivation needs approximately 128 MiB of working memory, in addition to normal process overhead.

## Tests

Unit tests run without Docker. End-to-end tests start isolated PostgreSQL 16 containers and deploy the service migrations. They require a running Docker engine.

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
