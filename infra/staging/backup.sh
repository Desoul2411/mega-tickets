#!/usr/bin/env bash
set -Eeuo pipefail
umask 077

if [[ ${1:-} == --help ]]; then
  printf '%s\n' 'Usage: bash backup.sh' 'Configure BACKUP_RECIPIENT, BACKUP_STATE_DIR, BACKUP_COMPOSE_FILE, BACKUP_ENV_FILE, BACKUP_PROJECT, BACKUP_BUCKET and BACKUP_ENDPOINT.'
  exit 0
fi
[[ $# -eq 0 ]] || exit 2
: "${BACKUP_RECIPIENT:?}" "${BACKUP_STATE_DIR:?}" "${BACKUP_COMPOSE_FILE:?}" "${BACKUP_ENV_FILE:?}" "${BACKUP_PROJECT:?}" "${BACKUP_BUCKET:?}" "${BACKUP_ENDPOINT:?}"
[[ $BACKUP_PROJECT =~ ^[a-z0-9][a-z0-9_-]*$ && $BACKUP_BUCKET =~ ^[a-z0-9][a-z0-9.-]*$ && $BACKUP_ENDPOINT =~ ^https://[a-zA-Z0-9.-]+$ ]] || exit 2
mkdir -p "$BACKUP_STATE_DIR"
chmod 700 "$BACKUP_STATE_DIR"
if [[ ${BACKUP_LOCK_HELD:-} != 1 ]]; then
  export BACKUP_LOCK_HELD=1
  exec python3 -c 'import fcntl,os,sys; fd=os.open(sys.argv[1],os.O_CREAT|os.O_RDWR,0o600); fcntl.flock(fd,fcntl.LOCK_EX); os.set_inheritable(fd,True); os.execv("/bin/bash",["bash",sys.argv[2]])' "$BACKUP_STATE_DIR/backup.lock" "$0"
fi
printf '[default]\ns3 =\n    addressing_style = virtual\n' > "$BACKUP_STATE_DIR/aws-config"
export AWS_CONFIG_FILE="$BACKUP_STATE_DIR/aws-config" AWS_PROFILE=default AWS_DEFAULT_REGION=kz-1
find "$BACKUP_STATE_DIR" -maxdepth 1 -type d -name ".backup.*" -mtime +7 -exec rm -rf -- {} +
today=$(date -u +%Y-%m-%d)
for pass in 1 2; do
  if [[ ! -d $BACKUP_STATE_DIR/pending && -f $BACKUP_STATE_DIR/last-success ]]; then
    read -r last_started _ < "$BACKUP_STATE_DIR/last-success"
    if [[ ${last_started:0:10} == "$today" ]]; then
      printf '%s\n' 'backup: today already uploaded'
      exit 0
    fi
  fi

  pending="$BACKUP_STATE_DIR/pending"
  if [[ ! -d $pending ]]; then
    free_kb=$(df -Pk "$BACKUP_STATE_DIR" | awk 'NR==2 {print $4}')
    [[ $free_kb =~ ^[0-9]+$ ]] && (( free_kb >= 1114112 )) || { printf '%s\n' 'backup: insufficient free space' >&2; exit 1; }
    work=$(mktemp -d "$BACKUP_STATE_DIR/.backup.XXXXXXXX")
    trap 'rm -rf -- "$work"' EXIT
    started=$(date -u +%Y-%m-%dT%H:%M:%SZ)
    day=$(date -u +%Y-%m-%d)
    random=$(openssl rand -hex 16)
    key="postgres/$day/$random.dump.age"
    max_bytes=$(( (free_kb - 1048576) * 1024 ))
    (( max_bytes < 4294967296 )) || max_bytes=4294967295
    if ! docker compose -p "$BACKUP_PROJECT" --env-file "$BACKUP_ENV_FILE" -f "$BACKUP_COMPOSE_FILE" exec -T postgres pg_dump -U postgres -d auth_db -Fc 2>/dev/null \
      | age -r "$BACKUP_RECIPIENT" 2>/dev/null \
      | python3 -c 'import sys
limit=int(sys.argv[2])
size=0
with open(sys.argv[1],"wb") as target:
    while True:
        chunk=sys.stdin.buffer.read(65536)
        if not chunk: break
        size+=len(chunk)
        if size>limit: sys.exit(1)
        target.write(chunk)
  ' "$work/archive.age" "$max_bytes"; then
      printf '%s\n' 'backup: dump or encryption failed' >&2
      exit 1
    fi
    size=$(wc -c < "$work/archive.age" | tr -d ' ')
    (( size > 0 && size < 4294967296 )) || { printf '%s\n' 'backup: invalid archive size' >&2; exit 1; }
    checksum=$(sha256sum "$work/archive.age" | awk '{print $1}')
    printf '%s\n' "$key" > "$work/key"
    printf '%s\n' "$started" > "$work/started"
    printf '%s\n' "$checksum" > "$work/checksum"
    mv "$work" "$pending"
    trap - EXIT
  fi
  key=$(cat "$pending/key")
  started=$(cat "$pending/started")
  checksum=$(cat "$pending/checksum")
  [[ $key =~ ^postgres/[0-9]{4}-[0-9]{2}-[0-9]{2}/[0-9a-f]{32}\.dump\.age$ && $started =~ ^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}Z$ && $checksum =~ ^[0-9a-f]{64}$ ]] || exit 1
  actual=$(sha256sum "$pending/archive.age" | awk '{print $1}')
  [[ $actual == "$checksum" ]] || { printf '%s\n' 'backup: spool checksum mismatch' >&2; exit 1; }
  aws --endpoint-url "$BACKUP_ENDPOINT" s3api put-object --bucket "$BACKUP_BUCKET" --key "$key" --body "$pending/archive.age" --metadata "sha256=$checksum,snapshot-start=$started" >/dev/null 2>&1 || { printf '%s\n' 'backup: upload failed' >&2; exit 1; }
  receipt=$(mktemp "$BACKUP_STATE_DIR/.receipt.XXXXXXXX")
  printf '%s %s %s\n' "$started" "$key" "$checksum" > "$receipt"
  mv "$receipt" "$BACKUP_STATE_DIR/last-success"
  rm -rf -- "$pending"
  printf '%s\n' 'backup: upload succeeded'
done
