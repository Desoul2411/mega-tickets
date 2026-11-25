# 001: Authentication and role-based access tasks

[Approved specification](./spec.md) · [Approved design](./design.md)

The owner approved this checklist, the design and installation of its listed dependencies during implementation. Completed: 0 / 21 (17 implementation tasks and four final checks). Each task below depends on its predecessor unless a different dependency is stated. Paths are relative to the repository root. In file lists, `auth/` abbreviates `apps/auth-service/` and `common/` abbreviates `packages/common/`. Add each task's command, observed result and AC evidence only after verification succeeds.

## Implementation checklist

- [ ] **T001 — Publish shared auth contracts**
  - AC-1, AC-3, AC-4, AC-6 through AC-13. No task dependencies.
  - Modify `packages/contracts/package.json`, `packages/contracts/src/index.ts`, `pnpm-lock.yaml`, `scripts/test-scaffold.mjs`. Create `packages/contracts/src/auth.ts` and `packages/contracts/test/auth.test.mjs`.
  - Implement the credential, token-pair, principal, role, email and current-account schemas and inferred types from the design. Export the canonical email schema for the seed. Test role/principal validation and the exact account response shape. Exercise registration limits including astral letters, Cyrillic, decimal digits, a final newline, forbidden punctuation and role injection. Login validation permits wrong string passwords to reach 401. Run all contracts test files and retain the existing public-entry test and its name. Extend the scaffold fixture input allowlist with both new contracts files.
  - Verify `pnpm --filter @mega/contracts build`, `pnpm --filter @mega/contracts lint`, `pnpm --filter @mega/contracts test` and `node --test scripts/test-scaffold.mjs` with Node 26 and pinned pnpm.

- [ ] **T002 — Package the shared validation pipe**
  - AC-1, AC-7. Create `common/package.json`, `common/tsconfig.json`, `common/eslint.config.mjs`, `common/src/index.ts`, `common/src/zod-validation.pipe.ts` and `common/test/zod-validation.test.mjs`. Update `pnpm-lock.yaml`.
  - Match the contracts package's CommonJS entry point and declarations. The generic Nest pipe returns parsed data, and emits a sanitised 400 on invalid input. Test transformations and ensure a rejected input value is absent from the error response.
  - Verify `pnpm --filter @mega/common build`, `pnpm --filter @mega/common lint` and `pnpm --filter @mega/common test`.

- [ ] **T003 — Bootstrap Nest and its test scripts**
  - AC-1 through AC-7 foundation. Create `auth/AGENTS.md`, `auth/package.json`, `auth/tsconfig.json`, `auth/tsconfig.test.json`, `auth/eslint.config.mjs`, `auth/jest.config.cjs`, `auth/src/main.ts`, `auth/src/app.module.ts`, `auth/src/health.controller.ts` and `auth/src/health.controller.spec.ts`. Update `pnpm-lock.yaml` and `.gitignore` (compiled test output).
  - Reference shared backend rules. Create strict NodeNext/CommonJS production and test builds with decorator metadata. Exclude generated code from lint and test discovery. Compile tests to a separate ignored directory and have Jest run the compiled JavaScript. Expose build, start (compiled entry point), lint, test (unit) and test:db (integration/e2e) scripts, with path/name filtering forwarded to Jest. Wire /health, ConfigModule, PORT default 3001 and shutdown hooks. Include health unit coverage. Ensure shared workspace dependencies build first; consult the design's dependency inventory.
  - Verify `pnpm build`, `pnpm --filter @mega/auth-service lint`, `pnpm --filter @mega/auth-service test`.

