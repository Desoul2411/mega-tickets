# 001: Authentication and role-based access tasks

[Approved specification](./spec.md) · [Approved design](./design.md)

The owner approved this checklist, the design and installation of its listed dependencies during implementation. Completed: 21 / 21 (17 implementation tasks and four final checks). Each task below depends on its predecessor unless a different dependency is stated. Paths are relative to the repository root. In file lists, `auth/` abbreviates `apps/auth-service/` and `common/` abbreviates `packages/common/`. Add each task's command, observed result and AC evidence only after verification succeeds.

## Implementation checklist

- [x] **T001 — Publish shared auth contracts**
  - AC-1, AC-3, AC-4, AC-6 through AC-13. No task dependencies.
  - Modify `packages/contracts/package.json`, `packages/contracts/src/index.ts`, `pnpm-lock.yaml`, `scripts/test-scaffold.mjs`. Create `packages/contracts/src/auth.ts` and `packages/contracts/test/auth.test.mjs`.
  - Implement the credential, token-pair, principal, role, email and current-account schemas and inferred types from the design. Export the canonical email schema for the seed. Test role/principal validation and the exact account response shape. Exercise registration limits including astral letters, Cyrillic, decimal digits, a final newline, forbidden punctuation and role injection. Login validation permits wrong string passwords to reach 401. Run all contracts test files and retain the existing public-entry test and its name. Extend the scaffold fixture input allowlist with both new contracts files.
  - Verify `pnpm --filter @mega/contracts build`, `pnpm --filter @mega/contracts lint`, `pnpm --filter @mega/contracts test` and `node --test scripts/test-scaffold.mjs` with Node 26 and pinned pnpm.
  - Evidence: Node 26.13.1 and pnpm 11.29.0. All four verification commands passed. Contracts tests passed 5/5, including password Unicode boundaries and strict public schemas. The isolated scaffold suite passed 5/5 after a network-enabled retry for frozen installation.

- [x] **T002 — Package the shared validation pipe**
  - AC-1, AC-7. Create `common/package.json`, `common/tsconfig.json`, `common/eslint.config.mjs`, `common/src/index.ts`, `common/src/zod-validation.pipe.ts` and `common/test/zod-validation.test.mjs`. Update `pnpm-lock.yaml`.
  - Match the contracts package's CommonJS entry point and declarations. The generic Nest pipe returns parsed data, and emits a sanitised 400 on invalid input. Test transformations and ensure a rejected input value is absent from the error response.
  - Verify `pnpm --filter @mega/common build`, `pnpm --filter @mega/common lint` and `pnpm --filter @mega/common test`.
  - Evidence: Node 26.13.1 and pnpm 11.29.0. Build and lint passed; 2/2 tests passed, covering parsed transformations and a sanitised 400. Nest common 12.6.0 satisfies the existing release-age policy.

- [x] **T003 — Bootstrap Nest and its test scripts**
  - AC-1 through AC-7 foundation. Create `auth/AGENTS.md`, `auth/package.json`, `auth/tsconfig.json`, `auth/tsconfig.test.json`, `auth/eslint.config.mjs`, `auth/jest.config.cjs`, `auth/src/main.ts`, `auth/src/app.module.ts`, `auth/src/health.controller.ts` and `auth/src/health.controller.spec.ts`. Update `pnpm-lock.yaml` and `.gitignore` (compiled test output).
  - Reference shared backend rules. Create strict NodeNext/CommonJS production and test builds with decorator metadata. Exclude generated code from lint and test discovery. Compile tests to a separate ignored directory and have Jest run the compiled JavaScript. Expose build, start (compiled entry point), lint, test (unit) and test:e2e (HTTP and concurrency against PostgreSQL) scripts, with path/name filtering forwarded to Jest. Wire /health, ConfigModule, PORT default 3001 and shutdown hooks. Include health unit coverage. Ensure shared workspace dependencies build first; consult the design's dependency inventory.
  - Verify `pnpm build`, `pnpm --filter @mega/auth-service lint`, `pnpm --filter @mega/auth-service test`.
  - Evidence: Node 26.13.1 and pnpm 11.29.0. Root build passed for all three packages; auth-service lint and the health unit test passed. Jest uses Node VM modules for Nest 12 ESM. The optional Jest watcher build is explicitly disabled in `pnpm-workspace.yaml`.

