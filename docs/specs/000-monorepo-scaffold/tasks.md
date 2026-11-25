# 000: Implementation Tasks

## Progress

- **Specification:** [Monorepo scaffold](./spec.md), approved
- **Technical design:** [Technical design](./design.md)
- **Status:** design, tasks and development dependencies approved by the owner
- **Completed:** 5 / 5 implementation tasks

Run verification from the repository root. After a successful task check, mark the task and record the command, versions where relevant, and outcome beneath it.

## Implementation checklist

- [x] **T001 — Establish workspace discovery and toolchain pins**
  - **AC:** AC-1, AC-2. **Depends on:** none.
  - **Create:** `.nvmrc`, `package.json`, `pnpm-workspace.yaml`, `packages/contracts/package.json`.
  - Set the root and member private, give each a name and version, and name the member `@mega/contracts`. Pin a stable pnpm 11 patch after checking `npm view pnpm dist-tags` and the available stable 11.x releases. Declare the Node engine and both workspace patterns as specified in the design.
  - **Verify:** `node -p "process.versions.node"`, `pnpm --version`, `pnpm --filter @mega/contracts --fail-if-no-match exec node -p "process.cwd()"`. Confirm major 26, the exact pin and the contracts directory. Run the stage check `pnpm outdated -r` and record its output.
  - **Evidence:** Node `26.13.1`; pnpm `11.29.0` (npm `latest-11` dist-tag); filtered `exec node -p "process.cwd()"` resolved `packages/contracts`; `pnpm outdated -r` exited 0 with no output. All commands exited 0.

- [x] **T002 — Compile the first shared package**
  - **AC:** AC-1, AC-2. **Depends on:** T001.
  - **Create:** `packages/contracts/tsconfig.json`, `packages/contracts/src/index.ts`, `pnpm-lock.yaml`. **Modify:** `packages/contracts/package.json`.
  - Check `npm view typescript dist-tags`. Add an approved stable TypeScript 6.0.x development dependency, the CommonJS module type, ordered export conditions and package build script. Configure the compiler as specified and generate the first lockfile with the pinned pnpm.
  - **Verify:** `pnpm install --frozen-lockfile`, `pnpm --filter @mega/contracts --fail-if-no-match build`, `pnpm --filter @mega/contracts exec tsc --showConfig`, `test -f packages/contracts/dist/index.js && test -f packages/contracts/dist/index.d.ts`. Confirm the effective strict setting.
  - **Evidence:** TypeScript `6.0.3`, Node `26.13.1`, pnpm `11.29.0`. Frozen install, filtered build, `tsc --showConfig` and output existence checks exited 0. Effective configuration reports `strict: true`, NodeNext module and resolution, declarations and noEmitOnError. Both `dist/index.js` and `dist/index.d.ts` exist.

- [x] **T003 — Lint package sources and exercise the public entry point**
  - **AC:** AC-3. **Depends on:** T002.
  - **Create:** `packages/contracts/eslint.config.mjs`, `packages/contracts/test/public-entry.test.mjs`. **Modify:** `packages/contracts/package.json`, `pnpm-lock.yaml`.
  - Check `npm view eslint dist-tags`, `npm view @eslint/js dist-tags` and `npm view typescript-eslint dist-tags`. Verify the selected releases’ peer and engine ranges for Node 26, ESLint 10 and TypeScript 6.0.x. Add the approved stable ESLint 10.x, @eslint/js 10.x and compatible typescript-eslint development dependencies. Configure the package-local flat config and lint/test scripts as specified in design section 6. Implement the named Node test that imports `@mega/contracts`. Refresh the lockfile.
  - **Verify:** `pnpm install --frozen-lockfile`, `pnpm --filter @mega/contracts lint`, `pnpm --filter @mega/contracts build`, `pnpm --filter @mega/contracts test`. Confirm the entry-point test passes. From the root, pipe the probes below to ESLint. Each command must exit 1 and report the indicated rule. The stdin probes leave the working tree intact.

    ```sh
    echo 'export type Sample = any' | pnpm --filter @mega/contracts exec eslint --stdin --stdin-filename src/probe.ts
    # Expected rule: @typescript-eslint/no-explicit-any
    echo 'missingName()' | pnpm --filter @mega/contracts exec eslint --stdin --stdin-filename test/probe.mjs
    # Expected rule: no-undef
    ```

  - **Evidence:** Node `26.13.1`, pnpm `11.29.0`, ESLint `10.15.0`, @eslint/js `10.0.1`, typescript-eslint `8.74.0`, TypeScript `6.0.3`. Frozen install, filtered lint, build and test exited 0; AC-3 public entry test passed. Both stdin probes exited 1 as expected and reported `@typescript-eslint/no-explicit-any` and `no-undef`, respectively.

