# MegaTickets: Spec-Driven Development workflow

This document is tool-agnostic. Codex specifics are in root `AGENTS.md`, `.codex/` and `.agents/skills/`; legacy Claude-specific setup remains in `CLAUDE.md` / `.claude/` for optional use.

## Roles and default model strategy (Codex)

| Role | Model preference | Effort | Responsibility |
|---|---|---|---|
| Planner / architect | GPT-6.3-Astra | medium | Requirements analysis, technical design, task decomposition |
| Implementer | GPT-6.1-Terra | medium | Small bounded tasks and tests, no architectural redesign |
| Reviewer | GPT-6.3-Astra | medium | Independent security/correctness/AC review |
| Implementation fallback | GPT-6.1-Sol | medium | Task-specific escalation when Terra is blocked |
| Owner | — | — | Approves spec, design/tasks, model effort escalation and commit |

These model names match the owner's CLI menu. Availability and exact model IDs must be checked in the local CLI. Do not silently substitute a model or assume multi-agent delegation occurred if it was not actually invoked.

**High effort requires explicit approval:** Before using high for any role, explain the reason, model, scope and cost/latency trade-off; ask the owner. Apply high only to that approved task and restore medium afterward. A textual instruction does not by itself change the CLI runtime settings.

## Documentation contract

`docs/specs/NNN-slug/` contains:

1. `spec.md` — **WHAT / WHY** with numbered functional requirements and acceptance criteria.
2. `design.md` — **HOW**, including architecture/data flow, affected files, contracts, persistence, implementation algorithm, security/failures, tests, trade-offs and verification.
3. `tasks.md` — **EXECUTION**, atomic ordered tasks with `- [ ]` checkboxes, AC mapping, explicit file paths and runnable verification commands.

Do not create alternate ad-hoc feature plans under `docs/`. Use these three files as the durable source of truth and progress tracker. For already-existing plans, migrate intentionally rather than discarding content.

## Lifecycle

1. **Specify** — Planner writes/updates `spec.md` (status `draft`). Resolve open questions; owner explicitly approves → `approved`.
2. **Plan** — Planner examines actual code, architecture and ADRs; drafts `design.md` and `tasks.md`, shows key decisions and AC coverage; owner explicitly approves → `planned`.
3. **Implement** — One task at a time using Implementer. Read all three documents and relevant `AGENTS.md` files. Write code and tests; run task verification. Only then change `[ ]` to `[x]` and log evidence.
4. **Verify** — Run affected build/lint/tests, integration/e2e as available, and exercise pre-merge ACs in the local/test system. Track staging/deployment ACs separately for the post-merge gate; their pending state does not prohibit review or an authorized commit. Never claim unrun checks passed.
5. **Review** — An independent Reviewer examines diff, design compliance, AC coverage, security and real test evidence. Any blocker/major → create unchecked rework task with a reproducing test, fix, rerun checks and review again.
6. **Handoff** — Present AC evidence, test results, reviewer verdict, git diff summary and proposed Conventional Commit message in Russian. **Stop and request owner approval to commit.** Report any staging ACs as pending the post-merge gate. Owner pushes and merges.
7. **Deliver and complete** — Once staging exists, runtime-affecting features pass a separate post-merge delivery gate: CI deploys the verified main image digest, then readiness and smoke checks produce staging evidence. A failed gate keeps delivery tasks open and triggers repair or compatible image rollback. Until that gate passes keep the feature `implemented`; record results and update roadmap/spec to `done` only after the required code is committed and delivery criteria pass. Features completed before staging and documentation-only changes do not require a staging deployment.

## Routine release acceptance

Owner decision, 2026-12-24: use successful PR CI and the trusted-main deployment pipeline, including migration, readiness and Auth smoke results, as the routine release acceptance gate. Reuse the pipeline evidence for the same revision. Add automated coverage for new acceptance criteria through the normal spec/design process. Extra manual staging checks, repeated infrastructure drills and multi-day observation gates require an explicit owner request.

Feature 005's initial deployment, backup/restore and recovery exercises are recorded as one-time evidence. The owner accepted the remaining manual verification gaps and removed them as blockers to further development. A waived check must remain identified as unverified in the evidence.

## Task tracking and resuming

