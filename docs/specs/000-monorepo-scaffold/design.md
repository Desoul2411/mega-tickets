# 000: Technical Design

## 1. Overview and scope

Build a private pnpm workspace with one member, `@mega/contracts`. The initial package exposes a loadable JavaScript entry point and TypeScript declarations. It gives developers a real target for installation, compilation, lint and test checks before adding domain schemas or applications. The approved [specification](./spec.md) defines AC-1 through AC-3.

## 2. Architecture and command flow

pnpm reads the workspace patterns, resolves package names and installs dependencies from one lockfile. A filtered build invokes the package's compiler directly. Each root script delegates to Turbo, which invokes the matching member script. The Turbo test task depends on the same package's build so a developer can run `pnpm test` immediately after installation.

## 3. Affected packages and files

All implementation paths below are new. The existing `.gitignore` already covers dependencies, build output and Turbo caches.

| Path | Responsibility |
|---|---|
| `.nvmrc`, `package.json` | Node major, private root, exact pnpm release, Turbo dependency and root scripts |
| `pnpm-workspace.yaml`, `pnpm-lock.yaml` | Member discovery, reproducible dependency graph |
| `turbo.json` | Task dependencies and build outputs |
| `packages/contracts/package.json` | Package name, entry point, development tools and scripts |
| `packages/contracts/tsconfig.json` | Strict NodeNext compilation and declaration output |
| `packages/contracts/eslint.config.mjs` | Package-local ESLint flat configuration for TypeScript source and JavaScript tests |
| `packages/contracts/src/index.ts` | Public module with an empty export list |
| `packages/contracts/test/public-entry.test.mjs` | Consumer-style package resolution test |
| `scripts/test-scaffold.mjs` | Automated isolated installation, build and command acceptance tests |

At handoff, update feature 000 in `docs/ROADMAP.md` and the feature status in `docs/specs/000-monorepo-scaffold/spec.md` according to the workflow.

## 4. Contracts and interfaces

The root exposes `pnpm build`, `pnpm lint` and `pnpm test`. The package exposes a single public path, `@mega/contracts`. Declare a private CommonJS package with a root export mapping: `types` resolves to `./dist/index.d.ts` and `default` resolves to `./dist/index.js`. Set the types condition first. This matches the service module format in ADR-0006 and supports a consumer importing the package by name. The module has no domain API yet.

## 5. Data model and migrations

No database changes required.

## 6. Detailed implementation

1. Use Node 26 in `.nvmrc` and `26.x` in root `engines.node`. Pin one stable pnpm 11 patch in `packageManager`. Discover `apps/*` and `packages/*` in the workspace file. A future app directory will be picked up when it has a manifest.
2. Proposed development dependencies are `turbo` 2.x at the root, `typescript` 6.0.x plus `eslint` 10.x, `@eslint/js` 10.x and a stable `typescript-eslint` compatible with ESLint 10 and TypeScript 6.0.x in contracts. Use Node's built-in test runner. Before installation, verify dist-tags and compatible versions per ADR-0006 and pin stable releases within those lines. Generate the lockfile with the pinned pnpm. Runtime dependencies are empty.
3. Set `strict`, `declaration` and `noEmitOnError` to true, use `NodeNext` for module and resolution, select `src` as root and `dist` as output. Compile `src/index.ts` containing only `export {}` with `tsc -p tsconfig.json`.
4. Package lint runs `eslint src test --max-warnings=0`. Use `defineConfig` from `eslint/config` in the package-local flat config. Apply `@eslint/js` recommended rules to `test/**/*.mjs`. For `src/**/*.ts`, extend the same JavaScript baseline with the `typescript-eslint` recommended rules, in that order. This selects the TypeScript parser and the TypeScript-specific rules for package sources. Type-aware linting is outside the scaffold. The package test runs `node --test test/public-entry.test.mjs`. In a named test, import the module by its package name and assert the import resolves to a module object. Avoid an assertion on the number of exports so future contracts can extend the API.
5. Root scripts run `turbo run build`, `turbo run lint` and `turbo run test`. Cache `dist/**` for build. Build depends on upstream builds (`^build`), test depends on its own `build`, and lint reads source directly. Let task failures propagate to pnpm.
6. Implement the standalone acceptance test described in section 9 using only Node standard modules and the pinned pnpm on PATH. Keep it outside the package test task to avoid recursive invocation.

