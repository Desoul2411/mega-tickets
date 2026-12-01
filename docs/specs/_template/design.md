# NNN: Technical Design

> Prepared by Planner after `spec.md` is approved. Requires owner approval before implementation.
> The implementer follows this document; do not silently change architecture or requirements.

## 1. Overview and scope

- **Specification:** [`spec.md`](./spec.md)
- **Goals / ACs addressed:** AC-...
- **Non-goals:** ...
- **Summary:** 3–5 sentences describing the chosen approach and why it fits existing architecture.

## 2. Architecture and request / event flow

Describe components, trust boundaries and who owns each operation. Add a Mermaid sequence/flow diagram for multi-service or nontrivial logic.

## 3. Affected packages and files

| Package | Exact path | Create / modify | Responsibility |
|---|---|---|---|
| `apps/...` | `apps/.../src/...` | modify | ... |

Verify all paths against the current repository before approval. Identify packages affected indirectly.

## 4. Contracts and interfaces

Document endpoints (method/path/auth), request/response Zod schemas, status codes, DTOs, events (including version), shared package dependencies and compatibility. Include exact TypeScript signatures where useful. If not applicable, say so.

## 5. Data model and migrations

Document Prisma model/index/constraint changes, database ownership, transactional boundaries, locks, concurrency and rollback/expand-contract strategy. If none, write `No database changes required.`

## 6. Detailed implementation

Explain the algorithm and component responsibilities in execution order. Specify error mapping, edge cases, retries/idempotency/TTL as applicable. Add brief pseudocode where the implementation might otherwise be ambiguous.

## 7. Security and failure scenarios

| Scenario / threat | Expected behavior | How verified |
|---|---|---|
| Missing or invalid auth | ... | ... |

Include validation, authorization, secrets, race conditions, partial failure and compatibility where relevant.

## 8. Observability

Logs, metrics, trace propagation and operational diagnostics. Explain if deferred by the roadmap.

## 9. Testing and acceptance coverage

| AC | Unit / integration / e2e / manual | Exact test path or manual procedure | Expected result |
|---|---|---|---|
| AC-1 | ... | ... | ... |

Every AC must have a test or be explicitly marked manual in `spec.md`. Prefer real database integration tests for transactional behavior.

## 10. Verification and rollout

List exact runnable build/lint/test commands, functional verification steps, env/dependency changes, migrations and rollout ordering. Note commands not yet available and any prerequisites explicitly.

### Deployment and operations

Identify affected services and shared-package dependents, image/build changes, configuration and secret changes, and target environments. Define backward-compatible migration ordering and serialization, compatibility with the previous release, liveness/readiness checks, safe smoke tests, and how to restore a previous image without assuming database rollback. Once staging exists, specify a post-merge staging gate and its evidence for runtime-affecting features, separate from pre-merge verification/review/commit approval; otherwise record the prerequisite explicitly. Promote the same tested image digest between environments. Record when these items are not applicable, including documentation-only changes.

For gRPC changes, define `.proto` compatibility, generated transport types versus Zod validation, metadata/authentication, deadlines, cancellation, retry/idempotency rules, error mapping and RPC integration tests. OpenAPI covers actual HTTP endpoints only.

## 11. Trade-offs, risks and alternatives

| Decision | Selected option and rationale | Rejected alternative | Risk / mitigation |
|---|---|---|---|

Record significant architecture decisions as ADRs. Do not introduce unapproved dependencies.

## 12. Open questions and approval

- [ ] No unresolved architecture/requirements questions remain
- [ ] Owner approved this design and the corresponding `tasks.md`