- [ ] **T004 — Define auth storage and local database**
  - AC-1 through AC-6. Create `compose.yaml`, `auth/.env.example`, `auth/prisma.config.ts`, `auth/prisma/schema.prisma`, `auth/prisma/migrations/20261125000000_basic_auth/migration.sql`, `auth/prisma/migrations/migration_lock.toml`. Update `auth/package.json`, `pnpm-lock.yaml`, `pnpm-workspace.yaml` as required for the approved Prisma build scripts.
  - Create User, RefreshFamily and RefreshToken per design, with an additive initial migration. Bind local auth_db to loopback using Postgres 16. Add db:generate and db:deploy scripts, arrange offline-of-database client generation at install/build, and honor an injected DATABASE_URL before loading service-local .env. Set a harmless generation-only placeholder if the generator requires a URL. Migration commands must require the configured database URL. Keep generated client files ignored. Verify using a fresh local auth database.
  - Verify `docker compose config --quiet`, `docker compose up -d --wait postgres`, `pnpm install --frozen-lockfile`, `pnpm --filter @mega/auth-service db:generate`, `pnpm --filter @mega/auth-service db:deploy` and `pnpm --filter @mega/auth-service exec prisma migrate status`.

- [ ] **T005 — Connect configuration, Prisma and disposable HTTP test fixture**
  - AC-1 through AC-7. Create `auth/src/config.ts`, `auth/src/config.spec.ts`, `auth/src/prisma/prisma.service.ts`, `auth/src/prisma/prisma.module.ts`, `auth/test/fixture.ts` and `auth/test/health.e2e-spec.ts`. Modify `auth/src/app.module.ts`.
  - Validate required runtime settings and reject startup before listening on invalid settings. Configure PrismaPg through DI and release connections on shutdown. The fixture starts PostgreSQL 16, deploys migrations, injects its URL and a generated test key before bootstrapping the real app, and restores process state on teardown. Run suites in band to isolate environment changes. Test /health via Supertest and confirm a query through Prisma works. Capture test logger output for later redaction assertions.
  - Verify `pnpm build`, `pnpm --filter @mega/auth-service test` and `pnpm --filter @mega/auth-service test:db --testNamePattern=health` with Docker available.

- [ ] **T006 — Implement password and token primitives**
  - AC-1, AC-3, AC-4, AC-6, AC-7. Create `auth/src/auth/password.service.ts`, `auth/src/auth/password.service.spec.ts`, `auth/src/auth/token.service.ts`, `auth/src/auth/token.service.spec.ts`.
  - Implement versioned async scrypt, random per-password salt, fixed-length comparison and dummy-hash verification. Limit active derivations to two per process (about 256 MiB of scrypt working memory plus process overhead). Issue signed JWT and random refresh material, digest and expiry as designed. Test exact Unicode input, incorrect inputs, independent salts, deterministic lifetime checks, JWT signature/claims and independent secrets.
  - Verify `pnpm --filter @mega/auth-service test` and `pnpm --filter @mega/auth-service build`.

- [ ] **T007 — Register an account and its first family atomically**
  - AC-1, AC-2, AC-3, AC-7. Create `auth/src/auth/auth.module.ts`, `auth/src/auth/auth.controller.ts`, `auth/src/auth/auth.service.ts`, `auth/src/auth/session.service.ts`, `auth/test/credentials.e2e-spec.ts`. Modify `auth/src/app.module.ts`.
  - Bind the registration schema and expose POST /auth/register. Encapsulate family creation and token-row issuance using the supplied transaction client. Select only response fields. Verify JWT signature, USER role and 900-second lifetime independently. Test malformed email, injected role, password boundaries and absence of user/session writes after each rejection. Verify duplicate email maps to 409.
  - Verify `pnpm --filter @mega/auth-service test:db --testNamePattern=registration` and `pnpm --filter @mega/auth-service build`.

- [ ] **T008 — Authenticate an existing account on each device**
  - AC-3, AC-5, AC-6. Modify `auth/src/auth/auth.controller.ts`, `auth/src/auth/auth.service.ts`, `auth/test/credentials.e2e-spec.ts`.
  - Add POST /auth/login and test mixed-case email, independent families, equal 401 bodies for wrong password/unknown user, and distinct signed pairs on repeated login. Compare stored digests to SHA-256 of returned refresh secrets and verify expiry relative to row creation; exercise full password verification against the stored salted hash. Assert response keys and captured logs exclude private fields and values.
  - Verify `pnpm --filter @mega/auth-service test:db --testNamePattern=login`.

