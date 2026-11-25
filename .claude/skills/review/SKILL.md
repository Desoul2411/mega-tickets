---
name: review
description: Runs an independent review of the current changes with the code-reviewer subagent and shows the result. Use for /review or when the owner asks to check code, a branch, or their own changes.
argument-hint: "[spec number] [diff base, main by default]"
---

# Review changes

1. Determine the base (argument or `main`) and the spec: argument, number from the `feat/NNN-…` branch, or no spec.
2. If there are no changes (`git status`, `git diff <base>...HEAD`) — say so and stop.
3. Call the `code-reviewer` subagent: `Spec: <path or "none">. Base: <base>.`
   If the owner changed the code manually, add: `Changes were made manually by the owner — explain findings in more detail.`
4. Show the owner (in Russian) the verdict, the AC table and findings by severity, without retelling the code.
5. Offer: fix blockers/majors via `implementer`, or the owner fixes them.
   Don't fix or commit anything without the owner's answer.
