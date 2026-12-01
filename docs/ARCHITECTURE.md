# MegaTickets architecture

## Services

Implementation starts from the monorepo scaffold. The table describes the target services and their intended responsibilities.

| Service | Port | DB | Responsibility | Status |
|---|---|---|---|---|
| web (Next.js) | 3000 | — | UI, catalog SSR, talks only to the gateway* | planned |
| api-gateway | 8080 | — | single entry point, JWT verification, rate limiting, routing | planned |
| auth-service | 3001 | auth_db | users, login, refresh tokens, roles | implemented |
| catalog-service | 3002 | catalog_db | events, venues, seats | planned |
| booking-service | 3003 | booking_db | seat reservation with TTL, booking saga | planned |
| payment-service | 3004 | payment_db | payments (stub), idempotency | planned |
| notification-service | 3005 | notification_db | emails and notifications driven by events | planned |

\* until the gateway exists, web calls services directly.

## Principles

- **Database per service.** A service reads and writes only its own DB. Another service's data — via API or events.
- **Contracts in `packages/contracts`.** The zod schema is the source of truth; types are inferred from it.
  Breaking contract changes are forbidden: add fields, remove old ones in a separate step.
- **Stateless services.** State lives in Postgres/Redis so we can run N replicas.
- **Configuration via env** (`ConfigService`); `.env.example` is updated together with the code.

## Communication

- Synchronous: HTTP (REST) through the gateway. Later possibly gRPC between services (separate ADR).
- Asynchronous between services: **RabbitMQ**, past-tense events (`booking.confirmed.v1`).
- Background jobs inside a service: **BullMQ + Redis** (see ADR-0003).
- Reliable event publishing: **transactional outbox** (the event is written in the same transaction as the data).

## Authentication

See ADR-0002. Access JWT (15 min, `sub`, `role`) + opaque refresh token (30 days);
only its SHA-256 hash is stored; rotated on every refresh; reuse → the whole token family is revoked.
Feature 001 returns token pairs as JSON. The [roadmap](./ROADMAP.md) introduces `/api/*` routing in feature 005 and browser authentication in feature 014. Pages and the API share one public origin. Next.js serves pages, and the API gateway sets, rotates, and clears the browser's authentication cookies on `/api/auth/*`. See the [browser authentication decision](./adr/0002-auth-refresh-token-rotation.md#browser-authentication).

## Background jobs (auth-service)

| Queue | Job | Trigger |
|---|---|---|
| `email` | `welcome-email` | registration; 5 attempts, exponential backoff, `jobId` against duplicates |
| `maintenance` | `cleanup-refresh-tokens` | cron via `upsertJobScheduler` |

## Observability (planned, ADR-0005)

Three signals, all viewed in a single Grafana:

| Signal | How it's collected | Storage | Feature |
|---|---|---|---|
| Metrics | `/metrics` in every service (`prom-client`): HTTP RED per route, Node.js runtime, BullMQ (queue length, completed/failed, duration), business counters | Prometheus | 008 |
| Logs | JSON to stdout (pino), `requestId`/`traceId` on every line, no PII | Loki (collected by Promtail/Alloy) | 009 |
| Traces | OpenTelemetry SDK: HTTP, Prisma, BullMQ, RabbitMQ; context propagated between services and through queues | Tempo | 010 |

Alerts (feature 018, together with load tests): 5xx rate > 5% (5 min), p95 > 300 ms, growing failed jobs, service down (`up == 0`).
Grafana links: from a chart → logs for that period → the trace of a specific request.
In Kubernetes — `kube-prometheus-stack` + a ServiceMonitor per service (feature 016).

## Deployment (planned)

One image per service (`turbo prune --docker`), a shared Helm chart + `values-<service>.yaml`.
Migrations run as a separate k8s Job before rollout, backward compatible only (expand → migrate → contract).
CI: changed packages (`turbo --filter=...[origin/main]`) → lint, test, build, image, deploy.

## Local infrastructure (docker-compose)

Postgres 16 (5432), Redis 7 (6379), RabbitMQ (5672, UI 15672), Mailpit (SMTP 1025, UI 8025).
Arriving with the observability features: Prometheus (9090), Grafana (3030), Loki, Tempo.
