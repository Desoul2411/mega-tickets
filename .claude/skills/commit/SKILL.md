---
name: commit
description: Makes a git commit in Conventional Commits format — only after the owner's explicit approval in the current conversation. Use when the owner answered "yes, commit" to a feature report or asks to commit themselves.
argument-hint: "[addition to the commit message]"
---

# Commit

## Precondition

The owner has **in this conversation** explicitly agreed to commit **exactly the current set of changes**
("yes", "commit", or the Russian equivalent). If the consent came before the latest changes, or there was none — ask first.

## Steps

1. `git status` and `git diff --stat` (plus `git diff --cached --stat`).
2. Make sure the changes contain no: `.env*` (except `.env.example`), keys or tokens, `node_modules`, `dist`, `.next`,
   stray files unrelated to the feature. If they do — stop and show them.
3. Message (English, Conventional Commits):
   ```
   <type>(<scope>): <imperative summary, ≤ 72 chars>

   - what was done and why (2–5 bullets)

   Refs: docs/specs/NNN-slug
   ```
   `type`: feat | fix | refactor | test | docs | chore | ci | build | perf. `scope`: package name (`auth`, `catalog`, `web`, `common`…).
4. `git add` — list files explicitly (or the feature's directories), never a blind `git add -A`.
5. `git commit -m ...`. Claude Code will ask for permission — that's expected.
6. Show `git log -1 --stat` briefly: hash and message.
7. **Do not run `git push`.** Remind the owner: `git push -u origin <branch>` and the PR are theirs.
