---
id: "001"
slug: auth
title: Authentication and role-based access
status: done
services: [auth-service, common, contracts]
created: 2026-11-25
---

# 001: Authentication and role-based access

## Context

The [PRD](../../PRD.md) starts the buyer journey with registration and login. This feature combines account and refresh-session management with shared JWT guards, roles, a current-user endpoint and a local admin seed. Feature 002 will use registered accounts and persisted refresh sessions for BullMQ jobs.

## Goals

Let a buyer register once, sign in on multiple devices, renew a session, view their account and sign out of one device. Provide reusable authorization for Nest services. Give developers a locally runnable auth service with its own PostgreSQL database. Follow [ADR-0002](../../adr/0002-auth-refresh-token-rotation.md) for token issuance and rotation.

## Non-goals

BullMQ jobs and welcome email belong to feature 002. Feature 006 introduces catalog-service, restricts event creation to admins and provides public event reads. Gateway integration, frontend cookies, password reset, asymmetric keys, JWKS, a role-management UI and venue/seat management are outside this feature.

## User stories

- As a buyer, I can register, sign in and see my own account details.
- As a buyer, I can sign out on one device and keep my other session active.
- As a service developer, I can declare the roles allowed on an endpoint with a decorator.

## Functional requirements

- **FR-1.** Register a unique case-insensitive email and password. A password must contain 8–128 Unicode code points, all of them letters or decimal digits, with at least one of each. Validate the full input without trimming or truncation. Public registration assigns the USER role. Validate credentials through shared Zod contracts.
- **FR-2.** Successful registration and login each return an access token and a refresh token. Each login starts a separate refresh-token family. Follow the token formats, lifetimes and claims in ADR-0002.
- **FR-3.** Renewing a session consumes a refresh token once and returns a fresh pair. Reuse of a consumed token revokes that family, including its newest token. Reject unknown, expired or revoked tokens.
- **FR-4.** Logout revokes the refresh-token family presented by the caller. Other sessions remain usable.
- **FR-5.** Provide a shared `JwtAuthGuard` in `packages/common` that verifies the HS256 signature and expiry of an access JWT from the `Authorization: Bearer <token>` header and exposes the verified `{ sub, role }` as `request.user`. Apply guards explicitly to each protected route.
- **FR-6.** Provide a shared `@Roles(...roles)` decorator and `RolesGuard` that allow a protected operation only when the authenticated user's role is listed. Provide `@CurrentUser()` to expose the authenticated principal to handlers.
- **FR-7.** Verify the shared guards in a Nest test application with an admin-only route and a public route. These routes exist only in the test fixture.
- **FR-8.** Expose `GET /auth/me` in auth-service for authenticated callers, returning their own `{ id, email, role }`.
- **FR-9.** Provide a local admin seed command that promotes an existing account selected by the `ADMIN_EMAIL` environment setting.

## Acceptance criteria

- **AC-1 (FR-1, FR-2).** Registration returns 201 and a token pair. The HS256 access token has a valid signature, the new user's ID in `sub`, role USER and a 15-minute lifetime. Malformed email or an attempt to set role ADMIN returns 400 and creates no account.
- **AC-2 (FR-1).** Two concurrent registrations using case variants of the same email yield one 201 and one 409. Exactly one account exists afterward. A subsequent registration with another case variant also returns 409.
- **AC-3 (FR-2).** Correct credentials, including a case variant of the registered email, return 200 and a fresh pair. Wrong passwords and unknown accounts return the same 401 response. The database stores a password hash and only the SHA-256 digest of each refresh secret. A new refresh token expires after 30 days.
- **AC-4 (FR-3).** A valid refresh returns 200 and a new pair. Replaying the old refresh token returns 401. Using its successor after the replay also returns 401. Unknown, expired and revoked refresh tokens return 401.
- **AC-5 (FR-3).** When two renewals present the same valid refresh token concurrently, exactly one returns 200 and the other returns 401. After both finish, the successor is rejected and a separate login session still renews successfully.
- **AC-6 (FR-4).** With two active logins, logging out of one returns 204. Its refresh token then returns 401, while the second login can still renew. Already issued access tokens retain their original expiry.
- **AC-7 (FR-1).** With a fresh valid email, registration accepts passwords of exactly 8 or 128 letters and digits, including lowercase Cyrillic letters combined with digits, and returns 201. Passwords of 7 or 129 code points, letters alone, digits alone, or passwords containing whitespace anywhere or a special character return 400 and create no account.

- **AC-8 (FR-5).** Both `GET /auth/me` and the admin-only test route return 401 without an authorization header. Calling a protected endpoint with a malformed bearer token, an invalid signature or an expired JWT returns 401.
- **AC-9 (FR-5, FR-6, FR-7).** Calling the admin-only test route with a valid USER token returns 403 before the handler runs.
- **AC-10 (FR-5, FR-6, FR-7).** Calling the same test route with a valid ADMIN token reaches the handler and returns 200.
- **AC-11 (FR-7).** Calling the public test route without an access token returns 200.
- **AC-12 (FR-5, FR-6, FR-8).** Given two accounts, `GET /auth/me` with the first account's valid token returns 200 and exactly that account's id, email and role. The handler receives the matching principal through `@CurrentUser()`.
- **AC-13 (FR-9, manual).** With a registered buyer's email in `ADMIN_EMAIL`, running `pnpm --filter @mega/auth-service seed:admin` promotes that account. A subsequent login issues a token with the ADMIN role.

## Non-functional requirements

Run HTTP integration tests and refresh-token race tests against an isolated PostgreSQL 16 instance started by Testcontainers. Apply the auth-service migrations to the test database before exercising the endpoints. Document local setup, migration and auth-service startup on port 3001. Configure signing and verification through `JWT_ACCESS_SECRET` and document it in the auth-service `.env.example`. JWT guards verify access tokens locally without database queries. Each service accesses only its own database. Keep passwords, hashes and token values out of logs, and keep password and refresh hashes out of API responses.

## Learning focus

Explain local signature verification, the Nest execution context, role metadata via `Reflector` and the distinction between 401 and 403. Demonstrate why refresh rotation needs persistent state and why family revocation must survive a rejected refresh request.

## R007 amendment — Service health probes

Owner approved this amendment, its design and task on 2026-12-01. The completed 001 delivery and its original acceptance evidence remain recorded above.

- **FR-10.** Expose public HTTP probes for process liveness and readiness of the initialized auth-service to reach its PostgreSQL database. Keep the existing liveness URL available. Redis and SMTP are outside the readiness check.
- **AC-14 (FR-10).** Without credentials, GET /health/live and GET /health both return 200 with exactly `{"status":"ok"}`, including after PostgreSQL becomes unavailable.
- **AC-15 (FR-10).** After startup, GET /health/ready returns 200 with exactly `{"status":"ok"}` when a fresh database check succeeds. It works with job processing disabled and no Redis or SMTP service.
- **AC-16 (FR-10).** With PostgreSQL unavailable after startup, GET /health/ready returns 503 with exactly `{"statusCode":503,"message":"Service Unavailable"}` within the bounded probe budget. The response exposes no connection details.
