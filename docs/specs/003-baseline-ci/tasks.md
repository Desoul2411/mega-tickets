# 003 — Baseline CI tasks

[Approved spec](./spec.md) · [Approved design](./design.md). Owner approved the plan and yaml@2.9.1 installation on 2026-12-02. Progress 3/3 implementation tasks. Run commands from the repo root with its Node and pnpm versions. Record actual evidence beneath each item when it passes.

## Implementation

- [x] **T001 — Declare the workflow-test YAML parser** (AC-1, AC-5). Plan and `yaml@2.9.1` installation approved on 2026-12-02. Modify only root `package.json` and `pnpm-lock.yaml`. Run `pnpm add -Dw --save-exact yaml@2.9.1`. Verify `pnpm list -w yaml --depth 0` and `node --input-type=module -e "import { parse } from 'yaml'; if (parse('on: true').on !== true) process.exit(1)"`. Inspect the dependency diff for unrelated upgrades.
  - Evidence (2026-12-02): installed exact root devDependency yaml@2.9.1. `pnpm list -w yaml --depth 0` and the specified ESM YAML 1.2 parse probe passed. The diff contains only the root package entry and its lockfile importer; no unrelated package upgrades. Sandbox/store access failures were rerun with approved access to the existing store.
- [x] **T002 — Add the workflow and exercise its policy** (AC-1 through AC-5). Depends on T001. Create `scripts/test-ci.mjs` and `.github/workflows/ci.yml`. Start with meaningful structured checks from design §§6–7 and record the initial missing-workflow failure with `node --test scripts/test-ci.mjs`. Implement the named steps, verified action SHAs, event-specific concurrency, read-only permissions, frozen install and full workspace checks. Include the isolated stale-lockfile case. Verify `node --test scripts/test-ci.mjs` and `git diff --check`.
  - Evidence (2026-12-02): the initial policy test failed with ENOENT for the absent workflow; after implementation and structured policy assertions, `node --test scripts/test-ci.mjs` passed 4/4. Negative policy cases reject write permissions, path filters, masked failures, missing direct e2e and secret references. Version checks and the isolated offline install reject the stale lockfile with ERR_PNPM_OUTDATED_LOCKFILE. `git diff --check` passed.
- [x] **T003 — Document CI and its local equivalents** (AC-3, AC-6, AC-7). Depends on T002. Update `docs/WORKFLOW.md` with prerequisites, stable workflow/job names, exact required commands and hosted evidence procedure. List `node --test scripts/test-scaffold.mjs` separately as a targeted local command. Verify `rg -n 'Workspace verification|scripts/test-ci.mjs|test-scaffold.mjs|test:e2e' docs/WORKFLOW.md` and compare documented commands with `.github/workflows/ci.yml`.

  - Evidence (2026-12-02): docs/WORKFLOW.md lists the exact Baseline CI / Workspace verification names, commands and tool prerequisites, separate targeted scaffold use and pending hosted verification. The specified rg check and comparison against ci.yml passed.

## Pre-merge verification and review

- [x] **V001 — Verify install and CI policy** (AC-1, AC-2, AC-3, AC-5). Depends on T003. In a new temporary checkout copy from tracked source files plus the explicit 003 additions/edits, excluding untracked credentials and build products, run `pnpm install --frozen-lockfile` and `node --test scripts/test-ci.mjs`. Compare manifest, workspace settings and lockfile bytes before/after install. Record tool versions, clean-install result and observed frozen-lock mismatch rejection.
- [x] **V002 — Exercise all required commands** (AC-3, AC-4). Depends on V001. Run `pnpm lint`, `pnpm build`, `TURBO_FORCE=true pnpm test`, `docker info --format '{{.ServerVersion}}'` and `pnpm --filter @mega/auth-service test:e2e`. Record green workspace packages, fresh unit results, auth suite/test counts and failed or unavailable checks.
- [x] **V003 — Obtain independent review** (AC-1 through AC-7). Depends on V002. Review `.github/workflows/ci.yml`, `scripts/test-ci.mjs`, dependency diff, instructions, local evidence and hosted procedure. Check action pins, handling of untrusted code, real tests and distinct main run groups. Record APPROVE with no open blocker/major. For fixes, add an unchecked R task, rerun verification and obtain another independent review.
- [x] **V004 — Present the exact diff** (AC-1 through AC-7). Depends on V003. Present `git status --short`, scoped diff including new files, results, pending hosted evidence and a proposed Conventional Commit. Obtain separate commit approval. The owner handles push and merge. Staging gate is inapplicable to this CI-only change.

