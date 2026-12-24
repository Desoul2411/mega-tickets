# MegaTickets — Codex project instructions

MegaTickets is a backend-focused learning full-stack ticketing project. The owner is experienced with React/TypeScript and wants to understand NestJS, PostgreSQL, microservices, concurrency and DevOps. Explain non-obvious backend decisions briefly in Russian when reporting; keep all repository content in English.

## Read before changing anything

- `docs/WORKFLOW.md` — mandatory SDD process, task tracking, approvals and Definition of Done.
- `docs/ARCHITECTURE.md`, `docs/ROADMAP.md`, relevant `docs/adr/` and `docs/specs/NNN-slug/{spec,design,tasks}.md`.
- For backend changes, read `.agents/rules/backend.md` and relevant rules copied from `.claude/rules/{nestjs,prisma,messaging,testing,general,git}.md`.
- For frontend, follow `apps/web/AGENTS.md`; for shared packages, follow `packages/AGENTS.md`; for docs follow `docs/AGENTS.md`.

## Architecture and stack

Turborepo + pnpm workspaces, Node 26, TypeScript 6; Next.js 16 / React 19 in `apps/web`; NestJS 12 microservices in `apps/*-service` and `apps/api-gateway`; PostgreSQL 16 / Prisma 7 (DB per service); Zod 4, BullMQ/Redis for background work, RabbitMQ for interservice events. Baseline versions in ADR-0006. Shared contracts belong in `packages/contracts`, shared Nest utilities in `packages/common`. Never import implementation from another `apps/*` or access its database.

## Mandatory workflow

1. Do not implement a feature until its `spec.md` is approved and its `design.md` plus checklist `tasks.md` have been explicitly approved by the owner. Small fixes requested directly by the owner are exceptions.
2. Planner defines the architecture and precise, testable tasks. Implementer works one checked-in task at a time; no architecture invention. Reviewer independently checks changes.
3. After each task's verification passes, update its Markdown checkbox and evidence. A failed or unrun verification stays `[ ]`.
4. Run build, lint, tests and functional AC verification, then independent review. After any rework, run affected checks and review again. Successful CI and automated post-deployment smoke are the routine release acceptance gate. Reuse their evidence. Additional manual staging checks and multi-day observation gates require an explicit owner request.
5. On resume, read all three documents, `git status` and diff; check claimed progress against real code and tests.
6. **NEVER commit without explicit approval in the current conversation for the exact diff. NEVER push** (owner does). Never use destructive Git commands or modify owner changes without consent.

## Models and reasoning

Planner and Reviewer: GPT-6.3-Astra, medium. Implementer: GPT-6.1-Terra, medium. Fallback Implementer: GPT-6.1-Sol, medium. Names reflect the owner's CLI menu; validate actual runtime identifiers. Do not claim that text instructions alone selected a model, spawned an agent or changed effort. **Before changing any model to high reasoning, explain the specific reason and ask the owner for explicit approval.** High is task-scoped; return to medium afterward.

## Conventions

- Strict TypeScript, no `any`, `@ts-ignore`, secrets in logs or responses; Zod contracts shared via `packages/contracts`.
- Each service owns its Prisma schema/DB. Migrations must be backward compatible. No cross-service DB reads.
- Bugs get a failing reproduction test before fixes. Every spec AC needs a test unless explicitly manual.
- When planning verification, map acceptance criteria to existing tests first. Reuse or extend existing suites, fixtures, and CI artifacts where they provide the required evidence. Add a test only for an uncovered criterion or a concrete regression risk, and record what it uniquely verifies in `tasks.md`. Prefer the smallest reliable check. Use one integration scenario for related behaviors when it covers them reliably. Avoid duplicate coverage across test layers, duplicate CI builds, and broad failure matrices without a distinct risk for each case.
- Keep verification output concise. Record the command, exit status, test counts, and relevant sanitized failure excerpts. Reuse passing evidence for the same revision and inputs, and rerun checks affected by a fix. Give required subagents focused paths, acceptance criteria, and recorded evidence. Focus repeat review on the fix, affected boundaries, and new evidence.
- No package installation or new dependency without owner approval.
- Repository files/commit messages English; discussion in Russian.

## Commands

`pnpm install`; `pnpm infra:up`; `pnpm dev`; `pnpm build`; `pnpm lint`; `pnpm test`; `pnpm --filter @mega/<pkg> <script>`. Report unavailable scripts accurately; do not claim they passed.