- Task format is `- [ ] **T001 — ...**` / `- [x] **T001 — ...**`; each task includes AC references, dependencies, exact files, tests and verification command.
- `[x]` means verified, not just implemented. Blocked or unverified tasks remain unchecked with an explanation.
- After each verified task, update `tasks.md` immediately, including progress and evidence. Prefer small tasks (usually 1–4 files).
- At session start, read `spec.md`, `design.md`, `tasks.md`, check `git status`/diff and verify progress against actual code. Do not blindly trust stale checkboxes or overwrite owner changes.
- If tests cannot run because of unavailable tools (for example Docker), note the blocker and keep applicable verification tasks unchecked; request a way forward rather than fabricating a pass.

## Requirements and architecture changes

### Delivery and operations planning

Follow ADR-0007 for transport boundaries and ADR-0008 for early delivery. Feature designs identify affected deployment units, shared-package dependents, image/configuration/secret changes, compatible migration ordering, health checks, smoke tests and rollback. Once staging exists, runtime-affecting features include explicit post-merge staging verification tasks and evidence, separate from pre-merge review and commit approval. Before that milestone, record the unavailable deployment prerequisite rather than fabricating evidence. Documentation-only changes may mark deployment checks not applicable. Provider selection, new dependencies, image publication and deployments require authorization within their concrete approved feature scope.

Production promotion uses the same tested image digests and a separate authorized release step. A manual workflow trigger alone is not equivalent to enforced reviewer approval; the release design must specify controls supported by the selected repository plan and credentials.

- On conflict with spec or design, pause implementation. Planner updates documents and gets owner approval before proceeding.
- Significant architectural decisions become ADRs.
- Dependency additions and upgrades require explicit approval, per ADR-0006.
- Stop and ask if a task is ambiguous; if implementation fails repeatedly, split into smaller tasks, or propose Sol fallback. Higher reasoning effort still requires separate owner approval.

## Git safeguards

- Never commit without the owner's explicit approval in the current conversation for the precise diff.
- Never push, force push, hard reset, rebase, stash, rewrite history or delete branches without explicit owner authorization. In this project's workflow, pushing is normally done by the owner.
- Git approval policy/sandbox controls are separate from instructions; do not claim that Markdown rules create a guaranteed command-level block.

## Definition of done

- [ ] All ACs covered by evidence (automated or approved manual)
- [ ] All implementation and verification tasks in `tasks.md` checked based on actual results
- [ ] Relevant builds, lint and tests passed; no unreported blocker
- [ ] Independent review APPROVE, with no open blocker/major
- [ ] Post-merge staging delivery gate passed for runtime-affecting features once staging exists, or explicitly not applicable
- [ ] Documentation and roadmap updated where appropriate
- [ ] Owner approved exact commit and commit exists; owner handles push

Language: English in the repository, Russian conversation with owner.

## Baseline CI

The `Baseline CI` workflow runs the `Workspace verification` job for pull requests targeting `main` and pushes to `main`, including documentation-only changes. It uses Node from `.nvmrc` (currently 26) and pnpm from the root `packageManager` field. The runner restores no cross-run cache. Unit tests use `TURBO_FORCE=true` so they execute afresh.

To reproduce the required checks from the repository root, use the declared Node and pnpm versions and a running Docker daemon:

```sh
node --version
pnpm --version
pnpm install --frozen-lockfile
git diff --exit-code -- package.json ':(glob)**/package.json' pnpm-lock.yaml pnpm-workspace.yaml
node --test scripts/test-ci.mjs scripts/test-auth-image-audit.mjs scripts/test-auth-image-diagnostics.mjs
pnpm lint
pnpm build
TURBO_FORCE=true pnpm test
docker info --format '{{.ServerVersion}}'
pnpm --filter @mega/auth-service test:e2e
```

The direct auth suite uses disposable PostgreSQL and Redis containers and local SMTP fixtures with generated credentials; it does not require a developer `.env` or external service secrets. The tracked-input diff check assumes a clean checkout, as on the CI runner. When changing workspace discovery, root task configuration or the scaffold script, separately run `node --test scripts/test-scaffold.mjs`; it is not a mandatory CI step.

Hosted evidence is separate from local checks. For feature 003, the owner waived the controlled failing/corrected hosted PR exercise (AC-6) on 2026-12-02; it was not counted as passed. The owner confirmed successful Workspace verification on main after PR #5 at 6f74f52 (AC-7). Record evidence as a run URL or explicit owner confirmation with the revision and conclusion; do not present owner-reported results as independently fetched results. Local negative policy and frozen-lockfile tests remain mandatory.
