#!/usr/bin/env bash
set -Eeuo pipefail
umask 077

if [[ ${1:-} == --help ]]; then
  printf '%s\n' 'Usage: bash restore.sh --object <object-key> --marker-id <uuid>' 'Configure RESTORE_BUCKET, RESTORE_ENDPOINT and RESTORE_IDENTITY_FILE.'
  exit 0
fi
[[ $# -eq 4 && $1 == --object && $3 == --marker-id ]] || exit 2
object=$2
marker=$4
: "${RESTORE_BUCKET:?}" "${RESTORE_ENDPOINT:?}" "${RESTORE_IDENTITY_FILE:?}"
[[ $object =~ ^postgres/[0-9]{4}-[0-9]{2}-[0-9]{2}/[0-9a-f]{32}\.dump\.age$ && $marker =~ ^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$ && $RESTORE_BUCKET =~ ^[a-z0-9][a-z0-9.-]*$ && $RESTORE_ENDPOINT =~ ^https://[a-zA-Z0-9.-]+$ ]] || exit 2
[[ -f $RESTORE_IDENTITY_FILE ]] || exit 2

# Resolve the effective Docker endpoint before downloading the backup.
if [[ -n ${DOCKER_CONTEXT:-} ]]; then
  context=$DOCKER_CONTEXT
  [[ $context =~ ^[a-zA-Z0-9_.-]+$ && $context != -* ]] || { printf '%s\n' 'restore: local Docker required' >&2; exit 1; }
  docker_host=$(docker context inspect --format '{{.Endpoints.docker.Host}}' "$context" 2>/dev/null) || { printf '%s\n' 'restore: local Docker required' >&2; exit 1; }
elif [[ -n ${DOCKER_HOST:-} ]]; then
  docker_host=$DOCKER_HOST
else
  context=$(docker context show 2>/dev/null) || { printf '%s\n' 'restore: local Docker required' >&2; exit 1; }
  [[ $context =~ ^[a-zA-Z0-9_.-]+$ && $context != -* ]] || { printf '%s\n' 'restore: local Docker required' >&2; exit 1; }
  docker_host=$(docker context inspect --format '{{.Endpoints.docker.Host}}' "$context" 2>/dev/null) || { printf '%s\n' 'restore: local Docker required' >&2; exit 1; }
fi
[[ $docker_host == unix:///* && $docker_host != *$'\n'* && $docker_host != *$'\r'* && $docker_host != *'?'* && $docker_host != *'#'* ]] || { printf '%s\n' 'restore: local Docker required' >&2; exit 1; }
docker_local() {
  env -u DOCKER_CONTEXT docker --host "$docker_host" "$@"
}

started=$SECONDS
work=$(mktemp -d "${TMPDIR:-/tmp}/mega-restore.XXXXXXXX")
name="mega-restore-$(openssl rand -hex 12)"
network="$name-net"
volume="$name-data"
owner=$(openssl rand -hex 16)
cleanup_enabled=0
cleanup() {
  if (( cleanup_enabled )); then
    if [[ $(docker_local inspect --format '{{index .Config.Labels "mega.restore"}}' "$name" 2>/dev/null || true) == "$owner" ]]; then docker_local rm -f "$name" >/dev/null 2>&1 || true; fi
    if [[ $(docker_local network inspect --format '{{index .Labels "mega.restore"}}' "$network" 2>/dev/null || true) == "$owner" ]]; then docker_local network rm "$network" >/dev/null 2>&1 || true; fi
    if [[ $(docker_local volume inspect --format '{{index .Labels "mega.restore"}}' "$volume" 2>/dev/null || true) == "$owner" ]]; then docker_local volume rm "$volume" >/dev/null 2>&1 || true; fi
  fi
  rm -rf -- "$work"
}
trap cleanup EXIT
printf '[default]\ns3 =\n    addressing_style = virtual\n' > "$work/aws-config"
export AWS_CONFIG_FILE="$work/aws-config" AWS_PROFILE=default AWS_DEFAULT_REGION=kz-1
checksum=$(aws --endpoint-url "$RESTORE_ENDPOINT" s3api head-object --bucket "$RESTORE_BUCKET" --key "$object" --query 'Metadata.sha256' --output text 2>/dev/null) || { printf '%s\n' 'restore: metadata download failed' >&2; exit 1; }
[[ $checksum =~ ^[0-9a-f]{64}$ ]] || { printf '%s\n' 'restore: invalid checksum metadata' >&2; exit 1; }
aws --endpoint-url "$RESTORE_ENDPOINT" s3api get-object --bucket "$RESTORE_BUCKET" --key "$object" "$work/archive.age" >/dev/null 2>&1 || { printf '%s\n' 'restore: download failed' >&2; exit 1; }
actual=$(sha256sum "$work/archive.age" | awk '{print $1}')
[[ $actual == "$checksum" ]] || { printf '%s\n' 'restore: checksum mismatch' >&2; exit 1; }
age --decrypt -i "$RESTORE_IDENTITY_FILE" -o "$work/archive.dump" "$work/archive.age" 2>/dev/null || { printf '%s\n' 'restore: decryption failed' >&2; exit 1; }

# A random name and explicit labels constrain all cleanup to this drill.
if docker_local container inspect "$name" >/dev/null 2>&1 || docker_local network inspect "$network" >/dev/null 2>&1 || docker_local volume inspect "$volume" >/dev/null 2>&1; then
  printf '%s\n' 'restore: resource name collision' >&2
  exit 1
fi
cleanup_enabled=1
docker_local network create --internal --label "mega.restore=$owner" "$network" >/dev/null
docker_local volume create --label "mega.restore=$owner" "$volume" >/dev/null
password=$(openssl rand -hex 24)
docker_local run -d --platform linux/amd64 --name "$name" --label "mega.restore=$owner" \
  --network "$network" -e "POSTGRES_PASSWORD=$password" -e POSTGRES_DB=restore_db \
  -v "$volume:/var/lib/postgresql/data" \
  postgres@sha256:e8a7960781a4aeb21928aa4565124f0e469bd27e0bcc4321d8b9102145312f84 >/dev/null
container_id=$(docker_local inspect --format '{{.Id}}' "$name")
[[ $container_id =~ ^[0-9a-f]{64}$ ]] || { printf '%s\n' 'restore: invalid container identity' >&2; exit 1; }
[[ $(docker_local inspect --format '{{index .Config.Labels "mega.restore"}}' "$container_id") == "$owner" ]] || { printf '%s\n' 'restore: invalid container ownership' >&2; exit 1; }
[[ $(docker_local network inspect --format '{{index .Labels "mega.restore"}}' "$network") == "$owner" ]] || { printf '%s\n' 'restore: invalid network ownership' >&2; exit 1; }
[[ $(docker_local volume inspect --format '{{index .Labels "mega.restore"}}' "$volume") == "$owner" ]] || { printf '%s\n' 'restore: invalid volume ownership' >&2; exit 1; }
ready=0
for ((attempt=0; attempt<60; attempt++)); do
  if docker_local exec "$container_id" pg_isready -h 127.0.0.1 -U postgres -d restore_db >/dev/null 2>&1; then ready=1; break; fi
  sleep 1
done
(( ready )) || { printf '%s\n' 'restore: database readiness timeout' >&2; exit 1; }
docker_local exec -i "$container_id" pg_restore --exit-on-error --no-owner --no-acl -U postgres -d restore_db < "$work/archive.dump" >/dev/null 2>&1 || { printf '%s\n' 'restore: database import failed' >&2; exit 1; }
result=$(docker_local exec -i "$container_id" psql -X -qAt -v ON_ERROR_STOP=1 -v "marker=$marker" -U postgres -d restore_db 2>/dev/null <<'SQL'
SELECT EXISTS (SELECT 1 FROM "_prisma_migrations" WHERE finished_at IS NOT NULL)
   AND EXISTS (SELECT 1 FROM "User" WHERE id = :'marker'::uuid);
SQL
) || { printf '%s\n' 'restore: verification query failed' >&2; exit 1; }
[[ $result == t ]] || { printf '%s\n' 'restore: verification failed' >&2; exit 1; }
printf 'restore: verified in %s seconds\n' "$((SECONDS - started))"
