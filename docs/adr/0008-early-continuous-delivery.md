# ADR-0008: CI, immutable images and Compose staging after Auth

- Status: accepted
- Date: 2026-12-01

## Context

Auth and its background jobs can already exercise a release end to end. Building and deploying this small application first exposes packaging, migration and rollback issues before more services depend on them.

## Decision

1. Introduce CI immediately after the Auth background-jobs feature. Run workspace lint, build, unit tests and the real-container integration/e2e suites on pull requests and on main. A green unit-test job alone cannot establish database, queue and worker behavior.
2. Add reproducible Linux container images and a registry stage. Build each releasable service image once from a verified revision, identify it with a commit-SHA tag and record the registry digest. Pin deployment and promotion to the digest. Verify Linux CPU architecture, runtime libraries and loading/exercising native Argon2 in the release image. Keep publishing credentials out of pull-request code.
3. On green main, automatically deploy the verified digest to isolated staging on a VPS running Docker Compose. Serialize releases and each service's backward-compatible migrations before switching its application image. Use environment-specific secrets, networks and databases. Smoke-test HTTP liveness and readiness, then perform a safe Auth flow using a dedicated synthetic staging account. Suppress token values from output. Auth readiness checks PostgreSQL. Redis or SMTP outages are diagnosed through workers and do not remove Auth HTTP from service.
4. Promote the exact staging-tested digest to production only after explicit approval by an authorized approver. Enforce approval before access to production secrets or deployment execution. A manual workflow trigger alone does not enforce that control. Record revision, digest, environment, migration result, smoke results and deployment outcome. Keep a verified previous digest for application rollback. Reverting an image does not revert schema or data. Favor backward-compatible migrations and roll-forward repair. Staging and production must never share credentials or database state.

Pre-merge review checks code, local/container tests, migration compatibility and the release/smoke procedure. Actual staging acceptance is a separate post-merge delivery gate after main CI deploys the image; keep the feature `implemented` until that gate passes. Pending staging evidence does not block an authorized commit/merge.

Compose is the first deployment target. It can replace a container with a period of unavailability. Define readiness checks and a recovery procedure in the deployment spec; traffic switching and rolling availability require explicit infrastructure. Later stages introduce kind, Kubernetes and Helm, followed by selective service deployments. Keep immutable promotion and approval semantics across both targets.

## Consequences and follow-up decisions

Early CI favors full coverage. Future selective CI and deployment must include dependents of shared contracts and other shared packages. Compare a PR to its merge base and a main deployment to the last verified/deployed revision (or the push's previous SHA where appropriate). A comparison between checked-out main and the same origin/main commit can miss all changes. Use full verification when the baseline or impact cannot be established.

The owner selected GitHub Container Registry for feature 004 on 2026-12-02. Package visibility and access configuration remain decisions for its technical design. VPS provider, account access, resource budget and production approval mechanism are decisions for the respective delivery specs. This ADR records the delivery design. Purchasing infrastructure, configuring live secrets, publishing images and deploying releases require separately authorized work.
