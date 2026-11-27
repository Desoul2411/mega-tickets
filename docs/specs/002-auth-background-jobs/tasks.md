# 002: Auth background jobs tasks

[Approved specification](./spec.md) · [Approved design](./design.md)

**Owner approved the design, tasks and listed dependency installations.** Completed: 0 / 13. Execute T001–T009 in order, then V001–V004. Each task depends on the preceding item. Paths below are relative to apps/auth-service unless prefixed with `root/`, which means the repository root. Run commands from the repository root with Node 26, the pinned pnpm 11 and Docker for integration checks. Record the exact command and observed result under each item before checking it. All test names identify their 002 acceptance criterion separately from feature 001.

## Implementation checklist

- [ ] **T001 — Add job dependencies, local infrastructure and optional configuration**
  - AC-1 through AC-4 prerequisites. No dependencies. Modify `package.json`, `root/pnpm-lock.yaml`, `root/compose.yaml`, `.env.example`, `src/config.ts` and `src/config.spec.ts`. Create `src/jobs/queues.ts` for queue names, cron default, limits and job options.
  - Check npm dist-tags/peer dependencies and add the approved runtime packages bullmq ^6.7.10, ioredis ^5.11.1 and nodemailer ^10.6.1, plus dev @testcontainers/redis ^12.2.2 and smtp-server ^3.21.7. Keep existing package versions and postgres service/volume intact. Configure loopback Redis 7 with AOF/noeviction and a named volume, Mailpit v1.34.0 SMTP and web UI. Implement configuration defaults, explicit enable/disable parsing and safe validation. Set jobs enabled in the example for local development. Existing settings without the flag run with jobs disabled.
  - Verify `docker compose config --quiet`, `docker compose up -d redis mailpit`, `docker compose exec -T redis redis-cli ping`, `pnpm install --frozen-lockfile`, `pnpm --filter @mega/auth-service test --testPathPatterns=config.spec` and `pnpm build`.

- [ ] **T002 — Persist exactly one welcome intent at registration**
  - AC-1, AC-2. Modify `prisma/schema.prisma`, `src/auth/auth.service.ts` and `test/credentials.e2e-spec.ts`. Create `prisma/migrations/20261127000000_welcome_email/migration.sql`.
  - Define WelcomeEmail, its state, nextDispatchAt index and cascading account FK per design. In the current transaction save the welcome intent together with the new account and initial session. Verify invalid signup creates none, successful signup one, duplicate signup/login add none, and forced transaction rollback leaves no account/family/intent. Keep schema changes additive and run pending-email assertions with workers disabled.
  - Verify `pnpm --filter @mega/auth-service db:generate`, `pnpm --filter @mega/auth-service build` and `pnpm --filter @mega/auth-service test:e2e --testPathPatterns=credentials.e2e-spec` against migrated disposable PostgreSQL.

- [ ] **T003 — Implement fair, recoverable welcome dispatch**
  - AC-1 through AC-3. Create `src/jobs/welcome-relay.service.ts`, `src/jobs/welcome-relay.service.spec.ts`, `test/jobs.fixture.ts` and `test/welcome-relay.e2e-spec.ts`.
  - Implement one relay pass, with bounded SKIP LOCKED due-page claiming and nextDispatchAt deferral. Submit job data, stable ID, five attempts, exponential backoff and retention per design. Reconcile a retained failed job to a conditional terminal receipt. Keep worker-enabled scheduling lifecycle for T006. Start isolated PostgreSQL/Redis once per integration suite and create a Prisma client/queue for assertions. Use real redis-cli/queue APIs through test helpers as needed, keeping fixture credentials out of output.
  - Test that duplicate dispatch yields one queue job, a failed add is retried after the DB lease is advanced to due in the fixture, a locked/paused older backlog leaves a later page reachable, and two relays dispatch the same logical intent safely. For terminal reconciliation, seed a real exhausted queue job via a one-attempt failing test processor and exercise the relay without resetting its attempts.
  - Verify `pnpm --filter @mega/auth-service test --testPathPatterns=welcome-relay.service.spec` and `pnpm --filter @mega/auth-service test:e2e --testPathPatterns=welcome-relay.e2e-spec`.

