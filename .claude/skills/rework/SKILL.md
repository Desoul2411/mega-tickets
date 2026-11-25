---
name: rework
description: Sends a feature back for rework based on the owner's feedback ("doesn't work", "fix", "change") — rework tasks are done by implementer (Haiku), then checks, functional verification and a mandatory re-review by code-reviewer, then a report and a request to approve the commit. Use when the owner reports a problem or asks for changes after a report, or for /rework.
argument-hint: <spec number> <what is wrong>
---

# Rework based on the owner's feedback

## 1. Understand the problem

- Find the spec (argument or the number from the `feat/NNN-…` branch).
- If the description is incomplete — ask 1–3 clarifying questions in Russian: steps to reproduce, expected, actual, log/response.
- Reproduce the problem yourself (request, test, logs). Find the root cause — that's your job as the orchestrator (Opus), not implementer's.
- Classify it:
  - **bug** — behavior differs from spec.md → fix it;
  - **requirement change** — the owner wants something different from spec.md → first update spec.md (new/changed FR and AC)
    and design.md, show the change to the owner, then fix.

## 2. Rework tasks

Append to tasks.md a section `## Rework from owner feedback, round K` with tasks `U<K>.<n>`:
symptom, root cause, files, what to change, **a test reproducing the problem** (red first, then green), verification command.

## 3. Execution

Every task goes through the `implementer` subagent.

## 4. Mandatory repeat cycle

Run step 2 of the `implement` skill in full: automated checks → functional verification
(including the owner's scenario) → **`code-reviewer` review** → another rework round if needed.
Don't go back to the owner without a new `APPROVE` from the reviewer.

## 5. Report and STOP

Report as in `implement` (in Russian), plus a section **"What was wrong and what was fixed"** (root cause in 1–2 sentences — it's learning material).
Ask whether to commit. Never commit without an explicit "yes".
