---
name: spec-new
description: Creates a spec for a new feature (docs/specs/NNN-slug/spec.md) from the template — requirements and acceptance criteria, no design or code. Use when the owner wants to start a new feature, says "new spec", "let's build feature X" (or the Russian equivalent), or runs /spec-new.
argument-hint: <feature name or ROADMAP number>
---

# New feature spec

Goal: pin down **what** we build and **how we know it's done**. Do not design the implementation or write code.
The spec is written in English; questions to the owner are asked in Russian.

## Steps

1. Read `docs/ROADMAP.md`, `docs/PRD.md`, `docs/ARCHITECTURE.md`, `docs/specs/README.md`.
2. Number: the feature's ROADMAP number if it is there; otherwise the next free one. Slug: kebab-case, 2–4 words.
3. If the spec folder already exists — show its status and ask whether to edit it.
4. Ask the owner **3–6 questions** in one batch (AskUserQuestion if available):
   only what can't be derived from the docs — scope, behavior in edge cases, priorities. Offer options with a recommendation.
5. Copy `docs/specs/_template/spec.md` to `docs/specs/NNN-slug/spec.md` and fill every section:
   - FR — testable "the system must…" statements;
   - AC — Given / When / Then, each referencing an FR; each AC is covered by a test or marked `(manual)`;
   - explicit "Non-goals" so the smaller model doesn't expand scope;
   - "Learning focus" — which backend concepts the owner will learn.
6. `status: draft`. Add or update the row in `docs/ROADMAP.md`.
7. Show the owner a short summary in Russian (goals, number of FR/AC, open questions) and ask:
   approve or what to change. After an explicit approval set `status: approved` and update ROADMAP.
8. Suggest the next step: `/spec-plan NNN` in plan mode.