- [x] **T004 — Define auth storage and local database**
  - AC-1 through AC-6. Create `docker-compose.yaml`, `auth/.env.example`, `auth/prisma.config.ts`, `auth/prisma/schema.prisma`, `auth/prisma/migrations/20261125000000_basic_auth/migration.sql`, `auth/prisma/migrations/migration_lock.toml`. Update `auth/package.json`, `pnpm-lock.yaml`, `pnpm-workspace.yaml` as required for the approved Prisma build scripts.
  - Create User, RefreshFamily and RefreshToken per design, with an additive initial migration. Bind local auth_db to loopback using Postgres 16. Add db:generate and db:deploy scripts, arrange offline-of-database client generation at install/build, and honor an injected DATABASE_URL before loading service-local .env. Set a harmless generation-only placeholder if the generator requires a URL. Migration commands must require the configured database URL. Keep generated client files ignored. Verify using a fresh local auth database.
  - Verify `docker compose config --quiet`, `docker compose up -d --wait postgres`, `pnpm install --frozen-lockfile`, `pnpm --filter @mega/auth-service db:generate`, `pnpm --filter @mega/auth-service db:deploy` and `pnpm --filter @mega/auth-service exec prisma migrate status`.
  - Evidence: Docker Compose configuration and healthy PostgreSQL 16 startup passed. Frozen install and Prisma 7.10.1 client generation passed without a configured database URL. The first migration applied to a new auth_db, migrate status reported up to date, and Prisma migrate diff reported no difference. Prisma engine and CLI install scripts are allowed in workspace configuration.

- [x] **T005 — Connect configuration, Prisma and disposable HTTP test fixture**
  - AC-1 through AC-7. Create `auth/src/config.ts`, `auth/src/config.spec.ts`, `auth/src/prisma/prisma.service.ts`, `auth/src/prisma/prisma.module.ts`, `auth/test/fixture.ts` and `auth/test/health.e2e-spec.ts`. Modify `auth/src/app.module.ts`.
  - Validate required runtime settings and reject startup before listening on invalid settings. Configure PrismaPg through DI and release connections on shutdown. The fixture starts PostgreSQL 16, deploys migrations, injects its URL and a generated test key before bootstrapping the real app, and restores process state on teardown. Run suites in band to isolate environment changes. Test /health via Supertest and confirm a query through Prisma works. Capture test logger output for later redaction assertions.
  - Verify `pnpm build`, `pnpm --filter @mega/auth-service test` and `pnpm --filter @mega/auth-service test:e2e --testNamePattern=health` with Docker available.
  - Evidence: Node 26.13.1, pnpm 11.29.0 and Docker. Root build passed, auth-service unit tests passed 3/3, and the health HTTP test passed against PostgreSQL 16 Testcontainers after migration. Auth-service lint passed. Testcontainers optional SSH/native dependency scripts are disabled in workspace configuration.

- [x] **T006 — Implement password and token primitives**
  - AC-1, AC-3, AC-4, AC-6, AC-7. Create `auth/src/auth/password.service.ts`, `auth/src/auth/password.service.spec.ts`, `auth/src/auth/token.service.ts`, `auth/src/auth/token.service.spec.ts`.
  - Implement versioned async scrypt, random per-password salt, fixed-length comparison and dummy-hash verification. Limit active derivations to two per process (about 256 MiB of scrypt working memory plus process overhead). Issue signed JWT and random refresh material, digest and expiry as designed. Test exact Unicode input, incorrect inputs, independent salts, deterministic lifetime checks, JWT signature/claims and independent secrets.
  - Verify `pnpm --filter @mega/auth-service test` and `pnpm --filter @mega/auth-service build`.
  - Evidence: Node 26.13.1 and pnpm 11.29.0. Auth-service build and lint passed; all 7 unit tests passed. Coverage includes Unicode input, wrong and unknown credentials, unique salts, concurrent derivations, independently verified JWT claims and 30-day refresh expiry.

