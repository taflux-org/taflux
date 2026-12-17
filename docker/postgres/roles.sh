#!/bin/bash
# Roles and rights of the search databases (index service).
# Repeatable: creates what is missing and sets the rights anew.
#
# WHO may do WHAT:
#   taflux_indexer  writes taflux_closed and taflux_cloud (owner)
#   taflux_closed   reads only taflux_closed (editor, local agent),
#                   there only docs, edges, taflux_meta, meta_files (ADR 0022)
#   taflux_cloud    reads only taflux_cloud  (cloud agent), likewise
# Neither reading role can write, create tables or even connect to the
# other database (or to the empty database postgres).
#
# Upgrading an existing installation (once, with the service postgres
# running):
#   docker compose exec -T postgres bash /usr/local/bin/taflux-roles.sh
# The search index is dropped on the way (it may belong to the reading
# roles); the index service builds it anew at its next start.
set -euo pipefail

# Only for the databases this server holds (TAFLUX_PG_DATABASES, default
# both; Schritt 13). On a server with taflux_cloud only there is no role
# taflux_closed, and the other way round.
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
    -- The database postgres is empty and needs none of the taflux
    -- roles. Health check (pg_isready) and backup (pgBackRest, as
    -- postgres) connect as superuser, which this does not affect.
    REVOKE CONNECT ON DATABASE postgres FROM PUBLIC;
SQL

for db in $DATABASES; do
  # The reading role is named like its database.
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
    -- No other role connects to this database, not even the other
    -- database's reader role.
    REVOKE ALL ON DATABASE ${db} FROM PUBLIC;
    GRANT CONNECT ON DATABASE ${db} TO ${reader};
SQL
done

for db in $DATABASES; do
  reader="$db"
  psql -v ON_ERROR_STOP=1 --username "$U" --dbname "$db" <<-SQL
    -- The index tables belong to the index service. They are derived,
    -- so dropping them costs a rebuild, nothing else. The vector cache
    -- (embeddings) already belongs to the index service and stays.
    DROP TABLE IF EXISTS docs CASCADE;
    DROP TABLE IF EXISTS edges;
    DROP TABLE IF EXISTS taflux_meta;
    ALTER SCHEMA public OWNER TO taflux_indexer;
    REVOKE CREATE ON SCHEMA public FROM PUBLIC;
    REVOKE ALL ON SCHEMA public FROM ${reader};
    GRANT USAGE ON SCHEMA public TO ${reader};
    -- ADR 0022: the reader role reads only the main tables docs, edges,
    -- taflux_meta and meta_files (metadata for endpoints without a
    -- folder). The index service grants these rights when it creates the
    -- tables (READER_RIGHTS_SQL in packages/retrieval/src/postgres-index.ts).
    -- No right on the partitions of docs: whoever reads a partition
    -- directly bypasses every rule on docs. No right on the vector cache
    -- (embeddings): only the index service reads it.
    REVOKE ALL ON ALL TABLES IN SCHEMA public FROM ${reader};
    ALTER DEFAULT PRIVILEGES FOR ROLE taflux_indexer IN SCHEMA public
      REVOKE ALL ON TABLES FROM ${reader};
SQL
done

# The editor's sign-in data (sessions, the copy of the person from the IdP),
# in PostgreSQL only (docs/graveyard/entwurf/cloud-endpunkt-und-verzeichnis.md §1.3):
# a database taflux_auth of its own with a role of its own, apart from the
# search databases (docs/graveyard/entwurf/anmeldung.md §5). Only when
# TAFLUX_PG_AUTH_PASSWORD is set: whoever works without an IdP (single
# person, dev login) does not need it.
# The role taflux_auth cannot connect to a search database (CONNECT is
# revoked from PUBLIC there, see above), and the reading roles cannot
# connect to taflux_auth.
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
