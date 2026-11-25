# MegaTickets — instructions for Claude

A learning full-stack project: a ticketing service for events.
The owner is a frontend developer (React/TS) leveling up in backend.
So: briefly explain non-obvious backend decisions (1–3 sentences: what and why),
don't hide complexity behind "magic", and prefer explicit code.

## Language

- **Everything in the repository is in English:** code, comments, docs, specs, ADRs, commit messages, UI and email texts.
- **Talk to the owner in Russian:** questions, reports, explanations in chat.

## Stack

Versions and the reasons behind them: `docs/adr/0006-dependency-baseline-2026-11.md`.

- Monorepo: Turborepo 2 + pnpm 11 workspaces, Node 26, TypeScript 6 strict (services are CommonJS)
- Backend: Nest.js 12 microservices, PostgreSQL 16 + Prisma 7 with `@prisma/adapter-pg` (database per service)
- Queues: BullMQ 6 + Redis (background jobs inside a service), RabbitMQ (events between services)
- Validation and contracts: zod 4
- Frontend: Next.js 16 (App Router, RSC), React 19
- Contracts: `packages/contracts` (zod schemas + types); shared Nest utilities: `packages/common`
- Observability: Prometheus + Grafana, Loki, OpenTelemetry (see roadmap)
- Deploy: Docker, Kubernetes (kind) + Helm, CI/CD on GitHub Actions
- BE tests: Jest (unit), Testcontainers (integration, race conditions), Supertest (API e2e), k6 (load)
- FE tests: Vitest + React Testing Library + MSW (components), Playwright (UI e2e)

## Structure

```
apps/<service>/      Nest services (auth-service, catalog-service, ...); apps/web — Next.js
packages/contracts   shared DTOs/schemas — the only way to share types between services
packages/common      shared Nest utilities
deploy/              docker, k8s, helm
docs/                PRD, architecture, roadmap, ADRs, feature specs
.claude/             agents, skills, rules for this project
```

## Commands

```bash
pnpm install
pnpm infra:up                         # Postgres, Redis, RabbitMQ, Mailpit
pnpm dev | build | lint | test        # all packages via turbo
pnpm --filter @mega/<pkg> <script>    # single package
pnpm --filter @mega/<svc> exec prisma migrate dev --name <name>
```

## Process: Spec-Driven Development (mandatory)

Details: @docs/WORKFLOW.md

Every feature goes through:
**spec → plan (Opus) → implementation (Haiku) → checks + functional verification → review (Opus)
→ on problems: rework (Haiku) and checks + review again → owner's approval → commit**.
If the owner says "it doesn't work" or asks for changes — rework (`/rework`) and **review again**, then ask again.

1. No product code without an approved spec (`docs/specs/NNN-slug/spec.md`, `status: approved`).
   Exception: small fixes (typos, configs) when the owner explicitly asks.
2. Planning (`design.md`, `tasks.md`) is done by the main session on **Opus in plan mode** (`/spec-plan`).
3. Code is written by the **`implementer` subagent (Haiku)**, one task from `tasks.md` per call (`/implement`).
   The main session does not write feature code itself; it orchestrates and verifies.
4. After all tasks — build/lint/test, **functional verification of every AC** (run it, make real requests)
   and the **`code-reviewer`** subagent. Any problem → rework tasks for `implementer` → **review again**.
   Go to the owner only with green checks, working ACs and an `APPROVE` from the reviewer.
5. **Never run `git commit` without the owner's explicit consent in the current conversation.**
   First a report (what was done, checks, review result, files, commit message) → question → commit only after "yes".
6. Never run `git push`, `--force`, `reset --hard`, `rebase` — the owner does that.
7. If the implementation diverges from the spec — stop, ask, update spec/design, and only then change code.

## Documents

@docs/ARCHITECTURE.md

- `docs/PRD.md` — product and scope
- `docs/ROADMAP.md` — features, spec numbers, statuses (update on every status change)
- `docs/adr/` — architecture decisions (a new significant decision → a new ADR)
- `docs/specs/` — feature specs and templates

Detailed coding rules live in `.claude/rules/` and load by file path.
