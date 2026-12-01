# NNN: Implementation Tasks

> Executed in dependency order, one bounded task at a time. `[x]` means implemented **and verified**, not merely coded.
> Never infer task completion from checkboxes alone when resuming; inspect the code and test results.

## Progress

- **Specification:** [`spec.md`](./spec.md)
- **Technical design:** [`design.md`](./design.md)
- **Status:** awaiting owner approval
- **Completed:** 0 / N (update after each verified task)

## Implementation checklist

- [ ] **T001 — Short task title**
  - **AC:** AC-1
  - **Depends on:** none
  - **Files:** `apps/<svc>/src/...` (create), `apps/<svc>/src/...` (modify)
  - **Steps:**
    1. Precisely describe changes, signatures and behavior from `design.md`.
    2. Create or update the listed tests.
  - **Tests:** `apps/<svc>/.../*.spec.ts` — explicit scenarios
  - **Verify:** `pnpm --filter @mega/<svc> test && pnpm --filter @mega/<svc> build`
  - **Completion evidence:** command and result, concise note; record blocked checks accurately

- [ ] **T002 — Short task title**
  - **AC:** AC-2
  - **Depends on:** T001
  - **Files:** ...
  - **Steps:** ...
  - **Tests:** ...
  - **Verify:** ...
  - **Completion evidence:** ...

## Final verification (must be completed after all implementation tasks)

For runtime-affecting features, add concrete deployment tasks with exact files and commands from the approved design: affected images, migration/configuration changes, staging deployment, readiness and smoke tests, plus rollback verification. Keep pre-merge checks in V001–V004 and actual staging evidence in the post-merge D001 gate below. If unavailable or not applicable, record that explicitly; do not claim deployment succeeded. No publish or deployment action is authorized by the template itself.

- [ ] **V001 — Verify pre-merge acceptance criteria** (record AC → test/evidence; run local/test flows; list deployment ACs as pending D001)
- [ ] **V002 — Run build, lint and tests** (record exact commands and results)
- [ ] **V003 — Independent review** (reviewer verdict APPROVE, no blocker/major)
- [ ] **V004 — Owner handoff** (report, diff summary, proposed commit; do **not** commit yet)

## Post-merge delivery gate (once staging exists)

- [ ] **D001 — Verify staging delivery** (runtime-affecting features only; otherwise record not applicable). Depends on authorized commit, owner merge and successful main CI/deploy. Record revision, immutable image digest, migration result, readiness and safe smoke results for the staging ACs. Keep the feature `implemented` and delivery tasks open if deployment fails. Use the approved repair/rollback procedure; never treat a successful pre-merge test as staging evidence. Before implementation, replace this entry with the exact deployment/evidence commands and paths from the design.

## Rework log

Append issues as unchecked tasks `R001`, `R002`, etc., with reproduction, root cause, test, fix and verify. Re-run all relevant checks and **review again**. If an already checked task regresses, uncheck it.

## Resume notes

Record durable blockers and last successful verification here. On resume, reconcile checklist against current git diff, tests and code before continuing.
