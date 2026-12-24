# Auth staging operations

This runbook covers the authorized 005 staging environment. Commands marked **operator** run on the operator's computer from the repository root at the reviewed release revision. Commands marked **VPS** run as the administrative operator on the staging host. The owner executes server and deployment commands manually with step-by-step guidance. GitHub Actions runs the release script using the separate CI identity for the automatic delivery gate. Confirm each result before continuing and record redacted evidence in [the 005 checklist](../specs/005-vps-compose-staging/tasks.md).

## 1. Prerequisites and variable inventory

Before purchase, confirm the server4you region, one-month checkout price and availability with the owner. Provision the approved Linux/amd64 VPS with 4 GB RAM, SSD and a public IPv4. Before changing DNS, confirm the allocated IP and the reserved Duck DNS hostname with the owner. Point the approved A record to that IP and examine any AAAA record. Install Docker Engine and Compose v2, Python 3, systemd, OpenSSH, age, AWS CLI, OpenSSL, `sha256sum` and `curl` on the VPS. Operator recovery additionally needs Node 26, Docker, age, AWS CLI and OpenSSL on the operator computer. Use a host firewall that permits TCP 22 and 443 from any IPv4 or IPv6 address, as approved by the owner for changing VPN exit addresses. Require public-key-only SSH authentication using the configuration in section 2. Verify effective IPv4, IPv6 and Docker port exposure from another machine.

Selectel bucket `mega-tickets-staging-backups` uses pool `kz-1` and endpoint `https://s3.kz-1.srvstorage.kz`. Configure the private unversioned bucket's automatic deletion at **168 hours before the first upload**. Verify its effective policy and addressing. Create an uploader with only `PutObject` on `postgres/*`, and an off-host restore identity with prefix-scoped list and get. Test effective permissions, including denied unrelated operations. Selectel documents a GlobalSign Root R6 CA bundle for AWS CLI connections. Install and verify the provider-specified bundle on each machine that accesses S3, then set `AWS_CA_BUNDLE` to its local path. Investigate TLS errors and permissions before retrying an upload or restore. [Selectel AWS CLI guide](https://docs.selectel.ru/en/s3/tools/aws-cli/)

Keep these values in a protected operator password manager or shell session. The examples do not use real credentials.

| Variable | Meaning |
|---|---|
| `STAGING_HOST` | Confirmed Duck DNS hostname used for HTTPS and SSH |
| `STAGING_URL` | `https://<STAGING_HOST>` |
| `STAGING_SSH_HOST`, `STAGING_SSH_USER` | SSH hostname and account used by the release client |
| `STAGING_SSH_HOST_KEY` | One verified known-hosts line for `STAGING_SSH_HOST` |
| `STAGING_SSH_KEY_FILE` | Path to the appropriate private SSH key on the machine running the release client |
| `STAGING_CLIENT_CERT_FILE`, `STAGING_CLIENT_KEY_FILE` | Operator or CI mTLS certificate and private key paths |
| `STAGING_EMAIL`, `STAGING_PASSWORD` | Dedicated synthetic USER login; use no real customer data |
| `STAGING_MARKER_ID` | UUID of a separate persistent synthetic staging user, held privately |
| `PREVIOUS_VERIFIED_DIGEST` | A compatible previously verified `sha256:<64 lowercase hex>` |
| `RESTORE_OBJECT` | One object key under `postgres/YYYY-MM-DD/`, not a URL |
| `RESTORE_IDENTITY_FILE` | Off-host age private identity file |
| `RESTORE_BUCKET`, `RESTORE_ENDPOINT` | Selectel bucket and HTTPS endpoint for an isolated restore |
| `AWS_SHARED_CREDENTIALS_FILE`, `AWS_CA_BUNDLE` | Local paths to scoped S3 credentials and the verified provider CA bundle |
| `AUTH_IMAGE` | Auth image `ghcr.io/desoul2411/mega-tickets/auth-service@sha256:<digest>` used for initial Compose administration |