## Hosted verification

- [ ] **H001 — Observe a failing and corrected PR** (AC-6, manual). Depends on V004, owner push and available GitHub Actions. On an owner-controlled disposable PR targeting main that contains the workflow, temporarily add a failing assertion to `packages/contracts/test/auth.test.mjs`. Wait for `Baseline CI` / `Workspace verification` to fail the workspace unit-test step. Restore that assertion to its original state on the same PR and verify green. Keep the intentional failure off main. Record both run URLs, revisions and conclusions here. No hosted failure evidence may be inferred from a local run.
- [ ] **H002 — Observe the merged main revision** (AC-7, manual). After owner-authorized merge, verify a distinct green `push` run against the merged main SHA and compare its named steps to `docs/WORKFLOW.md`. Record link, SHA and conclusion here. Mark the feature done according to the workflow only after H001 and H002 pass. Hosted evidence recorded after merge follows normal review and commit approval.

## Resume

Read all three 003 documents, check branch status and diff, and reconcile local and hosted evidence. GitHub Actions settings and hosted-run permission are verified when the owner pushes.

## Rework

- [x] **R001 — Make the frozen-lock mismatch test independent of package metadata caches.** The V001 clean-copy run reproduced ERR_PNPM_NO_OFFLINE_META during pnpm supply-chain verification of the copied full lockfile, before ERR_PNPM_OUTDATED_LOCKFILE. The failure persisted with cache access outside the sandbox. Replace only the negative-case fixture with a minimal standalone manifest/empty root-importer lockfile using the declared package manager and actual lockfile format, then introduce a manifest dependency mismatch. Keep `--offline --frozen-lockfile --ignore-scripts` and require ERR_PNPM_OUTDATED_LOCKFILE; do not accept another error or disable production install checks. Verify the policy suite in both the working tree and fresh copy, rerun relevant verification and independent review. The successful full frozen install remains separately required by V001.

  - R001 verification (2026-12-02): the revised standalone negative fixture preserves actual lockfile version/settings and first passes an empty offline frozen install, then fails specifically with ERR_PNPM_OUTDATED_LOCKFILE after a manifest-only dependency addition. Policy tests passed 4/4 in both working tree and the clean verification copy. Workflow install security flags were unchanged. Independent review follows V002/V003.

### V001 evidence (2026-12-02)

A new source-only copy at `/private/tmp/mega-tickets-ci-verify-tmdifyk1` excluded developer `.env`, installed modules and build outputs. Node v26.13.1 / pnpm 11.29.0 completed the full frozen install with DATABASE_URL, JWT_ACCESS_SECRET and AUTH_JOBS_ENABLED unset. Native Argon2 install and Prisma generation passed; all root/workspace manifests, pnpm-workspace.yaml and pnpm-lock.yaml remained byte-identical. The first sandbox attempt could not resolve the registry and was interrupted; the authorized network retry passed. The copy reused package-store downloads but no pre-existing node_modules or generated client. After R001, all 4 policy tests passed in the clean copy, including the independent offline mismatch assertion. No hosted GitHub run is claimed.

### V002 evidence (2026-12-02)

`pnpm lint` and `pnpm build` passed all 3 packages with no cached tasks. `TURBO_FORCE=true pnpm test` passed 36 tests (contracts 5, common 7, auth-service 24) with all six Turbo tasks force-executed and zero cached results. Docker server check returned 29.7.2 after sandbox socket access was authorized. The direct `pnpm --filter @mega/auth-service test:e2e` passed 48/48 across 12 suites in 140.684 seconds with Docker access. No scaffold run or hosted Actions result is claimed.

### V003 and handoff (2026-12-02)

Independent reviewer returned APPROVE with no required fixes. The reviewer independently reran both structured workflow tests (including five negative policy mutations), 2/2 passed, and git diff --check passed. R001 is covered by the separate working-tree and clean-copy verification above. All 3 implementation tasks and V001–V003 are complete. The owner approved committing the exact diff on 2026-12-02; V004 is complete. H001/H002 remain unchecked; no hosted PR or main result has been observed. Approved commit message: `ci: add baseline workspace verification`. This handoff record is included in that commit. Push and merge remain with the owner; no publication or deployment was performed. Feature status remains `implemented` pending H001/H002.
