---
paths:
  - "apps/*-service/**/*.ts"
  - "apps/api-gateway/**/*.ts"
  - "packages/common/**/*.ts"
---

# Nest.js services

- Structure: one module per domain (`src/<domain>/<domain>.module.ts|controller.ts|service.ts`); infrastructure in `src/prisma`, `src/jobs`, `src/messaging`.
- Thin controllers: validate input, call the service, return. Business logic lives in services.
- Input validation: `new ZodValidationPipe(Schema)` from `@mega/common`; schemas and DTOs from `@mega/contracts`.
  We don't use class-validator.
- Errors: built-in Nest exceptions (`NotFoundException`, `ConflictException`, `UnauthorizedException`, `ForbiddenException`).
  401 = not authenticated, 403 = not allowed.
- Responses never include internal fields (`passwordHash`, `tokenHash`): explicit Prisma `select` or mapping to a DTO.
- Config: `config.getOrThrow()` for required variables, `config.get(key, default)` for optional ones.
- Logging: `new Logger(ClassName.name)`; never log PII or secrets.
- Every service: `GET /health`, `app.enableShutdownHooks()`, port from `PORT`.
- Dependencies via DI (constructor), no `new` for services. Global modules: only Prisma and Config.
- Gateway-to-service synchronous calls use gRPC with explicit deadlines, verified JWT metadata and RPC-aware error handling (ADR-0007). RabbitMQ remains the transport for integration events and saga steps. Never connect to another service's DB. Existing Auth HTTP endpoints remain until an approved migration changes them; HTTP filters/guards cannot be assumed to handle RPC contexts.
