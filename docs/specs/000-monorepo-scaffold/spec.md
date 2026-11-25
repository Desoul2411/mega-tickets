---
id: "000"
slug: monorepo-scaffold
title: Monorepo scaffold
status: implemented
services: [contracts]
created: 2026-11-25
---

# 000: Monorepo scaffold

## Context

MegaTickets starts with repository documentation. Before building the services described in the [PRD](../../PRD.md), developers need a repeatable way to install dependencies and run checks across packages. [ADR-0001](../../adr/0001-monorepo-turborepo-pnpm.md) selects pnpm workspaces and Turborepo. [ADR-0006](../../adr/0006-dependency-baseline-2026-11.md) sets the toolchain baseline.

## Goals

- Make a clean checkout installable and verifiable from the repository root.
- Exercise the workspace with one buildable shared package, `@mega/contracts`, which will host domain contracts in later features.

## Non-goals

Web, auth, catalog, domain contracts and local infrastructure (including Docker Compose) belong to later features. Basic auth and catalog capabilities are prerequisites for the work that depends on them in [roadmap features 001 and 002](../../ROADMAP.md). Their numbering is a separate roadmap decision.

## User stories

- As a developer joining the project, I want to reproduce the dependency installation from a clean checkout so that I can run the same checks as the rest of the team.
- As a package author, I want to build one package in isolation and run checks across the workspace so that I can verify local changes and detect failures from the root.

## Functional requirements

- **FR-1.** A developer can install the workspace from a clean checkout using Node.js 26, a project-pinned pnpm 11 release and the repository lockfile.
- **FR-2.** The workspace supports packages under `apps/*` and `packages/*`. Its first member is `@mega/contracts`, which can be built independently.
- **FR-3.** Root build, lint and test commands run the corresponding package tasks through Turborepo and propagate a package test failure to the caller.

## Acceptance criteria

- **AC-1** (FR-1). On a clean checkout with the specified toolchain, `pnpm install --frozen-lockfile` succeeds and leaves tracked files unchanged.
- **AC-2** (FR-2). The workspace includes both directory patterns. After installation, `pnpm --filter @mega/contracts build` resolves the package and compiles it with strict TypeScript settings.
- **AC-3** (FR-3). After installation on a clean checkout, `pnpm build`, `pnpm lint` and `pnpm test` each run the corresponding task for `@mega/contracts` and succeed. The package test loads its public entry point. With a deliberately failing package test in an isolated checkout, the root `pnpm test` exits with a nonzero status.

## Non-functional requirements

The scaffold uses TypeScript 6.0.x per ADR-0006. Installation, compilation, linting and tests can run without starting application services, databases or message brokers.

## Learning focus

Explain how pnpm discovers and selects workspace packages, how Turborepo runs their scripts, and how testing a public package entry point catches packaging errors that a direct source import could miss.

## Open questions

The owner approved the specification on 2026-11-25. No scope questions remain.