The VPS file `/etc/mega-staging/staging.env` supplies `AUTH_IMAGE`, `DATABASE_URL`, `JWT_ACCESS_SECRET`, `POSTGRES_PASSWORD`, `SMTP_FROM`, `STAGING_HOST` and `CADDY_CLIENT_CA_FILE`. Use a stable canonical base64 JWT key decoding to at least 32 random bytes. The PostgreSQL URL uses the separate Auth database owner and `auth_db`. Keep both credentials stable across ordinary redeploys. The CI runner passes the immutable image reference explicitly during deployment.

## 2. Operator SSH and host files

Obtain the SSH host-key fingerprint through the provider console or another authenticated channel. On the operator machine, compare it against a separately obtained known-hosts line before using that line. Configure an operator alias with that verified line and the operator private key.

```sh
# Operator. Set paths and the confirmed hostname before running.
ssh-keygen -lf "$VERIFIED_HOST_KEY_FILE"
ssh-keygen -lf "$RECEIVED_HOST_KEY_FILE"
```

The fingerprints must match. Add the verified line to a dedicated known-hosts file and configure `mega-staging-operator` in the operator SSH configuration with `HostName`, `User`, `IdentityFile`, `IdentitiesOnly yes`, `StrictHostKeyChecking yes` and `UserKnownHostsFile` pointing to that file. Verify `ssh mega-staging-operator true` succeeds before installing files. Investigate a changed fingerprint through the provider console.

The owner approved SSH access from any IP on 2026-12-17. The operator currently connects as `root`. On the VPS, place the following settings in `/etc/ssh/sshd_config.d/00-mega-key-only.conf`, ensuring the main configuration includes this directory before conflicting settings.

```text
PubkeyAuthentication yes
PasswordAuthentication no
KbdInteractiveAuthentication no
AuthenticationMethods publickey
PermitRootLogin prohibit-password
```

Run `sshd -t` on the VPS and resolve any error before applying the configuration. Keep the administrative session open, run `systemctl reload ssh`, then verify a fresh connection from the operator computer.

```sh
# Operator, in a new local terminal tab.
ssh -o PreferredAuthentications=publickey -o PasswordAuthentication=no mega-staging-operator 'whoami && hostname'
```

On the VPS, inspect effective settings for that connection.

```sh
sshd -T -C "user=root,addr=${SSH_CONNECTION%% *},host=${SSH_CONNECTION%% *}" | grep -E '^(pubkeyauthentication|passwordauthentication|kbdinteractiveauthentication|authenticationmethods|permitrootlogin) '
ufw status verbose
```

Expect public-key authentication enabled, password and keyboard-interactive authentication disabled, `authenticationmethods publickey`, and root login `prohibit-password` (also displayed as `without-password`). UFW must be active with default-deny incoming, default-allow outgoing, and allow rules for TCP 22 and 443 on IPv4 and IPv6. Retain provider-console access for recovery if configuration validation or a fresh SSH connection fails.

Create a separate unprivileged CI account with no Docker group membership. Its authorized key must have the fixed forced command and OpenSSH restrictions. Replace the key placeholder with the CI public key on a **single line** in that account's protected `authorized_keys`.

```text
restrict,command="/usr/bin/sudo -n /opt/mega-staging/deploy.py" ssh-ed25519 <CI_PUBLIC_KEY>
```

Use `visudo` on the VPS to install and validate a narrowly scoped rule. The empty argument string is significant and restricts this CI sudo rule to zero arguments.

```text
mega-ci ALL=(root) NOPASSWD: /opt/mega-staging/deploy.py ""
```

