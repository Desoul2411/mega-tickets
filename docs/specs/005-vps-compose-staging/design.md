# 005: Technical design for VPS Compose staging

**Approved by the owner.** [Approved specification](./spec.md) · [Implementation checklist](./tasks.md) · [ADR-0008](../../adr/0008-early-continuous-delivery.md)

## 1. Overview and scope

Deliver the Auth artifact built and published by feature 004 to one server4you Linux/amd64 SSD VPS with 4 GB RAM and a public IPv4. A successful release includes a real authenticated request over HTTPS from the GitHub runner. AC-1 through AC-7 cover staging only. The application image, public API, shared packages, developer Compose project and database schema stay compatible. This feature introduces operational tooling, with no new npm dependencies.

## 2. Architecture and flows

```mermaid
flowchart LR
  V[Verify and image smoke] --> P[Publish private GHCR digest]
  P --> G[Validate release metadata without secrets]
  G --> D[Main-only staging CI]
  D -->|restricted SSH command| H[Host deployment controller]
  H -->|pull by digest| P
  H --> M[One-shot Prisma migrate]
  M --> A[Auth and jobs]
  D -->|mTLS smoke| C[Caddy on TCP 443]
  O[Operator] -->|mTLS| C
  C --> A
  A --> DB[(PostgreSQL)]
  A --> R[(Redis AOF)]
  A --> E[Mailpit]
  O -->|SSH tunnel| E
  DB -->|pg_dump then age| S[(Private Selectel S3)]
  S -->|operator restore| I[(Disposable PostgreSQL)]
```

Use a separate Compose project named `mega-staging`. Only Caddy and SSH publish public TCP ports (443 and 22). Use Caddy's ACME TLS-ALPN-01 on 443 with the Let's Encrypt issuer and disable the HTTP challenge. Duck DNS A points to the allocated IPv4. Publish neither TCP 80 nor UDP 443. Check IPv6/AAAA and effective Docker networking separately. Caddy, Auth and dependencies share only the networks they require. Only Caddy reaches Auth's HTTP port, apart from host administration. Only Mailpit UI binds to `127.0.0.1:8025` on the host. SMTP has no host binding.

The owner approved public-key-only SSH from any IPv4 or IPv6 address on 2026-12-17 to support changing VPN exit addresses. UFW permits TCP 22 and 443 with default-deny incoming and default-allow outgoing policies. OpenSSH requires `AuthenticationMethods publickey`, enables `PubkeyAuthentication`, disables `PasswordAuthentication` and `KbdInteractiveAuthentication`, and sets `PermitRootLogin prohibit-password` for the current root operator. The separate CI identity retains its forced-command and sudo restrictions. See the runbook for configuration validation, reload and fresh-session verification.

## 3. Affected files

Paths below are relative to the repository root. Brace groups enumerate individual files.

| Files | Change | Responsibility |
|---|---|---|
| `infra/staging/{compose.yaml,Caddyfile,staging.env.example}` | Create | Staging services, proxy policy and non-secret input inventory |
| `infra/staging/deploy.py`, `scripts/test-staging-deploy.py` | Create | Restricted SSH controller, journal, recovery and subprocess tests |
| `scripts/{staging-smoke.mjs,staging-release.mjs,test-staging-release.mjs}` | Create | External mTLS acceptance and CI orchestration |
| `.github/workflows/ci.yml`, `scripts/test-ci.mjs` | Modify | Release outputs, protected deploy job, verification and policy tests |
| `infra/staging/{backup.sh,restore.sh,mega-backup.service,mega-backup.timer}` | Create | Scheduled encrypted backup and isolated restore |
| `scripts/{test-staging-compose.mjs,test-staging-backup.mjs}` | Create | Disposable configuration, runtime and backup checks |
| `docs/operations/auth-staging.md` | Create | Host bootstrap, access, recovery, acceptance commands and cost prerequisites |
| `docs/specs/005-vps-compose-staging/{tasks,spec}.md`, `docs/ROADMAP.md` | Update per workflow | Verified progress, delivery evidence and lifecycle status |

Use existing `apps/auth-service/Dockerfile`, `apps/auth-service/src/config.ts`, `apps/auth-service/prisma/`, package contracts and feature 004 verification as inputs. No Gateway, web, RabbitMQ, OpenAPI or Kubernetes changes.

## 4. Contracts and identities

