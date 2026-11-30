#!/bin/bash
# Sets up the backup service and then runs cron.
#
# Rhythm: weekly full, daily differential, hourly incremental
# (pgBackRest); the bundle goes along with every run as a restic snapshot
# (restic deduplicates, every snapshot is logically complete). Both
# encrypted: pgBackRest with AES-256-CBC in the repo, restic always.
#
# Target: BACKUP_TARGET=posix puts everything under /backups (file system);
# BACKUP_TARGET=s3 also pushes the bundle AND the pgBackRest repo to S3 with
# restic — only this container is on the egress network.
set -euo pipefail

: "${RESTIC_PASSWORD:?RESTIC_PASSWORD fehlt (siehe .env)}"
BACKUP_TARGET="${BACKUP_TARGET:-posix}"

/usr/local/bin/write-pgbackrest-conf.sh

case "$BACKUP_TARGET" in
  posix)
    export RESTIC_REPOSITORY="${RESTIC_REPOSITORY:-/backups/restic}"
    ;;
  s3)
    : "${RESTIC_REPOSITORY:?BACKUP_TARGET=s3 braucht RESTIC_REPOSITORY (s3:https://endpunkt/bucket/pfad)}"
    : "${AWS_ACCESS_KEY_ID:?BACKUP_TARGET=s3 braucht AWS_ACCESS_KEY_ID}"
    : "${AWS_SECRET_ACCESS_KEY:?BACKUP_TARGET=s3 braucht AWS_SECRET_ACCESS_KEY}"
    ;;
  *)
    echo "Unbekanntes BACKUP_TARGET '$BACKUP_TARGET' (posix oder s3)" >&2
    exit 1
    ;;
esac

mkdir -p /backups/pgbackrest
chown -R postgres:postgres /backups

# One file carries the runs' environment: cron starts without it, and `su`
# does not pass it on reliably, so every postgres shell reads it itself
# (see run_pg in taflux-backup.sh).
ENVFILE=/etc/taflux-backup-env
# Every value shell-quoted (%q): the file is read with `source`, and a
# password with ; & | $ or spaces would otherwise be run as a command or
# cut off («N: command not found»).
put() { printf '%s=%q\n' "$1" "$2"; }
{
  put BACKUP_TARGET "$BACKUP_TARGET"
  put RESTIC_REPOSITORY "$RESTIC_REPOSITORY"
  put RESTIC_PASSWORD "$RESTIC_PASSWORD"
  [ "${AWS_ACCESS_KEY_ID:-}" ] && put AWS_ACCESS_KEY_ID "$AWS_ACCESS_KEY_ID"
  [ "${AWS_SECRET_ACCESS_KEY:-}" ] && put AWS_SECRET_ACCESS_KEY "$AWS_SECRET_ACCESS_KEY"
  # Only if the S3 provider requires a region (restic reads it from this
  # variable); without it restic asks the provider itself.
  [ "${AWS_DEFAULT_REGION:-}" ] && put AWS_DEFAULT_REGION "$AWS_DEFAULT_REGION"
  put RESTIC_KEEP_HOURLY "${RESTIC_KEEP_HOURLY:-48}"
  put RESTIC_KEEP_DAILY "${RESTIC_KEEP_DAILY:-14}"
  put RESTIC_KEEP_WEEKLY "${RESTIC_KEEP_WEEKLY:-8}"
  put RESTIC_CACHE_DIR /backups/.restic-cache
} > "$ENVFILE"
chown postgres:postgres "$ENVFILE"
chmod 600 "$ENVFILE"

run_pg() {
  su -s /bin/bash postgres -c "set -a; source $ENVFILE; set +a; $*"
}

# Wait for the database, then create the stanza (idempotent). Until the
# stanza exists, archive_command fails in the postgres container and WAL
# piles up there — the first successful run catches up.
for i in $(seq 1 60); do
  if run_pg "pg_isready -h /var/run/postgresql -q"; then break; fi
  sleep 2
done
run_pg "pgbackrest --stanza=taflux stanza-create" \
  || echo "stanza-create: besteht vermutlich schon, weiter"

# Create the restic repo if there is none yet.
run_pg "restic cat config >/dev/null 2>&1" || run_pg "restic init"

# First full backup at once, so there is never a period without a base.
/usr/local/bin/taflux-backup.sh full \
  || echo "Erste Vollsicherung fehlgeschlagen; cron versucht es weiter"

# The minutes are deliberately not :00 — backups should not coincide with
# everything else that runs on the hour.
cat > /etc/cron.d/taflux-backup <<'CRON'
SHELL=/bin/bash
# Hourly incremental, daily differential, weekly (Sunday) full.
17 * * * *  root  /usr/local/bin/taflux-backup.sh incr >/proc/1/fd/1 2>&1
37 2 * * *  root  /usr/local/bin/taflux-backup.sh diff >/proc/1/fd/1 2>&1
7  3 * * 0  root  /usr/local/bin/taflux-backup.sh full >/proc/1/fd/1 2>&1
CRON
chmod 644 /etc/cron.d/taflux-backup

echo "taflux-backup bereit (Ziel: $BACKUP_TARGET, Repo: $RESTIC_REPOSITORY)"
exec cron -f
