# ADR-0002: Access JWT + rotating refresh tokens

- Status: accepted
- Date: 2026-11-09

## Context

Services need stateless request verification, and we need to be able to revoke sessions.

## Decision

- Access: JWT HS256 (later RS256 + JWKS), 15-minute TTL, payload `{ sub, role }`.
- Refresh: 48 random bytes (base64url), 30-day TTL. The DB stores only the SHA-256 hash, `familyId`, `usedAt`, `revokedAt`.
- The auth service rotates the refresh token on every successful renewal and marks the old token as used atomically. Presenting a used token revokes its entire refresh family.

### Browser authentication

- The public site uses one HTTPS origin. Page requests go to Next.js and `/api/*` requests go to the NestJS API gateway.
- The gateway owns the browser authentication endpoints under `/api/auth/*`. It calls Auth over gRPC to issue tokens and manage refresh families. The existing direct Auth HTTP API stays available to local clients. [Gateway transport decision](0007-grpc-gateway.md)
- The gateway forwards the access JWT as bearer metadata on protected RPCs to Auth, Catalog, Booking and Payment. It sends refresh tokens only to the auth service.
- Internal services extract the token from RPC metadata and derive identity by verifying the JWT locally. Client-supplied identity headers are untrusted. Each service enforces the roles and resource-level permissions required by its operations.
- On successful registration or login, the gateway sets both tokens with `Set-Cookie`. It replaces both cookies after a successful refresh and clears them on logout while requesting revocation of the current refresh family. Browser JSON responses omit token values.
- Both cookies use `HttpOnly`, `Secure`, and `SameSite=Lax` with no `Domain` attribute. The gateway validates the request origin against the configured public origin for browser requests that change state.
- Feature 008 introduces the gateway routes under `/api/*`. Feature 017 adds the browser cookie flow to the gateway and includes automated tests for login, CSRF rejection, concurrent refresh across tabs, and logout with cookie clearing and session revocation.

## Alternatives

| Option | Pros | Cons |
|---|---|---|
| Server-side sessions in Redis | easy revocation | state lookup on every request, worse for microservices |
| Long-lived access token, no refresh | simple | can't be revoked |
| Refresh token as a JWT | no DB lookup to verify | can't reliably revoke or detect reuse |

## Consequences

Old tokens need periodic cleanup (done by a BullMQ job).
The browser client must coordinate refreshes across tabs so that only one refresh is in flight per session.
