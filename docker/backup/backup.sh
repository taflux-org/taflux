#!/bin/bash
# One backup run: $1 = incr | diff | full (pgBackRest type).
#
# Every run backs up two things:
#  1. the database (pgBackRest into the encrypted repo on /backups) — the
#     index can be derived from the tree, but restoring without a rebuild
#     was asked for explicitly;
#  2. the source of truth, the bundle tree /bundle, as a restic snapshot
#     (always encrypted). With BACKUP_TARGET=s3 the pgBackRest repo goes
#     along as a directory — so the database backup is offsite too, without
#     the postgres container ever needing the network.
#
# On a full run restic cleans up by its retention rule; pgBackRest expires
# old backups itself (repo1-retention-full).
set -euo pipefail

TYPE="${1:?Aufruf: taflux-backup.sh incr|diff|full}"
# The postgres shell reads the environment (repo, passwords, retention)
# itself from /etc/taflux-backup-env: `su` does not pass it on reliably.
set -a; source /etc/taflux-backup-env; set +a

run_pg() {
  su -s /bin/bash postgres -c "set -a; source /etc/taflux-backup-env; set +a; $*"
}

echo "[taflux-backup] $(date -Is) pgbackrest --type=$TYPE"
run_pg "pgbackrest --stanza=taflux --type=$TYPE backup"

SOURCES="/bundle"
if [ "$BACKUP_TARGET" = "s3" ]; then
  SOURCES="$SOURCES /backups/pgbackrest"
fi
echo "[taflux-backup] $(date -Is) restic backup $SOURCES"
run_pg "restic backup --no-scan $SOURCES"

if [ "$TYPE" = "full" ]; then
  echo "[taflux-backup] $(date -Is) restic forget/prune"
  run_pg "restic forget --prune \
    --keep-hourly $RESTIC_KEEP_HOURLY \
    --keep-daily $RESTIC_KEEP_DAILY \
    --keep-weekly $RESTIC_KEEP_WEEKLY"
fi
echo "[taflux-backup] $(date -Is) fertig ($TYPE)"
