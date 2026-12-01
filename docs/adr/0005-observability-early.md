# ADR-0005: Observability after booking, with three signals (metrics, logs, traces)

- Status: accepted
- Date: 2026-11-18

## Context

We need to decide when to add monitoring. Too early — there's almost nothing to observe (2 services, no traffic),
extra infrastructure and a delay before business logic. Too late — debugging blind and a lot of work adding metrics to many services.

## Decision

- Business logic first, up to booking-service (002–007).
- Then observability as a block before the saga:
  - 008 — metrics in all services (shared module in `packages/common`), Prometheus, Grafana dashboards;
  - 009 — structured logs + Loki;
  - 010 — OpenTelemetry tracing + Tempo.
- Alerts (Alertmanager) — in feature 018 together with k6 load tests.
- The Grafana stack (Prometheus, Loki, Tempo) — one UI for all three signals.
- From feature 008 on, every new feature adds its own metrics if it has important behavior (review rule).

## Alternatives

| Option | Pros | Cons |
|---|---|---|
| Basic metrics right after 002 | habit from the first feature, cheaper to add | almost nothing to observe, longer road to business logic |
| Monitoring at the very end | fastest path to features | saga and payments debugged blind |
| ELK for logs / Jaeger for traces | popular | heavier, separate UIs instead of Grafana |

## Consequences

In 008 metrics are added to 4 services at once — more work, so we build a shared module that services plug in with one line.
By the saga (011) we already have metrics, logs and traces for debugging a distributed scenario.
