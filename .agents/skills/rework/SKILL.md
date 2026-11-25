---
name: rework
description: MegaTickets SDD workflow for rework; use when the owner requests this stage of a feature.
---

# rework

Reproduce a reported bug, capture it with a failing test where feasible, log unchecked R### in tasks.md with root cause and verification, and fix via implementer. If requirement changes, update spec/design/tasks and get approval first. Always re-run relevant checks and repeat independent review before requesting commit approval.

Read `AGENTS.md` and `docs/WORKFLOW.md` before acting. All repository edits in English; communicate in Russian. Use the canonical `docs/specs/NNN-slug/{spec,design,tasks}.md` files. Default effort is medium; seek explicit approval before high. Never commit or push without the approvals defined in the workflow.
