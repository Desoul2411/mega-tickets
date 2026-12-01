# 002: Auth background jobs design

**Owner-approved design.** The [approved specification](./spec.md) covers AC-1 through AC-6. The existing auth service owns registration, refresh families and the only database touched by this feature. This design extends it with two BullMQ queues and a PostgreSQL record for each welcome email. The local environment gains Redis 7 and Mailpit. Feature 013 owns notification-service and RabbitMQ.

## Request and job flow

~~~mermaid
sequenceDiagram
  participant C as Buyer
  participant H as Auth HTTP
  participant P as PostgreSQL
  participant R as Welcome relay
  participant Q as BullMQ / Redis
  participant W as Email worker
  participant M as SMTP inbox
  C->>H: Register
  H->>P: Commit user, session and pending welcome
  P-->>H: Commit acknowledged
  H-->>C: 201 and token pair
  R->>P: Reserve a bounded page of due pending rows
  R->>Q: Add welcome job using account ID
  Q->>W: Deliver or retry
  W->>P: Lock pending welcome and look up recipient
  W->>M: Send welcome
  M-->>W: Accept recipient and message
  W->>P: Commit sent status
  W-->>Q: Complete
~~~

The database commit is the registration boundary. Neither queue availability nor SMTP participates in the request. BullMQ also produces scheduled cleanup jobs in the maintenance queue. Those jobs lock families in the same PostgreSQL table that SessionService already locks for refresh and logout.

## Interfaces and file ownership

| Surface | Contract |
|---|---|
| Auth HTTP and shared packages | Preserve feature 001 routes, status codes and JSON. Change registration only inside its current transaction in apps/auth-service/src/auth/auth.service.ts. |
| email queue | Job welcome-email with data containing only userId (UUID). Use jobId welcome-<userId>. Submit every occurrence of that account's job with identical options. |
| maintenance queue | Job cleanup-refresh-tokens with empty data. Use one scheduler ID cleanup-refresh-tokens-daily for the deployment, including when its cron changes. BullMQ generates occurrence IDs. |
| PostgreSQL | Extend apps/auth-service/prisma/schema.prisma and create a new migration. The outbox is service-private. |
| Runtime | Add jobs.module.ts, jobs-runtime.service.ts, queues.ts, welcome-relay.service.ts, welcome-email.service.ts and refresh-cleanup.service.ts under apps/auth-service/src/jobs/. Wire AppModule and existing configuration. |
| Local setup and verification | Extend docker-compose.yaml, apps/auth-service/.env.example and its README. New tests live in the existing auth-service Jest roots. Exact task paths and commands are in [tasks.md](./tasks.md). |

## Additive migration and registration

Create WelcomeEmail with userId (UUID primary key and FK to User, ON DELETE CASCADE), state (PENDING, SENT or FAILED, default PENDING), nextDispatchAt (default database now), and finishedAt (nullable). Index (state, nextDispatchAt, userId). Keep terminal rows as account-scoped receipts until account deletion. Existing users get no retroactive email. Existing test cleanup via user.deleteMany remains valid. Preserve all existing token/family referential actions.

Inside AuthService.register, create the single welcome row using the transaction client alongside the new User and SessionService.create. Rollback of any write removes all three. Unique email conflicts, invalid credentials and login cannot create a new intent. Every registration writes the intent, even where workers are disabled. Deploy the additive migration before enabling the new binary. Older binaries can continue reading the previous schema during rollout. Accounts registered by those older binaries have the previous signup behavior.

## Relay, delivery and recovery

