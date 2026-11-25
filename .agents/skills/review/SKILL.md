---
name: review
description: MegaTickets SDD workflow for review; use when the owner requests this stage of a feature.
---

# review

Independently review current diff against approved spec/design/tasks and ACs, including security, races, API contracts, migration safety, and test evidence. Read only; report APPROVE or CHANGES_REQUESTED with file/line findings. Never edit code or commit during review.

Read `AGENTS.md` and `docs/WORKFLOW.md` before acting. All repository edits in English; communicate in Russian. Use the canonical `docs/specs/NNN-slug/{spec,design,tasks}.md` files. Default effort is medium; seek explicit approval before high. Never commit or push without the approvals defined in the workflow.
