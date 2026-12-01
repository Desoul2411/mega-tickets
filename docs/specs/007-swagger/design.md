# 007 — Auth-service OpenAPI and Swagger UI design

## 1. Scope and sequence

[Approved specification](./spec.md), AC-1 through AC-7. Implement after 006 and before gateway feature 008. The OpenAPI document describes this service's HTTP interface. Swagger UI reads that description and sends ordinary same-origin HTTP requests. TypeScript types disappear at runtime, so the document uses the same executable Zod schemas as the application.

006 is currently a draft. Before starting 007, the planner must reconcile the baseline below with the delivered 006 controllers, guards, schemas, filter behavior and tests. Record the actual profile operations, changed existing operations, exact paths and test commands in this design and checklist and present the completed inventory for owner approval. The Auth and health baseline alone cannot satisfy AC-2 or AC-7 without reconciling the delivered profile API. The gate involves reading the working tree and updating documentation; it requires no Git history operation.

## 2. Architecture and flow

Transport boundary: this plan covers Auth's actual HTTP routes before the gateway gRPC integration in feature 008 (ADR-0007). It does not document RPC methods as HTTP operations or remove Auth's HTTP adapters. Gateway REST-to-RPC mapping and its OpenAPI document belong to feature 008. Concrete RPC contracts and tool dependencies require that feature's approved design.

On startup, Nest validates configuration and creates the existing application. Before listening, a service-local helper reads the validated documentation flag. When enabled it discovers controller methods, adds contract schemas, and mounts the UI, bundled assets and JSON. The browser uses the service's own origin. Application traffic still passes through the existing guards, ZodValidationPipe, services and global HttpExceptionFilter. Job workers, queue payloads and test-only controllers are outside the deployed application.

## 3. Files

Paths below are relative to the repository root. The shorthand `S/` denotes `apps/auth-service/` in both plan files.

| Path | Change |
|---|---|
| `S/package.json`, `pnpm-lock.yaml` | Add the approved Swagger runtime dependency |
| `S/src/config.ts`, `S/src/config.spec.ts`, `S/.env.example` | Parse and test the flag, show a commented override |
| `packages/contracts/src/auth.ts` | Attach registration password documentation next to the existing refinement |
| `S/src/openapi-schemas.ts`, `S/src/openapi-schemas.spec.ts` | Create schema component builder and conversion tests |
| `S/src/openapi.ts`, `S/src/main.ts`, `S/test/fixture.ts` | Create setup helper and call before listen/init |
| `S/src/auth/auth.controller.ts`, `S/src/health.controller.ts` | Describe operations alongside handlers |
| `S/test/openapi.e2e-spec.ts`, `S/test/openapi-disabled.e2e-spec.ts` | Create document, authorization and disabled-route checks |
| `S/README.md` | Local try-it-out instructions, configuration and manual verification |
| Delivered 006 files | Record exact source/test paths at T001, including any existing files 006 changes |

## 4. HTTP contracts

Names in this table refer to exported schemas in `packages/contracts/src/auth.ts`. JSON bodies are required wherever listed. Only guarded methods declare the `access-token` security requirement. Document the following baseline and reconcile it at T001.

| Method and path | Request | Success | Documented client errors |
|---|---|---|---|
| POST /auth/register | RegisterSchema | 201 TokenPairSchema | 400, 409 |
| POST /auth/login | LoginSchema | 200 TokenPairSchema | 400, 401 |
| POST /auth/refresh | RefreshSchema | 200 TokenPairSchema | 400, 401 |
| POST /auth/logout | RefreshSchema | 204, omit content | 400, 401 for unknown token |
| GET /auth/me | Bearer JWT | 200 CurrentAccountSchema | 401 |
| GET /health | — | 200 object with required status string, enum containing ok | — |

001 amendment R007 implements two additional public GET operations: /health/live (200) and /health/ready (200 or redacted 503). At the post-006 inventory gate include these operations and retain /health as the compatibility alias.

Describe the error body emitted by `S/src/http-exception.filter.ts` with required integer `statusCode` and string `message`. Give status-specific examples using 400 Bad Request, 401 Unauthorized and 409 with the exported email conflict message. Document strict request objects, required keys and refreshToken minimum length. Keep health and error schemas service-local because their producers have no shared Zod schema. Security metadata describes the guard contract. JwtAuthGuard verifies tokens.

## 5. Persistence

No database changes required. Reading documentation performs no database or queue work. Try-it-out executes real endpoints, including registration writes and refresh-token rotation.

## 6. Implementation algorithm

