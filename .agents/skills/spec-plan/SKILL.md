---
name: spec-plan
description: MegaTickets SDD workflow for spec plan; use when the owner requests this stage of a feature.
---

# spec-plan

Require an approved spec with resolved open questions. Use Planner (Astra, medium) if delegation is available; otherwise explicitly disclose no delegation. Inspect existing code, architecture and ADRs. Draft full design.md using template and tasks.md containing T001 checkboxes, exact paths, AC mapping, tests and verification. Show to owner, request approval, and only then set status planned. Do not automatically approve own plan.

Read `AGENTS.md` and `docs/WORKFLOW.md` before acting. All repository edits in English; communicate in Russian. Use the canonical `docs/specs/NNN-slug/{spec,design,tasks}.md` files. Default effort is medium; seek explicit approval before high. Never commit or push without the approvals defined in the workflow.
