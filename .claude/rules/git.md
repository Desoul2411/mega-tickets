# Git

- **Commit only after the owner's explicit "yes" in the current conversation**, for the specific set of changes shown.
  Before asking, show: what was done, build/lint/test results, review result, `git diff --stat`, the commit message.
- Never: `git push`, `push --force`, `reset --hard`, `rebase`, `stash`, deleting branches, rewriting history. The owner does that.
- Branches: `feat/NNN-slug`, `fix/<slug>`, `chore/<slug>`. Feature work never happens on `main`.
- Conventional Commits in English: `feat(auth): add jwt guard`. Body includes `Refs: docs/specs/NNN-slug`.
- One meaningful commit per feature (more only if the owner asks).
- `git add` with explicit paths, no blind `-A`. Make sure there's no `.env`, `dist`, `node_modules`, `.next`.
