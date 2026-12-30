#!/bin/bash
# Sets up the backup service and then runs cron.
#
# Rhythm (BACKUP_PROFILE, see taflux-backup.sh): cron runs every hour and
# the run decides what is due, so nothing is lost while the computer
# sleeps. default: weekly full, daily differential, hourly incremental;
# sparse: full every 30 days, daily incremental. The bundle goes along with
# every run as a restic snapshot (restic deduplicates, every snapshot is
# logically complete). Both encrypted: pgBackRest with AES-256-CBC in the
# repo, restic always.
#
# Target: BACKUP_TARGET=posix puts everything under /backups (file system);
# BACKUP_TARGET=s3 also pushes the bundle AND the pgBackRest repo to S3 with
# restic — only this container is on the egress network.
set -euo pipefail

: "${RESTIC_PASSWORD:?RESTIC_PASSWORD missing (see .env)}"
BACKUP_TARGET="${BACKUP_TARGET:-posix}"
BACKUP_PROFILE="${BACKUP_PROFILE:-default}"

# Also checks BACKUP_PROFILE.
/usr/local/bin/write-pgbackrest-conf.sh

case "$BACKUP_TARGET" in
  posix)
    export RESTIC_REPOSITORY="${RESTIC_REPOSITORY:-/backups/restic}"
    ;;
  s3)
    : "${RESTIC_REPOSITORY:?BACKUP_TARGET=s3 needs RESTIC_REPOSITORY (s3:https://endpoint/bucket/path)}"
    : "${AWS_ACCESS_KEY_ID:?BACKUP_TARGET=s3 needs AWS_ACCESS_KEY_ID}"
    : "${AWS_SECRET_ACCESS_KEY:?BACKUP_TARGET=s3 needs AWS_SECRET_ACCESS_KEY}"
    ;;
  *)
    echo "Unknown BACKUP_TARGET '$BACKUP_TARGET' (posix or s3)" >&2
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
  put BACKUP_PROFILE "$BACKUP_PROFILE"
  [ "${BACKUP_RETENTION_FULL:-}" ] && put BACKUP_RETENTION_FULL "$BACKUP_RETENTION_FULL"
  put RESTIC_REPOSITORY "$RESTIC_REPOSITORY"
  put RESTIC_PASSWORD "$RESTIC_PASSWORD"
  [ "${AWS_ACCESS_KEY_ID:-}" ] && put AWS_ACCESS_KEY_ID "$AWS_ACCESS_KEY_ID"
  [ "${AWS_SECRET_ACCESS_KEY:-}" ] && put AWS_SECRET_ACCESS_KEY "$AWS_SECRET_ACCESS_KEY"
  # Only if the S3 provider requires a region (restic reads it from this
  # variable); without it restic asks the provider itself.
  [ "${AWS_DEFAULT_REGION:-}" ] && put AWS_DEFAULT_REGION "$AWS_DEFAULT_REGION"
  # restic keeps as long as pgBackRest: default 48 hourly / 14 daily /
  # 8 weekly; sparse 48 hourly / 62 daily (two full backups of 30 days
  # each), no weekly. 0 = no such rule.
  if [ "$BACKUP_PROFILE" = "sparse" ]; then
    put RESTIC_KEEP_HOURLY "${RESTIC_KEEP_HOURLY:-48}"
    put RESTIC_KEEP_DAILY "${RESTIC_KEEP_DAILY:-62}"
    put RESTIC_KEEP_WEEKLY "${RESTIC_KEEP_WEEKLY:-0}"
  else
    put RESTIC_KEEP_HOURLY "${RESTIC_KEEP_HOURLY:-48}"
    put RESTIC_KEEP_DAILY "${RESTIC_KEEP_DAILY:-14}"
    put RESTIC_KEEP_WEEKLY "${RESTIC_KEEP_WEEKLY:-8}"
  fi
  put RESTIC_CACHE_DIR /backups/.restic-cache
  # The same period as at taflux-local (delivery-log.sh).
  put TAFLUX_DELIVERY_LOG_DAYS "${TAFLUX_DELIVERY_LOG_DAYS:-90}"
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
  || echo "stanza-create: probably exists already, continuing"

# Create the restic repo if there is none yet.
run_pg "restic cat config >/dev/null 2>&1" || run_pg "restic init"

# Whatever is due, at once: the first full backup on a new repo, so there
# is never a period without a base; after a restart only what was missed
# (no new full backup on every start).
/usr/local/bin/taflux-backup.sh auto \
  || echo "backup at start failed; cron retries every hour"

# The minutes are deliberately not :00 — backups should not coincide with
# everything else that runs on the hour. One entry only: the run decides
# what is due (cron itself does not make up runs missed in sleep).
cat > /etc/cron.d/taflux-backup <<'CRON'
SHELL=/bin/bash
17 * * * *  root  /usr/local/bin/taflux-backup.sh auto >/proc/1/fd/1 2>&1
CRON
chmod 644 /etc/cron.d/taflux-backup

echo "taflux-backup ready (profile: $BACKUP_PROFILE, target: $BACKUP_TARGET, repo: $RESTIC_REPOSITORY)"
exec cron -f