1. While jobs are enabled, start one reconciliation loop per process after bootstrap, without awaiting Redis readiness on HTTP startup. Run one pass at a time and schedule the next pass after completion (e.g. five seconds). In a short transaction select up to 25 due PENDING rows ordered by nextDispatchAt and userId using FOR UPDATE SKIP LOCKED. Advance their nextDispatchAt by 60 seconds and commit before Redis I/O. Other instances can claim other pages. Expiring this reservation both recovers a crashed relay and keeps paused or slow jobs from starving newer work.
2. For each claimed account, use the same BullMQ job ID and five-attempt exponential configuration (one-second base). A bounded number of concurrent adds, e.g. four, prevents a failed connection from monopolizing a pass. Use finite Redis producer connection/command timeouts, limited retries, and disabled offline queueing. Recreate/reset a failed producer with bounded backoff where necessary. An unresolved readiness or command must be cancelled/disconnected at its deadline, avoiding accumulating abandoned promises or clients. SQL claims use bounded acquisition/statement timeouts. A lost enqueue acknowledgement, Redis outage or process restart leaves PENDING discoverable. An existing waiting, paused, active or delayed job coalesces subsequent adds. A retained failed job must never be automatically retried by the relay. When reconciliation finds a final failed job, compare-and-set its still-pending row to FAILED (covers infrastructure failures and stalled-job exhaustion). Redis persistence uses AOF and noeviction. Complete jobs can be removed after one day; failed email jobs remain directly inspectable, with their finite diagnostic category and attempt count, for 30 days. PostgreSQL terminal receipts outlive these windows.
3. Each email worker handles one job at a time initially. Validate the payload and look up the current email through the account ID. Lock the corresponding WelcomeEmail row in a Read Committed transaction and re-read state under the lock. SENT or a missing account finishes without sending. FAILED raises a sanitized unrecoverable failure. Serialize processing for a single account even if a Redis lock expires or a job is recreated. Keep SMTP I/O under this one **background** row lock, with an overall send deadline (e.g. 5 seconds), finite connection/greeting/socket timeouts and a longer bounded Prisma transaction deadline. This trades one database connection per active mail worker for straightforward serialization; registration/refresh do not acquire that row lock for existing accounts.
4. Send a fixed welcome message, with one recipient, no credentials or tokens, using Nodemailer. Require a successful send for that recipient. Set SENT and finishedAt and commit before resolving the processor. On SMTP failure return a failure outcome from the transaction. On the fifth attempt (job.attemptsMade + 1), commit FAILED and finishedAt first. Then throw a fresh generic error so BullMQ records failure and applies exponential backoff or exhausts the job. Do not forward SMTP responses, envelopes, recipient addresses or the original error into BullMQ or logs. Distinguish already FAILED from SMTP failure: replicas encountering FAILED send nothing and leave an inspectable failure. On DB failures, roll back and surface a sanitized error for BullMQ retry/reconciliation.
5. SMTP acceptance and the SENT commit are separate external operations. A timeout/crash/DB failure between them can lead to a duplicate on retry. Once SENT commits, any later delivery or re-enqueue is a no-op, even after Redis retention expires. Queue retry state belongs to Redis. An operational loss of Redis *data* can reset an in-flight job's attempt history; pending rows recover delivery, terminal receipts suppress automatic resends, and lost Redis diagnostics require restoring Redis persistence. The five-attempt behavior applies to a retained BullMQ job, including normal temporary Redis outages and service restarts.

## Refresh cleanup

Upsert a single BullMQ job scheduler on each replica with the same ID, queue name, cron and explicit UTC time zone. Default pattern: 0 0 0 * * * (midnight UTC); allow a six-field cron for local runs. Reconcile on startup and after a Redis reconnect, retrying failed initialization independently of HTTP requests. Use the same configuration across replicas. Worker replicas may overlap processing or redeliver a job; the database operation is idempotent. A daily schedule uses BullMQ's scheduling semantics when workers are offline. [BullMQ job schedulers](https://docs.bullmq.io/guide/job-schedulers/)

Capture a single UTC cutoff at job start. In each short Read Committed transaction:

1. Select up to 50 RefreshFamily IDs, ordered by ID, where no child has expiresAt greater than cutoff. Use a parameterized anti-existence query, LIMIT and FOR UPDATE OF the family rows SKIP LOCKED. Apply the same eligibility to revoked and unrevoked families. Existing familyId and expiry indexes support candidate checks. Add an index only if query evidence warrants a change.
2. Under the acquired locks, use a **separate statement** to recheck the full predicate on those IDs. This gets a fresh snapshot after any competing rotation has committed. A family with one unexpired child keeps its entire history, including used, expired and revoked tokens.
3. For the rechecked IDs only, delete their token rows first and their families second using the transaction client (the existing child FK is RESTRICT). Commit. Never touch User. Repeat until an empty candidate batch or shutdown. Families skipped while busy are eligible on later runs. Each transaction caps the number of families; deleting one family's complete history is the atomic unit. Partial job failure leaves committed batches safe to repeat.

SessionService.refresh already re-reads the token after acquiring the family lock. SessionService.logout presently treats a pre-lock lookup as sufficient even if cleanup removed the family while logout was waiting. Make the lock helper return whether the row exists, and reject a now-absent family (same 401 as an unknown token). Preserve idempotent 204 for an existing already-revoked family. Both endpoints continue to lock before session mutations. A used ancestor in a retained family still triggers revocation before the endpoint returns 401.

## Configuration, lifecycle and diagnostics

| Setting | Local behavior |
|---|---|
| AUTH_JOBS_ENABLED | Explicit boolean true/false. Default false when omitted for existing 001 configurations. Set true in the sample jobs setup. Disabled instances still record pending email. |
| REDIS_HOST, REDIS_PORT | Loopback and 6379 by default. Share the same Redis deployment across replicas. |
| SMTP_HOST, SMTP_PORT, SMTP_FROM | Loopback, 1025, and a valid local sender such as welcome@megatickets.test. Local Mailpit requires no credentials. |
| REFRESH_CLEANUP_CRON | Midnight UTC by default. Supply a short cron in integration tests. Keep queue names and limits centralized. |

