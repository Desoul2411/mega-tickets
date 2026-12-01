# Feature specifications (Spec-Driven Development)

One folder per feature: `NNN-slug/` with number from `docs/ROADMAP.md`.

| File | Answers | Owner of content | Approval point |
|---|---|---|---|
| `spec.md` | **WHAT / WHY**: FRs, user stories, ACs, non-goals | Planner + project owner | Owner approves requirements before design |
| `design.md` | **HOW**: architecture, contracts, algorithms, security, failure modes, tests and trade-offs | Planner (Astra) | Owner approves technical solution before coding |
| `tasks.md` | **EXECUTION**: dependency-ordered granular tasks, exact paths, commands and live Markdown checkboxes | Planner drafts; implementer updates task evidence | Owner approves task breakdown before coding |

Status lives in `spec.md` frontmatter: `draft → approved → planned → implemented → done`. `planned` requires approved design and tasks. `done` requires verified ACs, independent review, an approved commit and, for runtime changes once staging exists, a successful post-merge delivery gate. Pending staging checks keep the feature `implemented` and do not block pre-merge review or commit approval.

- Number requirements (`FR-1`) and criteria (`AC-1`), and cross-reference them in design, tasks, tests and reports.
- Each AC has an automated test unless explicitly marked `(manual)` in the spec.
- Never mark a task `[x]` until its actual checks pass. If verification is blocked, keep `[ ]` and record why.
- On a new session, read all three files, inspect the working tree, validate checkbox claims against source and tests, then continue.
- If implementation reveals a requirement or architecture change, stop: update spec/design/tasks and request the owner's approval before coding the change.
- Keep all repository files in English; communicate with the owner in Russian.

Templates: `_template/`. Full workflow: [`../WORKFLOW.md`](../WORKFLOW.md).
