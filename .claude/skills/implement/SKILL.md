---
name: implement
description: Implements a planned feature — tasks from tasks.md are done by the implementer subagent (Haiku), then functional verification and review by the code-reviewer subagent; on any problem, a rework cycle and a re-review; finally a report to the owner and a request for permission to commit.
argument-hint: <spec number, e.g. 002>
disable-model-invocation: true
---

# Feature implementation

```
plan (Opus) → implementation (Haiku) → checks + functional verification → review (Opus)
                    ▲                                                         │
                    └──────────────── rework if anything is wrong ◄───────────┤
                                                                              ▼ all good
                                          report → owner's approval → commit
                    ▲                              │
                    └──── "doesn't work / changes" ┘  (checks + review again)
```

You are the orchestrator. You don't write feature code yourself: implementation and rework are done by the `implementer` subagent.
You only edit spec documents (design.md, tasks.md, statuses). Talk to the owner in Russian; files stay in English.

## 0. Pre-checks

- Spec `docs/specs/<NNN>-*/`: `design.md` and `tasks.md` exist, status `planned` (or `implemented` — then it's rework, see the `rework` skill).
- `git status`: someone else's uncommitted changes → ask the owner.
- Branch: if not on `feat/<NNN>-<slug>` — `git switch -c feat/<NNN>-<slug>`.

## 1. Implementation

For every `[ ]` task in order, sequentially:
1. Call `implementer`: `Spec: docs/specs/<NNN>-<slug>. Task: T<N>.`
2. `DONE` → make sure the task is checked `[x]` and the checks passed.
   `BLOCKED` because the plan is unclear → clarify design.md/tasks.md and rerun.
   `BLOCKED` because of requirements, a new dependency or architecture → **stop and ask the owner**.
3. A task fails twice → split it into smaller tasks in tasks.md or ask the owner.

## 2. Check → review → rework loop

Repeat until **all three** hold: checks are green, the functionality works, the review is `APPROVE`.

**2.1. Automated checks.** `pnpm build`, `pnpm lint`, `pnpm test` (affected packages or all).

**2.2. Functional verification** — make sure the feature actually works, not just compiles:
- start infrastructure and services (`pnpm infra:up`, migrations, `pnpm --filter … dev` in the background);
- walk through every AC scenario: `curl`/HTTP requests, DB checks, logs, Mailpit, etc.;
- record the result per AC: ✅ works / ❌ doesn't (expected vs actual).
- If the environment can't be started (no Docker, etc.) — say so in the report and rely on integration/e2e tests.

**2.3. Review.** Call `code-reviewer`: `Spec: docs/specs/<NNN>-<slug>. Base: main.`
and pass it the results of 2.1 and 2.2.

**2.4. If anything is wrong** (failing check, ❌ in functional verification, `blocker`/`major` in the review):
1. Append to tasks.md a section `## Rework, round K` with tasks `R<K>.<n>`:
   one per problem — file, symptom, expected behavior, how to fix, how to verify.
   If functionality doesn't work — first add a test that reproduces the problem.
2. Run them through `implementer`.
3. Go back to 2.1 — **after any rework the review is done again**.

Limit: if problems remain after **3 rounds** — stop, show the owner what isn't working
and suggest options (simplify the task, switch implementer to sonnet, change the design).

`minor`/`nit` — fix in the last round if cheap; list the rest in the report.

## 3. Documents

`status: implemented` in spec.md, update `docs/ROADMAP.md`, `.env.example`, README/ARCHITECTURE if behavior changed.

## 4. Report to the owner and STOP

Send the report **in Russian**, using this structure:

```
## Feature NNN: <title> — ready for your review

**Branch:** feat/NNN-slug
**What was done:** 3–6 bullets
**Checks:** build ✅ lint ✅ test ✅ (N tests)
**Functional verification:** AC → ✅/❌ table + how it was checked
**Review:** APPROVE after K rework rounds; what was fixed; open minors
**Files:** git diff --stat
**How to check it yourself:** commands / curl / steps
**Worth understanding (learning):** 1–3 points from the reviewer's LEARNING NOTES
**Proposed commit:** feat(scope): ... (Refs: docs/specs/NNN-slug)
```

Then ask in Russian (AskUserQuestion if available) whether to commit, with three options:
"Yes, commit" / "Doesn't work or needs changes" / "Not yet".
**Never commit without an explicit "yes".**

## 5. The owner's answer

- **"Doesn't work" / changes** → run the `rework` skill with the owner's description: rework → the whole step 2 again
  (checks, functional verification, **re-review**) → new report → ask again.
- **"Not yet"** → leave the changes on the branch, explain how to continue (`/rework` or `/commit`).
- **"Yes"** → the `commit` skill. After the commit: `status: done` in spec.md and ROADMAP (in the same commit if possible);
  remind the owner that push and the PR are up to them.
