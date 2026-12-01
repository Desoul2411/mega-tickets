---
id: "007"
slug: swagger
title: Auth-service OpenAPI and Swagger UI
status: planned
services: [auth-service, contracts]
created: 2026-11-30
---

# 007: Auth-service OpenAPI and Swagger UI

## Context

The implemented auth-service exposes registration, login, refresh, logout, current-account and health endpoints without interactive API documentation. The [PRD](../../PRD.md) requires a locally usable authentication flow. Swagger UI should make that flow discoverable and executable without manually assembling requests. Shared Zod contracts remain the source of truth, following the [architecture](../../ARCHITECTURE.md).

Approved execution order: after user profile (006), before API gateway (008), so the initial documentation also covers the approved profile API. The owner approved this scope and sequence on 2026-11-30.

ADR-0007 introduces gateway-to-service gRPC in feature 008. This feature still documents the existing Auth HTTP API, including profile and health probes. Feature 008 adds RPC adapters without silently removing that HTTP interface. The gateway documents its public REST facade separately; `.proto` contracts describe internal RPC methods. Retiring or changing Auth HTTP endpoints requires an explicitly approved migration.

## Goals

Provide accurate, interactive documentation of the auth-service HTTP API and a downloadable OpenAPI JSON document.

## Non-goals

Changing authentication behavior, documenting unimplemented services, aggregating gateway documentation, generating SDKs or documenting BullMQ jobs as HTTP endpoints.

## User stories

- As a developer, I can inspect endpoint inputs, outputs and errors in the browser.
- As a developer, I can register or log in, authorize with the resulting access token and call protected endpoints from Swagger UI.

## Functional requirements

- **FR-1.** Serve Swagger UI at `/docs` and the OpenAPI JSON document at `/docs-json` when documentation is enabled. Include service title and API version.
- **FR-2.** Document all implemented auth, profile and health HTTP operations with summaries, tags, request bodies where applicable, successful response schemas and actual status codes. Do not describe planned endpoints as implemented.
- **FR-3.** Document actual client-error responses, including validation errors, invalid authentication and registration conflicts. Preserve the existing error format.
- **FR-4.** Provide HTTP Bearer JWT authorization in Swagger UI. Mark only routes that actually require an access token as protected. Refresh and logout continue to take a refresh token in their request bodies.
- **FR-5.** Keep request and response schemas aligned with shared Zod contracts. Describe custom validation rules that cannot be represented structurally, including registration password rules. Documentation must not change runtime validation or introduce a competing contract definition.
- **FR-6.** Make documentation configurable: enabled by default for local development and disabled by default in production, with an explicit override. Disabling it removes both the UI and machine-readable document routes.
- **FR-7.** Include synthetic request examples and local usage instructions. Do not embed real credentials, personal details or tokens in the generated document. Do not persist authorization across browser reloads.

## Acceptance criteria

- **AC-1 (FR-1).** With documentation enabled, `/docs` serves Swagger UI and `/docs-json` returns a valid OpenAPI document with the service title and version.
- **AC-2 (FR-2).** The document covers every implemented application HTTP operation with the correct method, path, request and successful response schema. In particular, registration returns 201, login and refresh return 200, and logout returns 204 with no response body.
- **AC-3 (FR-3, FR-5).** Automated checks verify documented request properties, required fields and representative response schemas against shared contracts, and verify relevant 400, 401 and 409 responses. Registration password constraints are described accurately.
- **AC-4 (FR-4).** The document defines HTTP Bearer JWT security and applies it to protected operations only. Refresh-token bodies remain documented for refresh and logout.
- **AC-5 (FR-4, FR-7, manual).** In local Swagger UI, register or log in with synthetic data, authorize using the returned access token and successfully call the current-account endpoint. Reloading the page clears UI authorization.
- **AC-6 (FR-6).** Test enabled and disabled configurations and production defaults. When disabled, both `/docs` and `/docs-json` return 404 and no alternate OpenAPI JSON or YAML route is exposed.
- **AC-7 (FR-5).** Existing authentication and profile integration tests continue to pass without changing their expected business behavior.

## Non-functional requirements

Keep shared contracts independent of NestJS and Swagger runtime dependencies. Follow [ADR-0006](../../adr/0006-dependency-baseline-2026-11.md): verify stable package versions and peer compatibility before requesting approval for new dependencies. No database migration is required for documentation. Use the same documentation setup in production bootstrap and its integration tests.

## Learning focus

Explain the distinction between an OpenAPI document and Swagger UI, why TypeScript types alone do not provide runtime schemas, and why documenting Bearer security does not enforce authorization.

## Open questions

None for requirements: the owner approved the scope, local URLs, configuration defaults and execution order on 2026-11-30.
The owner approved design.md, tasks.md and adding @nestjs/swagger@12.1.3 to auth-service on 2026-11-30. Implementation remains sequenced after 006, including the post-profile inventory gate in T001.

## References

- [NestJS OpenAPI introduction](https://docs.nestjs.com/openapi/introduction)
- [NestJS OpenAPI security](https://docs.nestjs.com/openapi/security)