- [ ] **T009 — Rotate refresh tokens and persist reuse revocation**
  - AC-4, AC-5. Modify `auth/src/auth/auth.controller.ts`, `auth/src/auth/session.service.ts`. Create `auth/test/sessions.e2e-spec.ts`.
  - Add POST /auth/refresh with the family lock, fresh post-lock reads, conditional consumption and committed denial outcomes in the design. Read the current account role when issuing the successor. Test successful rotation, unknown, expired and revoked credentials, and replay of an older ancestor after two rotations. Confirm its newest successor is denied after the HTTP 401.
  - Verify `pnpm --filter @mega/auth-service test:db --testNamePattern=refresh`.

- [ ] **T010 — Revoke a single device family on logout**
  - AC-6. Modify `auth/src/auth/auth.controller.ts`, `auth/src/auth/session.service.ts`, `auth/test/sessions.e2e-spec.ts`.
  - Add POST /auth/logout under the same lock. Verify empty 204, repeat logout, logout with a known consumed token, 401 on unknown token, rejection of the current secret after logout, continued renewal on another device, and previously issued access signature/expiry.
  - Verify `pnpm --filter @mega/auth-service test:db --testNamePattern=logout`.

- [ ] **T011 — Prove registration and refresh invariants under contention**
  - AC-2, AC-5. Create `auth/test/races.int-spec.ts` using the real HTTP and database fixture.
  - Run case-variant registrations and duplicate refreshes with Promise.allSettled. Exercise two concurrent callers, then ten callers for three rounds with fresh inputs. Assert status counts, one canonical account and initial family, a single successor, committed family revocation after all callers finish, and successful renewal on an independent family. Use different pooled connections and avoid sleeps.
  - Verify `pnpm --filter @mega/auth-service test:db --testNamePattern=concurrent`.

- [ ] **T012 — Verify access tokens in a reusable Nest guard**
  - AC-8, AC-12. Create `common/src/auth/jwt-auth.guard.ts`, `common/src/auth/access-key.ts` and `common/test/jwt-auth.test.mjs`. Modify `common/src/index.ts`, `common/package.json` and `pnpm-lock.yaml`.
  - Export the guard and its key injection token. Accept one bearer credential; validate the algorithm, signature, mandatory expiry and runtime principal exactly as in the design. Assign only sub and role to the request. Test missing credentials, bad signature, expired/missing exp, unsupported algorithm, invalid UUID or role and the successful projected principal. Use a fixture key, a controlled timestamp and the real JWT library.
  - Verify `pnpm build`, `pnpm --filter @mega/common lint` and `pnpm --filter @mega/common test`.

- [ ] **T013 — Expose role metadata, role checks and the current principal**
  - AC-9 through AC-12. Create `common/src/auth/roles.decorator.ts`, `common/src/auth/roles.guard.ts`, `common/src/auth/current-user.decorator.ts` and `common/test/roles.test.mjs`. Modify `common/src/index.ts`.
  - Implement Roles metadata, Reflector lookup and CurrentUser. Test role matches, 403 for insufficient role, absence of role restrictions and precedence of method metadata over class metadata. Exercise the decorator through a real HTTP handler in T015.
  - Verify `pnpm --filter @mega/common build`, `pnpm --filter @mega/common test` and `pnpm --filter @mega/common lint`.

- [ ] **T014 — Exercise protected and public routes in a Nest test application**
  - AC-8 through AC-11. Create `auth/test/guard-app.fixture.ts` and `auth/test/authorization.e2e-spec.ts`. Modify `auth/test/fixture.ts` to bootstrap a supplied module using the same PostgreSQL 16 Testcontainers lifecycle.
  - Compose a test-only module with shared guards and a verification-key provider. Mount GET /test/admin with JwtAuthGuard, RolesGuard and ADMIN metadata and GET /test/public as a public control. Assert the observed status, response and handler invocation counts for authenticated USER/ADMIN, missing/invalid/expired tokens and a public unauthenticated call. Keep fixture controllers outside the production module and build. Name the cases with their AC numbers and the word authorization for focused execution.
  - Verify `pnpm --filter @mega/auth-service test:db --testNamePattern=authorization`.

