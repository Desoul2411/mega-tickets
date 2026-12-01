# Roadmap

Spec statuses: `draft` → `approved` → `planned` → `implemented` (awaiting the owner's review) → `done` (committed).
Features without a spec are marked `—`; the spec is created with `/spec-new` when the feature's turn comes.

| # | Feature | Stage | Spec | Status |
|---|---|---|---|---|
| 000 | Monorepo scaffold | 1. Scaffold | [000-monorepo-scaffold](specs/000-monorepo-scaffold/spec.md) | done |
| 001 | Authentication, JWT guards and roles | 2. Auth | [001-auth](specs/001-auth/spec.md) | done |
| 002 | BullMQ background jobs (welcome email, token cleanup) | 2. Auth | [002-auth-background-jobs](specs/002-auth-background-jobs/spec.md) | done |
| 003 | User profile: first name, surname and phone number | 2. Auth (next after 002) | [003-user-profile](specs/003-user-profile/spec.md) | draft |
| 004 | Auth-service OpenAPI and Swagger UI | 2. Auth (after 003, before 005) | [004-swagger](specs/004-swagger/spec.md) | planned |
| 005 | API gateway and `/api/*` routing, public API OpenAPI and Swagger UI | 3. Gateway | — | — |
| 006 | Catalog service: events, venues and seats, OpenAPI and Swagger UI | 4. Catalog | — | — |
| 007 | booking-service: seat reservation with TTL, race protection, OpenAPI and Swagger UI | 5. Booking | — | — |
| 008 | Metrics: `/metrics` in all services (HTTP RED, Node.js, BullMQ, booking business metrics), Prometheus, Grafana dashboards | 6. Observability | — | — |
| 009 | Structured logs (JSON, requestId) + Loki | 6. Observability | — | — |
| 010 | Distributed tracing: OpenTelemetry + Tempo | 6. Observability | — | — |
| 011 | Booking saga via RabbitMQ | 7. Saga | — | — |
| 012 | payment-service: idempotent payments, OpenAPI and Swagger UI | 8. Payments | — | — |
| 013 | notification-service + outbox, OpenAPI and Swagger UI for its HTTP endpoints | 8. Payments | — | — |
| 014 | Web: catalog, event page, seat selection, [gateway-managed auth cookies](adr/0002-auth-refresh-token-rotation.md#browser-authentication) | Frontend (in parallel) | — | — |
| 015 | CI: lint, test, build on GitHub Actions | 9. CI/CD | — | — |
| 016 | Dockerfile per service, Helm, deploy to kind, kube-prometheus-stack | 10. Kubernetes | — | — |
| 017 | CD: deploy changed services | 10. Kubernetes | — | — |
| 018 | k6 load tests + alerts (Alertmanager) | 11. Load | — | — |
| 019 | Playwright end-to-end scenario | Tests | — | — |

Feature numbers follow execution order. The owner requested sequential numbering on 2026-11-30: user profile is 003, auth-service Swagger is 004, and API gateway is 005. Existing statuses and approvals are preserved.

## API documentation across services

The owner requested Swagger coverage for the other services on 2026-11-30. Deliver documentation within each service's feature, rather than postponing it to a final documentation stage. Feature 004 remains scoped to auth-service; its approved design and dependency authorization are unchanged.

- Feature 005 documents the gateway's actual public HTTP routes under `/api/*`, including forwarded routes. A gateway controller inventory alone is insufficient when routes use generic proxy handlers. Add documentation as public routes are introduced by later features. Feature 014 updates the public authentication documentation for gateway-managed cookies and CSRF behavior.
- Features 006, 007 and 012 include service-local OpenAPI documents and Swagger UI for Catalog, Booking and Payment respectively.
- Feature 013 includes documentation for Notification's actual HTTP surface, including health even if business processing is event-driven. RabbitMQ messages and BullMQ jobs are described separately in their feature contracts; do not invent HTTP endpoints for them.
- Each feature spec must include numbered requirements and acceptance criteria for `/docs`, `/docs-json`, correct request/response schemas, actual success/error codes, route-level security, synthetic examples and configuration defaults. Follow the 004 convention: enabled locally, disabled by default in production, explicit override, and no documentation routes when disabled.
- Derive data shapes from shared Zod contracts without adding NestJS dependencies to contracts. Verify the served OpenAPI document against implemented routes and contracts, test enabled/disabled configurations, and include a manual Swagger UI flow. Document service-internal and gateway-public paths and authentication as they actually differ.
- Concrete integrations, exact compatible dependencies and implementation tasks belong to each feature's design and tasks and require the normal approvals. This roadmap entry does not authorize package installation in additional services or prescribe runtime aggregation of service documents.

Why this order (ADR-0005): business logic first, up to booking; once there are several services and
concurrent booking, metrics are added to all services at once, then logs and tracing before the saga.
From feature 008 on, every new feature adds its own metrics (review rule). Alerts come together with the load they are meant to catch.

The scaffold follows [ADR-0006](adr/0006-dependency-baseline-2026-11.md). Feature 001 provides the users and refresh sessions needed by feature 002. Feature 001 verifies shared guards on test routes. Feature 006 creates catalog-service and applies those guards: POST /events requires ADMIN (401 without credentials, 403 for USER, 201 for valid ADMIN creation), and GET /events returns 200 without credentials.
