# 007 — Auth-service OpenAPI implementation tasks

[Approved specification](./spec.md) · [Technical design](./design.md). Owner approved this plan and @nestjs/swagger@12.1.3 on 2026-11-30; waiting for the 006 prerequisite. Progress 0/7 implementation tasks and 0/4 verification tasks. Run commands at the repository root. `S/` below expands to `apps/auth-service/`. Append command, result and AC evidence to each entry only after verifying it.

## Implementation checklist

- [ ] **T001 — Reconcile the delivered profile API with the 007 plan** (AC-2, AC-3, AC-4, AC-7).
  - Plan approval recorded on 2026-11-30; depends on completion of 006. Planner edits only `docs/specs/007-swagger/design.md` and `docs/specs/007-swagger/tasks.md`.
  - Inspect `docs/specs/006-user-profile/{spec,design,tasks}.md`, deployed controllers, registered modules, guards, service exceptions, shared exports, and profile integration tests. Inventory every operation including any changes to registration or current-account. Because staging feature 005 precedes this feature, fill D001 with its actual release/evidence commands, paths and expected documentation exposure settings before implementation. Check the delivery status of 001 R007 and record the actual health aliases, readiness success contract and 503 response if delivered. Record exact files, shapes, optional/nullable fields, access rules, statuses, synthetic examples and test selectors in T004–T007. If there are multiple profile controllers split their documentation into bounded subtasks.
  - Verify with `rg -n '@(Controller|Get|Post|Patch|Put|Delete|UseGuards|HttpCode)' apps/auth-service/src`, `rg --files packages/contracts/src apps/auth-service/test docs/specs/006-user-profile` and `git status --short`. Compare against 006 completion evidence. Present the updated inventory and checklist to the owner. Dependent work starts after explicit approval.
- [ ] **T002 — Add the compatible Swagger package** (AC-1).
  - Depends on T001. Explicit dependency approval recorded on 2026-11-30 for @nestjs/swagger@12.1.3. Modify `S/package.json` and `pnpm-lock.yaml`.
  - Verify `npm view @nestjs/swagger dist-tags --json` and `npm view @nestjs/swagger@12.1.3 peerDependencies peerDependenciesMeta dependencies --json`. If compatibility changes, return to planning. Run `pnpm --filter @mega/auth-service add --save-exact @nestjs/swagger@12.1.3`.
  - Verify `pnpm --filter @mega/auth-service list @nestjs/swagger --depth 0` and `pnpm --filter @mega/auth-service build`. Check the diff for unrelated upgrades.
- [ ] **T003 — Parse the service documentation switch** (AC-6).
  - Depends on T002. Modify `S/src/config.ts`, `S/src/config.spec.ts` and `S/.env.example`.
  - Implement the exact defaults, overrides and failure behavior in design §6. Exercise omitted, development, test and production environments, explicit true/false as booleans and strings, both jobs-config return paths, and rejected inputs such as empty string, 1 and yes.
  - Verify `pnpm --filter @mega/auth-service test --testPathPatterns=config.spec`.
- [ ] **T004 — Generate and test data schemas** (AC-2, AC-3).
  - Depends on T003. Modify `packages/contracts/src/auth.ts`. Create `S/src/openapi-schemas.ts` and `S/src/openapi-schemas.spec.ts`. Inputs include the exact exported 006 contracts recorded at T001.
  - Implement design §6 steps 2–3, plus service-local health and redacted error components. Test strictness, required/optional arrays, email, UUID, role, token pairs, refresh minimum length and profile shapes. Compare representative accepted/rejected values against the shared schemas. Contrast registration Unicode/length rules with accepted short login strings.
  - Verify `pnpm --filter @mega/contracts build`, `pnpm --filter @mega/contracts test` and `pnpm --filter @mega/auth-service test --testPathPatterns=openapi-schemas.spec`.
- [ ] **T005 — Annotate the inventoried HTTP handlers** (AC-2, AC-3, AC-4).
  - Depends on T004. Modify `S/src/auth/auth.controller.ts`, `S/src/health.controller.ts` and the exact delivered 006 controller files identified in T001.
  - Add tags, summaries, body examples, component references, success/error responses and guarded operation requirements from design §4 and the approved inventory. Keep the pipes and guards in place. The HTTP document checks in T007 verify the published annotations.
  - Verify `pnpm --filter @mega/auth-service build` and `pnpm --filter @mega/auth-service lint`.
