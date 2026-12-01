# MegaTickets architecture

## Services

Implementation starts from the monorepo scaffold. The table describes the target services and their intended responsibilities.

| Service | HTTP port | DB | Responsibility | Status |
|---|---|---|---|---|
| web (Next.js) | 3000 | — | UI, catalog SSR, uses the public gateway REST API | planned |
| api-gateway | 8080 | — | single entry point, JWT verification, rate limiting, REST-to-gRPC translation | planned |
| auth-service | 3001 | auth_db | users, login, refresh tokens, roles | implemented |
| catalog-service | 3002 | catalog_db | events, venues, seats | planned |
| booking-service | 3003 | booking_db | seat reservation with TTL, booking saga | planned |
| payment-service | 3004 | payment_db | payments (stub), idempotency | planned |
| notification-service | 3005 | notification_db | emails and notifications driven by events | planned |

Until the gateway is implemented, local developers use the auth-service HTTP API directly. Internal gRPC listener addresses belong to the individual service designs.

## Principles

- **Database per service.** A service reads and writes only its own DB. Another service's data — via API or events.
- **Contracts in `packages/contracts`.** Shared Zod schemas define business validation and inferred types. Versioned protobuf definitions describe internal gRPC messages and services. Preserve wire and business compatibility across releases.
- **Stateless services.** State lives in Postgres/Redis so we can run N replicas.
- **Configuration via env** (`ConfigService`); `.env.example` is updated together with the code.

## Communication

The browser uses REST/JSON on the public gateway. The gateway calls Auth, Catalog, Booking and Payment over gRPC for synchronous operations, starting with Auth. Service boundaries verify inputs, access tokens and authorization. The gateway applies deadlines, propagates cancellation and maps RPC failures into sanitized public HTTP errors. OpenAPI documents the actual HTTP API. Internal RPC interfaces are described by their proto files. The existing Auth HTTP surface stays available alongside its future gRPC adapter. [Gateway transport decision](adr/0007-grpc-gateway.md)

RabbitMQ carries interservice events and booking-saga messages. Reliable publication uses a transactional outbox written in the same transaction as the state change. BullMQ and Redis handle jobs within a service. [Messaging decision](adr/0003-bullmq-and-rabbitmq.md)

## Authentication

See ADR-0002. Access JWT (15 min, `sub`, `role`) + opaque refresh token (30 days);
only its SHA-256 hash is stored; rotated on every refresh; reuse → the whole token family is revoked.
Feature 001 returns token pairs as JSON. The [roadmap](./ROADMAP.md) introduces `/api/*` routing in feature 008 and browser authentication in feature 017. Pages and the API share one public origin. Next.js serves pages, and the API gateway sets, rotates, and clears the browser's authentication cookies on `/api/auth/*`. See the [browser authentication decision](./adr/0002-auth-refresh-token-rotation.md#browser-authentication).

## Background jobs (auth-service)

| Queue | Job | Trigger |
|---|---|---|
| `email` | `welcome-email` | registration; 5 attempts, exponential backoff, `jobId` against duplicates |
| `maintenance` | `cleanup-refresh-tokens` | cron via `upsertJobScheduler` |

## Observability (planned, ADR-0005)

Three signals, all viewed in a single Grafana:

| Signal | How it's collected | Storage | Feature |
|---|---|---|---|
| Metrics | `/metrics` in every service (`prom-client`): HTTP rate/errors/duration per route, gRPC rate/errors/duration per RPC method and status, Node.js runtime, BullMQ (queue length, completed/failed, duration), business counters | Prometheus | 011 |
| Logs | JSON to stdout (pino), `requestId`/`traceId` on every line, no PII | Loki (collected by Promtail/Alloy) | 012 |
| Traces | OpenTelemetry SDK: HTTP, gRPC metadata propagation, Prisma, BullMQ, RabbitMQ; context propagated between services and through queues | Tempo | 013 |

Alerts (feature 020, together with load tests): 5xx rate > 5% (5 min), p95 > 300 ms, growing failed jobs, service down (`up == 0`).
Grafana links: from a chart → logs for that period → the trace of a specific request.
In Kubernetes — `kube-prometheus-stack` + a ServiceMonitor per service (feature 018).

## Deployment (planned)

Start CI immediately after Auth background jobs. Verify the full workspace and real-container suites, then publish per-service release images identified by commit and registry digest. Automatically deploy verified main revisions to an isolated VPS Compose staging environment. Serialize backward-compatible migrations, check public probes and run a synthetic Auth smoke flow. Production promotion requires explicit approval and uses the same tested digest. Retain the previous digest for application rollback.

Later, use Helm and kind to exercise Kubernetes deployments and migration Jobs. Selective builds and deployments include dependents of changed shared packages and compare against a meaningful verified baseline. Registry and VPS provider selection belongs to the delivery specs. [Delivery decision](adr/0008-early-continuous-delivery.md)

## Local infrastructure (docker-compose)

Postgres 16 (5432), Redis 7 (6379), RabbitMQ (5672, UI 15672), Mailpit (SMTP 1025, UI 8025).
Arriving with the observability features: Prometheus (9090), Grafana (3030), Loki, Tempo.