Run `sudo visudo -c`. Confirm the CI identity cannot open a shell, forward ports, invoke other sudo commands, or pass controller arguments. The operator identity has separate administrative rights and is used for `status`, `recover` and the Mailpit tunnel. The operator must already have authorized noninteractive sudo rights to run `sudo -n /opt/mega-staging/deploy.py status` and `sudo -n /opt/mega-staging/deploy.py recover <digest>` because the release client has no TTY. After installing the controller and starting services, verify `ssh mega-staging-operator sudo -n /opt/mega-staging/deploy.py status` returns a status JSON. Investigate a sudo denial before attempting recovery.

Install the exact reviewed checkout on the VPS using the operator channel. For example, transfer the listed files to an operator-owned staging directory, then run the following **on the VPS** from that checkout.

```sh
sudo install -d -o root -g root -m 0755 /opt/mega-staging
sudo install -d -o root -g root -m 0700 /etc/mega-staging /var/lib/mega-staging
sudo install -o root -g root -m 0755 infra/staging/deploy.py infra/staging/backup.sh infra/staging/restore.sh /opt/mega-staging/
sudo install -o root -g root -m 0644 infra/staging/compose.yaml infra/staging/Caddyfile /opt/mega-staging/
sudo install -o root -g root -m 0644 infra/staging/mega-backup.service infra/staging/mega-backup.timer /etc/systemd/system/
sudo test -e /etc/mega-staging/staging.env || sudo install -o root -g root -m 0600 infra/staging/staging.env.example /etc/mega-staging/staging.env
```

Edit `/etc/mega-staging/staging.env` as root with the real values from the inventory. Set `CADDY_CLIENT_CA_FILE=/etc/mega-staging/client-ca.pem`. Verify file ownership and mode with `sudo stat /opt/mega-staging/* /etc/mega-staging/staging.env`. Compare the SHA-256 of `deploy.py`, `compose.yaml` and `Caddyfile` with the reviewed checkout on the operator machine before each configuration change. The controller hashes these files with their names and lengths, so a mismatch rejects a release. Install a reviewed replacement before retrying a `config_mismatch`.

## 3. Certificates, registry and database bootstrap

On the operator machine, create a private CA and issue separate CI and operator client certificates. Store the CA key offline. The following uses a protected operator-only directory and certificates valid for 90 days.

```sh
umask 077
mkdir -p "$STAGING_PKI_DIR"
openssl req -x509 -newkey rsa:3072 -nodes -days 365 -subj '/CN=MegaTickets staging client CA' -keyout "$STAGING_PKI_DIR/ca.key" -out "$STAGING_PKI_DIR/ca.pem"
for role in ci operator; do
  openssl req -newkey rsa:2048 -nodes -subj "/CN=$role" -keyout "$STAGING_PKI_DIR/$role.key" -out "$STAGING_PKI_DIR/$role.csr"
  printf 'extendedKeyUsage=clientAuth\n' > "$STAGING_PKI_DIR/client.ext"
  openssl x509 -req -in "$STAGING_PKI_DIR/$role.csr" -CA "$STAGING_PKI_DIR/ca.pem" -CAkey "$STAGING_PKI_DIR/ca.key" -set_serial "0x$(openssl rand -hex 16)" -days 90 -extfile "$STAGING_PKI_DIR/client.ext" -out "$STAGING_PKI_DIR/$role.pem"
done
openssl verify -CAfile "$STAGING_PKI_DIR/ca.pem" "$STAGING_PKI_DIR/ci.pem" "$STAGING_PKI_DIR/operator.pem"
```

Each client certificate uses an explicit random serial number, so issuance works without a local CA serial-number file.

Transfer only `ca.pem` to `/etc/mega-staging/client-ca.pem` on the VPS as root-owned mode 0644. Store the CI client certificate/key in the protected GitHub environment and the operator pair on the operator machine. Caddy uses the staging CA to authenticate clients and obtains its own public server certificate from Let's Encrypt through TLS-ALPN on TCP 443. Before enabling CI, validate the installed configuration with the pinned Caddy image.