- [x] **T007 — Register an account and its first family atomically**
  - AC-1, AC-2, AC-3, AC-7. Create `auth/src/auth/auth.module.ts`, `auth/src/auth/auth.controller.ts`, `auth/src/auth/auth.service.ts`, `auth/src/auth/session.service.ts`, `auth/test/credentials.e2e-spec.ts`. Modify `auth/src/app.module.ts`.
  - Bind the registration schema and expose POST /auth/register. Encapsulate family creation and token-row issuance using the supplied transaction client. Select only response fields. Verify JWT signature, USER role and 900-second lifetime independently. Test malformed email, injected role, password boundaries and absence of user/session writes after each rejection. Verify duplicate email maps to 409.
  - Verify `pnpm --filter @mega/auth-service test:e2e --testNamePattern=registration` and `pnpm --filter @mega/auth-service build`.
  - Evidence: Node 26.13.1, pnpm 11.29.0 and PostgreSQL 16 Testcontainers. Five registration HTTP tests passed, covering signed claims, strict validation and boundaries, case-insensitive duplicate conflict and rollback after issuance failure. Auth-service build and lint passed. The concurrent registration invariant remains scheduled for T011.

- [x] **T008 — Authenticate an existing account on each device**
  - AC-3, AC-5, AC-6. Modify `auth/src/auth/auth.controller.ts`, `auth/src/auth/auth.service.ts`, `auth/test/credentials.e2e-spec.ts`.
  - Add POST /auth/login and test mixed-case email, independent families, equal 401 bodies for wrong password/unknown user, and distinct signed pairs on repeated login. Compare stored digests to SHA-256 of returned refresh secrets and verify expiry relative to row creation; exercise full password verification against the stored salted hash. Assert response keys and captured logs exclude private fields and values.
  - Verify `pnpm --filter @mega/auth-service test:e2e --testNamePattern=login`.
  - Evidence: Node 26.13.1, pnpm 11.29.0 and PostgreSQL 16 Testcontainers. Both focused login tests passed, covering normalized email, independent signed pairs and families, SHA-256 digests, expiry, password verification, identical 401 responses and redaction. Auth-service build and lint passed.

- [x] **T009 — Rotate refresh tokens and persist reuse revocation**
  - AC-4, AC-5. Modify `auth/src/auth/auth.controller.ts`, `auth/src/auth/session.service.ts`. Create `auth/test/sessions.e2e-spec.ts`.
  - Add POST /auth/refresh with the family lock, fresh post-lock reads, conditional consumption and committed denial outcomes in the design. Read the current account role when issuing the successor. Test successful rotation, unknown, expired and revoked credentials, and replay of an older ancestor after two rotations. Confirm its newest successor is denied after the HTTP 401.
  - Verify `pnpm --filter @mega/auth-service test:e2e --testNamePattern=refresh`.
  - Evidence: Node 26.13.1, pnpm 11.29.0 and PostgreSQL 16 Testcontainers. Five focused refresh HTTP tests passed, covering rotation, replay after expiry, revocation, unknown and expired secrets, rollback on issuance failure and current role. Auth-service build and lint passed. The concurrent refresh invariant remains scheduled for T011.

- [x] **T010 — Revoke a single device family on logout**
  - AC-6. Modify `auth/src/auth/auth.controller.ts`, `auth/src/auth/session.service.ts`, `auth/test/sessions.e2e-spec.ts`.
  - Add POST /auth/logout under the same lock. Verify empty 204, repeat logout, logout with a known consumed token, 401 on unknown token, rejection of the current secret after logout, continued renewal on another device, and previously issued access signature/expiry.
  - Verify `pnpm --filter @mega/auth-service test:e2e --testNamePattern=logout`.
  - Evidence: Node 26.13.1, pnpm 11.29.0 and PostgreSQL 16 Testcontainers. Three focused logout HTTP tests passed, covering independent sessions, valid access-token expiry, repeat and consumed-token logout, and unknown tokens. Auth-service build, lint and 7/7 unit tests passed.

- [x] **T011 — Prove registration and refresh invariants under contention**
  - AC-2, AC-5. Create `auth/test/races.e2e-spec.ts` using the real HTTP and database fixture.
  - Run case-variant registrations and duplicate refreshes with Promise.allSettled. Exercise two concurrent callers, then ten callers for three rounds with fresh inputs. Assert status counts, one canonical account and initial family, a single successor, committed family revocation after all callers finish, and successful renewal on an independent family. Use different pooled connections and avoid sleeps.
  - Verify `pnpm --filter @mega/auth-service test:e2e --testNamePattern=concurrent`.
  - Evidence: Node 26.13.1, pnpm 11.29.0 and PostgreSQL 16 Testcontainers. Both focused race tests passed: for 2 callers, registration returned one 201 and one 409 and refresh returned one 200 and one 401; in each of three 10-caller rounds registration returned one 201 and nine 409, while refresh returned one 200 and nine 401. Each refresh successor was rejected after revocation and the independent session renewed. Auth-service lint passed.

