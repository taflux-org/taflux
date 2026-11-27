#!/bin/bash
# Ein Sicherungslauf: $1 = incr | diff | full (pgBackRest-Typ).
#
# Jeder Lauf sichert zweierlei:
#  1. die Datenbank (pgBackRest ins verschluesselte Repo auf /backups) —
#     der Index ist zwar aus dem Baum ableitbar, aber die Wiederherstellung
#     ohne Neuaufbau war ausdruecklich gewuenscht (2026-11-14);
#  2. die Quelle der Wahrheit, den Bundle-Baum /bundle, als
#     restic-Schnappschuss (immer verschluesselt). Bei BACKUP_TARGET=s3
#     geht das pgBackRest-Repo als Verzeichnis mit — so liegt auch die
#     Datenbanksicherung offsite, ohne dass der postgres-Container je das
#     Netz braucht.
#
# Beim Vollsicherungslauf raeumt restic nach seiner Aufbewahrungsregel auf;
# pgBackRest verfaellt alte Sicherungen selbst (repo1-retention-full).
set -euo pipefail

TYPE="${1:?Aufruf: taflux-backup.sh incr|diff|full}"
# Die Umgebung (Repo, Passwoerter, Aufbewahrung) liest die postgres-Shell
# selbst aus /etc/taflux-backup-env: `su` gibt sie nicht zuverlaessig weiter.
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