- [ ] **T004 — Send mail with a durable completion or failure outcome**
  - AC-1, AC-3. Create `src/jobs/welcome-email.service.ts`, `src/jobs/welcome-email.service.spec.ts`, `test/smtp.fixture.ts` and `test/welcome-delivery.e2e-spec.ts`.
  - Implement the parameterized welcome-row lock, recipient lookup, bounded SMTP call, conditional terminal writes and sanitized error boundary. Build a controlled loopback SMTP inbox that can accept DATA or deliver deterministic SMTP errors. Run the processor via real BullMQ/Redis with a migrated test database. On intermediate failures keep the row pending; on the fifth SMTP failure commit FAILED before throwing. Use safe error markers for permanent/temporary failures, SMTP library errors and DB errors. Inject the sender for unit tests.
  - Test initial duplicates, concurrent processing, one transient refusal then success, persistent refusal through five attempts, retained failed job and its attempts/strategy, SENT suppression after completed job removal and resubmission. Assert output and persisted job data/error contain no sentinel address, token, digest or SMTP diagnostic from the fixture. Record observed SMTP acceptances separately from attempts.
  - Verify `pnpm --filter @mega/auth-service test --testPathPatterns=welcome-email.service.spec` and `pnpm --filter @mega/auth-service test:e2e --testPathPatterns=welcome-delivery.e2e-spec`.

- [ ] **T005 — Remove fully expired families in bounded transactions**
  - AC-4 through AC-6. Create `src/jobs/refresh-cleanup.service.ts` and `test/cleanup-sessions.e2e-spec.ts`. Modify `src/auth/session.service.ts`.
  - Implement a fixed-cutoff batched Read Committed loop. Lock candidate RefreshFamily rows, recheck full eligibility in a fresh statement, delete children then parents and commit each batch. Check if logout's family still exists after taking the same lock. Preserve 204 on repeated logout of an existing revoked family. Use no raw unsafe SQL. Allow deterministic cutoff/batch control in direct processor tests.
  - Test expired/revoked histories, multiple batches, repeated runs, retention and replay of a used expired ancestor with an active successor, plus concurrent cleanup/refresh/logout. Use independent connections, ten concurrent operations and three rounds. Confirm surviving sessions, counts, and absence of user deletion. Add a held-lock case that commits a new live child before releasing the lock, then verify repeating cleanup preserves the complete family.
  - Verify `pnpm --filter @mega/auth-service test:e2e --testPathPatterns=cleanup-sessions.e2e-spec` and `pnpm --filter @mega/auth-service test:e2e --testPathPatterns=sessions.e2e-spec`.

- [ ] **T006 — Wire worker lifecycle and the UTC cleanup scheduler**
  - AC-1 through AC-4. Create `src/jobs/jobs.module.ts`, `src/jobs/jobs-runtime.service.ts` and `src/jobs/jobs-runtime.service.spec.ts`. Modify `src/app.module.ts` and `src/prisma/prisma.service.ts`.
  - Use enabled settings to create Redis producers/workers, catch error events, run the relay independently and upsert the scheduler on startup/reconnect. Ensure failed scheduler setup doesn't prevent relay progress, and dispatch failure doesn't block schedule restoration. Run the cleanup processor for each maintenance occurrence; stop timers/queue reads, drain bounded work and close resources before Prisma disconnects. Disabled processes create no Redis/SMTP handles. Use fixed job names and safe operational logs.
  - Unit-test default daily cron plus UTC timezone, same scheduler ID for overrides, nonoverlap, bounded producer failure and cancellation, guarded startup/retry and orderly shutdown. Use fakes/fake timers for lifecycle tests, with real reconnect checks in T007 and T008.
  - Verify `pnpm --filter @mega/auth-service test --testPathPatterns=jobs-runtime.service.spec`, `pnpm --filter @mega/auth-service test`, `pnpm lint` and `pnpm build`.

