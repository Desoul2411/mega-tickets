---
paths:
  - "apps/**/src/jobs/**"
  - "apps/**/src/messaging/**"
  - "apps/**/src/outbox/**"
---

# Queues and events

- **BullMQ** — background jobs inside a service; **RabbitMQ** — events between services (ADR-0003).
- Queue, job and event names are constants in one file (`queues.ts`, `events.ts`), not string literals scattered around.
- Handlers are **idempotent**: redelivery must not corrupt data (check by id, upsert, unique key).
- Deduplicate enqueueing: `jobId` derived from a business key (`welcome-<userId>`).
- Retries: `attempts` + `backoff: exponential`; keep failed jobs (`removeOnFail` with an age) for investigation.
- Scheduled jobs — `queue.upsertJobScheduler(id, { pattern }, ...)`, not `setInterval` or `@nestjs/schedule`
  (those run on every replica).
- Minimal job payload (ids, not whole entities); the handler re-reads the data.
- Events: past-tense name with a version (`booking.confirmed.v1`), schema in `packages/contracts`.
  Changing the schema → a new version; keep the old one while it has subscribers.
- Publishing an event together with a data change — via a transactional outbox, not "write to DB, then publish".
- Log job start/failure/success with `job.id`, no PII.