## 7. Security and failure scenarios

| Scenario | Expected behavior | Verification |
|---|---|---|
| Install would change the dependency graph | Frozen installation checks manifest/lockfile consistency | AC-1 checks the exit status and source snapshot |
| Type error | Package build exits nonzero and skips emission | Strict compiler configuration inspected in AC-2 |
| Broken package export | The public import fails and the test identifies the package | Named entry-point test under AC-3 |
| Package test fails | Developer sees the failing assertion and the root exits nonzero | Isolated fault injection under AC-3 |

Only the acceptance fixture receives deliberate source mutations. No credentials, service configuration or deployment permissions are needed.

## 8. Observability

Use pnpm and Turbo task names, exit codes and Node test diagnostics to identify the failing command. Service telemetry belongs to later roadmap features.

## 9. Testing and acceptance coverage

Run `node --test scripts/test-scaffold.mjs` from the repository root. Create a fresh directory under the system temporary directory. Copy the working-tree versions of the scaffold files enumerated in section 3, including the lockfile, plus `.gitignore`. This includes new files before the feature commit and excludes generated artifacts, Git state and local secrets. Treat a missing input as a failure. Snapshot the copied input file bytes, run commands with the fixture as their working directory, and clean up only that temporary directory on exit.

| AC | Automated checks in the fixture | Expected result |
|---|---|---|
| AC-1 | Verify active Node major and exact pnpm pin. Run `pnpm install --frozen-lockfile` and compare the input files with the snapshot. | Installation exits zero and every input retains its original bytes. |
| AC-2 | Check both workspace patterns by temporarily adding a uniquely named private manifest under `apps/` and resolving it through a pnpm filter with `--fail-if-no-match`. Remove the fixture app before installing. Run `pnpm --filter @mega/contracts --fail-if-no-match build`, inspect effective compiler settings with `tsc --showConfig` in the package and assert the JS and declarations exist in `dist/`. | App and package discovery work, the effective configuration enables strict mode and compilation emits both artifacts. |
| AC-3 | In the clean installed fixture, run root lint and test before any explicit build. Then run root build. Check exit statuses and Turbo task identities for contracts, and the passing named entry-point test. Append a uniquely named failing assertion to the package test in the fixture and rerun root test. | Positive commands succeed. The last command exits nonzero and its diagnostics include the injected failure marker. |

Sequence the discovery probe before installation, the AC-3 positive commands immediately after installation, and the AC-2 filtered build and AC-3 failure injection afterward. Use a fresh fixture and local Turbo caching to prevent developer caches obscuring which tasks ran.

## 10. Verification and rollout

Prerequisites are Node 26, the project-pinned pnpm 11 and registry access or a populated pnpm store for frozen installation. After implementation, run these commands at the root:

```sh
pnpm install --frozen-lockfile
pnpm --filter @mega/contracts --fail-if-no-match build
pnpm build
pnpm lint
pnpm test
node --test scripts/test-scaffold.mjs
```

Record the actual versions and results in [tasks.md](./tasks.md). Delivery is a local development workspace. Application rollout, migrations and infrastructure startup are outside this feature.

## 11. Trade-offs, risks and alternatives

Node's built-in test runner keeps the first package small. ESLint uses separate recommended rule sets for JavaScript and TypeScript. Keeping its configuration in contracts lets future packages choose rules for their own runtime. Package-name self-resolution exercises the export map while avoiding a permanent fixture consumer. Keeping compiler configuration local gives the first package explicit settings and leaves shared configuration until a second package needs it.

## 12. Open questions and approval

The specification has no open scope questions. The owner approved the design, task checklist and listed development dependencies.
