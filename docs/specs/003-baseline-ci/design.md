# 003 — Baseline CI design

## 1. Scope and architecture

The [approved spec](./spec.md) covers full verification on GitHub-hosted Ubuntu for pull requests targeting main and pushes to main. Workflow `Baseline CI` exposes one job, `Workspace verification`. Step names distinguish setup, installation, policy checks, lint, build, unit and auth e2e failures. A single runner can reuse the installed workspace and generated Prisma client throughout the job.

## 2. Events and execution flow

Use ordinary `pull_request` and `push`, both restricted to branch `main`. Omit path filters and job conditions. The PR checks the default merge ref. The push checks the delivered main revision. Use workflow-level concurrency group `baseline-ci-${{ github.event_name }}-${{ github.event.pull_request.number || github.run_id }}` and `cancel-in-progress: ${{ github.event_name == 'pull_request' }}`. A superseded PR shares a group with the preceding revision; each main push gets its own group, including while another run is pending. Run on `ubuntu-24.04` with a 30-minute job timeout. [GitHub workflow syntax](https://docs.github.com/en/actions/reference/workflows-and-actions/workflow-syntax)

## 3. Files and dependencies

| File | Change |
|---|---|
| `.github/workflows/ci.yml` | Create the workflow |
| `scripts/test-ci.mjs` | Create Node built-in tests for workflow policy, tool versions and frozen installation failure |
| `package.json`, `pnpm-lock.yaml` | Declare exact root development dependency `yaml@2.9.1` for parsing workflow YAML |
| `docs/WORKFLOW.md` | Document check names, local equivalents, hosted evidence and separate scaffold verification |
| `docs/specs/003-baseline-ci/tasks.md` | Record pre-merge and hosted evidence |

The parser's npm stable version is 2.9.1 (Node >=14.6). This version already exists transitively in the lockfile. A direct dev dependency makes the test import reproducible under pnpm's workspace isolation. The owner approved this dependency and its installation on 2026-12-02. [Registry manifest](https://registry.npmjs.org/yaml/2.9.1)

## 4. Tool and workflow contracts

Use these upstream releases pinned by full commit SHA, with readable tag comments. The pins fix the action implementation. The project selects its application toolchain using `.nvmrc` and root `packageManager`.

| Action | Release and commit | Inputs |
|---|---|---|
| [actions/checkout](https://github.com/actions/checkout/releases/tag/v7.0.1) | v7.0.1, `3d3c42e5aac5ba805825da76410c181273ba90b1` | `persist-credentials: false` |
| [actions/setup-node](https://github.com/actions/setup-node/releases/tag/v7.1.0) | v7.1.0, `949feb2413d6458794dcd2491c4babbbce0c15c1` | `node-version-file: .nvmrc`, `package-manager-cache: false` |
| [pnpm/action-setup](https://github.com/pnpm/action-setup/releases/tag/v6.1.1) | v6.1.1, `73e46992e05b19abd31f2f3c20e0e7370d762115` | Select version from root package.json, omit `run_install`, set `cache: false` |

## 5. State and persistence

A fresh runner owns its checkout, pnpm store, native binaries, temporary test databases and local SMTP fixture. Do not restore or save caches across runs. Prisma migrations apply only to disposable fixture databases. No change to application persistence or migrations.

## 6. Implementation algorithm

1. Check out the event revision, install Node then pnpm, and show `node --version` and `pnpm --version`. Do not print environment variables. The policy suite also compares both versions to repository declarations.
2. Run `pnpm install --frozen-lockfile` with the committed build permissions for native Argon2 and Prisma generation. On the clean CI checkout run `git diff --exit-code -- package.json ':(glob)**/package.json' pnpm-lock.yaml pnpm-workspace.yaml` to detect rewritten inputs. Run `node --test scripts/test-ci.mjs`.
3. Use separate required steps for `pnpm lint`, `pnpm build`, `TURBO_FORCE=true pnpm test`, `docker info --format '{{.ServerVersion}}'`, and `pnpm --filter @mega/auth-service test:e2e`. The force flag bypasses Turbo cache reads including any local results. The auth command calls its own Jest suite directly. Existing fixtures start PostgreSQL 16, Redis 7 and local SMTP. TypeScript compilation is included in workspace builds and auth tests. [Turbo environment variables](https://turborepo.dev/docs/reference/system-environment-variables)
4. Parse the committed workflow with the YAML 1.2 parser and fail on malformed documents. Assert trigger branches, absence of filters, names, group/timeout, permissions, pinned setup and required commands as structured step data. Require unconditional required steps with ordinary error propagation and no wrapper masking exit status. Check the absence of secret references, additional privileged jobs/actions, cache restoration and scaffold execution. Do not snapshot the YAML text or depend on comments and formatting.
5. For the AC-2 negative case, use a fresh OS temp directory with a minimal standalone manifest declaring the repository package manager and an empty root-importer lockfile using the repository lockfile version. Add a dependency to that manifest without updating its lockfile; run `pnpm install --offline --frozen-lockfile --ignore-scripts` there. Assert a normal nonzero exit and `ERR_PNPM_OUTDATED_LOCKFILE` specifically, then remove only this fixture. The successful real install in step 2 uses the full lifecycle. This negative fixture intentionally excludes unrelated locked packages so pnpm offline metadata policies cannot mask the manifest/lock mismatch (R001).

## 7. Security and failure modes

Set top-level `permissions: { contents: read }`. Use GitHub-hosted runners, fixed action pins and no job-level overrides, environment secrets, publishing or deploy steps. Treat fork and Dependabot PR code as untrusted. A PR may change both workflow and policy tests; independent human review of these files remains necessary. Missing Docker, package download errors, inconsistent dependency inputs and failed tests produce a failing step. Cancellation is reported separately from failure. Existing tests generate credentials and capture redacted application diagnostics.

## 8. Diagnostics

Named steps and GitHub check conclusions provide diagnostics. Record workflow URL, event, revision and conclusion for AC-6/7, including the failed step for the controlled PR failure. Keep credentials and fixture output containing secrets out of evidence.

## 9. Acceptance coverage

| AC | Evidence |
|---|---|
| AC-1 | Parsed workflow tests assert main push/PR, no path filters, stable names, bounded runtime and distinct run groups |
| AC-2 | Tool versions, clean frozen install, unchanged tracked inputs and the isolated offline mismatch test |
| AC-3 | Parsed commands and fresh workspace tests; local scaffold instructions in docs/WORKFLOW.md |
| AC-4 | Direct full auth e2e output on Docker, including existing database, queue, SMTP and credential checks |
| AC-5 | Structured workflow assertions for setup, permission scope, secrets, cache choices and failure propagation; controlled hosted failure also demonstrates propagation |
| AC-6 | Hosted negative PR exercise waived by the owner on 2026-12-02; not performed |
| AC-7 | Manual distinct green main run following authorized merge, H002 |

## 10. Rollout and rollback

Pre-merge verification, independent review and owner approval of the exact diff precede the owner's push. Hosted evidence is recorded after the corresponding events. Keep 003 at `implemented` until required hosted criteria are satisfied; the owner waived AC-6 and explicitly confirmed the successful main check for AC-7 on 2026-12-02; a hosted defect reopens rework and review. Roll back by reviewing a change to the workflow and its policy test together. No application deployment, branch-protection settings or staging gate belongs to this milestone.

## 11. Trade-offs

One full-workspace job favors straightforward failure diagnosis over selective execution. Starting with an empty runner avoids cross-run native build and test cache trust issues. The optional local scaffold regression remains available for workspace configuration changes.

## 12. Approval

No unresolved requirements questions. The owner approved this plan, tasks and yaml@2.9.1 as a root development dependency on 2026-12-02.
