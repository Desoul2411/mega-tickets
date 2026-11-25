# Roadmap

Spec statuses: `draft` → `approved` → `planned` → `implemented` (awaiting the owner's review) → `done` (committed).
Features without a spec are marked `—`; the spec is created with `/spec-new` when the feature's turn comes.

| # | Feature | Stage | Spec | Status |
|---|---|---|---|---|
| 000 | Monorepo scaffold, auth and catalog | 1. Scaffold | — (pre-SDD) | code exists, needs a verification run |
| 001 | BullMQ background jobs (welcome email, token cleanup) | 1. Scaffold | — (pre-SDD) | code exists, needs a verification run |
| 002 | JWT guard, roles, auth tests | 2. Auth | [002-jwt-guard-roles](specs/002-jwt-guard-roles/spec.md) | draft |
| 003 | api-gateway | 3. Gateway | — | — |
| 004 | Venues and seats in catalog | 4. Catalog | — | — |
| 005 | booking-service: seat reservation with TTL, race protection | 5. Booking | — | — |
| 006 | Metrics: `/metrics` in all services (HTTP RED, Node.js, BullMQ, booking business metrics), Prometheus, Grafana dashboards | 6. Observability | — | — |
| 007 | Structured logs (JSON, requestId) + Loki | 6. Observability | — | — |
| 008 | Distributed tracing: OpenTelemetry + Tempo | 6. Observability | — | — |
| 009 | Booking saga via RabbitMQ | 7. Saga | — | — |
| 010 | payment-service: idempotent payments | 8. Payments | — | — |
| 011 | notification-service + outbox | 8. Payments | — | — |
| 012 | Web: catalog, event page, seat selection, cookie-based auth | Frontend (in parallel) | — | — |
| 013 | CI: lint, test, build on GitHub Actions | 9. CI/CD | — | — |
| 014 | Dockerfile per service, Helm, deploy to kind, kube-prometheus-stack | 10. Kubernetes | — | — |
| 015 | CD: deploy changed services | 10. Kubernetes | — | — |
| 016 | k6 load tests + alerts (Alertmanager) | 11. Load | — | — |
| 017 | Playwright end-to-end scenario | Tests | — | — |

Why this order (ADR-0005): business logic first, up to booking; once there are several services and
concurrent booking, metrics are added to all services at once, then logs and tracing before the saga.
From feature 006 on, every new feature adds its own metrics (review rule). Alerts come together with the load they are meant to catch.

000–001 were moved to the current dependency baseline (Node 26, Nest 12, Prisma 7, Next 16, zod 4, pnpm 11) — see ADR-0006.

Recommendation: the first task with Claude is to run 000–001 (`pnpm install`, `infra:up`, migrations, `dev`)
and fix startup errors — the code of these stages was written without being run.
