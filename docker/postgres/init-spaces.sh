#!/bin/bash
# Runs once at the first start (docker-entrypoint-initdb.d): one database
# per trust space. The separation of the spaces is thereby an access
# boundary of the database, not just a naming convention: the cloud
# endpoint gets only the credentials of taflux_cloud and cannot even read
# the most closed index.
#
# Index service (docs/entwurf/datenbank-und-skalierung.md §7a): both
# databases are written by the index service only (role taflux_indexer,
# owner of both databases). The endpoints each have a role that may only
# read their own database. roles.sh creates the roles and rights; the
# script is repeatable and also upgrades an existing installation.
#
# `CREATE EXTENSION vector` and `pg_search` happen here as superuser, in
# this order: pg_search requires pgvector. pg_search also needs
# `shared_preload_libraries = pg_search` (compose.yaml, service postgres).
#
# Which databases this server holds is set by TAFLUX_PG_DATABASES
# (default: both; docs/graveyard/entwurf/cloud-endpunkt-und-verzeichnis.md,
# Schritt 13). In compose.yaml the service postgres holds only
# taflux_closed (network inside) and postgres-cloud only taflux_cloud
# (network dmz). With both on one server (the default), one PostgreSQL
# serves both spaces.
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
