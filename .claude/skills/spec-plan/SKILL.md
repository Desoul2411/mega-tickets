---
name: spec-plan
description: Plans the implementation of an approved spec — writes design.md and tasks.md with tasks precise enough for the Haiku model to execute. Run on Opus in plan mode. Use for /spec-plan or when the owner asks to plan a feature with status approved.
argument-hint: <spec number, e.g. 002>
---

# Feature planning (Opus, plan mode)

## Preconditions

- Find `docs/specs/<NNN>-*/spec.md`. Status must be `approved`.
  If `draft` — stop and suggest approving the spec first. If `planned` — ask whether to re-plan.
- If not in plan mode — ask the owner to switch to plan mode (mode switcher in the Claude Code panel / Shift+Tab)
  and continue research by reading files only.
- If the spec has unresolved open questions — ask the owner before planning.

## Research

- Read `CLAUDE.md`, `docs/ARCHITECTURE.md`, relevant ADRs and the `.claude/rules/` for the affected packages.
- Study the affected code (the Explore subagent can help): existing modules, style, tests, configs.
- Check which dependencies are already installed in the relevant `package.json` files.

## The plan (show it to the owner in plan mode)

In one message (explanations in Russian, document drafts in English):
1. The solution in 3–5 sentences and the key trade-offs with the chosen option and why.
2. A draft `design.md` following `docs/specs/_template/design.md`.
3. The task list with titles and dependencies.
4. Required new npm packages (installed by the owner or by the main session with confirmation, never by implementer).

## Task requirements — Haiku executes them

- 1 task = 1 logical step, ~15–60 minutes of human work, usually 1–4 files.
- **Exact file paths** and what to do in each: class and function names, signatures, endpoints, response codes.
- Test cases (per AC) and the test file path.
- A runnable verification command.
- AC references. Every AC is covered by at least one task.
- Order respects dependencies: contracts/common → DB schema → service → controller → e2e tests → docs.
- The last task is documentation: `.env.example`, README/ARCHITECTURE if behavior changes.
- Forbidden wording: "at your discretion", "as convenient", "etc.".

## After the plan is approved

1. Write `design.md` and `tasks.md` into the spec folder using the templates.
2. A significant architecture decision → a new ADR in `docs/adr/` (template `0000-template.md`).
3. If new dependencies are needed — list the `pnpm --filter … add …` command and ask the owner to confirm the install.
4. `status: planned` in spec.md, update `docs/ROADMAP.md`.
5. Suggest the next step: `/implement NNN`.
