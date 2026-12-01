# 001: Authentication and role-based access design

**Owner-approved design and checklist.** This design covers FR-1 through FR-9 and AC-1 through AC-13 of the [approved specification](./spec.md). The checkout contains a CommonJS contracts package with an empty entry point, root Turbo tasks and a scaffold regression test. The auth service, shared Nest package, database and Compose configuration all need to be created. The only external service in this feature is PostgreSQL 16.

## Architecture and data flow

Clients call a thin Nest controller on port 3001. A shared validation pipe passes parsed request bodies into the auth service. Prisma owns all writes to auth_db. Auth-service signs access tokens with the configured HS256 key. The shared guard verifies signature, expiry and claims locally. The auth-service uses the verified subject to read the current account for GET /auth/me. Future consumers import the same guards and supply their signing-key configuration through Nest dependency injection. Catalog integration belongs to feature 009. Each device has its own refresh family in PostgreSQL so that consumption and revocation persist across requests and application replicas.

~~~mermaid
sequenceDiagram
  participant C as Client
  participant A as Auth service
  participant D as PostgreSQL
  C->>A: POST /auth/refresh
  A->>D: Begin, resolve digest, lock family, re-read state
  alt Current unused token
    A->>D: Consume token and insert successor
    D-->>A: Commit
    A-->>C: 200 with token pair
  else Previously consumed token
    A->>D: Mark family revoked
    D-->>A: Commit
    A-->>C: 401
  end
~~~

## Contracts and compatibility

Export RegisterSchema, LoginSchema, RefreshSchema, TokenPairSchema, EmailSchema, RoleSchema (USER or ADMIN), AccessPrincipalSchema (UUID sub and role), and CurrentAccountSchema (strict id, email and role) with their inferred DTO types from @mega/contracts. Use strict request objects. Both credential schemas validate email with Zod and lowercase it before lookup or storage. Compare passwords case-sensitively and preserve their exact input bytes. Registration counts Unicode code points and accepts only Unicode letters and decimal digits with at least one of each, from 8 through 128 points inclusive. Validate the full string, including trailing newlines. Login requires a string password and permits checking credentials independently of new-registration rules.

| Route | Input | Success | Errors |
|---|---|---|---|
| POST /auth/register | email, password | 201 with token pair | 400 invalid input, including extra role field. 409 with the fixed message `Email is already registered` for duplicate email |
| POST /auth/login | email, password | 200 with token pair | 400 invalid shape. 401 invalid credentials |
| POST /auth/refresh | refreshToken | 200 with token pair | 400 invalid shape. 401 unrecognized, expired, consumed or revoked credential |
| POST /auth/logout | refreshToken | 204 empty body | 400 invalid shape. 401 unknown token. A recognized token revokes its family, including if previously consumed. Repeat logout returns 204 |
| GET /auth/me | Authorization bearer access JWT | 200 with CurrentAccountSchema | 401 invalid credentials or missing account |
| GET /health | none | 200 with status ok | Liveness only |

RefreshSchema accepts a nonempty string. An unrecognized nonempty value takes the same 401 path as other unknown tokens on refresh. TokenPairSchema exposes only accessToken and refreshToken strings. Sign HS256 with sub (user UUID), role, iat, exp (iat + 900 seconds), and a random jti so pairs issued in the same second include distinct access tokens. Refresh credentials contain 48 random bytes encoded as base64url. Persist SHA-256 of the exact encoded secret as hex. Expiry is 30 days after each issuance in UTC. The session flows issue access credentials for use by the shared guard. Background jobs belong to feature 002.

## Persistence and transactions

Use one additive initial Prisma migration in auth_db. Use UUID primary keys, database-enforced foreign keys and these records:

| Model | Fields and indexes |
|---|---|
| User | id, canonical email (unique), passwordHash, role (USER default, ADMIN available internally), createdAt |
| RefreshFamily | id, userId (indexed FK), createdAt, nullable revokedAt |
| RefreshToken | id, familyId (indexed FK), tokenHash (unique), createdAt, expiresAt (indexed for feature 002), nullable usedAt |

The family's revokedAt applies to every token in that family. Keep consumed digests through this feature for replay detection. Install the generated CommonJS Prisma client in the service's ignored src/generated/prisma directory. Configure the CLI via prisma.config.ts and the runtime via PrismaPg and ConfigService. A PrismaModule exports the PrismaService for AuthModule. Explicitly load service-local environment values. Generation and frozen install must work without a database or an existing local .env. Require the runtime URL and signing key before listening.