```sh
# VPS. Use AUTH_IMAGE from the protected staging env file.
sudo docker compose -p mega-staging --env-file /etc/mega-staging/staging.env -f /opt/mega-staging/compose.yaml run --rm --no-deps caddy caddy validate --config /etc/caddy/Caddyfile
```

A successful validation prints a valid configuration result. If it fails, correct the reviewed file or CA mount before starting Caddy. ACME issuance is checked against the real hostname in section 6.

Use a separate classic PAT issued by the owner's GitHub account with only `read:packages`. Its private package access follows the owner's grants. Set `GHCR_USER` to the issuing account and authenticate Docker on the VPS via standard input. Verify that `stat -c '%U:%G %a' /root/.docker/config.json` returns `root:root 600`.

```sh
# VPS. Enter the credential interactively.
read -rs GHCR_TOKEN; echo
printf '%s' "$GHCR_TOKEN" | sudo docker login ghcr.io --username "$GHCR_USER" --password-stdin
unset GHCR_TOKEN
sudo stat -c '%U:%G %a' /root/.docker/config.json
```

Initialize the database once, using the Postgres bootstrap password from `staging.env` and a separate random Auth-owner password. Set `AUTH_IMAGE` to an existing published digest in that protected env file so Compose can render. Start only PostgreSQL, then create `auth` and `auth_db` interactively. The `\password` command avoids putting the owner password in shell history.

```sh
# VPS.
sudo docker compose -p mega-staging --env-file /etc/mega-staging/staging.env -f /opt/mega-staging/compose.yaml up -d postgres
sudo docker compose -p mega-staging --env-file /etc/mega-staging/staging.env -f /opt/mega-staging/compose.yaml exec postgres psql -U postgres -d postgres
```

In `psql`, run:

```sql
CREATE ROLE auth LOGIN;
\password auth
CREATE DATABASE auth_db OWNER auth;
\q
```

Put the URL-encoded owner password in `DATABASE_URL` in the protected env file. Verify PostgreSQL is ready with `sudo docker compose -p mega-staging --env-file /etc/mega-staging/staging.env -f /opt/mega-staging/compose.yaml exec -T postgres pg_isready -h 127.0.0.1 -U postgres`. A failed bootstrap requires inspection of existing roles and database before retrying.

## 4. GitHub environment and release identities

