# General code rules

- English only in the repository: code, identifiers, comments, docs, commit messages, UI and email texts.
- TypeScript strict. Forbidden: `any`, `@ts-ignore`, `as unknown as`. Unknown type → `unknown` + narrowing (zod).
- Naming: files `kebab-case` (`auth.service.ts`), classes `PascalCase`, variables and functions `camelCase`, constants `UPPER_SNAKE`.
- Comments explain **why**, not what. Non-obvious backend decisions get a short comment (this is a learning project).
- Short functions, early `return` instead of nested `if`s.
- No new npm dependencies without agreement (in design.md or by asking the owner).
- Dependency versions: check `npm view <pkg> dist-tags` first, use the current **stable** major and pin it explicitly
  (`pnpm add pkg@^7`). Never `@latest` blindly — `latest` can point to a release candidate. Baseline: ADR-0006.
- Configuration only via env + `ConfigService` / `process.env` in Next. New variable → `.env.example`.
- Secrets, tokens and passwords are never logged or returned in responses. Never read or commit `.env`.
- Code shared between packages goes only through `packages/*`. Importing from `apps/<a>` into `apps/<b>` is forbidden.
- Money — integer minor units (`priceCents: number`); time — UTC, `DateTime` / ISO strings in the API.
- No dead code, `console.log`, commented-out blocks, or TODOs without a spec reference.