- [ ] **T015 — Expose the current account through the guarded endpoint**
  - AC-8, AC-12. Modify `auth/src/auth/auth.module.ts`, `auth/src/auth/auth.controller.ts` and `auth/src/auth/auth.service.ts`. Create `auth/test/me.e2e-spec.ts`.
  - Bind the shared guard's verification key from validated config, using the same key as the signer. Add GET /auth/me guarded per route. Use CurrentUser and select only id/email/role for its sub. In the real app fixture register two users and verify responses against CurrentAccountSchema and the expected identity. Reject unauthenticated access and a valid token whose account is missing. Use the word current-account in the focused test names.
  - Verify `pnpm --filter @mega/auth-service test:db --testNamePattern=current-account` and `pnpm --filter @mega/auth-service build`.

- [ ] **T016 — Document and exercise local startup**
  - AC-1 through AC-12 operational prerequisites. Create `auth/README.md`. Document Node/pnpm and Docker setup, local database URL, signing-key generation and encoding, installation, migrations, build/start, endpoint contracts and the unit/real-database test commands. Explain per-route guard order, the process password hashing budget and single-device renewal semantics. Keep credential values out of output.
  - Verify from the repository root with service-local settings configured: `docker compose up -d --wait postgres`, `pnpm --filter @mega/auth-service db:deploy`, `pnpm build`, `pnpm --filter @mega/auth-service start`, and in a second terminal `curl --fail --silent http://localhost:3001/health`.

- [ ] **T017 — Seed a local administrator and verify a fresh login**
  - AC-13 (manual). Create `auth/src/seed-admin.ts`. Modify `auth/package.json`, `auth/.env.example` and `auth/README.md`.
  - Add the seed:admin script for the compiled CLI entry point. Reuse email canonicalization and the service's Prisma settings, update only the target account's role, disconnect and return a nonzero exit on invalid input or unknown account. Document ADMIN_EMAIL as seed-only. Server startup and normal tests work without this variable.
  - Manual procedure in the README: start the local service as in T016, register a fresh buyer and set ADMIN_EMAIL to that address. Run `pnpm build` and `pnpm --filter @mega/auth-service seed:admin` twice. Sign in again with the same credentials, verify the returned JWT locally using HS256 and the configured key, and check that its subject matches the buyer and role is ADMIN. Supply a runnable local request/verification example in the README that emits only the observed status and role. Record the seed exits and fresh-login result without credentials or tokens.

## Final verification

- [ ] **V001 — Verify all 13 acceptance criteria.** Depends on T017. Run `pnpm --filter @mega/auth-service test:db` directly against isolated PostgreSQL 16 Testcontainers. Record each AC-1 through AC-12 test name/path and HTTP/database outcome, including race counts, rejected-handler counts and current-account identity. Execute the documented T017 seed procedure for AC-13, including a fresh login, and record the observed role. Record local startup evidence from T016.
- [ ] **V002 — Verify the workspace and scaffold.** Depends on V001. Run `pnpm install --frozen-lockfile`, `pnpm build`, `pnpm lint`, `pnpm test` and `node --test scripts/test-scaffold.mjs`. Check the scaffold's input fixture still includes all contracts sources/tests and retains the frozen-lockfile/public-entry/deliberate-failure checks. Record command results in this file.
- [ ] **V003 — Obtain independent review.** Depends on V002. Reviewer inspects the diff including new files, all AC evidence, privacy, migration, locking, rollback behavior, guard ordering, JWT checks, response projection and seed behavior. Record verdict and findings here. Add unchecked R001 etc. for required fixes, reproduce defects with tests, rerun V001/V002 and review again.
- [ ] **V004 — Hand off to the owner.** Depends on V003 APPROVE. Present AC evidence, exact checks, review outcome, diff including untracked files and a proposed Conventional Commit. Update lifecycle status in `docs/specs/001-auth/spec.md` and `docs/ROADMAP.md` per workflow. Obtain explicit approval for the exact diff before committing. Each commit goes on a new branch for a PR to main; the owner pushes.

## Rework and resume notes

No tasks have run. On resume read the specification, design and this checklist, then inspect git status, the diff and actual test evidence.