- [x] **T012 — Verify access tokens in a reusable Nest guard**
  - AC-8, AC-12. Create `common/src/auth/jwt-auth.guard.ts`, `common/src/auth/access-key.ts` and `common/test/jwt-auth.test.mjs`. Modify `common/src/index.ts`, `common/package.json` and `pnpm-lock.yaml`.
  - Export the guard and its key injection token. Accept one bearer credential; validate the algorithm, signature, mandatory expiry and runtime principal exactly as in the design. Assign only sub and role to the request. Test missing credentials, bad signature, expired/missing exp, unsupported algorithm, invalid UUID or role and the successful projected principal. Use a fixture key, a controlled timestamp and the real JWT library.
  - Verify `pnpm build`, `pnpm --filter @mega/common lint` and `pnpm --filter @mega/common test`.
  - Evidence: Node 26.13.1 and pnpm 11.29.0. Root build and common lint passed. All 4 common tests passed, including fixed-clock guard checks for valid HS256, projection, invalid or missing credentials, expiry, signature, algorithm, subject and role.

- [x] **T013 — Expose role metadata, role checks and the current principal**
  - AC-9 through AC-12. Create `common/src/auth/roles.decorator.ts`, `common/src/auth/roles.guard.ts`, `common/src/auth/current-user.decorator.ts` and `common/test/roles.test.mjs`. Modify `common/src/index.ts`.
  - Implement Roles metadata, Reflector lookup and CurrentUser. Test role matches, 403 for insufficient role, absence of role restrictions and precedence of method metadata over class metadata. Exercise the decorator through a real HTTP handler in T015.
  - Verify `pnpm --filter @mega/common build`, `pnpm --filter @mega/common test` and `pnpm --filter @mega/common lint`.
  - Evidence: Node 26.13.1 and pnpm 11.29.0. Common build and lint passed and all 7 tests passed, including 401/403, allowed roles, handler metadata precedence and absent role metadata. CurrentUser HTTP exercise remains scheduled for T015.

- [x] **T014 — Exercise protected and public routes in a Nest test application**
  - AC-8 through AC-11. Create `auth/test/guard-app.fixture.ts` and `auth/test/authorization.e2e-spec.ts`. Modify `auth/test/fixture.ts` to bootstrap a supplied module using the same PostgreSQL 16 Testcontainers lifecycle.
  - Compose a test-only module with shared guards and a verification-key provider. Mount GET /test/admin with JwtAuthGuard, RolesGuard and ADMIN metadata and GET /test/public as a public control. Assert the observed status, response and handler invocation counts for authenticated USER/ADMIN, missing/invalid/expired tokens and a public unauthenticated call. Keep fixture controllers outside the production module and build. Name the cases with their AC numbers and the word authorization for focused execution.
  - Verify `pnpm --filter @mega/auth-service test:e2e --testNamePattern=authorization`.
  - Evidence: Node 26.13.1, pnpm 11.29.0 and PostgreSQL 16 Testcontainers. Five focused HTTP tests passed, including invalid JWT cases, USER denied before handler, ADMIN allowed, public route and 404 for both test-only routes in the production module. Auth-service lint passed.

- [x] **T015 — Expose the current account through the guarded endpoint**
  - AC-8, AC-12. Modify `auth/src/auth/auth.module.ts`, `auth/src/auth/auth.controller.ts` and `auth/src/auth/auth.service.ts`. Create `auth/test/me.e2e-spec.ts`.
  - Bind the shared guard's verification key from validated config, using the same key as the signer. Add GET /auth/me guarded per route. Use CurrentUser and select only id/email/role for its sub. In the real app fixture register two users and verify responses against CurrentAccountSchema and the expected identity. Reject unauthenticated access and a valid token whose account is missing. Use the word current-account in the focused test names.
  - Verify `pnpm --filter @mega/auth-service test:e2e --testNamePattern=current-account` and `pnpm --filter @mega/auth-service build`.
  - Evidence: Node 26.13.1, pnpm 11.29.0 and PostgreSQL 16 Testcontainers. Three focused HTTP tests passed, covering both account identities and exact DTO, missing credentials, and a valid JWT for a missing account. Auth-service build and lint passed.