1. **Register.** Validate, canonicalize email and hash the password outside the transaction. Inside one transaction insert user with server-assigned role, create a new family, issue its initial row and sign the response. Commit before returning. Map only the unique constraint violation on User.email to 409. Other unexpected failures roll back and produce a generic server error.
2. **Login.** Fetch the minimal user fields and verify the supplied password. For an unknown email run the same cost of password verification against a dummy encoded hash. Both credential failures return identical status and body. On success issue a fresh family and pair atomically as for registration.
3. **Refresh.** Begin a Read Committed interactive transaction and look up the family ID by presented digest. Acquire the family row lock with a parameterized SELECT FOR UPDATE on its UUID. After acquiring it, read the family and token again in the transaction. An unknown digest or revoked family returns a denial. For a consumed token, set family.revokedAt and return a denial outcome even if the consumed token has since expired. An unused expired token yields denial. For an active token, set usedAt with a conditional updateMany (including usedAt null and expiresAt greater than decision time), require count one, then insert the successor and sign the pair. Evaluate expiry after locking. Database or signing failures roll back consumption as well. Map a denial to HTTP 401 **after** the transaction resolves, so revocation commits.
4. **Logout.** Resolve the token, acquire the same family lock and mark revokedAt if still active. This serializes logout with rotations on any generation. Return 204 after commit. Token signatures and exp of already issued access JWTs remain valid until expiration.

A family row gives current-token rotation, ancestor replay and logout one stable lock. Independent families can proceed concurrently. If a client loses a successful refresh response and retries the old credential, the retry revokes that session as specified in ADR-0002. Clients should serialize renewal per session.

## Shared authorization and account lookup

Export JwtAuthGuard, RolesGuard, Roles, CurrentUser and a verification-key injection token from the public entry point of @mega/common. Place their implementations under packages/common/src/auth. The auth module provides the guards and binds the key token with a factory that reads the validated JWT_ACCESS_SECRET from ConfigService. The signer and verifier use the same bytes. Store a base64-encoded random key of at least 32 bytes in JWT_ACCESS_SECRET. Validate its encoding and decoded length at startup and use the decoded bytes for signing and verification. Another service can register these providers with its own config factory. The common package imports contracts and Nest primitives and has no dependency on auth-service, its Prisma model or its configuration loader.

1. Apply JwtAuthGuard explicitly with @UseGuards on each protected route. In its HTTP execution context, accept one Bearer credential, verify with jsonwebtoken using the explicit HS256 allowlist, and require a finite numeric exp that is still in the future. Verify cryptographic integrity and validate UUID sub and a recognized USER/ADMIN role at runtime. Project only sub and role into request.user. Missing credentials, invalid signatures, unsupported algorithms, missing/expired expiry or malformed claims all return the same 401. The guard makes no database calls.
2. Roles stores allowed roles in route/class metadata. RolesGuard uses Reflector.getAllAndOverride with handler before class. A role-restricted route applies JwtAuthGuard first, then RolesGuard. Missing authenticated principal gives 401. A verified principal outside the declared roles gives 403 before the handler runs. Routes without role metadata have no additional role restriction. CurrentUser reads the principal on the current HTTP request.
3. GET /auth/me requires JwtAuthGuard for either role. Pass CurrentUser().sub to an auth-service query that selects only id, email and current role by primary key. Return 401 if the account no longer exists. The query belongs to the endpoint and keeps the shared guard stateless.
4. Run the admin seed as an explicit local CLI command. Validate and canonicalize ADMIN_EMAIL using the registration email contract, update only the role of the existing account, and close the database connection on success or failure. Repeated execution for the same account succeeds. Missing input or a missing account yields a nonzero exit and a generic diagnostic. Fresh login and renewal issue the role currently stored for the account. Already issued JWTs retain their signed role until expiry.

The test application mounts a controller containing GET /test/admin with explicit authentication and ADMIN role guards, plus unguarded GET /test/public. A handler counter distinguishes guard rejection from execution. Import the shared providers exactly as a consumer would. Register this controller only in the test module. The production module exposes the documented auth and health routes.

## Files and dependencies

