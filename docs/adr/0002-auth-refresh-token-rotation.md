# ADR-0002: Access JWT + rotating refresh tokens

- Status: accepted
- Date: 2026-11-09

## Context

Services need stateless request verification, and we need to be able to revoke sessions.

## Decision

- Access: JWT HS256 (later RS256 + JWKS), 15-minute TTL, payload `{ sub, role }`.
- Refresh: 48 random bytes (base64url), 30-day TTL. The DB stores only the SHA-256 hash, `familyId`, `usedAt`, `revokedAt`.
- Every refresh issues a new pair; the old token is marked `usedAt` atomically (`updateMany where usedAt = null`).
- Reuse → the whole family is revoked (reuse detection).
- The frontend keeps both tokens in httpOnly Secure SameSite cookies.

## Alternatives

| Option | Pros | Cons |
|---|---|---|
| Server-side sessions in Redis | easy revocation | state lookup on every request, worse for microservices |
| Long-lived access token, no refresh | simple | can't be revoked |
| Refresh token as a JWT | no DB lookup to verify | can't reliably revoke or detect reuse |

## Consequences

Old tokens need periodic cleanup (done by a BullMQ job).
Parallel refreshes from the frontend must be serialized (single-flight).
