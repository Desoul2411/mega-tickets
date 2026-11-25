# ADR-0001: Monorepo with Turborepo + pnpm

- Status: accepted
- Date: 2026-11-09

## Context

Several Nest services, Next.js and shared packages (contracts) in one repository.
We need build caching, running tasks only for changed packages, and independent Docker images.

## Decision

Turborepo as the task runner + pnpm workspaces. Services run with their standard CLIs (`nest`, `next`).
Images are built with `turbo prune <pkg> --docker`.

## Alternatives

| Option | Pros | Cons |
|---|---|---|
| Nx | generators, project graph, module boundaries | more "magic", harder to understand how it works |
| Separate repositories | full isolation | duplicated contracts, inconvenient for learning |

## Consequences

No generators — new services are created from a checklist (the `/new-service` skill).
Module boundaries are enforced by review and the rule "shared code only via `packages/*`".
