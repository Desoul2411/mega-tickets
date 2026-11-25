---
name: new-service
description: Checklist and reference structure for adding a new Nest.js microservice to the MegaTickets monorepo (package.json, Prisma, health, env, own database, docker-compose, docs). Use when design.md or the owner introduces a new service, e.g. booking-service or api-gateway.
argument-hint: <service-name, e.g. booking-service>
---

# New microservice

References: `apps/catalog-service` (simple) and `apps/auth-service` (with queues). Copy the structure, don't invent a new one.

## Files

| File | Content |
|---|---|
| `apps/<svc>/package.json` | `name: @mega/<svc>`, scripts `build`, `dev`, `start`, `test`, `postinstall: prisma generate`; dependencies like catalog-service |
| `apps/<svc>/tsconfig.json`, `nest-cli.json` | copy of catalog-service |
| `apps/<svc>/.env.example` | `PORT` (next free one from ARCHITECTURE), `DATABASE_URL=.../<svc_snake>_db`, other variables |
| `apps/<svc>/prisma/schema.prisma` | `prisma-client` generator (output `../src/generated/prisma`, `moduleFormat = "cjs"`), datasource without `url`, only this service's models |
| `apps/<svc>/prisma.config.ts` | copy of catalog-service (schema, migrations path, `DATABASE_URL`) |
| `apps/<svc>/src/main.ts` | `enableShutdownHooks()`, port from env |
| `apps/<svc>/src/app.module.ts` | `ConfigModule` (global), `PrismaModule`, `GET /health` |
| `apps/<svc>/src/prisma/*` | copy of PrismaService (with `PrismaPg` adapter) / PrismaModule |

Dependencies must match the versions of the existing services (ADR-0006): Nest 12, Prisma 7 + `@prisma/adapter-pg`, TypeScript 6.

## Infrastructure

- Add `CREATE DATABASE <svc>_db;` to `deploy/docker/postgres-init.sql`.
  ⚠️ The init script runs only on an empty volume: for an existing volume tell the owner to run
  `docker compose exec postgres psql -U mega -c 'CREATE DATABASE <svc>_db;'`.
- New infrastructure (broker, cache) → a service in `docker-compose.yml`.

## Documentation

- `docs/ARCHITECTURE.md` — a row in the services table (port, DB, responsibility).
- `README.md` — migration and run commands.
- The service's contracts go to `packages/contracts/src/<domain>.ts`, re-exported from `index.ts`.

## Verification

`pnpm install`, `pnpm --filter @mega/<svc> exec prisma validate`, `pnpm --filter @mega/<svc> build`,
then start it and `curl localhost:<port>/health`.

New npm packages are installed only after the owner confirms.
