# Shared backend instructions (NestJS services and API gateway)

Read root `AGENTS.md`, `docs/ARCHITECTURE.md`, ADRs and applicable files in `.claude/rules/` before coding. These rules apply to **every** Nest service; each service-level `AGENTS.md` links here so Codex loads it intentionally.

- Thin controllers; domain logic in injected services; DTO/Zod contracts from `@mega/contracts`; `ZodValidationPipe` from `@mega/common`.
- Use Nest exceptions (401 unauthenticated, 403 forbidden); never leak password hashes, tokens, personal data or stack traces.
- PostgreSQL database owned per service; Prisma 7 conventions and backward-compatible migrations per `.claude/rules/prisma.md`.
- Handle concurrent operations with DB constraints and transactions; verify races with a real DB, not mocked Prisma.
- BullMQ for internal jobs; RabbitMQ for integration events, with versioned contracts, idempotency and outbox when atomic publication matters.
- No cross-service imports from `apps/*`, or querying a different service's DB.
- Unit/integration/e2e tests with explicit AC mapping. Keep checks and checklist evidence current.
