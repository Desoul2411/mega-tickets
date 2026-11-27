# Roadmap

Spec statuses: `draft` → `approved` → `planned` → `implemented` (awaiting the owner's review) → `done` (committed).
Features without a spec are marked `—`; the spec is created with `/spec-new` when the feature's turn comes.

| # | Feature | Stage | Spec | Status |
|---|---|---|---|---|
| 000 | Monorepo scaffold | 1. Scaffold | [000-monorepo-scaffold](specs/000-monorepo-scaffold/spec.md) | done |
| 001 | Authentication, JWT guards and roles | 2. Auth | [001-auth](specs/001-auth/spec.md) | done |
| 002 | BullMQ background jobs (welcome email, token cleanup) | 2. Auth | [002-auth-background-jobs](specs/002-auth-background-jobs/spec.md) | planned |
| 003 | API gateway and `/api/*` routing | 3. Gateway | — | — |
| 004 | Catalog service: events, venues and seats | 4. Catalog | — | — |
| 005 | booking-service: seat reservation with TTL, race protection | 5. Booking | — | — |
| 006 | Metrics: `/metrics` in all services (HTTP RED, Node.js, BullMQ, booking business metrics), Prometheus, Grafana dashboards | 6. Observability | — | — |
| 007 | Structured logs (JSON, requestId) + Loki | 6. Observability | — | — |
| 008 | Distributed tracing: OpenTelemetry + Tempo | 6. Observability | — | — |
| 009 | Booking saga via RabbitMQ | 7. Saga | — | — |
| 010 | payment-service: idempotent payments | 8. Payments | — | — |
| 011 | notification-service + outbox | 8. Payments | — | — |
| 012 | Web: catalog, event page, seat selection, [gateway-managed auth cookies](adr/0002-auth-refresh-token-rotation.md#browser-authentication) | Frontend (in parallel) | — | — |
| 013 | CI: lint, test, build on GitHub Actions | 9. CI/CD | — | — |
| 014 | Dockerfile per service, Helm, deploy to kind, kube-prometheus-stack | 10. Kubernetes | — | — |
| 015 | CD: deploy changed services | 10. Kubernetes | — | — |
| 016 | k6 load tests + alerts (Alertmanager) | 11. Load | — | — |
| 017 | Playwright end-to-end scenario | Tests | — | — |

Why this order (ADR-0005): business logic first, up to booking; once there are several services and
concurrent booking, metrics are added to all services at once, then logs and tracing before the saga.
From feature 006 on, every new feature adds its own metrics (review rule). Alerts come together with the load they are meant to catch.

The scaffold follows [ADR-0006](adr/0006-dependency-baseline-2026-11.md). Feature 001 provides the users and refresh sessions needed by feature 002. Feature 001 verifies shared guards on test routes. Feature 004 creates catalog-service and applies those guards: POST /events requires ADMIN (401 without credentials, 403 for USER, 201 for valid ADMIN creation), and GET /events returns 200 without credentials.