- Route allowlist at Caddy includes existing GET `/health`, `/health/live`, `/health/ready`, `/auth/me` and POST `/auth/register`, `/auth/login`, `/auth/refresh`, `/auth/logout`. Reject other paths/methods. Require mTLS for every application request. Use a staging-only client CA with separate owner and CI leaf certificates; keep issuer key offline. Validate server hostname and public chain. Pass Auth's bearer header through. Caddy supports `client_auth`, `require_and_verify` and a file trust pool. [Caddy TLS](https://caddyserver.com/docs/caddyfile/directives/tls)
- Use a GitHub environment named `staging` restricted to branch `main` only (no tags), with the SSH private key, smoke client certificate/key and synthetic Auth login inside it. Store hostname and independently verified SSH host-key line as environment configuration. No deploy secret in repository-wide secrets, PR test fixtures, checkout or build. GitHub Free supports environment secrets and deployment branch rules for the public `Desoul2411/mega-tickets` repository. Configure and verify the `main` branch rule in `staging` before adding live secrets. [GitHub environments](https://docs.github.com/en/actions/how-tos/deploy/configure-and-manage-deployments/manage-environments)
- Operator uses a separate SSH key with administration and tunnel rights. CI key uses OpenSSH `restrict,command="..."` with a fixed root-owned entry point and a narrowly scoped privileged invocation if required. It has no shell, forwarding, Docker group membership, arbitrary arguments, SCP or configuration upload. Strictly parse bounded release data on stdin, use absolute trusted paths, a fixed subprocess argument vector, child stdin disconnected from the SSH protocol (DEVNULL except for explicit bounded input), clean environment and a root-only configuration directory. Pin the host key from the provider console. No trust on first use.
- Operator installs reviewed controller, Compose and proxy files from the approved release checkout under `/opt/mega-staging/`, records hashes and installs runtime configuration under `/etc/mega-staging/` (restricted ownership/mode). Host preflight checks installed configuration revision or content hash against the runner's expected configuration hash; future configuration changes require operator installation before delivery. Hash a fixed ordered list of nonsecret controller/Compose/Caddy inputs on both ends. Never execute CI-supplied host scripts.
- For staging, the owner provisions a separate classic PAT under their GitHub account with only the `read:packages` scope. The token can read private packages available to that account, including future grants. Store it in root-owned `/root/.docker/config.json` with mode 0600. S3 uploader credential grants `PutObject` on the dedicated backup prefix only. The off-host restore principal has prefix-scoped list/get rights and the operator holds the age identity offline. Verify effective IAM plus bucket policy (including negative tests); project-wide privileges can override assumptions. The VPS receives the public encryption recipient only.
- SSH protocol is one transaction. Runner writes a size-limited JSON line with `version: 1`, positive `run` and `attempt`, a 40-character lowercase hex `revision`, and `digest` and `config_hash` in `sha256:<hex>` format. Controller sends `phase: ready_for_smoke` with a boolean `bootstrap` and a `migration` outcome of `applied` or `skipped`. Runner replies once with `result: pass, phase: complete` or `result: fail` and a phase of `liveness`, `readiness`, `bootstrap`, `login`, `me`, or `logout`. Controller confirms success with `phase: verified` and a zero exit status. Invalid payloads, timeout, EOF and nonzero host exit status fail the job. The operator's `recover <digest>` command uses the same handshake after selecting a verified image.

## 5. Persistence and migrations

PostgreSQL 16 uses a named volume under its normal data directory. Redis 7 uses a separate named volume at `/data`, AOF and `noeviction`. Caddy persists certificate data/config. Keep Mailpit synthetic and private. Pin infrastructure image versions and their verified amd64-compatible digests during implementation. Run only Auth/migrate at the release digest. Set `AUTH_JOBS_ENABLED=true`, `REDIS_HOST=redis`, `SMTP_HOST=mailpit`, ports 6379/1025, `PORT=3001`; keep signing key stable and runtime DSN outside the checkout. Use a dedicated Auth database/owner, a separate admin bootstrap credential, and the existing canonical base64 JWT secret contract. Apply required per-service variables only. Bound Docker log size and backup spool space.

No Prisma/schema changes. The migration service executes `node node_modules/prisma/build/index.js migrate deploy` with the candidate's existing working directory and DSN. Keep previous Auth running through this one-shot operation. Review future schema and data-format changes for compatibility with the current verified application; a failed migration can leave partial DDL or a failed Prisma history entry. Inspect and repair forward before retry. Never automate migration reversal, database reset, deletion of named volumes or clearing Prisma history.

## 6. Release, backup and recovery algorithms

1. Existing trusted publication exports `steps.release.outputs.digest` at job scope. A read-only validation job requires success, canonical repository, push to `refs/heads/main`, full SHA and exact `^sha256:[0-9a-f]{64}$` digest. Export validated data only; secrets are first available in a separate environment-bound deploy job after successful validation. Deploy independently repeats the trusted event guard. Use the existing workflow's run numbering. Use a single staging concurrency group with cancellation of an active deployment disabled. Superseded pending jobs may be skipped; GitHub queue order is not the ordering authority.
2. Host controller uses one exclusive file lock (also acquired by operator recovery). Keep atomic, fsynced, root-owned journal under `/var/lib/mega-staging/` with highest admitted run/attempt, that run's revision, candidate digest, phase, active/recovery status and two verified release tuples. Validate inputs and host configuration before updating the high-water mark, then persist admission before changing the runtime. Reject lower run numbers; for the same run require the same revision, reject lower attempts and conflicting digest at the same attempt. An identical verified tuple may recheck smoke without a switch. A later attempt of the same run can use a newly published digest only via the full pipeline. Never reduce the high-water mark on recovery. Preserve workflow identity when renaming/replacing workflows or migrate the journal under operator control.
3. Within the lock, reconcile interrupted pending work against the actual container/revision and journal. Never infer verified status from a running container. Pin repository to `ghcr.io/desoul2411/mega-tickets/auth-service` in host code. Pull `repository@digest`, verify amd64, OCI source/revision and active image ID. Bring up stable prerequisites, wait for PostgreSQL to accept TCP connections within a bounded deadline, run migration, then replace only Auth with `compose up -d --no-deps auth`. Check actual container image ID against the pulled digest's ID. No live builds or pull-by-tag. Bound lock wait (5 min), pull (5 min), migrations (5 min), startup/checks (2 min) and CI job (25 min); timeout of migration must terminate or reconcile the named one-shot container before any subsequent migration starts.
4. The public runner retries health checks with per-request deadlines, validates HTTP 200 with `status=ok`, logs in via JSON, verifies `/auth/me` returns expected email, USER role and a valid id, then logs out the refresh token (204). Never output bodies, headers, secrets, tokens or full exceptions. Use Node built-ins with normal TLS verification, client cert and no redirects. Scope requests to one configured HTTPS hostname. Pre-provision a synthetic account at first release: host emits a one-time bootstrap flag only until first verified release; runner may register the preselected CI account, accept 201 or an existing-account 409, then require correct login and revoke any registration session. All later releases require login to the same existing account. Initial welcome verification uses a separate fresh synthetic registration via the private inbox.
5. Only an authenticated runner's passing acknowledgement while the host lock is held promotes the candidate to verified. On failed migration keep old Auth. After a failed switch, failed smoke or lost SSH connection, mark failure durably, retain both historical verified tuples, record whether candidate is still running, and allow operator image recovery. For initial failure there is no previous verified digest. Upon next operation diagnose and reconcile the journal under lock; allow a forward release to re-run migration or an operator to explicitly select a known compatible verified tuple. Operator uses the same transaction/smoke protocol under operator credentials, verifies restored active digest and keeps failed release evidence and monotonic admission fence. Never automatically restore a database during image recovery.
6. Run a systemd timer daily at 02:00 UTC with catch-up after reboot and one lock per backup. The service allows four starts within 20 hours, with a one-hour timeout per attempt and a five-minute retry delay. A consistent PostgreSQL 16 custom-format dump streams through age with checked pipeline exit codes to a mode-0600 temporary ciphertext. Check free space, cap at a documented single-PUT size below 5 GiB, calculate ciphertext checksum, attach checksum and snapshot start time as metadata and upload via AWS CLI `s3api put-object` using a random key under `postgres/YYYY-MM-DD/`. Store a daily receipt only after acknowledged upload; if the result is ambiguous, retry the same persisted object key and ciphertext. Keep enough local state for safe retry and remove expired spools. Never upload an incomplete dump. Alert via failed unit/status reported in operator daily checks; reconcile if snapshot age exceeds 24 hours. RPO is measured from snapshot start, not upload finish.
7. Configure private bucket `mega-tickets-staging-backups` in `kz-1`, vHosted, using `https://s3.kz-1.srvstorage.kz`; confirm actual bucket addressing and visibility before transfer. Configure the dedicated unversioned bucket's auto-delete limit to **168 hours before the first upload**. Normal daily success yields seven daily restore points. A missed day is a retention/RPO incident; time-based expiry does not wait for replacement. Selectel can list and bill expired unreadable objects until deletion finishes. This design is not immutable storage: a principal with PUT can overwrite a known key, so fresh random names, narrow access and secret rotation matter. [Selectel bucket limits](https://docs.selectel.ru/en/s3/buckets/limits/) · [Addressing types](https://docs.selectel.ru/en/s3/buckets/addressing-types/)
8. Restore from the operator machine against a pinned local Docker Unix socket. Select a readable object, download with separate credentials, verify ciphertext checksum, decrypt with age and check authenticated decryption success before importing. Create a fresh disposable PostgreSQL 16 container, unique name/network/volume, no published ports, generated local credentials; restore using `pg_restore --exit-on-error --no-owner --no-acl`. The restore utility creates its own destination and accepts no external database URL; reject collisions and any staging project target. Verify `_prisma_migrations` and the preexisting synthetic user by identifier; print only pass/fail and elapsed time including download, decryption, startup and validation. Destroy only resources bearing the separate per-invocation ownership token.

## 7. Failure modes and controls

| Failure or threat | Outcome and verification |
|---|---|
| PR changes workflow or requests staging secrets | Branch restrictions enforced by GitHub; verify environment settings plus negative workflow tests. Never run deploy via pull_request_target. |
| Competing releases or a retry after rollback | Host lock, persistent high-water mark, post-switch image verification; tests cover competing controller processes, stale admission and retry after an interrupted switch. |
| Abrupt process death, power loss, Docker timeout | Atomic pending journal survives; next invocation detects unresolved operation, inspects named migration container and reconciles before modifying state. Exercise interruption after the candidate switch and loss of the SSH acknowledgement before final promotion. |
| Pull/migration failure, failed readiness, login mismatch | Nonzero result, named phase, unchanged verified pointer. Failed smoke never becomes success after a compatible recovery. |
| Bad TLS, copied client key, unavailable staging | Fail closed; replace the compromised client identity, revoke trust (rotate private CA and reissue unaffected cert when needed); TLS renewal and key rotation are operator runbook steps. |
| Disk fills, S3 outage, invalid ciphertext, wrong restore target | Reject or retry without uploading partial data; no success receipt; restore fails closed; monitor snapshot freshness and drill times. |

## 8. Observability

Emit allowlisted structured fields only: staging environment, run URL, workflow run/attempt, SHA, digest, migration, liveness, readiness, login/me/logout, failed phase, active and verified digest, final outcome and time. CI writes a sanitized job summary even on failure. Strictly map subprocess errors to phase and exit status instead of echoing child stderr, Docker inspect output, Prisma DSNs, request bodies, SSH transcripts or secret-bearing environment files. The runbook uses sanitized host status plus systemd timer/receipt age, disk usage and key/certificate expiry for operations. Formal service metrics remain a later milestone.

## 9. Acceptance coverage

| AC | Evidence |
|---|---|
| AC-1 | Disposable Compose verifies the mTLS boundary and readiness on the existing CI release image. D001 verifies live HTTPS, public port exposure, SSH Mailpit access and credential scope. |
| AC-2 | Workflow policy checks cover trusted main, rejected PRs and failed jobs, and missing or invalid digest. A runner test verifies the exact published digest sent to SSH. |
| AC-3 | Controller tests cover overlapping and stale releases, migration order and failure, and retry after interruption. |
| AC-4 | Two real authorized main deliveries, summaries and container digest verification; existing record, jobs and private welcome delivery observed. |
| AC-5 | The Compose smoke test verifies a failed Auth login and redacted output. Runner and controller tests verify failure after lost SSH acknowledgement or failed smoke, including retention of the verified digest. |
| AC-6 | Controlled operator recovery to known compatible digest or documented forward fix. Verify real smoke, retained marker and migration history. |
| AC-7 | One PostgreSQL backup/restore round trip and corrupt archive rejection, followed by live Redis recreation, scheduled Selectel backups and timed isolated restore. |

## 10. Verification and rollout

Follow the ordered commands in [tasks.md](./tasks.md). Deploy prerequisites are a confirmed host, DNS, a configured `staging` environment with a verified `main` branch rule, separate credentials, pinned host fingerprint, off-host recovery key, reviewed and installed host files and adequate disk. Confirm final region, price, IPv4 and hostname with the owner before any purchase/DNS action. First provision the selected VPS, Docker/Compose v2, Python 3, systemd, OpenSSH, age and AWS CLI; bootstrap config, images and identities through operator access; validate Caddy and S3 with synthetic inputs. Check live ACME TLS-ALPN issuance behind the mTLS policy at provisioning and confirm the resulting public chain; a local TLS fixture establishes no issuance evidence. Record the initial acceptance evidence and accepted gaps in the checklist. Per the owner decision of 2026-12-24, routine acceptance uses CI and the automated main deployment smoke results. Additional manual drills and multi-day observation gates require an explicit owner request.

## 11. Trade-offs

A single host and a Compose replacement allow brief downtime and retain a single point of failure. Application readiness checks PostgreSQL only; private mail acceptance exercises the separate Redis/worker/SMTP path. mTLS preserves Auth bearer semantics and avoids dependence on hosted-runner IP ranges, at the cost of client certificate management. The operator owns host configuration changes so a deployment key cannot upload root-executed scripts. Daily logical backups suit staging size; measure the actual drill before claiming a one-hour restore. There is no continuous WAL archive or automatic failover.

## 12. Approval

The owner approved this design and its implementation checklist, including the 2026-12-24 update to pipeline-based routine acceptance and the recorded one-time verification waivers. Final host allocation, DNS, configuration of the `staging` environment and credentials are provisioning prerequisites.