- [x] **T004 — Run package tasks through Turbo**
  - **AC:** AC-1, AC-3. **Depends on:** T003.
  - **Create:** `turbo.json`. **Modify:** `package.json`, `pnpm-lock.yaml`.
  - Check `npm view turbo dist-tags`. Add the approved stable Turbo 2.x development dependency to the root, expose the three root commands and configure task dependencies and build outputs. Refresh the lockfile.
  - **Verify:** `pnpm install --frozen-lockfile`, `pnpm build`, `pnpm lint`, `pnpm test`. Confirm Turbo schedules each matching contracts task. T005 also checks a fresh install and failure propagation.
  - **Evidence:** Node `26.13.1`, pnpm `11.29.0`, Turbo `2.11.13`. Frozen install and root `pnpm build`, `pnpm lint`, `pnpm test` exited 0. Turbo ran the matching `@mega/contracts` task for each; test also ran build and the AC-3 public-entry test passed.

- [x] **T005 — Automate scaffold acceptance in isolation**
  - **AC:** AC-1, AC-2, AC-3. **Depends on:** T004.
  - **Create:** `scripts/test-scaffold.mjs`.
  - Implement the isolated fixture, workspace discovery probe, clean install and input comparison, strict filtered build, standalone root commands and deliberate failure probe from design section 9. Assert the failure marker as well as the nonzero exit code. Report which assertion or command failed and dispose of the fixture.
  - **Verify:** `node --test scripts/test-scaffold.mjs`. Record clean-install, strict-build and root task evidence, including the expected failing child command.
  - **Evidence:** `node --test scripts/test-scaffold.mjs` passed all five tests using Node `26.13.1` and pnpm `11.29.0`. The fixture verified app discovery before installation, unchanged inputs after frozen installation, strict filtered build and generated outputs, all three root tasks and public import. The injected failure returned nonzero with its marker. The pnpm store was supplied through `PNPM_CONFIG_STORE_DIR` for this run.

## Final verification

- [x] **V001 — Verify AC-1, AC-2 and AC-3.** `node --test scripts/test-scaffold.mjs` passed all five reported tests in a fresh fixture, including frozen install with unchanged inputs, strict filtered build and intentional failure propagation.
- [x] **V002 — Verify normal developer commands.** Node 26.13.1, pnpm 11.29.0. Frozen install, filtered build, root build/lint/test and the isolated acceptance suite from design section 10 all exited zero. The verification session used a temporary pnpm installation and a populated temporary store. A first sandbox install using an empty store could not reach the registry.
- [x] **V003 — Independent review.** Reviewer verdict APPROVE. The reviewer verified AC-1 through AC-3, including all five reported acceptance tests. No blocker or major findings.
- [x] **V004 — Owner handoff.** Verification results and change summary presented for exact-diff approval. Proposed commit: `feat: scaffold the pnpm monorepo`. Commit approval pending.

## Rework log

Record each finding as an unchecked R-task with a reproduction, affected files, expected behavior, verification and independent re-review.

## Resume notes

Implementation and functional verification passed. Reconcile this checklist with actual files and Git state before resuming. Keep incomplete or blocked checks open.
