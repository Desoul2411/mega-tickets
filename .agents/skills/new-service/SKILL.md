---
name: new-service
description: MegaTickets SDD workflow for new service; use when the owner requests this stage of a feature.
---

# new-service

Before generating a NestJS service, verify the need is approved by a feature spec and design, inspect existing services and architecture, and follow the established Turborepo/pnpm, Prisma 7, health, env, logging, tests and Docker conventions. Create a service-local AGENTS.md referencing .agents/rules/backend.md. Never introduce dependencies or commit without consent.

Read `AGENTS.md` and `docs/WORKFLOW.md` before acting. All repository edits in English; communicate in Russian. Use the canonical `docs/specs/NNN-slug/{spec,design,tasks}.md` files. Default effort is medium; seek explicit approval before high. Never commit or push without the approvals defined in the workflow.
