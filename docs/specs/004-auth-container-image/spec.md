---
id: "004"
slug: auth-container-image
title: Auth-service release image and registry publication
status: implemented
services: [auth-service, common, contracts]
created: 2026-12-02
---

# 004: Auth-service release image and registry publication

## Context and goals

Feature 003 verifies the workspace on GitHub Actions. Feature 004 produces a Linux image containing the verified auth-service and its workspace dependencies, exercises that image, and records a registry digest usable by the later staging feature. Native Argon2 and the generated Prisma client must work inside the shipped image. [Delivery decision](../../adr/0008-early-continuous-delivery.md) · [Dependency baseline](../../adr/0006-dependency-baseline-2026-11.md)

As a contributor, I can reproduce the image smoke tests locally and see their results on a PR. As an operator, I can retrieve the exact tested image for a main revision, migrate its database explicitly and run it with environment-specific configuration.

## Non-goals

Staging and production deployments, other service images, multi-platform releases, Kubernetes, gRPC, new HTTP endpoints, image signing and SBOM publication are outside this milestone. Existing Auth HTTP, job and Swagger scopes continue in their own features.

## Functional requirements

- **FR-1.** Build an OCI-compatible `linux/amd64` release image from a clean checkout with Node 26, the repository's pinned pnpm, frozen lockfile and allowed native builds. Build the service, shared packages, Prisma client and native dependencies for the target Linux platform. Building requires no database, secret or host-installed modules.
- **FR-2.** Run as a non-root user, accept configuration at runtime and deliver termination signals to the Nest process. Exclude developer environments, credentials and host build outputs from the image and its layers. The service keeps its existing HTTP and configurable background-job behavior.
- **FR-3.** Provide a documented, one-shot containerized migration command from the same revision, suitable for a fresh or already migrated PostgreSQL database. Apply committed migrations explicitly before starting the service. Neither image build nor HTTP startup runs migrations.
- **FR-4.** On PRs targeting main and pushes to main, build and smoke-test the release artifact, gated by successful baseline workspace verification for that revision. PRs, including forks, receive no publishing credentials or package write permissions. Preserve the existing read-only verification job and its checks.
- **FR-5.** After successful verification on a trusted main push, publish the smoke-tested artifact to the full source commit SHA tag. Record its pullable registry digest for deployment and rollback. A later verified run for the same SHA may update the tag; each run retains its own digest reference.
- **FR-6.** Document the registry path, target platform, local build, migration, runtime settings, smoke checks and digest-based pull. Make revision, image reference, platform, digest and verification outcome discoverable from the main run. Do not expose registry credentials, test passwords, connection credentials or token pairs in evidence.

## Acceptance criteria

- **AC-1 (FR-1, FR-2).** A clean build succeeds without a host dependency tree, database or secret inputs. Automated checks verify Linux/amd64, Node 26, non-root execution, frozen install, target-native build inputs and exclusion of secret-bearing files from the build context and output. With valid runtime settings, the service starts and exits on SIGTERM within the smoke-test deadline without forced termination.
- **AC-2 (FR-3).** Against disposable PostgreSQL 16, the one-shot command applies the repository migrations and exits zero. A second execution exits zero with no pending migrations or duplicate changes. Automated checks cover the separate build, migration and server entry points.
- **AC-3 (FR-1, FR-2).** Against that migrated database, start the actual image with jobs disabled and no Redis or SMTP. Register a synthetic account with a valid long Unicode password, verify the stored hash uses the expected Argon2id profile, log in and use the access token to call the current-account endpoint. Assert the documented status codes, response shapes and identity without printing sensitive values.
- **AC-4 (FR-2).** On that running image, verify 200 from /health, /health/live and /health/ready. After PostgreSQL becomes unavailable, both liveness routes still return 200 and readiness returns the existing sanitized 503. Restore PostgreSQL and observe readiness return to 200 without restarting Auth.
- **AC-5 (FR-2).** With jobs enabled, Redis 7 and a controlled SMTP inbox, the same release image processes a new synthetic registration's welcome email. Observe delivery only in the isolated inbox within a bounded wait. Tests use no external mail provider or real recipient.
- **AC-6 (FR-4, FR-5).** Automated workflow checks verify the PR/main triggers, the same-revision baseline and image-smoke prerequisites, read-only PR jobs and publication restricted to a trusted main push. A failed baseline or image smoke check prevents publication. Registry write permission is confined to publication.
- **AC-7 (FR-5, FR-6).** Automated workflow checks cover the handoff of the archive saved from the smoke-tested image, checksum verification before load, verification of the loaded platform and revision, and direct publication of that image under the full SHA tag. The job reports success only after the registry returns a valid digest and the run summary records the source revision and digest-qualified pull reference.
- **AC-8 (FR-4 through FR-6, manual hosted).** After the owner pushes a PR, record a successful image build/smoke run without publication. After an authorized merge, record the successful main run, full SHA tag and digest. Pull by digest, verify its platform and source revision, and exercise the published image against disposable infrastructure. Record run links and sanitized outcomes. The digest must identify the artifact tested before publication.

## Non-functional requirements and delivery

Preserve the normal package/test workflow and use short-lived, narrowly scoped registry authorization. The owner selected GitHub Container Registry (GHCR) on 2026-12-02. Publish to `ghcr.io/desoul2411/mega-tickets/auth-service`, with the main publication job using its scoped GitHub token. Define package visibility and read access explicitly during design; registry selection does not authorize public exposure or an immediate publication. Platform-specific packaging and the migration tooling belong in the approved technical design.

Local smoke tests and review precede commit approval. Hosted PR/main evidence follows owner push and merge; keep the feature `implemented` until the publication and digest pull are verified. This stage produces an artifact. Deployment and staging acceptance begin with feature 005.

## Learning focus

Explain how a native binary depends on its build platform, how an image differs from a running container, and how digest-based promotion and separate PR/main permissions protect the release path.

## Open questions

Registry choice is resolved: GHCR. The owner approved the complete feature specification and confirmed automatic publication through GitHub Actions after successful main verification on 2026-12-02. Manual work is limited to repository/package access settings; no local docker push or personal access token is required for the publishing workflow. The technical design will use initial private package visibility and explicitly scoped job permissions.

The owner approved design.md, tasks.md and moving the existing Prisma CLI dependency to runtime on 2026-12-02.

On 2026-12-04 the owner approved direct Docker CLI publication and permitted a verified rerun to update its revision tag. The digest recorded for each run identifies its released artifact.
