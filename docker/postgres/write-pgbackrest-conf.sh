#!/bin/bash
# Erzeugt /etc/pgbackrest/pgbackrest.conf aus der Umgebung. Laeuft in BEIDEN
# Containern (postgres: archive-push; backup: stanza, Sicherungen, Verfall),
# damit nie zwei abweichende Repo-Konfigurationen entstehen.
#
# Das Repo liegt IMMER als Dateien auf dem gemeinsamen /backups-Volume
# (verschluesselt mit AES-256-CBC). S3 ist die Offsite-Kopie und wird vom
# Backup-Dienst mit restic dorthin gespiegelt — so braucht der
# postgres-Container nie Netz nach draussen (das taflux-Netz hat mit
# Absicht kein Gateway).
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
