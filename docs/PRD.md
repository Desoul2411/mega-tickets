# PRD: MegaTickets

## Why this project

A learning but production-like project for mastering backend development.
The domain is chosen so that microservices and hard problems appear naturally:
concurrent booking of a single seat, idempotent payments, distributed transactions (saga), notifications.

## Users

- **Buyer** — browses events, picks seats, books, pays, receives a ticket.
- **Admin / organizer** — creates events, venues and seat maps, monitors sales.

## Key scenarios (MVP)

1. Sign-up and login (access + refresh tokens, rotation).
2. Event catalog: list, event page, seat map with taken seats.
3. Seat reservation with a timer (TTL), no double sales under concurrent requests.
4. Payment (stub provider), booking confirmation, cancellation on failure.
5. Notifications: welcome email, ticket email.
6. Admin: CRUD for events and seats.

## Out of scope

Real payments, mobile apps, multi-currency, refunds (maybe later).

## Non-functional requirements

- Every service is deployed and scaled independently.
- Booking p95 < 300 ms at 100 RPS (checked with k6 at the load-testing stage).
- RED metrics (rate, errors, duration) per service in Grafana.
- Tests: unit + integration + e2e for critical scenarios (booking, payment, auth).

## Learning goals → where they live in the project

| Skill | Where |
|---|---|
| Transactions, locks, races | booking-service |
| Sagas, outbox, idempotency | booking + payment + notification |
| Queues: BullMQ, RabbitMQ, retries, DLQ | auth-service jobs, cross-service events |
| Auth security | auth-service, gateway |
| Observability | Prometheus, Grafana, Loki, OpenTelemetry |
| Containers and orchestration | Docker, kind, Helm |
| CI/CD | GitHub Actions |
