# ADR-0006: Dependency baseline (November 2026)

- Status: accepted
- Date: 2026-11-19

## Context

The initial scaffold was written with outdated versions (Prisma 6, Nest 11, Next 15, zod 3, pnpm 9, Node 22).
We align the project with the current stable releases before writing more code, while only two services exist.

## Decision

| Area | Version | Notes |
|---|---|---|
| Node.js | 26 (Active LTS) | `.nvmrc`, `engines` |
| pnpm | 11.x | `latest` on npm is still 11; pnpm 12 (Rust rewrite) keeps 11's settings and lockfile, so switching later is a drop-in. Build scripts are allowed via `allowBuilds` in `pnpm-workspace.yaml`. |
| TypeScript | 6.0.x | Nest 12 CLI/schematics require TS 6; TS 7 has no stable programmatic API for tooling yet. `module`/`moduleResolution: nodenext`, no `baseUrl`. |
| NestJS | 12.x | Nest packages are ESM; our services stay CommonJS and load them via Node's `require(esm)`. |
| Prisma | 7.10.x | `prisma-client` generator → `src/generated/prisma` with `moduleFormat = "cjs"`, `@prisma/adapter-pg`, URL in `prisma.config.ts`. Prisma 8 is RC — not used. |
| BullMQ | 6.x | Redis backend (v6 adds pluggable backends; we keep Redis). |
| zod | 4.x | `z.email()`, `z.flattenError()`. |
| Next.js / React | 16.x / 19.3 | |
| nodemailer | 10.x | ≥ 10.1.4 because of address-parser CVEs in earlier versions. |

Rules going forward:
- Pin the major explicitly (`pkg@^7`), never `@latest` blindly — a `latest` tag can point to a release candidate.
- Check `npm view <pkg> dist-tags` before adding or upgrading a dependency.
- Run `pnpm outdated -r` at the start of each roadmap stage; major upgrades get their own task.

## Alternatives

| Option | Pros | Cons |
|---|---|---|
| Keep the scaffold versions | no migration work | learning outdated APIs (Prisma 6 engine, zod 3), migration later costs more |
| Convert services to ESM now | matches Nest 12's direction | more churn (`.js` import suffixes, Jest → Vitest) while nothing runs yet; can be a separate ADR later |
| TypeScript 7 | ~10× faster builds | Nest 12 tooling requires TS 6 |

## Consequences

The generated Prisma client is gitignored and recreated by `postinstall`.
`.vscode/settings.json` must not pin the Prisma extension to v6 (`prisma.pinToPrisma6`).