- [ ] **T006 — Mount documentation through shared bootstrap and verify exposure** (AC-1, AC-6).
  - Depends on T005. Create `S/src/openapi.ts` and `S/test/openapi-disabled.e2e-spec.ts`; modify `S/src/main.ts` and `S/test/fixture.ts`.
  - Implement design §6 step 5. Preserve existing fixture callers. For the disabled suite establish the environment before importing AppModule and restore it on every exit. Run the same suite in separate Jest processes for the two command environments below. Start with an absent flag in the production case (ensure local dotenv cannot supply it).
  - Verify 404 for /docs, /docs/, /docs/swagger-ui-init.js, /docs-json, /docs-yaml, /docs/json and /docs/yaml and 200 for /health. Run `env -u SWAGGER_ENABLED NODE_ENV=production pnpm --filter @mega/auth-service test:e2e --testPathPatterns=openapi-disabled.e2e-spec` and `NODE_ENV=development SWAGGER_ENABLED=false pnpm --filter @mega/auth-service test:e2e --testPathPatterns=openapi-disabled.e2e-spec`. On ordinary full test runs isolate this suite with an explicit false flag unless exercising the production-default case.
- [ ] **T007 — Verify the public document and document local use** (AC-1 through AC-5, AC-7).
  - Depends on T006. Create `S/test/openapi.e2e-spec.ts`; update `S/README.md`.
  - With docs enabled, assert the served document and local assets as specified in design §9. Resolve each request and success/error schema, check exact method/path/security inventory including 006 and compare documented examples with the contracts. Exercise representative live 400/401/409 cases and token-pair, account and profile successes. Check 204 has no response content. Inspect served UI init settings for disabled persistence.
  - Verify `pnpm --filter @mega/auth-service test:e2e --testPathPatterns=openapi.e2e-spec`. Link local /docs and /docs-json in the README, explain production defaults and overrides, token purposes and the following AC-5 procedure.
  - Manual AC-5: start per the service README with an isolated local database, `AUTH_JOBS_ENABLED=false` and docs enabled. Run `pnpm --filter @mega/auth-service start` after build and migrations. Open http://localhost:3001/docs, register with a fresh synthetic address and a valid demonstration password (or log in). Copy the returned access token into Authorize without the Bearer prefix. Execute GET /auth/me and verify 200 for that account. Reload, execute again and verify 401 with authorization cleared. Record statuses only.

## Final verification

- [ ] **V001 — Verify AC-1 through AC-7.** Depends on T007. Record AC-to-test evidence in this file including both disabled configurations, actual 006 coverage and browser AC-5. Confirm the local JSON endpoint with `curl --fail --silent http://localhost:3001/docs-json`.
- [ ] **V002 — Run workspace regression.** Depends on V001. Run `pnpm build`, `pnpm lint`, `pnpm test` and `pnpm --filter @mega/auth-service test:e2e` with Docker available. Record exact results, including all profile integration tests from T001. Keep an unavailable or failed check open.
- [ ] **V003 — Independent review.** Depends on V002. Reviewer inspects the 007 diff, actual contract/guard behavior and verification evidence against AC-1 through AC-7. Require APPROVE with no open blocker/major. Record rework as R001 onward with reproducing test, fix, re-verification and fresh review.
- [ ] **V004 — Owner handoff.** Depends on V003. Present AC evidence, reviewer verdict, `git status --short`, scoped diff summary including new files, and proposed Conventional Commit message. Request separate approval for the exact diff before committing.

## Post-merge delivery

- [ ] **D001 — Verify the Swagger release on staging.** Depends on V004, authorized commit, owner merge and green main deployment. Use the commands recorded at T001 to verify the deployed digest, `/health/ready`, and documentation availability matching the approved staging configuration. If documentation is disabled, confirm 404 for its routes; if explicitly enabled, verify UI and JSON coverage without exposing credentials. Record actual deployment evidence and keep delivery open on failure. This is separate from the local AC-5 browser check and does not authorize publishing or deploying before the delivery feature is approved.

## Resume notes

At the feature 008 transition, retain this feature's HTTP regression evidence and document the actual gateway REST facade separately. Do not replace the HTTP schemas with `.proto` descriptions or remove endpoints as part of this checklist (ADR-0007).

006 is unimplemented at drafting time. No 007 package addition or implementation verification has run. On resume read all three 007 documents, the current 006 delivery, working-tree status and diff before updating progress.