On GitHub, create environment `staging`, select deployment branches and add the single branch rule `main`. Verify the policy before adding secrets. Set environment variables `STAGING_SSH_HOST`, `STAGING_SSH_USER`, `STAGING_SSH_HOST_KEY` and `STAGING_URL` from the confirmed host and independently verified host key. Set environment secrets `STAGING_SSH_PRIVATE_KEY`, `STAGING_CLIENT_CERT`, `STAGING_CLIENT_KEY`, `STAGING_EMAIL` and `STAGING_PASSWORD`. Use the CI-specific SSH key and client certificate. [GitHub environment setup](https://docs.github.com/en/actions/how-tos/deploy/configure-and-manage-deployments/manage-environments)

After the owner merges the reviewed feature, a successful trusted `main` run publishes its verified image, validates the digest without staging secrets, then invokes the restricted controller over SSH. The controller locks deployments, runs the candidate migration and switches Auth. The runner checks HTTPS, login, `/auth/me` and logout before the controller records the digest as verified. The first verified release may bootstrap the synthetic CI user. The workflow summary records the revision, digest, migration and smoke outcome. A failed migration stops the switch. A failed smoke or interrupted SSH leaves the release failed and retains the previous verified digest.

## 5. Daily backup and off-host restore

Create the age identity on the **operator machine** and keep its private file off the VPS. The default X25519 identity below is compatible with Ubuntu's age 1.1 package. If choosing a post-quantum recipient, verify that the installed encryptor and decryptor both support it.

```sh
# Operator.
umask 077
age-keygen -o "$RESTORE_IDENTITY_FILE"
age-keygen -y "$RESTORE_IDENTITY_FILE"
```

Verify the recipient starts with `age1` and is not an `age1pq1` post-quantum recipient when the VPS uses age 1.1. Transfer only the recipient to the VPS. Install an uploader-specific AWS credentials file at `/etc/mega-staging/aws-credentials` and the verified CA bundle at `/etc/mega-staging/selectel-ca.pem`, owned by root with restrictive permissions. Create root-owned mode-0600 `/etc/mega-staging/backup.env` with these values, replacing placeholders without printing credentials:

```text
BACKUP_RECIPIENT=<age1 recipient>
BACKUP_STATE_DIR=/var/lib/mega-staging/backup
BACKUP_COMPOSE_FILE=/opt/mega-staging/compose.yaml
BACKUP_ENV_FILE=/etc/mega-staging/staging.env
BACKUP_PROJECT=mega-staging
BACKUP_BUCKET=mega-tickets-staging-backups
BACKUP_ENDPOINT=https://s3.kz-1.srvstorage.kz
AWS_SHARED_CREDENTIALS_FILE=/etc/mega-staging/aws-credentials
AWS_CA_BUNDLE=/etc/mega-staging/selectel-ca.pem
```

The uploader credentials file uses AWS CLI's standard `[default]` profile. The upload script generates its own AWS config for virtual-hosted addressing. After the first verified deployment and database initialization, enable the timer and perform one authorized manual backup.

```sh
# VPS.
sudo systemctl daemon-reload
sudo systemd-analyze verify /etc/systemd/system/mega-backup.service /etc/systemd/system/mega-backup.timer
sudo systemctl enable --now mega-backup.timer
sudo systemctl start mega-backup.service
sudo systemctl status --no-pager mega-backup.service
sudo systemctl list-timers mega-backup.timer
```

The service reports `backup: upload succeeded` and records the snapshot start, object key and ciphertext checksum in `/var/lib/mega-staging/backup/last-success`. A second same-day invocation reports that today's upload exists. Confirm that the timer next runs at 02:00 UTC. Systemd limits the service to four starts in a 20-hour window, including retries five minutes apart after a failure. Inspect `sudo journalctl -u mega-backup.service --since '24 hours ago' --no-pager`, free disk space and scoped S3 permissions when a backup fails. Retain the pending encrypted upload and its object key while diagnosing an interrupted transfer.

On the **operator machine**, use a local Docker Unix socket, the distinct restore credentials and the verified CA bundle. If Docker points to a remote host, select the local context before running the drill. The restore script pins the selected local endpoint for the lifetime of the drill. Configure the AWS CLI credential file and the following environment variables. Select a readable object created after the synthetic marker described in section 6. List and head objects with the restore identity and vHosted addressing. The script independently sets vHosted addressing for the download.

```sh
export RESTORE_BUCKET=mega-tickets-staging-backups
export RESTORE_ENDPOINT=https://s3.kz-1.srvstorage.kz
export RESTORE_IDENTITY_FILE="/path/to/off-host-age-private-key"
export AWS_SHARED_CREDENTIALS_FILE="/path/to/restore-credentials"
export AWS_CA_BUNDLE="/path/to/verified-selectel-ca-bundle"
export AWS_DEFAULT_REGION=kz-1
export AWS_CONFIG_FILE="/path/to/operator-aws-config"
printf '[default]\ns3 =\n    addressing_style = virtual\n' > "$AWS_CONFIG_FILE"
aws --endpoint-url "$RESTORE_ENDPOINT" s3api list-objects-v2 --bucket "$RESTORE_BUCKET" --prefix postgres/
aws --endpoint-url "$RESTORE_ENDPOINT" s3api head-object --bucket "$RESTORE_BUCKET" --key "$RESTORE_OBJECT"
time bash infra/staging/restore.sh --object "$RESTORE_OBJECT" --marker-id "$STAGING_MARKER_ID"
```

The final line reports `restore: verified in ... seconds` after checking the ciphertext checksum, decrypting off-host and importing into a fresh temporary PostgreSQL container. It verifies a completed migration and the marker UUID. Record elapsed time against 60 minutes, without recording the key, credential or object contents. The script removes only resources with its unique restore label. A checksum, identity, import or marker failure is a failed drill. Keep the original backup and investigate the reported phase.

## 6. Deployment evidence and private mail

After the owner merges the reviewed feature, inspect the GitHub Actions summary and host state. Run the following on the **operator machine**.

```sh
ssh mega-staging-operator sudo -n /opt/mega-staging/deploy.py status
curl --fail --silent --show-error --max-time 10 --cert "$STAGING_CLIENT_CERT_FILE" --key "$STAGING_CLIENT_KEY_FILE" "$STAGING_URL/health/ready"
```

Match the status's verified revision/digest and active image ID with the same run's publication and staging summary. Readiness returns `{"status":"ok"}`. The same request without `--cert` and `--key` must fail at TLS. An approved client receives 404 for an unlisted path. Check port exposure from a separate external machine for each public IPv4 and IPv6 address. TCP 22 and 443 are the intended public ports. TCP 80, 3001, 5432, 6379, 1025, 8025 and 2019 must be unreachable. Record only the address family and pass/fail.

```sh
# Separate external machine. Set CHECK_ADDRESS to each public IP in turn.
for port in 22 443 80 3001 5432 6379 1025 8025 2019; do
  if nc -z -w 3 "$CHECK_ADDRESS" "$port"; then printf '%s open\n' "$port"; else printf '%s closed\n' "$port"; fi
done
```

The earlier curl command verifies the live server chain and hostname. To inspect the issuer and expiry, run on the operator machine:

```sh
openssl s_client -connect "$STAGING_HOST:443" -servername "$STAGING_HOST" -verify_return_error -cert "$STAGING_CLIENT_CERT_FILE" -key "$STAGING_CLIENT_KEY_FILE" </dev/null | openssl x509 -noout -issuer -dates
```

Confirm Caddy acquired the public certificate with TLS-ALPN while client authentication is enabled. If issuance or validation fails, inspect DNS, port 443, Caddy status and renewal logs before proceeding. Do not accept an untrusted server certificate.

The operator can inspect Mailpit through an SSH tunnel. Open the URL locally, then close the tunnel after checking the synthetic welcome message.

```sh
# Operator.
ssh -N -L 18025:127.0.0.1:8025 mega-staging-operator
# In a browser on the operator computer: http://127.0.0.1:18025
```

Create a separate marker account over mTLS. Set a fresh synthetic email and password in protected environment variables `MARKER_EMAIL` and `MARKER_PASSWORD` on the operator machine. The script registers, reads its UUID and logs out both sessions without printing tokens. Copy only the UUID to `STAGING_MARKER_ID` in the protected operator session.

```sh
# Operator.
export MARKER_CREATE="${MARKER_CREATE:-1}"
python3 - <<'PY'
import json, os, ssl, sys, urllib.request
class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, *args, **kwargs):
        raise RuntimeError("redirect refused")
def main():
    base = os.environ["STAGING_URL"]
    email = os.environ["MARKER_EMAIL"]
    password = os.environ["MARKER_PASSWORD"]
    context = ssl.create_default_context()
    context.load_cert_chain(os.environ["STAGING_CLIENT_CERT_FILE"], os.environ["STAGING_CLIENT_KEY_FILE"])
    opener = urllib.request.build_opener(NoRedirect(), urllib.request.HTTPSHandler(context=context))
    def call(path, data=None, token=None):
        headers = {"Content-Type": "application/json"}
        if token:
            headers["Authorization"] = "Bearer " + token
        payload = None if data is None else json.dumps(data).encode()
        request = urllib.request.Request(base + path, data=payload, headers=headers)
        with opener.open(request, timeout=10) as response:
            raw = response.read(65537)
            if len(raw) > 65536:
                raise RuntimeError("response too large")
            return json.loads(raw) if raw else None
    if os.environ.get("MARKER_CREATE") == "1":
        registered = call("/auth/register", {"email": email, "password": password})
        call("/auth/logout", {"refreshToken": registered["refreshToken"]})
    login = call("/auth/login", {"email": email, "password": password})
    account = call("/auth/me", token=login["accessToken"])
    call("/auth/logout", {"refreshToken": login["refreshToken"]})
    print(account["id"])
try:
    main()
except Exception:
    print("marker: request failed", file=sys.stderr)
    sys.exit(1)
PY
```

Open Mailpit through the tunnel and confirm a welcome email for this synthetic address. Trigger the second authorized `main` delivery through the usual reviewed merge. Set `MARKER_CREATE=0` and rerun the Python block using the same account. Compare its UUID with `STAGING_MARKER_ID`. Confirm no migrations are pending by running the Prisma status command below with `AUTH_IMAGE` set to the **currently verified** image reference. Record the migration names and completed times before and after recovery for comparison. Inspect retained named volumes with `sudo docker volume ls --filter label=com.docker.compose.project=mega-staging`.

```sh
# VPS. Set AUTH_IMAGE to the current verified image reference before this block.
sudo env AUTH_IMAGE="$AUTH_IMAGE" docker compose -p mega-staging --env-file /etc/mega-staging/staging.env -f /opt/mega-staging/compose.yaml --profile migration run --rm --no-deps migrate node node_modules/prisma/build/index.js migrate status
sudo docker compose -p mega-staging --env-file /etc/mega-staging/staging.env -f /opt/mega-staging/compose.yaml exec -T postgres psql -X -U postgres -d auth_db -c 'SELECT migration_name, finished_at FROM "_prisma_migrations" ORDER BY migration_name'
```

Prisma reports that the schema is up to date. A failed status or incomplete migration requires investigation before recovery.

To verify Redis persistence during an authorized drill, use the project's protected env file. Set a unique random marker with a short expiry, recreate only Redis, then compare the same value and confirm Auth jobs recover.

```sh
# VPS. The heredoc runs as root so the protected env file is readable.
sudo bash <<'VPS'
set -eu
cd /opt/mega-staging
export AUTH_IMAGE="ghcr.io/desoul2411/mega-tickets/auth-service@sha256:<verified-digest>"
marker="$(openssl rand -hex 16)"
marker_key="mega-staging-drill-$(openssl rand -hex 12)"
docker compose -p mega-staging --env-file /etc/mega-staging/staging.env -f compose.yaml exec -T redis redis-cli SET "$marker_key" "$marker" EX 300
docker compose -p mega-staging --env-file /etc/mega-staging/staging.env -f compose.yaml up -d --no-deps --force-recreate redis
test "$(docker compose -p mega-staging --env-file /etc/mega-staging/staging.env -f compose.yaml exec -T redis redis-cli GET "$marker_key")" = "$marker"
docker compose -p mega-staging --env-file /etc/mega-staging/staging.env -f compose.yaml exec -T redis redis-cli DEL "$marker_key"
unset marker marker_key AUTH_IMAGE
VPS
```

If the comparison or jobs fail, preserve evidence, inspect Redis and worker status, and leave AC-7 open.

## 7. Recovery, monitoring and rotation

For a controlled rollback, select a previously verified digest whose application code is compatible with the current migrations. Configure the operator release client's `STAGING_SSH_HOST`, `STAGING_SSH_USER`, `STAGING_SSH_KEY_FILE`, `STAGING_SSH_HOST_KEY`, `STAGING_URL`, `STAGING_CLIENT_CERT_FILE`, `STAGING_CLIENT_KEY_FILE`, `STAGING_EMAIL` and `STAGING_PASSWORD` from section 1. Use the operator SSH identity and mTLS pair.

```sh
# Operator.
node scripts/staging-release.mjs recover "$PREVIOUS_VERIFIED_DIGEST"
ssh mega-staging-operator sudo -n /opt/mega-staging/deploy.py status
node scripts/staging-smoke.mjs
```

The first command must return `{"result":"pass","phase":"complete",...}`. Compare the active image ID and verified digest with status, rerun marker login and compare its UUID and migration history. A failed recovery remains failed. If migrations make the old image incompatible, document and deploy a compatible forward fix. Image recovery does not roll back database changes.

Check timer status, the last-success snapshot age, available disk space, certificate expiry and GitHub summary regularly. Use the timer, upload journal and snapshot ages when investigating backup incidents. The owner removed the seven-day observation acceptance gate on 2026-12-24. Routine release acceptance uses CI and automated deployment smoke results. Extra manual drills require an explicit owner request. A single VPS still has downtime during replacement and no automatic failover.

Rotate each credential separately. Replace or revoke the CI SSH key in `authorized_keys`, replace the GHCR token in root Docker config, rotate the scoped Selectel S3 keys in the appropriate credentials files, and rotate the synthetic login in both Auth and GitHub environment secrets. Rotate the operator SSH key by adding and verifying its replacement from a second session before removing the old key. For a compromised client certificate, replace the CA and reissue every still-authorized CI/operator certificate before installing the new CA on the VPS. Update each consumer, verify access and deny the superseded credential. Preserve a separately protected recovery identity and rotate the age recipient with a planned transition that retains the old private identity for existing backups until those backups expire.

For a planned database-owner password rotation, enter `\password auth` in the same privileged `psql` session used during bootstrap, update the URL-encoded password in the root-only `DATABASE_URL`, restart Auth in a coordinated maintenance window and verify readiness and smoke. For JWT key rotation, generate a new canonical base64 key of at least 32 random bytes, update the protected `JWT_ACCESS_SECRET`, restart Auth and run smoke. Existing access tokens signed with the old key stop validating, so coordinate the interruption. If verification fails, inspect the configuration and service status before retrying.

```sh
# VPS. Set AUTH_IMAGE to the currently verified image reference.
sudo env AUTH_IMAGE="$AUTH_IMAGE" docker compose -p mega-staging --env-file /etc/mega-staging/staging.env -f /opt/mega-staging/compose.yaml up -d --no-deps --force-recreate auth
```

For incidents, use `ssh mega-staging-operator sudo -n /opt/mega-staging/deploy.py status` and the sanitized workflow summary first. If PostgreSQL readiness fails, check the database container and its TCP readiness before retrying. For a retained `mega-staging-migration` container or `migration_requires_inspection`, inspect the failed step and migration history privately on the VPS. Complete the schema-compatible forward repair before acknowledging the failed migration. The command below then acquires the same lock as the controller, verifies the stopped container belongs to the staging migration service and removes that exact container by ID.

```sh
# VPS. Run only after confirming the failed migration has been diagnosed and repaired.
sudo /usr/bin/flock -x -w 30 /var/lib/mega-staging/deploy.lock /bin/bash -se <<'SH'
container=$(/usr/bin/docker container inspect --format '{{.Id}}' mega-staging-migration)
[[ "$container" =~ ^[0-9a-f]{64}$ ]]
scope=$(/usr/bin/docker container inspect --format '{{index .Config.Labels "com.docker.compose.project"}}/{{index .Config.Labels "com.docker.compose.service"}}/{{.State.Status}}' "$container")
[[ "$scope" == 'mega-staging/migrate/exited' || "$scope" == 'mega-staging/migrate/dead' ]]
/usr/bin/docker container rm "$container" >/dev/null
SH
```

If the lock, scope or stopped-state check fails, keep the container and investigate. Retry the trusted `main` release after the removal succeeds. Preserve the database and its volumes throughout recovery. Record the safe phase and resolution without raw logs, secrets, tokens or account data.
