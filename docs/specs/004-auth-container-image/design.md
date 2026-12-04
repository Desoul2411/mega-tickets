# 004 — Auth-service release image design

## 1. Scope and architecture

[Approved spec](./spec.md). Produce one private Linux/amd64 image for Auth. The same image runs either the HTTP service or a one-shot migration. CI verifies pull requests without registry access. After a trusted main push passes the existing baseline and image smoke checks, a separate job publishes the tested artifact automatically. The owner configures GHCR access manually. Feature 005 handles deployment.

## 2. Data flow and trust boundaries

`verify → image (build → migrate → smoke-test → save) → publish (load → verify → push)`. The first two jobs have only contents:read. On main, the image job transfers a Docker archive plus its checksum, expected local tag and source revision to the publisher. All jobs use the triggering revision; the publisher downloads only the current run's artifact. PRs cannot enter the publisher. Keep the baseline main/PR concurrency rules. A per-source-SHA publication group serializes writers to each release tag.

## 3. Files

| Files | Responsibility |
|---|---|
| `apps/auth-service/Dockerfile`, root `.dockerignore` | Multi-stage target-platform build, explicit production contents and entry point |
| `apps/auth-service/package.json`, `pnpm-lock.yaml` | Move existing Prisma CLI from dev to runtime at the existing range and locked version |
| `scripts/test-auth-image.mjs`, `scripts/auth-image-{audit,diagnostics}.mjs`, `scripts/test-auth-image-{audit,diagnostics}.mjs` | Build-context/layer checks and isolated black-box image smoke |
| `.github/workflows/ci.yml`, `scripts/test-ci.mjs` | Extend workflow and policy tests while preserving baseline verification |
| `apps/auth-service/README.md` | Build, migration, runtime, GHCR settings, pull and reproduction |

## 4. Image and process contracts

Build from repository root for `linux/amd64` using the official Node 26 Debian bookworm image, selected for glibc, OpenSSL and a Linux-native build toolchain. Pin a verified amd64 manifest digest in T001 and record its Node patch version. Share the pinned base across build and runtime stages; this first image favors compatibility over minimum size. Bootstrap the repository's exact pnpm 11.29.0 in build stages from `packageManager`, with no host modules or secret mounts. Use the existing lockfile and `allowBuilds` for Argon2 and Prisma.

Use an allowlisted root build context containing root workspace manifests, lockfile, Turbo config and required Auth/common/contracts package, compiler, production source, Prisma schema/config and migration files only. Exclude all `.env*`, VCS data, dependency trees, local package stores, host-generated Prisma, builds and test outputs, including nested paths. Copy schema/config before running Auth's existing postinstall. Run full frozen install in the build stage, then the required workspace builds in dependency order. The generated client is compiled by imports into `apps/auth-service/dist/generated/prisma`.

Create a separate production-dependencies stage in the same workspace layout with `pnpm install --prod --frozen-lockfile`, the same manifests, Prisma schema/config and generated-client lifecycle. Preserve pnpm's virtual store and symlinks by copying root and workspace `node_modules` at their original paths, with package manifests, compiled `dist` directories, Auth's Prisma config and migrations. Include production trees for Auth, contracts and common; handle packages with no package-local dependencies without requiring a missing directory. Keep the pnpm download store and build-stage source out of the final copy. This avoids changing workspace linking policy for deployment.

Use an unprivileged `node` user and service working directory, default port 3001, exec-form `CMD ["node","dist/main.js"]`, and OCI source/revision labels. Set the source revision from the full checked-out SHA. Build requires neither a DB nor production configuration. At runtime supply the existing env settings. Run migrations from the same digest by overriding CMD with `node node_modules/prisma/build/index.js migrate deploy`. Prisma CLI is operationally required here and moves to runtime dependencies; use the existing locked release. Introduce no new npm package or version upgrade.

## 5. Data, migration and state

Application start performs the existing connection initialization only. Operators run the migration command separately against their chosen database. Leave schema and migration SQL unchanged. Smoke tests create a fresh named PostgreSQL volume, apply the migration twice, and remove only their own containers, network and volume on exit. A registry artifact and CI run evidence are the sole durable outputs.

## 6. Build, test and publication algorithm

