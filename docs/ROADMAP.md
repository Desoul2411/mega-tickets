# Roadmap

Spec statuses: `draft` → `approved` → `planned` → `implemented` (awaiting review or required post-merge delivery verification) → `done` (committed and required delivery verification passed).
Features without a spec are marked `—`; the spec is created with `/spec-new` when the feature's turn comes.

| # | Feature | Stage | Spec | Status |
|---|---|---|---|---|
| 000 | Monorepo scaffold | 1. Scaffold | [000-monorepo-scaffold](specs/000-monorepo-scaffold/spec.md) | done |
| 001 | Authentication, JWT guards and roles | 2. Auth | [001-auth](specs/001-auth/spec.md) | done |
| 002 | BullMQ background jobs (welcome email, token cleanup) | 2. Auth | [002-auth-background-jobs](specs/002-auth-background-jobs/spec.md) | done |
| 003 | Baseline CI: lint, typecheck/build, unit and container-backed tests on PRs | 3. Early delivery | [003-baseline-ci](specs/003-baseline-ci/spec.md) | done |
| 004 | Auth container image, registry publication and native Argon2 runtime verification | 3. Early delivery | [004-auth-container-image](specs/004-auth-container-image/spec.md) | done |
| 005 | VPS Compose staging: migrations, automatic deployment, readiness and smoke tests | 3. Early delivery | [005-vps-compose-staging](specs/005-vps-compose-staging/spec.md) | implemented |
| 006 | User profile: first name, surname and phone number | 4. Profile and API | [006-user-profile](specs/006-user-profile/spec.md) | draft |
| 007 | Auth-service OpenAPI and Swagger UI | 4. Profile and API (after 006, before 008) | [007-swagger](specs/007-swagger/spec.md) | planned |
| 008 | API gateway: REST `/api/*` facade, gRPC to Auth, public OpenAPI and Swagger UI | 5. Gateway | — | — |
| 009 | Catalog service: events, venues and seats, gRPC contracts and gateway REST documentation | 6. Catalog | — | — |
| 010 | booking-service: seat reservation with TTL, race protection, gRPC contracts and gateway REST documentation | 7. Booking | — | — |
| 011 | Metrics: `/metrics` in existing services (HTTP and gRPC RED, Node.js, BullMQ, booking business metrics), Prometheus, Grafana dashboards | 8. Observability | — | — |
| 012 | Structured logs (JSON, HTTP/gRPC request correlation) + Loki | 8. Observability | — | — |
| 013 | Distributed tracing: HTTP, gRPC, Prisma and queues with OpenTelemetry + Tempo | 8. Observability | — | — |
| 014 | Booking saga via RabbitMQ | 9. Saga | — | — |
| 015 | payment-service: idempotent payments, gRPC contracts and gateway REST documentation | 10. Payments | — | — |
| 016 | notification-service + outbox, OpenAPI and Swagger UI for its HTTP endpoints | 10. Payments | — | — |
| 017 | Web: catalog, event page, seat selection, [gateway-managed auth cookies](adr/0002-auth-refresh-token-rotation.md#browser-authentication) | Frontend (in parallel) | — | — |
| 018 | Kubernetes: Helm, deploy existing images to kind, kube-prometheus-stack | 11. Kubernetes | — | — |
| 019 | Advanced CD: deploy affected services and approve production promotion of tested images | 11. Kubernetes | — | — |
| 020 | k6 load tests + alerts (Alertmanager) | 12. Load | — | — |
| 021 | Playwright end-to-end scenario | Tests | — | — |

Feature numbers follow execution order. CI and initial delivery now precede further product work; existing completion evidence and approvals are preserved. This documentation change schedules work and does not implement or deploy it.

## Early delivery sequence

After completed Auth and background jobs, implement baseline CI, container/registry delivery and the first VPS Docker Compose staging environment before profile and Swagger. CI runs on pull requests; merge to main builds and deploys authorized releases to staging after CI succeeds. The initial pipeline checks the whole small workspace. Later affected-service selection must include consumers of changed shared packages and use a meaningful comparison base.

Build once: identify images by commit SHA and record immutable digests. Promote the same verified images to production with separate configuration, databases and secrets, through a separately authorized release. Deployment applies backward-compatible migrations with serialization, starts the selected application release, checks readiness and executes safe smoke tests. Rollback restores a compatible image; it does not assume that SQL migrations or data can be reversed.

The initial staging scope includes Auth, its PostgreSQL and Redis dependencies, isolated development mail capture, persistent data and backups, HTTPS, secret management and a reproducible deployment procedure. Expose only intended HTTP routes; database, queue and mail administration ports stay private. Docker Compose health checks alone do not implement traffic routing, automatic restarts on unhealthy status or rolling updates. Service health probes, CI and image publication are complete. Feature 005 introduces staging.

The owner selected GHCR for feature 004. Package visibility and registry access configuration, staging VPS provider, domain, secret storage and repository release-approval capabilities must be defined during their concrete specs/designs. No hosting purchase, cloud resource creation, image publication or deployment is authorized by this roadmap update. Kubernetes and selective multi-service CD remain later stages. See [ADR-0008](adr/0008-early-continuous-delivery.md).

## API documentation across services

The owner requested Swagger coverage for the other services on 2026-11-30. Deliver documentation within each service's feature, rather than postponing it to a final documentation stage. Feature 007 remains scoped to auth-service; its approved design and dependency authorization are unchanged.

- Feature 008 documents the gateway's actual public REST routes under `/api/*`, including their gRPC-backed request/response and error mapping. Add documentation as public routes are introduced by later features. Feature 017 updates the public authentication documentation for gateway-managed cookies and CSRF behavior.
- Features 009, 010 and 015 define `.proto` contracts for Catalog, Booking and Payment and extend gateway REST/OpenAPI coverage. Swagger describes only actual HTTP endpoints, including service-local health probes; do not create duplicate business REST endpoints just for Swagger.
- Feature 016 includes documentation for Notification's actual HTTP surface, including health even if business processing is event-driven. RabbitMQ messages and BullMQ jobs are described separately in their feature contracts; do not invent HTTP endpoints for them.
- Each feature spec must include numbered requirements and acceptance criteria for `/docs`, `/docs-json`, correct request/response schemas, actual success/error codes, route-level security, synthetic examples and configuration defaults. Follow the 007 convention: enabled locally, disabled by default in production, explicit override, and no documentation routes when disabled.
- Derive HTTP data shapes from shared Zod contracts without adding NestJS dependencies to contracts. Internal `.proto` transport contracts and generated types remain separate from runtime Zod validation and require compatibility/mapping tests. Verify the served OpenAPI document against implemented routes and contracts, test enabled/disabled configurations, and include a manual Swagger UI flow. Document service-internal and gateway-public paths and authentication as they actually differ.
- Concrete integrations, exact compatible dependencies and implementation tasks belong to each feature's design and tasks and require the normal approvals. This roadmap entry does not authorize package installation in additional services or prescribe runtime aggregation of service documents.

Why this order (ADR-0005): business logic first, up to booking; once there are several services and
concurrent booking, metrics are added to all services at once, then logs and tracing before the saga.
From feature 011 on, every new feature adds its own metrics (review rule). Alerts come together with the load they are meant to catch.

The scaffold follows [ADR-0006](adr/0006-dependency-baseline-2026-11.md). Feature 001 provides the users and refresh sessions needed by feature 002. Feature 001 verifies shared guards on test routes. Feature 009 creates catalog-service with RPC-aware authentication/authorization and gateway REST routes. Public event creation requires ADMIN (401 without credentials, 403 for USER, 201 for valid ADMIN creation); public event reads return 200 without credentials. HTTP-only guards from 001 must be adapted and tested for RPC metadata rather than reused unchanged.
