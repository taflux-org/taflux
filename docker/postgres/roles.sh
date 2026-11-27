#!/bin/bash
# Rollen und Rechte der Suchdatenbanken (Indexdienst, 2026-11-16).
# Wiederholbar: legt an, was fehlt, und setzt die Rechte neu.
#
# WER darf WAS:
#   taflux_indexer  schreibt taflux_closed und taflux_cloud (Besitzer)
#   taflux_closed   liest nur taflux_closed (Editor, lokaler Agent),
#                   dort nur docs, edges, taflux_meta, meta_files (ADR 0022)
#   taflux_cloud    liest nur taflux_cloud  (Cloud-Agent), ebenso
# Keine der beiden Leserollen kann schreiben, Tabellen anlegen oder die
# andere Datenbank (oder die leere Datenbank postgres) auch nur verbinden.
#
# Nachruesten einer bestehenden Installation (einmal, bei laufendem
# Dienst postgres):
#   docker compose exec -T postgres bash /usr/local/bin/taflux-roles.sh
# Der Suchindex wird dabei verworfen (er gehoerte bisher den Leserollen);
# der Indexdienst baut ihn beim naechsten Start neu.
set -euo pipefail

# Seit 2026-11-20 (Schritt 13): nur fuer die Datenbanken, die dieser
# Server haelt (TAFLUX_PG_DATABASES, Vorgabe beide). Auf einem Server nur
# mit taflux_cloud gibt es die Rolle taflux_closed nicht, und umgekehrt.
DATABASES="${TAFLUX_PG_DATABASES:-taflux_closed taflux_cloud}"
: "${TAFLUX_PG_INDEXER_PASSWORD:?TAFLUX_PG_INDEXER_PASSWORD fehlt (siehe .env)}"
U="${POSTGRES_USER:-postgres}"

psql -v ON_ERROR_STOP=1 --username "$U" --dbname postgres <<-SQL
    DO \$\$ BEGIN
      IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname = 'taflux_indexer') THEN
        CREATE ROLE taflux_indexer LOGIN;
      END IF;
    END \$\$;
    ALTER ROLE taflux_indexer PASSWORD '${TAFLUX_PG_INDEXER_PASSWORD}';
    -- Seit 2026-11-22: Die Datenbank postgres ist leer und braucht keine
    -- der taflux-Rollen. Healthcheck (pg_isready) und Sicherung
    -- (pgBackRest, als postgres) verbinden als Superuser; den betrifft
    -- das nicht.
    REVOKE CONNECT ON DATABASE postgres FROM PUBLIC;
SQL

for db in $DATABASES; do
  # Die Leserolle heisst wie ihre Datenbank.
  reader="$db"
  case "$db" in
    taflux_closed) pass="${TAFLUX_PG_CLOSED_PASSWORD:?TAFLUX_PG_CLOSED_PASSWORD fehlt (siehe .env)}" ;;
    taflux_cloud)  pass="${TAFLUX_PG_CLOUD_PASSWORD:?TAFLUX_PG_CLOUD_PASSWORD fehlt (siehe .env)}" ;;
    *) echo "TAFLUX_PG_DATABASES: unbekannte Datenbank '$db'" >&2; exit 1 ;;
  esac
  psql -v ON_ERROR_STOP=1 --username "$U" --dbname postgres <<-SQL
    DO \$\$ BEGIN
      IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname = '${reader}') THEN
        CREATE ROLE ${reader} LOGIN;
      END IF;
    END \$\$;
    ALTER ROLE ${reader} PASSWORD '${pass}';
    ALTER DATABASE ${db} OWNER TO taflux_indexer;
    -- Keine andere Rolle verbindet diese Datenbank, auch nicht die
    -- Leserolle der anderen.
    REVOKE ALL ON DATABASE ${db} FROM PUBLIC;
    GRANT CONNECT ON DATABASE ${db} TO ${reader};
SQL
done

for db in $DATABASES; do
  reader="$db"
  psql -v ON_ERROR_STOP=1 --username "$U" --dbname "$db" <<-SQL
    -- Der bisherige Index gehoerte der Leserolle; er ist abgeleitet und
    -- wird vom Indexdienst neu gebaut. Der Vektor-Zwischenspeicher
    -- (embeddings) gehoert schon dem Indexdienst und bleibt.
    DROP TABLE IF EXISTS docs CASCADE;
    DROP TABLE IF EXISTS edges;
    DROP TABLE IF EXISTS taflux_meta;
    ALTER SCHEMA public OWNER TO taflux_indexer;
    REVOKE CREATE ON SCHEMA public FROM PUBLIC;
    REVOKE ALL ON SCHEMA public FROM ${reader};
    GRANT USAGE ON SCHEMA public TO ${reader};
    -- Seit 2026-11-19 (ADR 0022): Die Leserolle liest nur die
    -- Haupttabellen docs, edges und taflux_meta, seit 2026-11-20 auch
    -- meta_files (Metadaten fuer Endpunkte ohne Ordner). Diese Rechte setzt der
    -- Indexdienst, wenn er die Tabellen anlegt (READER_RIGHTS_SQL in
    -- packages/retrieval/src/postgres-index.ts). Kein Recht auf die
    -- Partitionen von docs: Wer eine Partition direkt liest, umgeht jede
    -- Regel auf docs. Kein Recht auf den Vektor-Zwischenspeicher
    -- (embeddings): Den liest nur der Indexdienst.
    -- Bis dahin stand hier: SELECT auf alle Tabellen, auch kuenftige.
    REVOKE ALL ON ALL TABLES IN SCHEMA public FROM ${reader};
    ALTER DEFAULT PRIVILEGES FOR ROLE taflux_indexer IN SCHEMA public
      REVOKE ALL ON TABLES FROM ${reader};
SQL
done

# Anmeldedaten des Editors (Sitzungen, Kopie der Person aus dem IdP), seit
# 2026-11-20 nur noch in PostgreSQL (docs/entwurf/cloud-endpunkt-und-verzeichnis.md
# §1.3): eine eigene Datenbank taflux_auth mit eigener Rolle, getrennt von
# den Suchdatenbanken (docs/entwurf/anmeldung.md §5). Bis dahin lag das in einer
# SQLite-Datei im Ordner /state. Nur wenn TAFLUX_PG_AUTH_PASSWORD gesetzt
# ist: Wer ohne IdP arbeitet (Einzelperson, Dev-Login), braucht sie nicht.
# Die Rolle taflux_auth kann keine Suchdatenbank verbinden (dort ist
# CONNECT fuer PUBLIC entzogen, siehe oben), und die Leserollen nicht
# taflux_auth.
if [ -n "${TAFLUX_PG_AUTH_PASSWORD:-}" ]; then
  psql -v ON_ERROR_STOP=1 --username "$U" --dbname postgres <<-SQL
    DO \$\$ BEGIN
      IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname = 'taflux_auth') THEN
        CREATE ROLE taflux_auth LOGIN;
      END IF;
    END \$\$;
    ALTER ROLE taflux_auth PASSWORD '${TAFLUX_PG_AUTH_PASSWORD}';
    SELECT 'CREATE DATABASE taflux_auth OWNER taflux_auth'
      WHERE NOT EXISTS (SELECT FROM pg_database WHERE datname = 'taflux_auth')
    \gexec
    REVOKE ALL ON DATABASE taflux_auth FROM PUBLIC;
    GRANT CONNECT ON DATABASE taflux_auth TO taflux_auth;
SQL
fi