1. Build once per revision using the existing single-platform Buildx command. Capture the tag’s daemon-local ID immediately after build and run the smoke against that ID. On main, require the revision tag to select the same ID immediately before and after saving it. Compute SHA-256 of the saved tar and upload it under the originating run/attempt name with one-day retention. Pass artifact name, checksum, local tag and revision to the publisher.
2. Smoke tests use Docker CLI from Node with unique resource names, loopback-only dynamic ports, disposable credentials and bounded polling. Migrate an isolated PostgreSQL 16 twice and verify expected applied migration names. Start Auth without workers. Check the three health URLs; register a fresh synthetic user with a valid 128-code-point Unicode password, sign in and fetch /auth/me. Query the test database for a boolean Argon2id-profile match, keeping the hash private. Stop/start the same DB container, verify 503/200 during outage and recovery on the same Auth container. Send SIGTERM to Auth and await exit within 20 seconds (allow normal SIGTERM termination, reject SIGKILL/OOM).
3. Start the same Auth image with jobs enabled on that network using Redis 7 and `axllent/mailpit:v1.34.0`, both existing project choices. Register a second synthetic user, poll Mailpit's local API for its welcome message, and shut down cleanly. Compare status codes, identity and delivery internally. Emit case names and sanitized status only. Fail on command, delivery or probe timeout. Cleanup runs on success and failure.
4. `image` depends on `verify` and runs on both PR/main. `publish` requires successful `image`, `push`, `refs/heads/main` and the intended repository. Give only that job contents:read and packages:write. Use short-lived GITHUB_TOKEN for GHCR, login via stdin and use the Docker CLI already on the runner. The publisher needs only the current run’s archive and outputs. Pin [actions/upload-artifact v7.0.2](https://github.com/actions/upload-artifact/commit/cf430e030ddbb5b0abf93d22962f4752f3646cd9) at `cf430e030ddbb5b0abf93d22962f4752f3646cd9` and [actions/download-artifact v8.0.2](https://github.com/actions/download-artifact/commit/9000827ccba6bdab643e8b6fd33ac0654aef8333) at `9000827ccba6bdab643e8b6fd33ac0654aef8333`. Never fetch artifacts by PR URL, unrelated workflow or arbitrary run ID. A rerun of only the publish job consumes the originating image job's actual artifact name via its output.
5. On a fresh publish runner, require the expected tag to be `mega-auth:$GITHUB_SHA` and the originating revision to match. Verify the downloaded tar’s SHA-256 before `docker load`. Inspect that tag for linux/amd64, the expected source repository and the full revision label. These checks bind the loaded image to the archived smoke result across Docker stores.
6. In the isolated Docker credential directory, log into private GHCR via stdin with the publish job token. Set `release="ghcr.io/desoul2411/mega-tickets/auth-service:sha-$GITHUB_SHA"`. Run `docker tag "$EXPECTED_IMAGE" "$release"`, then `docker push "$release"`. Keep the existing per-SHA publisher group. A later verified run can update this tag.
7. Read the just-pushed digest with `docker buildx imagetools inspect "$release" --format '{{.Manifest.Digest}}'`, require a full match for `^sha256:[0-9a-f]{64}$`, and append revision, platform, smoke outcome, SHA tag and `repository@digest` to the GitHub job summary. A failed checksum, inspect, push or digest query fails the job. Save the run’s digest reference for future pulls even if the tag subsequently moves. An expired archive requires a new verified build. [Docker Buildx formatter](https://github.com/docker/buildx/blob/master/util/imagetools/printers.go)

Docker Desktop 29.7.2 and classic Docker stores can report different kinds of engine-local IDs. Compare the ID only inside the build/smoke job. Use the archive checksum across jobs and the registry digest for release retrieval.

## 7. Security and failure modes

Keep initial GHCR visibility private. The owner's manual steps are to confirm Actions/package permissions, repository linkage and package read access for authorized consumers; the Actions publisher uses its built-in token. Never place publication tokens or deployment secrets in PR jobs, Docker build arguments, image layers or the archive. An authorized reader can perform the manual pull using existing read-only registry credentials. The plan authorizes no credentials change or immediate publication.

Use a synthetic excluded-file canary in a temporary build context to verify context exclusion without reading a developer's environment. Confirm absence in the filtered build context (a test-only context-audit stage/probe) and in final saved layers, including files deleted by a later layer. Check that host native modules, generated Prisma and build outputs cannot enter via build inputs. Docker commands handling sensitive fixtures must avoid command echo, token-bearing stdout and dumps containing container env.

## 8. Observability

Preserve baseline diagnostics and distinguish image build, migration, smoke, handoff and publication failures in named steps. Retain hosted run URLs, SHAs and digest references in checklist evidence. No runtime telemetry change.

## 9. Acceptance coverage

| AC | Evidence |
|---|---|
| AC-1 | Temporary-context canary and archive audit, inspect platform, revision, Node and UID, confirm SIGTERM exit |
| AC-2 | Two one-shot migrations and persisted migration history in the disposable database |
| AC-3 | Long Unicode credentials, Argon2id boolean check, successful protected HTTP call against the built image |
| AC-4 | Healthy → PostgreSQL unavailable → recovered, against the same running process |
| AC-5 | Jobs-enabled image, real Redis and welcome delivery to the isolated inbox |
| AC-6 | Workflow policy tests cover dependencies, triggers, permissions, SHA group and artifact origin; PR run evidence |
| AC-7 | Workflow policy tests cover the archive checksum, loaded labels, direct tag/push, digest validation and summary. H002 verifies the actual pullable reference. |
| AC-8 | H001 PR evidence and H002 main run plus independent digest pull and smoke |

## 10. Rollout and rollback

Commands and prerequisites are in the [checklist](./tasks.md). This stage publishes an artifact only. Retain the previous verified digest. A publishing defect requires a reviewed fix and a new revision. Deployment, data rollback and stage-specific secrets belong to feature 005.

## 11. Trade-offs

One image gives operators the same revision and libraries for migration and serving. The Prisma CLI and Debian base increase image size. The Docker archive avoids recompiling native code in the publisher. Direct publication uses Docker’s registry client for authentication and manifest resolution. The recorded digest remains usable if a verified rerun updates the revision tag. Frozen dependency inputs and pinned base images stabilize builds; wall-clock build metadata can still produce different digests on a rerun.

## 12. Approval

Requirements approved on 2026-12-02, including automatic main publication and private GHCR. The owner approved this design/checklist, Prisma CLI dependency reclassification and the proposed base/actions used by CI on 2026-12-02. T001 resolves the exact base image digest and verifies the action pins before use.

## Owner-approved simplifications (2026-12-04)

Policy tests cover trust boundaries and release behavior while accepting benign workflow edits. The subsequent owner decision permits verified reruns to update the SHA tag and replaces the bespoke publisher with Docker CLI commands. The image smoke, archive layer audit and sanitized diagnostics retain their existing coverage.
