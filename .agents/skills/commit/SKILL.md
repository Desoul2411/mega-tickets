---
name: commit
description: MegaTickets SDD workflow for commit; use when the owner requests this stage of a feature.
---

# commit

Only after the owner explicitly approves the exact current diff in this conversation: inspect git status/diff, ensure no secrets or build artifacts, stage explicitly listed paths, make a Conventional Commit message referencing docs/specs/NNN-slug, and show the resulting commit. Never push. If consent is ambiguous, ask instead.

Read `AGENTS.md` and `docs/WORKFLOW.md` before acting. All repository edits in English; communicate in Russian. Use the canonical `docs/specs/NNN-slug/{spec,design,tasks}.md` files. Default effort is medium; seek explicit approval before high. Never commit or push without the approvals defined in the workflow.