- [ ] **T007 — Exercise signup through outages, restarts and redelivery**
  - AC-1 through AC-3. Extend `test/jobs.fixture.ts` and `test/smtp.fixture.ts`. Create `test/jobs-process.fixture.ts` and `test/welcome.e2e-spec.ts`.
  - Launch .test-dist/src/main.js emitted by the existing test:e2e command in independently configured child processes. Use HTTP health readiness, an isolated SMTP inbox and a controllable loopback TCP gate for the fixed Redis endpoint. Close existing gated connections when cutting access. Pause the email queue before registration, assert one pending job and 201/pair, resume, confirm one mail and no additional work from duplicate signup/login.
  - Start with the gate closed, require HTTP readiness and 201, then stop/restart the service with the same DB/key/Redis address while the gate is still closed. Reopen the gate, wait for accepted mail and durable SENT without another signup. Submit duplicate jobs before delivery and after confirmed delivery. Inspect counts, queue payload/errors and captured child logs for privacy. Exercise explicit shutdown pending reconnect; use deadline-bound condition waits and clean up every handle.
  - Verify `pnpm --filter @mega/auth-service build`, `pnpm --filter @mega/auth-service test:e2e --testPathPatterns=welcome.e2e-spec` and `pnpm --filter @mega/auth-service test:e2e --testPathPatterns=welcome-delivery.e2e-spec`.

- [ ] **T008 — Verify one effective schedule across replicas and restart**
  - AC-4 through AC-6. Create `test/cleanup-schedule.e2e-spec.ts`, reusing `test/jobs.fixture.ts` and `test/jobs-process.fixture.ts`.
  - Observe the production scheduler's midnight pattern and UTC zone in Redis. Configure the same shorter pattern on two child instances pointed at the same isolated infrastructure. Restart one, inspect scheduler metadata, expect one stable scheduler, then await a real scheduler-produced job (not a manually added job). Verify deletion of expired revoked/unrevoked families and their rows, retention of users and active independent sessions. Use bounded waits on job completion and database predicates.
  - Verify `pnpm --filter @mega/auth-service build`, `pnpm --filter @mega/auth-service test:e2e --testPathPatterns=cleanup-schedule.e2e-spec` and `pnpm --filter @mega/auth-service test:e2e --testPathPatterns=cleanup-sessions.e2e-spec`.

- [ ] **T009 — Document local mail, queue inspection and operational limits**
  - AC-1 through AC-6. Modify `README.md` in apps/auth-service. Document enabled/disabled settings, migration and startup order, Redis persistence, retry and retention, SMTP ambiguity, receipt states, cleanup UTC configuration and safe failure inspection using BullMQ's getJob/getState APIs by opaque ID. Include a runnable short Node example that prints sanitized job state/attempt count only, using the service package's installed BullMQ. Explain rollout behavior and how to view Mailpit locally.
  - Verify `docker compose up -d postgres redis mailpit`, `pnpm --filter @mega/auth-service db:deploy`, `pnpm build`, `pnpm --filter @mega/auth-service start` and `curl --fail --silent http://localhost:3001/health`. With the sample jobs configuration, register a disposable local account, observe exactly one message at http://localhost:8025 and inspect the matching receipt/job state. Record counts and outcomes without credentials, addresses or raw tokens.

## Final verification

- [ ] **V001 — Verify all six acceptance criteria.** Depends on T009. Run `pnpm --filter @mega/auth-service test:e2e` with the freshly compiled child entry point, real containers and controlled SMTP. Record exact tests, confirmation counts, five terminal attempts, scheduler count/UTC and surviving family/session invariants beside AC-1 through AC-6 in this file. Include the Mailpit evidence from T009.
- [ ] **V002 — Verify workspace and auth regressions.** Depends on V001. Run `pnpm install --frozen-lockfile`, `pnpm build`, `pnpm lint`, `pnpm test` and `node --test scripts/test-scaffold.mjs`. Run the independent, uncached auth test:e2e script directly for DB/Redis checks. Record cmd/exit/results, including startup with unchanged 001 settings.
- [ ] **V003 — Obtain independent review.** Depends on V002. Check all source and migration diffs, AC evidence, startup/shutdown, privacy in job data/errors/logs, relay fairness, SMTP commit windows and session locking. Record verdict; reproduce any blocker/major with a test, add an unchecked rework task and repeat verification and review.
- [ ] **V004 — Hand off to the owner.** Depends on V003 APPROVE. Present acceptance evidence, checks, review outcome, exact diff and proposed commit under the project workflow. Keep spec/roadmap status consistent with verification and ownership. Each commit uses a new branch for its PR to main; the owner approves the exact diff and handles push.

## Rework and resume notes

No implementation checks have run. On resume reconcile this checklist with the spec, design, current source, git diff and actual verification evidence.
