---
id: "005"
slug: vps-compose-staging
title: Auth staging delivery on a VPS with Docker Compose
status: done
services: [auth-service]
created: 2026-12-05
---

# 005: Auth staging delivery on a VPS with Docker Compose

## Context

Feature 004 publishes a verified `linux/amd64` Auth image to private GHCR and records its digest. This feature makes the first staging release reproducible from that artifact and verifies it over HTTPS. It establishes the post-merge delivery gate for later runtime changes. [Image publication](../004-auth-container-image/spec.md) · [Early delivery decision](../../adr/0008-early-continuous-delivery.md) · [Project goals](../../PRD.md)

## Goals

- Operate an isolated Auth staging environment on one Linux VPS running Docker Compose.
- Deploy the digest from a successful trusted `main` publication automatically and record the staging result.
- Demonstrate migration, release recovery and PostgreSQL backup restoration using staging data.

## Non-goals

- Production provisioning or promotion, hosting purchases as part of this draft, multi-host high availability, and zero-downtime deployment.
- Gateway, additional services, new Auth routes or API documentation changes, Kubernetes, and affected-service deployment selection.
- Public mailbox access or sending real email from staging.

## User stories

- As the owner, I want a successful merge to deliver the tested Auth artifact to staging so I can see whether it works in a persistent environment.
- As the operator, I want a failed release to have a known recovery path so I can restore a compatible Auth image and preserve staging data.

## Functional requirements

- **FR-1.** Run Auth, PostgreSQL 16, Redis 7 and isolated mail capture on a Linux/amd64 VPS. Serve the approved Auth routes over HTTPS for the owner and the CI smoke job. Keep PostgreSQL, Redis, SMTP and mailbox administration private. Allow the operator to inspect the mailbox through an SSH tunnel. Use separate scoped credentials for CI deployment, VPS access to private GHCR and S3, and operator access. Keep deployment and runtime secrets out of source control and logs.
- **FR-2.** On a trusted `main` push, deploy only after that run successfully publishes its verified Auth image. Use the exact digest returned by publication for migration and application startup. PR runs and failed upstream jobs must have no deploy path or staging credential access.
- **FR-3.** Serialize deployments and one-shot migrations. Prevent older runs from replacing a newer staged revision. Run backward-compatible migrations before switching the Auth container. A migration failure must stop the switch and leave the failure visible.
- **FR-4.** After the switch, check HTTPS liveness and readiness within bounded deadlines and exercise login and a protected current-account request using a dedicated synthetic staging account. Keep token and credential values out of logs and evidence. Verify that jobs are enabled and welcome mail reaches the private staging inbox during initial acceptance.
- **FR-5.** Record the revision, digest, environment, migration and smoke outcomes, and final deploy status. Retain the last verified compatible digest and provide an operator recovery procedure for a failed switch or smoke test. Recover with a compatible image or a forward fix. Preserve the database and applied migrations during image recovery.
- **FR-6.** Persist PostgreSQL and Redis state across application releases. Provide a reproducible setup and recovery runbook. Take a PostgreSQL backup daily and retain the daily copies for seven days in the private Selectel S3 bucket. Target at most 24 hours of data loss and restoration of the database to an isolated destination within one hour. Separate routine backup upload access from restore access and keep the decryption key outside the VPS.

## Acceptance criteria

- **AC-1** (FR-1, one-time initial acceptance). On the authorized staging VPS, the chosen HTTPS endpoint presents a valid certificate and serves the approved routes. External IPv4 checks confirm that database, Redis, SMTP and mailbox administration ports are unavailable publicly. External IPv6 verification is an owner-accepted gap for this staging milestone. An authorized operator can inspect the private inbox and staging uses separate credentials.
- **AC-2** (FR-2). Automated workflow tests cover a successful trusted-main publication and confirm exact digest propagation. PR, failed verification or publication, and missing or invalid digest cases cannot start deployment or access deployment credentials.
- **AC-3** (FR-3). Automated deployment tests cover overlapping releases, stale releases, successful migration before the switch, and a failed migration that preserves the running Auth release.
- **AC-4** (FR-2, FR-3, FR-4, FR-5, initial delivery evidence and automated pipeline). A real trusted main run automatically deploys the published digest. Evidence includes the run URL, revision and digest, successful migration, liveness and readiness, synthetic login and protected account request, and welcome delivery to the private inbox. A second deploy preserves a staging record created before the release and runs successfully with no pending migrations.
- **AC-5** (FR-4, FR-5). Automated failure checks cover unhealthy readiness or a failed Auth smoke test. The release stays failed, the last verified digest is retained, and the reported outcome identifies the failed phase without credentials, tokens or response bodies containing them.
- **AC-6** (FR-5, one-time recovery exercise). Demonstrate recovery during an authorized staging exercise. Restore the previous compatible digest, or document the forward fix if compatibility blocks rollback. Confirm readiness and Auth smoke again and verify that migration history and existing staging data are preserved.
- **AC-7** (FR-6, one-time persistence and restore exercise). Confirm Redis data survives container recreation, observe a scheduled PostgreSQL backup, restore it into an isolated destination and verify a known test record. Record the observed restore time and check the results against the approved retention and recovery targets.

## Owner-approved acceptance update

On 2026-12-24 the owner accepted the recorded initial staging evidence and approved routine acceptance through CI and the automated main deployment smoke checks. Repeated manual drills and waiting for seven daily backups are removed as development gates. External IPv6 exposure, repeat login with the original owner marker after image recovery, seven consecutive scheduled backups and observed retention expiry remain unverified and are accepted gaps. The recovery exercise verified a separate account through authenticated requests and confirmed the original marker in PostgreSQL. The daily backup schedule and 168-hour retention configuration remain operational requirements.

## Non-functional requirements

- Staging configuration must be reproducible from documented inputs. Limit network exposure to the chosen HTTPS entry point and authorized management access.
- Bound deployment, readiness, and smoke waits. Document the short interruption expected when a single Compose instance replaces Auth.
- Use an authorized staging host, domain and credentials before live verification. Preserve deploy evidence for later runtime features to reference.

## Learning focus

- How immutable image digests connect build verification to a running release.
- How deployment serialization and compatible schema changes affect retries and application rollback.
- How liveness, readiness, and a real application smoke test cover different failures.
- How backup and restore address data recovery separately from image recovery.

## Inputs to confirm before live verification

- Confirm the server4you region, one-month checkout price and availability before authorizing rental. Confirm the allocated public IPv4 and reserved Duck DNS hostname before publishing staging DNS.

## Confirmed staging inputs

- On 2026-12-17, the owner approved SSH on TCP 22 from any IPv4 or IPv6 address with mandatory public-key authentication to support changing VPN exit addresses. Password and keyboard-interactive SSH authentication must be disabled. On 2026-12-24 the owner delegated execution of operational commands to the agent and approved routine pipeline acceptance. SSH continues to require public-key authentication with password and keyboard-interactive authentication disabled.

- The owner approved the requirements, including the entry-level server4you SSD option for staging, scoped credentials, private Mailpit, and the backup targets. The VPS needs Linux/amd64, 4 GB RAM, SSD storage and a public IPv4 address.
- The owner created Selectel S3 bucket `mega-tickets-staging-backups` in pool `kz-1` for off-host PostgreSQL backups. The S3 endpoint is `https://s3.kz-1.srvstorage.kz`.
- The owner approved a free Duck DNS subdomain for staging with a publicly trusted Let's Encrypt HTTPS certificate. Reserve an available hostname and confirm DNS control before live verification. Point the hostname to the VPS public IPv4 address once allocated.