The exact file list and creation order are in [the checklist](./tasks.md). Extend packages/contracts/src/index.ts and its tests. Add packages/common for ZodValidationPipe and shared authorization, apps/auth-service for configuration, auth and Prisma, and docker-compose.yaml for local Postgres. Update the isolated scaffold test's fixture inputs when changing contracts. Preserve its frozen-install, public import, root task and deliberate-failure assertions.

The owner approved the following direct dependencies and their installation during implementation. Use Node 26, repository pnpm 11, lock compatible stable versions, check npm dist-tags and peer ranges before installation, and follow ADR-0006 for baseline majors. Propagate existing locked compiler/lint versions from contracts. If a compatible stable combination is unavailable, present the concrete conflict to the owner.

| Consumer | Dependencies |
|---|---|
| contracts | zod 4 |
| common | workspace @mega/contracts, @nestjs/common and @nestjs/core (12), jsonwebtoken, zod 4, reflect-metadata, rxjs. Development uses @types/jsonwebtoken, @types/node (26) and the shared compiler/lint toolchain |
| auth runtime | workspace @mega/common and @mega/contracts, @nestjs/common, @nestjs/core, @nestjs/platform-express (12), @nestjs/config, reflect-metadata, rxjs, jsonwebtoken, @prisma/client and @prisma/adapter-pg (7.10.x), pg, zod 4 |
| auth development | prisma 7.10.x, TypeScript 6.0.x, ESLint tooling matching contracts, @types/node (26), @types/jsonwebtoken, Jest, @jest/globals, @testcontainers/postgresql, supertest and @types/supertest |

Verify JWTs with an explicit HS256 allowlist in tests. Require JWT_ACCESS_SECRET from the environment with at least 32 random bytes of key material for local setup. Provide a generation command and an empty placeholder.

### R006 — Argon2id password storage (owner approved 2026-11-30)

The delivered implementation uses scrypt. For the owner's disposable development accounts, switch new registrations to Argon2id in `PasswordService.hash`. Pass the full password to asynchronous `argon2.hash` with Argon2id v19, memoryCost 19456 KiB, timeCost 2, parallelism 1 and hashLength 32. Let the library generate a fresh 16-byte salt per call and store its PHC string in the existing `User.passwordHash` column. Keep the 8–128 Unicode code-point registration rule and current login contract. The memory setting controls working memory independently of password length.

