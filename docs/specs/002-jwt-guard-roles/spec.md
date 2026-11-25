---
id: 002
slug: jwt-guard-roles
title: JWT guard, roles and auth tests
status: draft
services: [common, contracts, auth-service, catalog-service]
created: 2026-11-18
---

# 002: JWT guard, roles and auth tests

## Context

auth-service issues access JWTs, but no service verifies them: `POST /events` in catalog-service is open to everyone.
The refresh token rotation logic (ADR-0002) has no tests, and it's the most fragile part of auth.
Until api-gateway exists (feature 003), services verify JWTs themselves; the guard is reusable
so it can move to the gateway later without a rewrite.

## Goals

- Reusable access-JWT and role verification for any Nest service.
- Creating events is allowed only for the `ADMIN` role.
- Tests that pin down the behavior of registration, login and refresh token rotation.

## Non-goals

- api-gateway (feature 003).
- Asymmetric keys and JWKS (future ADR).
- Cookies and auth on the frontend (feature 012).
- UI for assigning roles.

## User stories

- As an admin, I want to create events, while regular users can't.
- As a developer, I want to protect an endpoint with a single decorator.

## Functional requirements

- **FR-1.** `packages/common` provides `JwtAuthGuard`: verifies the `Authorization: Bearer <token>` header
  (signature, expiry) and puts `{ sub, role }` into `request.user`.
- **FR-2.** A `@Roles(...roles)` decorator and `RolesGuard`: access only if `request.user.role` is in the list.
- **FR-3.** A `@CurrentUser()` decorator returns `request.user`.
- **FR-4.** `POST /events` in catalog-service requires a valid access JWT and the `ADMIN` role. `GET` endpoints stay public.
- **FR-5.** auth-service exposes `GET /auth/me`, returning `{ id, email, role }` of the current user.
- **FR-6.** A way to get the first admin locally: a seed script that assigns the `ADMIN` role to the email from env.

## Acceptance criteria

- **AC-1** (FR-1). A request to a protected endpoint without the `Authorization` header → 401.
- **AC-2** (FR-1). A token with an invalid signature or an expired token → 401.
- **AC-3** (FR-2, FR-4). A valid token with role `USER` on `POST /events` → 403.
- **AC-4** (FR-4). A valid token with role `ADMIN` on `POST /events` → 201, the event is created.
- **AC-5** (FR-4). `GET /events` without a token → 200.
- **AC-6** (FR-5). `GET /auth/me` with a valid token → 200 with `id`, `email`, `role`, without `passwordHash`.
- **AC-7.** Registering with an existing email (in any letter case) → 409.
- **AC-8.** Login with a wrong password → 401; the message doesn't reveal whether the email exists.
- **AC-9.** Refresh with a valid token → a new pair; the old refresh token is no longer accepted.
- **AC-10.** Refresh again with an already used token → 401, and all tokens of that family are revoked
  (the next refresh with the newer token from the same family is also 401).
- **AC-11.** Logout → the refresh token of that family is no longer accepted.
- **AC-12** (FR-6). (manual) `pnpm --filter @mega/auth-service seed:admin` with `ADMIN_EMAIL` makes the user an admin.

## Non-functional requirements

- The JWT secret comes from env (`JWT_ACCESS_SECRET`), the same in auth and catalog; `.env.example` files updated.
- The guard doesn't hit the DB (stateless verification).
- auth-service tests for AC-7…AC-11 run against a real Postgres (Testcontainers or the docker-compose DB), not Prisma mocks.

## Learning focus

Guards and execution context in Nest, metadata via `Reflector`, 401 vs 403,
why access tokens are verified without the DB while refresh tokens need it; integration tests against a real DB.

## Open questions

- [ ] Integration tests: Testcontainers (isolated, needs Docker in CI) or a separate `auth_test` DB from docker-compose? Recommendation: Testcontainers.
- [ ] Global `JwtAuthGuard` with a `@Public()` decorator, or applied per endpoint? Recommendation: per endpoint while there are few services.