1. Parse optional `SWAGGER_ENABLED` in `validateConfig`. Accept boolean values or the exact strings `true` and `false`. Reject every other supplied value, including empty strings, with the existing generic configuration error. For omitted values return `NODE_ENV !== 'production'` as a boolean. Preserve job settings and both validateConfig return paths. Keep the override commented in the env example so copying it preserves defaults.
2. Build named schema components from Zod 4.6.7 using `z.toJSONSchema(schema, { target: 'openapi-3.0', io })`. Use input mode for requests. Use output mode for TokenPair. For CurrentAccount use input mode explicitly because EmailSchema lowercases a validated email without changing its wire type. Describe normalized lowercase email in the response. Review each 006 transform independently. Keep failures on unrepresentable types and test each exported component. Use a narrowly typed OpenAPI schema boundary, inline reused subschemas and verify that references resolve. Keep standalone JSON Schema dialect declarations out of components.
3. Zod's custom password refinement exports a plain string. Attach a Zod description to the existing refinement with its exact rule: 8–128 Unicode code points consisting solely of letters and decimal digits, at least one of each. Share text with the validation message where identical. Preserve runtime error behavior and the permissive login password contract. Ordinary JSON Schema descriptions require no Nest dependency in contracts. Installed Zod produced strict objects, required arrays, email and UUID formats, role enum and refresh minimum length from the current schemas in a read-only planning probe.
4. Apply controller tags, method summaries, required request bodies, success/error responses and operation-level bearer metadata. Reference named components with local `#/components/schemas/...` pointers. Supply synthetic request examples, e.g. `reader@example.test`, `TicketDemo42` and `replace-with-refresh-token`. Use clearly fictional values for 006 examples. Keep response schemas for token pairs free of actual tokens. For logout omit content entirely.
5. Export `configureOpenApi(app: INestApplication): void`. Read `ConfigService.getOrThrow<boolean>('SWAGGER_ENABLED')` and return immediately when false. When true, set title `MegaTickets Auth Service`, API version `1.0.0` and OpenAPI dialect 3.0, matching the converter. Define an HTTP bearer scheme named `access-token` with bearerFormat JWT, with no document-wide security requirement. Create the document with SwaggerModule, merge generated components into its schema dictionary and mount at `docs` with `jsonDocumentUrl: '/docs-json'`, `raw: ['json']` and `swaggerOptions: { persistAuthorization: false, validatorUrl: null }`. Serve bundled assets locally. The early return skips all aliases and static mounts. Both main and the HTTP fixture call this exact helper before the app starts handling requests.

## 7. Security and failures

Production defaults to disabled. Explicit enablement exposes the API description to callers who can reach the service. Real credentials, tokens, env values and profile data never enter the document, examples, logs or verification evidence. A reload clears UI authorization. Invalid tokens use the existing sanitized 401 response. Invalid flag values fail startup without echoing input. Schema-generation failures on enabled startup should surface before listening, avoiding partial documentation. Registration conflicts and retries retain their existing observed status codes.

## 8. Observability

Use the current startup error boundary and probe HTTP routes for operational diagnostics. Feature 007 adds no telemetry or logging of requests from the UI.

## 9. Acceptance coverage

| AC | Verification |
|---|---|
| AC-1 | `S/test/openapi.e2e-spec.ts`: fetch HTML at /docs (follow a same-origin slash redirect if needed), a referenced local UI asset and JSON at /docs-json. Check HTTP media types, OpenAPI 3.0 version, info, paths, required response descriptions, valid local references and unique operation IDs. |
| AC-2 | Same suite compares the exact set of documented methods/paths with the independently inventoried deployed controllers, including 006. Assert tags, summaries, body presence, statuses and response content for each, especially bodyless 204. |
| AC-3 | `S/src/openapi-schemas.spec.ts` checks converted field sets, required/optional fields, formats, enums, strictness and password description against exported contracts and representative safeParse results. HTTP suite resolves references on the served document, checks request examples against Zod, validates representative actual responses with their contracts and checks 400/401/409 envelopes against actual filter output. Include profile nullability, update semantics and errors from T001. |
| AC-4 | HTTP suite checks the named HTTP bearer/JWT scheme, no global security, exact guarded methods, and refreshToken in required JSON bodies on both refresh and logout. |
| AC-5 | Manual in a local browser using the steps in T007. Verify a successful guarded request, reload and verify that a fresh request requires authorization again. |
| AC-6 | Config unit tests cover defaults, overrides in both directions, booleans and invalid values. Enabled and disabled HTTP suites exercise the shared setup. In production with the override absent and in development with false, UI, static assets, JSON and YAML aliases return 404 while health returns 200. |
| AC-7 | Run the complete existing auth-service integration/e2e suite including the 006 test files recorded at T001. Preserve their business assertions. |

## 10. Dependencies, rollout and rollback

On 2026-11-30 npm registry metadata reported `latest=12.1.3`, `legacy=11.4.8`, `next=12.0.0-alpha.2`. The owner approved one new direct runtime dependency, `@nestjs/swagger@12.1.3` in auth-service, on 2026-11-30. Its required peers `@nestjs/common` and `@nestjs/core` accept ^12.0.0 and both resolve here to 12.6.0. `reflect-metadata` accepts ^0.1.12 or ^0.2.0 and resolves to 0.2.2. Optional TypeScript accepts ^5.5.0 or ^6.0.0 (installed 6.0.3). Optional Fastify static, class-validator and class-transformer peers are unnecessary for Express and the existing pipe. The package pulls swagger-ui-dist 5.35.0 transitively. Recheck registry metadata before installation. [Registry manifest](https://registry.npmjs.org/@nestjs%2fswagger/12.1.3)

Use the Node 26 / pnpm 11 workspace and Docker for real service tests. The commands in [tasks.md](./tasks.md) cover package checks, full regression and local UI. Deploy the application after 006, initially with the production default. Restart with `SWAGGER_ENABLED=false` to withdraw documentation or roll back the application release. No data rollback is necessary for the docs change.

## 11. Trade-offs

Controller annotations keep status and guard descriptions close to the methods. Zod supplies the data shapes, avoiding DTO classes and a second validation pipeline. Operation metadata and the health/error descriptions still need maintenance. An explicit route matrix plus live HTTP and contract assertions catch drift. A service-local conversion helper handles the current transforms with the installed Zod converter. Introducing another generator or a shared Nest-specific dependency would expand the maintenance surface.

## 12. Approval

The owner approved the 007 requirements, this design, tasks.md and the exact dependency above on 2026-11-30. Implementation remains sequenced after 006; no implementation task has been verified. T001 records and seeks approval for the concrete post-006 inventory before any implementation. See [Zod JSON Schema](https://zod.dev/json-schema) and the [Nest Swagger module](https://github.com/nestjs/swagger).
