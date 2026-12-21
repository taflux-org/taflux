#!/bin/bash
# Creates /etc/pgbackrest/pgbackrest.conf from the environment. Runs in BOTH
# containers (postgres: archive-push; backup: stanza, backups, expiry), so
# there are never two differing repo configurations.
#
# The repo ALWAYS lies as files on the shared /backups volume (encrypted
# with AES-256-CBC). S3 is the offsite copy, mirrored there by the backup
# service with restic — so the postgres container never needs a network to
# the outside (the taflux network deliberately has no gateway).
#
# BACKUP_PROFILE decides how long backups and WAL are kept (the rhythm of
# the backups themselves is in docker/backup/backup.sh):
#   default  the last BACKUP_RETENTION_FULL (4) full backups with their
#            chains, and all WAL since the oldest of them.
#   sparse   for a demo or a laptop: full backups by age. Kept is the newest
#            full backup that is at least BACKUP_RETENTION_FULL (30) days
#            old, and every younger one; a new full backup comes every
#            BACKUP_RETENTION_FULL days, so there are two (for at most a day
#            after a new full backup, three). WAL only since the latest
#            backup: any point in time since then, before it only the
#            backups themselves. Compressed with zstd.
set -euo pipefail

: "${BACKUP_CIPHER_PASS:?BACKUP_CIPHER_PASS missing (passphrase of the backup encryption, see .env)}"
PG1_PATH="${PG1_PATH:-${PGDATA:-/var/lib/postgresql/18/docker}}"
BACKUP_PROFILE="${BACKUP_PROFILE:-default}"

case "$BACKUP_PROFILE" in
  default)
    RETENTION="repo1-retention-full=${BACKUP_RETENTION_FULL:-4}"
    ;;
  sparse)
    # The WAL retention must be set together with type incr (pgBackRest
    # refuses otherwise); 1 = continuous WAL since the latest backup only.
    # The WAL that makes each kept backup consistent stays regardless.
    RETENTION="repo1-retention-full-type=time
repo1-retention-full=${BACKUP_RETENTION_FULL:-30}
repo1-retention-archive-type=incr
repo1-retention-archive=1
compress-type=zst
compress-level=6"
    ;;
  *)
    echo "Unknown BACKUP_PROFILE '$BACKUP_PROFILE' (default or sparse)" >&2
    exit 1
    ;;
esac

umask 077
cat > /etc/pgbackrest/pgbackrest.conf <<EOF
[global]
repo1-type=posix
repo1-path=/backups/pgbackrest
repo1-cipher-type=aes-256-cbc
repo1-cipher-pass=${BACKUP_CIPHER_PASS}
${RETENTION}
log-level-console=info
log-level-file=off
start-fast=y

[taflux]
pg1-path=${PG1_PATH}
pg1-socket-path=/var/run/postgresql
EOF
chown postgres:postgres /etc/pgbackrest/pgbackrest.conf
