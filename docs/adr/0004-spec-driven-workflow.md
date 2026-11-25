# ADR-0004: Spec-Driven Development with Claude Code

- Status: accepted
- Date: 2026-11-18

## Context

Most of the code is written by AI. Without explicit requirements it "fills in the gaps", and the owner loses understanding of the code.
We need a process where decisions are explicit and a cheap model writes code from a precise plan.

## Decision

- Every feature: `spec.md` (what + acceptance criteria) → `design.md` + `tasks.md` (how) → code → review → approval → commit.
- Planning — Opus in plan mode; implementation — the `implementer` subagent on Haiku; review — the `code-reviewer` subagent on Opus.
- Any problem (checks, functional verification, review, owner feedback) → rework tasks for Haiku
  → checks again and a **re-review**. The owner sees the work only with an `APPROVE` from the reviewer.
- Commit only with the owner's explicit consent; push — only by the owner.
- Repository content in English; communication with the owner in Russian.
- Details: `docs/WORKFLOW.md`.

## Consequences

More text before code, but tasks for Haiku become unambiguous and the decision history is kept in the repository.
Implementation quality depends on the quality of `tasks.md`: tasks must be small and concrete.
