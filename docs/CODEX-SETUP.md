# Codex CLI setup for MegaTickets

1. Open the repository root in VS Code and run `codex` in the integrated terminal.
2. Trust the project when prompted; project `.codex/config.toml` is only applied for trusted projects.
3. Confirm that the locally installed Codex version accepts the configured model IDs (`gpt-6.2-astra`, `gpt-6.1-terra`, `gpt-6.2-sol`). The names were transcribed from the owner's CLI menu, but were not runtime-tested in this archive. If a model is rejected, change only its `model` value to the **exact ID** shown by your CLI.
4. Confirm root and nested `AGENTS.md` instructions, project skills in `.agents/skills/`, and project agent roles in `.codex/agents/` load correctly. Agent delegation is only real when Codex actually launches that role.
5. Keep all agents on `medium` by default. High effort is not configured and requires explicit task-specific owner approval before changing agent config or command invocation; revert to medium after the task.
6. Typical entry point: `Read AGENTS.md and docs/WORKFLOW.md; examine docs/specs/002-jwt-guard-roles/spec.md and list unresolved questions. Do not implement anything.`
7. After owner approves spec, use the `spec-plan` skill to create an approved design and task checklist. `spec.md` feature 002 is intentionally still `draft` in this archive.

All seven original `.claude/skills/` and `.claude/agents/` are retained for optional Claude use. The Codex migration does not alter application code or automatically execute tests. The legacy `CLAUDE.md` / `.claude/` continue to describe the Claude-specific workflow; `docs/WORKFLOW.md` is now shared and tool-agnostic.

## Safety caveat

Written Git restrictions are policy, not a guaranteed command interceptor. Review Codex sandbox and approval settings before allowing autonomous commands; the owner retains final control over commits.