For verification, accept only the exact PHC profile the service writes, checking the full prefix, canonical unpadded base64 salt and digest lengths (16 and 32 decoded bytes) before invoking the native library. Reject malformed encodings, unsupported costs and legacy scrypt strings with false. For an unknown account, select a fixed valid dummy PHC generated offline with this profile, await `argon2.verify(encoded, password)`, and always return false. A password mismatch returns false. Let unexpected native errors propagate to the existing sanitized 500 handler. Keep the process-wide FIFO limiter at two active calls for hash, verify and dummy verify. Transfer or release each slot in `finally`. At full concurrency the configured working memory totals 38 MiB plus runtime overhead. [argon2 0.45.2 implementation](https://github.com/ranisalt/node-argon2/blob/v0.45.2/argon2.cjs)

The owner approved the R006 design and checklist, the exact runtime dependency `argon2@0.45.2` in auth-service, and pnpm install-script permission for `argon2` alone on 2026-11-30. The registry reports stable 0.45.2 and prerelease 1.0.0-beta.1. The engine requirement is Node >=16.17.0 and the project runs Node 26. The install script runs `cross-env ZERO_AR_DATE=1 node-gyp-build` to load a platform prebuild or compile on hosts without one. Verify native loading on the target host. [Registry manifest](https://registry.npmjs.org/argon2/0.45.2)

Deploy the password change as one auth-service version. Existing scrypt accounts lose password login and a rollback to the old binary loses password login for new Argon2id accounts. Use a fresh synthetic email for registration tests. There is no schema migration, hash conversion or database cleanup. Refresh sessions follow their existing lifecycle.

## Failure handling and observability

Return generic validation/credential errors without echoing submitted values. Log only safe diagnostic categories on unexpected failures. Keep Prisma query parameter logging disabled. Tests capture application output and check that submitted passwords, emails, token values and hashes stay private. Map only expected domain errors to 4xx. Startup fails clearly on missing settings, without echoing setting values. Use shutdown hooks to release database connections. Metrics, distributed tracing and structured request logging follow the roadmap.

## Verification and rollout

Use the exact commands and test paths in [tasks.md](./tasks.md). The acceptance suites are packages/contracts/test/auth.test.mjs and the service tests listed below (relative to apps/auth-service/test/).

| AC | Evidence |
|---|---|
| AC-1, AC-7 | contracts boundary cases plus credentials.e2e-spec.ts registration HTTP tests for 201/400, exact pair, role rejection and no side effects |
| AC-2 | races.e2e-spec.ts HTTP race on independent connections, one user and one family for the canonical email |
| AC-3 | credentials.e2e-spec.ts HTTP login, independent signature/expiry checks, database hash/expiry and secret-redaction assertions |
| AC-4 | sessions.e2e-spec.ts successful rotation, replay, expiry, unknown and revoked tokens against PostgreSQL |
| AC-5 | races.e2e-spec.ts competing refresh requests, persisted revocation of the successor, isolation of another family |
| AC-6 | sessions.e2e-spec.ts logout with two device families, zero-length response, independent renewal and signature/expiry verification after logout |
| AC-8 | me.e2e-spec.ts checks missing credentials on GET /auth/me. authorization.e2e-spec.ts checks the admin test route for missing credentials, malformed Bearer syntax, wrong signature, unsupported algorithm, expired/missing exp, invalid subject and role |
| AC-9 | authorization.e2e-spec.ts verifies a USER gets 403 on the admin-only fixture route and the handler count stays zero |
| AC-10 | authorization.e2e-spec.ts verifies a signed ADMIN token yields 200 and invokes the handler |
| AC-11 | authorization.e2e-spec.ts verifies public fixture access without credentials |
| AC-12 | me.e2e-spec.ts registers two accounts and checks GET /auth/me returns exactly the signed-in account's id, email and role via CurrentUser |
| AC-13 (manual) | Follow the local seed procedure in T017, verify a fresh login yields a valid signed ADMIN claim for the selected subject, and record only outcomes |

Use existing Node tests for contracts and Jest for the Nest service. Run unit tests from root Turbo without Docker. Run Jest/Supertest end-to-end suites directly via the package's test:e2e script against disposable PostgreSQL 16 Testcontainers. The direct script reruns every time, including when Turbo has cached unit tests. Start a container per suite, migrate the fresh database using its generated connection URL, clean its own tables between cases, and close app/client/container in teardown. Expiry tests inject known times or set database fixture expiry directly. Race tests include the two-client specification and repeat with ten clients three times.

Deploy the additive migration before the service. For local development provide a loopback-only Postgres port and persistent volume, copy the service-local environment example, supply a signing key, generate the client, apply migrations and start on port 3001. Tests exclusively use container-generated database URLs. A rollback can stop the service while retaining its data and migration. Deployment of the shared package accompanies the auth service. Seed a local admin explicitly after registration.

## R007 — Public liveness and PostgreSQL readiness (owner approved 2026-12-01)

Bind both GET /health and GET /health/live to the existing synchronous liveness handler with Nest's array route paths. A separate GET /health/ready handler calls the existing injected PrismaService and returns the same 200 body on success. Throw a bare ServiceUnavailableException on probe failure and let HttpExceptionFilter format 503. Neither handler accepts input or credentials. Nest serves requests only after initialization completes. Liveness accesses no dependencies.

Run the probe through the same Prisma pool used by auth requests. Use an interactive transaction with `maxWait: 1000` ms for acquisition and `timeout: 2000` ms for the transaction. Inside it execute static tagged SQL `SET LOCAL statement_timeout = 1000` followed by `SELECT 1`. The PostgreSQL deadline cancels an overlong statement and the transaction-local setting expires on commit or rollback. Prisma bounds the application's acquisition and transaction waits. These settings are operation deadlines and cannot guarantee end-to-end network or scheduler latency. Keep the existing pool settings and Prisma shutdown lifecycle.

Run the HTTP checks against a disposable PostgreSQL 16 container. Assert healthy responses first, await the stop of that exact container, then assert the redacted 503 and both live responses in the same scenario with a five-second per-request deadline. Use no sleeps. Keep fixture teardown safe if its container has already stopped. No dependency, environment variable or schema migration is required. Point readiness consumers at /health/ready and liveness consumers at /health/live; older /health clients continue to work. Rolling back restores /health as the sole probe.
