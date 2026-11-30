#!/bin/bash
# Creates /etc/pgbackrest/pgbackrest.conf from the environment. Runs in BOTH
# containers (postgres: archive-push; backup: stanza, backups, expiry), so
# there are never two differing repo configurations.
#
# The repo ALWAYS lies as files on the shared /backups volume (encrypted
# with AES-256-CBC). S3 is the offsite copy, mirrored there by the backup
# service with restic — so the postgres container never needs a network to
# the outside (the taflux network deliberately has no gateway).
set -euo pipefail

: "${BACKUP_CIPHER_PASS:?BACKUP_CIPHER_PASS fehlt (Passphrase der Backup-Verschluesselung, siehe .env)}"
PG1_PATH="${PG1_PATH:-${PGDATA:-/var/lib/postgresql/18/docker}}"

umask 077
cat > /etc/pgbackrest/pgbackrest.conf <<EOF
[global]
repo1-type=posix
repo1-path=/backups/pgbackrest
repo1-cipher-type=aes-256-cbc
repo1-cipher-pass=${BACKUP_CIPHER_PASS}
repo1-retention-full=${BACKUP_RETENTION_FULL:-4}
log-level-console=info
log-level-file=off
start-fast=y

[taflux]
pg1-path=${PG1_PATH}
pg1-socket-path=/var/run/postgresql
EOF
chown postgres:postgres /etc/pgbackrest/pgbackrest.conf
