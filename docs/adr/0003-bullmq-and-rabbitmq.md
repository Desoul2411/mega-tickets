# ADR-0003: BullMQ for background jobs, RabbitMQ for events between services

- Status: accepted
- Date: 2026-11-18

## Context

There are two different kinds of asynchronous work:
1. A background job **inside** a service (send an email, clean up data, a scheduled job).
2. An event that **other** services react to (`booking.confirmed`).

## Decision

- BullMQ + Redis for (1): retries with backoff, delays, cron (`upsertJobScheduler`), priorities, deduplication by `jobId`.
- RabbitMQ for (2): pub/sub via exchanges, one queue per subscriber, DLQ.
- Events are published to RabbitMQ through a transactional outbox. The booking saga continues to coordinate through RabbitMQ. Synchronous gateway calls use gRPC as defined in the [gateway transport decision](0007-grpc-gateway.md).

## Alternatives

| Option | Pros | Cons |
|---|---|---|
| RabbitMQ only | one broker | no convenient cron, delays or job UI |
| BullMQ only | one broker | weak pub/sub between services |
| Kafka | event log, replay | overkill at learning scale, harder to operate |

## Consequences

Two infrastructure dependencies (Redis, RabbitMQ). Both need metrics (queue length, failed jobs).
