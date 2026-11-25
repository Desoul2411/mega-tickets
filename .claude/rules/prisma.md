---
paths:
  - "apps/**/prisma/**"
  - "apps/**/src/**/*.service.ts"
  - "apps/**/src/**/*.repository.ts"
---

# PostgreSQL + Prisma

## Prisma 7 setup (ADR-0006)

- Generator `prisma-client` with `output = "../src/generated/prisma"` and `moduleFormat = "cjs"`; the generated folder is gitignored.
- Import the client and types from the generated path (`../generated/prisma/client`), never from `@prisma/client`.
- The connection URL lives in `prisma.config.ts` (not in `schema.prisma`); env is loaded explicitly there.
- `PrismaService` creates the client with `new PrismaPg({ connectionString })` from `@prisma/adapter-pg`.
- `prisma.$use` middleware no longer exists — use client extensions. `Prisma.validator` → `satisfies`.

## Rules

- Database per service: each service has its own `schema.prisma` and database. Cross-service references by id (string), no FKs.
- ids — `String @id @default(uuid())`; timestamps `createdAt @default(now())`, `updatedAt @updatedAt` where needed.
- Index every field used for filtering or sorting in frequent queries; unique constraints live in the DB, not only in code.
- **Never edit applied migrations.** A change → a new migration `prisma migrate dev --name <what_changes>`.
- Migrations are backward compatible (rolling updates in k8s): expand → deploy code → contract.
  Dropping/renaming a column happens in a separate later migration. NOT NULL on an existing table — via default or backfill.
- Atomic multi-row writes — `prisma.$transaction(async (tx) => ...)`, using only `tx` inside.
- Races: conditional updates (`updateMany where ...` + check `count`), unique constraints,
  `SELECT ... FOR UPDATE` via `$queryRaw` when needed (parameterized, never string concatenation).
- Don't over-fetch: explicit `select`/`include`; paginate lists.
- `$queryRawUnsafe` is forbidden.