- [x] **T016 — Document and exercise local startup**
  - AC-1 through AC-12 operational prerequisites. Create `auth/README.md`. Document Node/pnpm and Docker setup, local database URL, signing-key generation and encoding, installation, migrations, build/start, endpoint contracts and the unit/real-database test commands. Explain per-route guard order, the process password hashing budget and single-device renewal semantics. Keep credential values out of output.
  - Verify from the repository root with service-local settings configured: `docker compose up -d --wait postgres`, `pnpm --filter @mega/auth-service db:deploy`, `pnpm build`, `pnpm --filter @mega/auth-service start`, and in a second terminal `curl --fail --silent http://localhost:3001/health`.
  - Evidence: PostgreSQL 16 started healthy, migration deployment reported no pending migrations, and root build succeeded. Auth-service started on port 3001 using shell-injected configuration. GET /health returned 200 with `{"status":"ok"}`. The verification process was stopped afterward.

- [x] **T017 — Seed a local administrator and verify a fresh login**
  - AC-13 (manual). Create `auth/src/seed-admin.ts`. Modify `auth/package.json`, `auth/.env.example` and `auth/README.md`.
  - Add the seed:admin script for the compiled CLI entry point. Reuse email canonicalization and the service's Prisma settings, update only the target account's role, disconnect and return a nonzero exit on invalid input or unknown account. Document ADMIN_EMAIL as seed-only. Server startup and normal tests work without this variable.
  - Manual procedure in the README: start the local service as in T016, register a fresh buyer and set ADMIN_EMAIL to that address. Run `pnpm build` and `pnpm --filter @mega/auth-service seed:admin` twice. Sign in again with the same credentials, verify the returned JWT locally using HS256 and the configured key, and check that its subject matches the buyer and role is ADMIN. Supply a runnable local request/verification example in the README that emits only the observed status and role. Record the seed exits and fresh-login result without credentials or tokens.
  - Evidence: the documented local procedure returned registration 201, seed exit codes 0/0, and fresh login 200 with a verified HS256 signature, matching subject and ADMIN role. Invalid and unknown email checks exited nonzero. Root build and auth-service lint passed. No credentials or tokens were printed.

## Final verification

- [x] **V001 — Verify all 13 acceptance criteria.** Depends on T017. Run `pnpm --filter @mega/auth-service test:e2e` directly against isolated PostgreSQL 16 Testcontainers. Record each AC-1 through AC-12 test name/path and HTTP/database outcome, including race counts, rejected-handler counts and current-account identity. Execute the documented T017 seed procedure for AC-13, including a fresh login, and record the observed role. Record local startup evidence from T016.
  - Evidence: Full `pnpm --filter @mega/auth-service test:db` (the script name before R005) passed 7 suites and 29 tests on PostgreSQL 16 Testcontainers after R001 and R002. The following test names map to the acceptance criteria.
    - AC-1: `credentials.e2e-spec.ts: creates a USER, an initial family and a signed token pair` returned 201 with valid USER JWT; `rejects invalid inputs without creating any records` returned 400 with no records.
    - AC-2: `races.e2e-spec.ts: concurrent case-variant registrations create exactly one account` observed 1×201/1×409 with two callers and 1×201/9×409 in each of three ten-caller rounds; one account and family remained.
    - AC-3: `credentials.e2e-spec.ts: login creates independent signed sessions and stores only secret digests` returned 200 for normalized credentials, verified hashes and 30-day expiry; `login gives identical 401 responses for unknown accounts and wrong passwords` confirmed equal 401 responses.
    - AC-4: `sessions.e2e-spec.ts: rotates once, persists replay revocation and rejects the newest successor` observed 200/401/401; `rejects unknown, expired and revoked refresh tokens` observed 401 for each case.
    - AC-5: `races.e2e-spec.ts: concurrent renewals revoke the successor and leave another session usable` observed 1×200/1×401 with two callers and 1×200/9×401 in each of three ten-caller rounds, followed by successor 401 and independent-session 200.
    - AC-6: `sessions.e2e-spec.ts: logout revokes one family and leaves another device and access JWT active` returned 204, revoked refresh 401 and independent refresh 200; access JWT remained valid with its 900-second lifetime.
    - AC-7: `credentials.e2e-spec.ts: accepts the two password length boundaries` returned 201 for lengths 8 and 128; `rejects invalid inputs without creating any records` returned 400 with no writes for forbidden lengths and characters.
    - AC-8: `authorization.e2e-spec.ts: authorization rejects missing, malformed, invalid and expired bearer tokens` and `me.e2e-spec.ts: rejects current-account access without an access token` returned 401 without invoking the protected handler.
    - AC-9 and AC-10: `authorization.e2e-spec.ts: authorization denies USER before executing the admin handler` returned 403 and zero handler calls; `authorization allows ADMIN to execute the handler` returned 200 and one call.
    - AC-11: `authorization.e2e-spec.ts: authorization leaves the public route accessible without credentials` returned 200.
    - AC-12: `me.e2e-spec.ts: returns only the authenticated user account` returned exact id, email and role for both registered accounts.
    - AC-13 (manual): the T017 README procedure was repeated after rework and registered a fresh account (201), completed seed twice (0/0) and returned 200 on fresh login. Independent HS256 verification confirmed matching subject and ADMIN role. T016 verified local startup and health 200.

