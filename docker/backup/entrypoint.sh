#!/bin/bash
# Richtet den Backup-Dienst ein und laesst dann cron laufen.
#
# Rhythmus (entschieden 2026-11-14): woechentlich voll, taeglich
# differenziell, stuendlich inkrementell (pgBackRest); das Bundle geht bei
# jedem Lauf als restic-Schnappschuss mit (restic dedupliziert, jeder
# Schnappschuss ist logisch vollstaendig). Beides verschluesselt:
# pgBackRest mit AES-256-CBC im Repo, restic immer.
#
# Ziel: BACKUP_TARGET=posix legt alles unter /backups ab (Dateisystem);
# BACKUP_TARGET=s3 schiebt zusaetzlich Bundle UND das pgBackRest-Repo per
# restic nach S3 — nur dieser Container haengt am Egress-Netz.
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

# Eine Datei traegt die Umgebung der Laeufe: cron startet ohne sie, und
# `su` gibt sie nicht zuverlaessig weiter, also liest jede postgres-Shell
# sie selbst (siehe run_pg in taflux-backup.sh).
ENVFILE=/etc/taflux-backup-env
# Jeder Wert shell-sicher quotiert (%q): Die Datei wird mit `source` gelesen,
# und ein Passwort mit ; & | $ oder Leerzeichen wuerde sonst als Befehl
# ausgefuehrt bzw. abgeschnitten («N: command not found», 2026-11-15).
put() { printf '%s=%q\n' "$1" "$2"; }
{
  put BACKUP_TARGET "$BACKUP_TARGET"
  put RESTIC_REPOSITORY "$RESTIC_REPOSITORY"
  put RESTIC_PASSWORD "$RESTIC_PASSWORD"
  [ "${AWS_ACCESS_KEY_ID:-}" ] && put AWS_ACCESS_KEY_ID "$AWS_ACCESS_KEY_ID"
  [ "${AWS_SECRET_ACCESS_KEY:-}" ] && put AWS_SECRET_ACCESS_KEY "$AWS_SECRET_ACCESS_KEY"
  # Nur falls der S3-Anbieter eine Region verlangt (restic liest sie aus
  # dieser Variable); ohne sie fragt restic den Anbieter selbst.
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

# Auf die Datenbank warten, dann die Stanza anlegen (idempotent). Bis die
# Stanza existiert, schlaegt archive_command im postgres-Container fehl und
# WAL sammelt sich dort an — das holt der erste erfolgreiche Lauf nach.
for i in $(seq 1 60); do
  if run_pg "pg_isready -h /var/run/postgresql -q"; then break; fi
  sleep 2
done
run_pg "pgbackrest --stanza=taflux stanza-create" \
  || echo "stanza-create: besteht vermutlich schon, weiter"

# restic-Repo anlegen, wenn es noch keines ist.
run_pg "restic cat config >/dev/null 2>&1" || run_pg "restic init"

# Erste Vollsicherung sofort, damit nie ein Zeitraum ohne Grundlage besteht.
/usr/local/bin/taflux-backup.sh full \
  || echo "Erste Vollsicherung fehlgeschlagen; cron versucht es weiter"

# Die Minuten sind mit Absicht nicht :00 — Sicherungen sollen nicht mit
# allem anderen zusammenfallen, das zur vollen Stunde laeuft.
cat > /etc/cron.d/taflux-backup <<'CRON'
SHELL=/bin/bash
# Stuendlich inkrementell, taeglich differenziell, woechentlich (So) voll.
17 * * * *  root  /usr/local/bin/taflux-backup.sh incr >/proc/1/fd/1 2>&1
37 2 * * *  root  /usr/local/bin/taflux-backup.sh diff >/proc/1/fd/1 2>&1
7  3 * * 0  root  /usr/local/bin/taflux-backup.sh full >/proc/1/fd/1 2>&1
CRON
chmod 644 /etc/cron.d/taflux-backup

echo "taflux-backup bereit (Ziel: $BACKUP_TARGET, Repo: $RESTIC_REPOSITORY)"
exec cron -f
