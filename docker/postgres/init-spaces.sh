#!/bin/bash
# Laeuft einmal beim ersten Start (docker-entrypoint-initdb.d): eine
# Datenbank je Vertrauensraum. Die Trennung der Raeume ist damit eine
# Zugriffsgrenze der Datenbank, nicht nur eine Namenskonvention: Der
# Cloud-Endpunkt bekommt nur die Zugangsdaten von taflux_cloud und kann den
# geschlossensten Index gar nicht erst lesen (entschieden 2026-11-14).
#
# Seit 2026-11-16 (Indexdienst, docs/entwurf/datenbank-und-skalierung.md §7a):
# Geschrieben werden beide Datenbanken nur vom Indexdienst (Rolle
# taflux_indexer, Besitzer beider Datenbanken). Die Endpunkte haben je eine
# Rolle, die nur ihre eigene Datenbank lesen darf. Die Rollen und Rechte
# legt roles.sh an; das Skript ist wiederholbar und dient auch zum
# Nachruesten einer bestehenden Installation.
#
# `CREATE EXTENSION vector` und `pg_search` passieren hier als Superuser,
# in dieser Reihenfolge: pg_search setzt pgvector voraus. pg_search braucht
# ausserdem `shared_preload_libraries = pg_search` (compose.yaml, Dienst
# postgres).
#
# Seit 2026-11-20 (docs/entwurf/cloud-endpunkt-und-verzeichnis.md, Schritt 13):
# Welche Datenbanken dieser Server haelt, sagt TAFLUX_PG_DATABASES
# (Vorgabe: beide). In compose.yaml haelt der Dienst postgres nur
# taflux_closed (Netz inside) und postgres-cloud nur taflux_cloud (Netz
# dmz). Mit beiden auf einem Server (Vorgabe) laeuft alles wie bisher.
set -euo pipefail

DATABASES="${TAFLUX_PG_DATABASES:-taflux_closed taflux_cloud}"

for db in $DATABASES; do
  case "$db" in
    taflux_closed|taflux_cloud) ;;
    *) echo "TAFLUX_PG_DATABASES: unbekannte Datenbank '$db'" >&2; exit 1 ;;
  esac
  psql -v ON_ERROR_STOP=1 --username "$POSTGRES_USER" --dbname postgres \
    -c "CREATE DATABASE $db"
done

for db in $DATABASES; do
  psql -v ON_ERROR_STOP=1 --username "$POSTGRES_USER" --dbname "$db" \
    -c "CREATE EXTENSION IF NOT EXISTS vector" \
    -c "CREATE EXTENSION IF NOT EXISTS pg_search"
done

bash /usr/local/bin/taflux-roles.sh
