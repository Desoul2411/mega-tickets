---
paths:
  - "**/*.spec.ts"
  - "**/*.spec.tsx"
  - "**/*.test.ts"
  - "**/*.test.tsx"
  - "**/test/**"
  - "**/e2e/**"
  - "load/**"
---

# Tests

## General

- Every spec AC is covered by a test; the name references it: `it('AC-3: returns 403 for USER role', ...)`.
- A found bug is first reproduced by a red test, then fixed.
- Arrange / Act / Assert, one scenario per test, clear names.
- Tests are independent: own DB/schema or cleanup between tests; no reliance on order.
- Deterministic: no real `sleep` or current time — fake timers or injected clock; no external network.
- Test behavior (HTTP code, response, DB state, what the user sees), not implementation details.
- Never delete, skip (`.skip`, `.only`) or weaken a test to make it pass.

## Backend (Nest.js)

| Level | Tools | Files | What |
|---|---|---|---|
| unit | Jest | `src/**/x.spec.ts` next to the code | guards, pipes, mappers, pure logic; dependencies as simple fakes |
| integration | Jest + Testcontainers (Postgres, Redis, RabbitMQ) | `test/*.int-spec.ts` | service + real DB: transactions, constraints, races, queues |
| API e2e | Jest + Supertest, running Nest app | `test/*.e2e-spec.ts` | HTTP codes, response bodies, guards, validation |
| load | k6 | `load/*.js` (feature 018) | p95, errors, no double sales under load |

- **Never mock Prisma** in integration/e2e. Containers start once per file (`beforeAll`), migrations via `prisma migrate deploy`, tables cleaned between tests.
- Validate API responses with zod schemas from `@mega/contracts` (`EventSchema.parse(res.body)`) — these are our contract tests.

### Concurrency and race conditions

Required for anything where several requests compete for one resource (refresh token, seat, payment):
- Run N parallel operations with `Promise.allSettled` against a real DB (integration test).
- Assert the **invariant**, not the order: "exactly one success, the rest fail with the expected error", "exactly one booking per seat in the DB".
- N ≥ 10; repeat the scenario 3–5 times inside one `it` so the race has a chance to show up.
- Idempotency: the same request/job with the same key twice → one result, no duplicates in the DB.

### Queues

- Enqueueing: verify through real Redis (Testcontainers), not a mocked `queue.add`, when `jobId` and options matter.
- Test the handler directly (`processor.process(fakeJob)`) plus a separate test for idempotent reprocessing.

## Frontend (Next.js, apps/web)

| Level | Tools | Files | What |
|---|---|---|---|
| components, hooks | Vitest + React Testing Library + user-event | `**/*.test.tsx` next to the component | client components: rendering, interaction, loading/error states |
| API mocks | MSW | `apps/web/test/msw/*` | backend responses for component tests; data shaped by `@mega/contracts` schemas |
| UI e2e | Playwright | `apps/web/e2e/*.spec.ts` | end-to-end scenarios against the real backend in docker-compose |
| a11y (optional) | `@axe-core/playwright` | in e2e | no accessibility violations on key pages |

- Query elements like a user: `getByRole`, `getByLabelText`, `getByText`. `data-testid` only when there's no other way.
- Don't test implementation details (state, class names, internal functions).
- Async Server Components and pages with server-side data loading are tested with Playwright, not Vitest.
- Playwright: authenticate once (`storageState`), create test data via the API in `beforeAll`, not through the UI.
- No `waitForTimeout`: only state-based waits (`expect(locator).toBeVisible()`).