Validate enabled settings without logging their values. Run Mailpit SMTP and web UI on loopback (1025 and 8025). Keep Postgres data intact and add a separate Redis volume. Parse the enable flag explicitly so the string false disables jobs. Put queues, workers and their lifecycle in JobsModule, with direct BullMQ 6 Redis-backed Queue and Worker APIs. Workers may reconnect continuously. Redis producers used by timers must fail within a bounded interval. No synchronous Redis/SMTP availability check on application initialization. Attach error handlers before running workers and catch every background promise. Keep a cancellable, single-flight initialization/reconciliation loop; enable queues once and avoid duplicate workers on reconnect. Shutdown stops new claims/scheduler retries, stops acquiring jobs, drains or cancels in-flight bounded work, closes workers/queues/transporter, then disconnects Prisma. Move Prisma's disconnect from onModuleDestroy to onApplicationShutdown and finish jobs shutdown during onModuleDestroy so module destruction order cannot disconnect the database first. Exercise shutdown with Redis unavailable. Avoid Node handles or timers left behind. [BullMQ connection behavior](https://docs.bullmq.io/guide/connections) · [Nodemailer send cancellation](https://nodemailer.com/guides/cancelling-a-send)

Log only job name, opaque job ID, status, attempt count and aggregate cleanup counts. Rate-limit repeated infrastructure error messages. Keep persisted failure messages and stacks generic. Add no jobs dashboard, metrics pipeline or HTTP endpoint in this feature.

## Dependencies, verification and rollout

The owner approved installation and lockfile updates for auth-service runtime dependencies bullmq ^6.7.10, ioredis ^5.11.1 (the Redis driver peer) and nodemailer ^10.6.1 and development dependencies @testcontainers/redis ^12.2.2 and smtp-server ^3.21.7. These releases have stable npm tags and both SMTP packages publish their own types. Recheck dist-tags and peer constraints at implementation per ADR-0006. Reuse existing PostgreSQL Testcontainers, Prisma, Jest, Supertest and Nest dependencies. Use the official Redis 7 and Mailpit v1.34.0 images locally. [Mailpit release](https://github.com/axllent/mailpit/releases/tag/v1.34.0)

| AC | Automated evidence relative to apps/auth-service/test/ |
|---|---|
| AC-1 | welcome.e2e-spec.ts pauses the real email queue, signs up, checks 201/pair and exactly one pending job, resumes and observes one accepted envelope. Duplicate signup and login leave one intent/job/message. Local smoke also checks Mailpit. |
| AC-2 | welcome.e2e-spec.ts starts a real child with Redis unreachable, registers, restarts it while Redis is still unreachable, restores the same endpoint and observes receipt without another signup. |
| AC-3 | welcome-delivery.e2e-spec.ts drives independent transient and persistent SMTP failures, real exponential retries and five attempts, retained failure, duplicate scheduling before work and after confirmed completion (including job removal). |
| AC-4 | cleanup-schedule.e2e-spec.ts inspects default UTC settings, runs a short schedule across two real instances and a restart, checks one scheduler, scheduled deletion with/without revocation, remaining users and independent active session. |
| AC-5 | cleanup-sessions.e2e-spec.ts creates an expired used ancestor with an unexpired successor, runs cleanup and asserts both rows remain; verifies replay rejection, successor denial and successful independent renewal. |
| AC-6 | cleanup-sessions.e2e-spec.ts repeats competing cleanup, real refresh and logout via independent connections and verifies exact family/token/user invariants. Include more than one batch and post-lock recheck. |

New suites match the existing test:e2e script. Use real Postgres 16 and Redis Testcontainers plus a loopback controlled SMTP inbox for delivery and faults. Start separate child processes for replicas/restarts using independent env, ports and the actual bootstrap compiled by test:e2e at .test-dist/src/main.js: 001's fixture mutates process.env and caches AppModule at import. Share the isolated DB/Redis/key across children; use a loopback Node TCP gate that holds its address across process restarts and drops or forwards Redis connections on demand. Tests wait on HTTP readiness, Redis job state/events and captured accepted mail with bounded deadlines. Clear queues/state only inside disposable fixtures. Release children, sockets, containers and queue listeners even when setup fails.

Apply the migration, enable Redis and Mailpit, configure and start auth. Record real queue/SMTP evidence without addresses or secrets. Rolling back the application preserves recorded intents and terminal receipts. A later enabled binary can drain pending work. The [checklist](./tasks.md) contains commands, final review and owner handoff.
