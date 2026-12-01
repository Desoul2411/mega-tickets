# MegaTickets: Spec-Driven Development workflow

This document is tool-agnostic. Codex specifics are in root `AGENTS.md`, `.codex/` and `.agents/skills/`; legacy Claude-specific setup remains in `CLAUDE.md` / `.claude/` for optional use.

## Roles and default model strategy (Codex)

| Role | Model preference | Effort | Responsibility |
|---|---|---|---|
| Planner / architect | GPT-6.2-Astra | medium | Requirements analysis, technical design, task decomposition |
| Implementer | GPT-6.1-Terra | medium | Small bounded tasks and tests, no architectural redesign |
| Reviewer | GPT-6.2-Astra | medium | Independent security/correctness/AC review |
| Implementation fallback | GPT-6.2-Sol | medium | Task-specific escalation when Terra is blocked |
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