- [x] **V002 — Verify the workspace and scaffold.** Depends on V001. Run `pnpm install --frozen-lockfile`, `pnpm build`, `pnpm lint` and `pnpm test`. The isolated scaffold suite passed at T001. The owner waived its repeat run after workspace changes. Check the scaffold's input fixture still includes all contracts sources/tests and retains the frozen-lockfile/public-entry/deliberate-failure checks. Record command results in this file.
  - Evidence after R001 and R002: `pnpm install --frozen-lockfile` passed; root `pnpm build` passed for all three packages using Turbo cache (auth-service build also ran uncached after the fixes); root `pnpm lint` passed for all three packages (auth-service uncached); root `pnpm test` passed contracts 5/5 and common 7/7 from cache and auth-service 8/8 uncached. The isolated scaffold suite was not rerun per owner waiver. Its input list and frozen-install, public-entry and intentional-failure assertions were inspected and remain present.

- [x] **V003 — Obtain independent review.** Depends on V002. Reviewer inspects the diff including new files, all AC evidence, privacy, migration, locking, rollback behavior, guard ordering, JWT checks, response projection and seed behavior. Record verdict and findings here. Add unchecked R001 etc. for required fixes, reproduce defects with tests, rerun V001/V002 and review again.
  - Evidence: Independent re-review after R001 and R002 returned APPROVE with no blocker or major findings. The reviewer ran all eight auth-service unit tests and checked the diff, regression tests and V001 evidence.

- [x] **V004 — Hand off to the owner.** Depends on V003 APPROVE. Present AC evidence, exact checks, review outcome, diff including untracked files and a proposed Conventional Commit. Update lifecycle status in `docs/specs/001-auth/spec.md` and `docs/ROADMAP.md` per workflow. Obtain explicit approval for the exact diff before committing. The owner requested the implementation commit on the current feature branch and handles the push and PR.
  - The owner approved commit `2a9bbad` (`feat(auth): implement authentication and role-based access`) and merged it into main through PR #2 (`e781c3c`).

## Rework and resume notes

Initial review requested changes to error handling. R001 and R002 are fixed and V001 and V002 were repeated. The independent reviewer approved the resulting changes.

- [x] **R001 — Sanitize HTTP errors and diagnostics.** Default parser and unexpected exception handling can include submitted data. Regression tests first reproduced both leaks: parser response reflected a synthetic body marker and the unexpected exception marker appeared in logger arguments. The global HTTP filter now preserves status codes and returns standard status messages while logging only a generic unexpected-error category. Three focused HTTP regression tests passed on PostgreSQL 16 Testcontainers, including 400, 404, 413 and 500 redaction with all logger arguments captured. Auth-service build, lint and 7/7 unit tests passed.
- [x] **R002 — Sanitize malformed database URL diagnostics.** The regression test first reproduced the raw Invalid URL exception. The refinement now checks URL.canParse before constructing a URL, and the focused unit test passes with the generic configuration error.

