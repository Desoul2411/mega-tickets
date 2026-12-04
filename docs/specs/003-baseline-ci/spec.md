---
id: "003"
slug: baseline-ci
title: Baseline CI on GitHub Actions
status: done
services: [auth-service, common, contracts]
created: 2026-12-02
---

# 003: Baseline CI on GitHub Actions

## Context

Auth, its background jobs and the shared packages have local checks. The first CI milestone gives the owner a repeatable result for each proposed change and for the revision that lands on main. It precedes image publication and staging. [Delivery decision](../../adr/0008-early-continuous-delivery.md) · [Roadmap](../../ROADMAP.md)

## Goals and user stories

- As a contributor, I can see which check failed on my pull request and reproduce it locally.
- As the owner, I can verify that a main revision passed the full workspace checks and the auth-service tests against real dependencies.

## Non-goals

Container image publication, deployments, production credentials, gRPC implementation, selective builds and repository branch-protection changes belong outside this feature. The isolated scaffold regression is not an obligatory CI step in this milestone; preserve its script for targeted local verification of monorepo configuration changes. Automated conditional scaffold execution is deferred.

## Functional requirements

- **FR-1.** Run GitHub Actions for pull requests targeting main and pushes to main. Cover all workspace changes, including documentation-only changes. Use stable, discoverable check names.
- **FR-2.** Use a clean hosted Ubuntu runner with Docker, Node from `.nvmrc` (currently 26), pnpm from root `packageManager` (currently 11.29.0), and a frozen lockfile. Honor the existing native build permissions and generate the Prisma client through the supported install lifecycle.
- **FR-3.** Run full workspace lint, build and unit tests, and the complete auth-service HTTP/integration suite. TypeScript compilation is part of the existing build and test scripts. Execute tests on each run, including when dependency downloads are cached.
- **FR-4.** Run the existing auth fixtures with real PostgreSQL 16 and Redis 7 containers, controlled local SMTP and the native Argon2 implementation. Use disposable test data and generated credentials independent of developer environments.
- **FR-5.** Installation errors, failing commands and missing required infrastructure fail the check. Logs identify the failed step. Bound execution time; a newer revision may cancel the superseded run of the same PR. Preserve separate runs for distinct PRs and each push to main.
- **FR-6.** Execute untrusted pull-request code with a read-only contents token and without repository or deployment secrets, including fork and Dependabot PRs. Use the ordinary pull-request event. No privileged pull-request-target execution. If caching is used, cache package-store downloads only and keep installed modules, native build outputs, credentials and test results out of it.
- **FR-7.** Document triggers, visible check names, local prerequisites and equivalent commands. Capture hosted verification evidence separately from local pre-merge checks. Document `node --test scripts/test-scaffold.mjs` as a separate local check when changing workspace discovery, root task configuration or the scaffold script (for example, `pnpm-workspace.yaml`, `turbo.json` or `scripts/test-scaffold.mjs`); keep it outside the mandatory CI commands.

## Acceptance criteria

- **AC-1 (FR-1, FR-5).** Automated workflow checks verify both main triggers, full-workspace coverage without path filters, stable check names, finite timeouts and concurrency rules that isolate PRs and preserve main runs.
- **AC-2 (FR-2).** On a clean checkout the configured Node and pnpm match the repository declarations, `pnpm install --frozen-lockfile` succeeds and tracked dependency inputs stay unchanged. An inconsistent manifest/lockfile pair in a disposable copy fails installation.
- **AC-3 (FR-3, FR-7).** CI runs `pnpm lint`, `pnpm build` and `pnpm test`. A workflow check confirms fresh test execution even on cache hits and no mandatory scaffold-regression step. The existing scaffold script is preserved, and contributor instructions describe its separate local use for monorepo configuration changes.
- **AC-4 (FR-3, FR-4).** CI directly runs `pnpm --filter @mega/auth-service test:e2e` in full. Existing suites exercise PostgreSQL migrations, Argon2 login, Redis-backed jobs and local SMTP. The runner needs neither a developer `.env` nor external service credentials.
- **AC-5 (FR-5, FR-6).** Automated workflow checks verify that required install/test steps propagate failure, permissions are read-only, the PR workflow references no secrets or privileged triggers, and cache configuration follows FR-6.
- **AC-6 (FR-1, FR-5, FR-7, waived by owner on 2026-12-02).** The controlled failing/corrected hosted PR exercise is not required. The owner declined it as unnecessary overhead and requested recording the waiver with feature 004. It was not performed or counted as passed. Local negative workflow-policy and frozen-lockfile tests remain required and passed.
- **AC-7 (FR-1, FR-7, manual hosted).** After an owner-authorized merge, the push to main starts a distinct successful run for the merged revision. Record the revision, conclusion and evidence source (run URL or explicit owner confirmation), and confirm the documented local commands correspond to the hosted checks.


## Verification and delivery

Local workflow checks and command results support review before the owner pushes. The owner waived AC-6 and confirmed that Workspace verification passed after merging PR #5 and updating main at 6f74f52376f12b2a648b6d5ca9655cd083a5fb1c (AC-7). This is owner-reported manual evidence, not an independently retrieved Actions result; no direct run URL was supplied. Implementation b4b3631 is committed and merged in 6f74f52. This milestone adds CI only. Staging delivery begins in a later feature.

## Learning focus

Explain what a frozen install proves, why root unit tests and real-container integration tests cover different failure modes, and how PR checks relate to verification of the merged revision.

## Open questions

No unresolved scope questions. The owner approved this specification on 2026-12-02, including exclusion of the isolated scaffold regression from mandatory CI.

The owner approved design.md, tasks.md and the root development dependency yaml@2.9.1 on 2026-12-02.