- [x] **R003 — Resolve the TypeScript parser root for each workspace package.** Running ESLint once from the repository root with files from all three packages first reproduced the ambiguous TSConfigRootDirs error. The three ESLint configurations now set `tsconfigRootDir` to their own directory in the TypeScript block. One ESLint process then checked the source and test files of all three packages with zero warnings or errors. Root build, lint, all 20 unit tests and all 29 PostgreSQL tests passed. Independent review approved the configuration change.

- [x] **R004 — Preserve the duplicate-registration message (AC-2).** The regression in `apps/auth-service/test/credentials.e2e-spec.ts` first received `Conflict` instead of `Email is already registered`. The HTTP filter now permits the fixed message for the duplicate-email exception. The redaction suite checks that other conflict responses still use the generic reason phrase. Root build, lint and 20 unit tests passed. All 30 HTTP and integration tests passed on PostgreSQL 16. Independent review approved the change.

- [x] **R005 — Name the HTTP test suite consistently.** The renamed `test:e2e` script discovered all seven suites, including `auth/test/races.e2e-spec.ts`, and all 30 tests passed on PostgreSQL 16. Root lint and independent review passed. The unit command still discovers four auth-service unit suites.

On resume read the specification, design and checklist, then reconcile evidence with git status, diff and code.

- [x] **R006 — Switch password storage to Argon2id (AC-1, AC-3, AC-7).**
  - Owner approved the R006 design, exact runtime dependency and native build permission on 2026-11-30. The original T/V evidence above covers the delivered scrypt revision. Record separate R006 results here.
  - First update `apps/auth-service/src/auth/password.service.spec.ts` to require the Argon2id v19 profile, unique salts, full case-sensitive Unicode verification including a 128-code-point password, and false for legacy scrypt, malformed and out-of-profile hashes. Exercise the valid dummy path, a native operational rejection, and queued derivations completing after an error. Record the expected baseline failure with `pnpm --filter @mega/auth-service test --testPathPatterns=password.service.spec`.
  - Add `argon2: true` under `allowBuilds` in `pnpm-workspace.yaml`; run `pnpm --filter @mega/auth-service add --save-exact argon2@0.45.2` to update `apps/auth-service/package.json` and `pnpm-lock.yaml`. Verify `pnpm --filter @mega/auth-service exec node -e "require('argon2')"`.
  - Update `apps/auth-service/src/auth/password.service.ts` per the design. Wrap native calls with the existing two-slot algorithm. Update `apps/auth-service/test/credentials.e2e-spec.ts` to assert the stored PHC profile after real registration and preserve existing correct-login, identical failure responses and redaction checks. Update the hashing/memory and disposable-account guidance in `apps/auth-service/README.md`.
  - Verify `pnpm --filter @mega/auth-service test --testPathPatterns=password.service.spec` and `pnpm --filter @mega/auth-service test:e2e --testPathPatterns=credentials.e2e-spec`; then run `pnpm build`, `pnpm lint`, `pnpm test` and `pnpm --filter @mega/auth-service test:e2e` with Docker. Record observed results and obtain a new independent APPROVE covering native packaging, PHC parameters, error mapping, limiter, credentials redaction and AC evidence. Rerun relevant checks and review after any fixes.

  - Completion evidence (2026-11-30): the initial focused password suite failed 1/3 because the delivered hash was scrypt; after implementation all 4 password tests passed. `argon2@0.45.2` installed with the approved native permission and `require('argon2')` succeeded. Focused PostgreSQL credentials tests passed 9/9 after granting Docker access. Final `pnpm build` and `pnpm lint` passed for all 3 packages; `pnpm test` passed 22 auth-service tests, plus cached contracts 5/5 and common 7/7. The full `pnpm --filter @mega/auth-service test:e2e` passed 48/48 across 12 suites in 80.871 seconds with Docker access; the initial sandbox attempt could not find a container runtime and was not counted as verification. Functional registration, correct/incorrect login, Unicode boundaries, refresh rotation, logout and background-job regression passed against disposable containers. `git diff --check` passed.
  - Independent review: APPROVE, no blocker or major findings. The reviewer additionally verified the fixed dummy hash using native Argon2 and tested the two-slot FIFO limit across two service instances, including slot transfer after failure. No database reset, Prisma migration, legacy compatibility, commit or push was performed. Historical T/V evidence above remains specific to the earlier revision; these results cover R006.
