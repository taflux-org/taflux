#!/bin/bash
# Starts a PostgreSQL for the check in the Docker build, runs a command and
# stops PostgreSQL again afterwards
# (docs/graveyard/entwurf/cloud-endpunkt-und-verzeichnis.md §1.3).
#
# WHY: the tests need PostgreSQL. The stage `verify` in the Dockerfile lets
# an image come into being only when all tests and the leak attempts have
# passed (docs/arbeitsweise.md#tfx-277dd97). So it runs on the PostgreSQL
# image from docker/postgres, with pgvector, pg_search and pg_trgm, and
# this script starts the database in the same RUN step as the tests: every
# RUN step is a process of its own, a service from an earlier step is not
# running any more.
#
# WHO: only the Docker build. The database lives in /tmp, listens only on
# 127.0.0.1 and accepts every connection without a password (trust); it
# lives only as long as the command and does not go into the image.
#
# Usage: verify-with-pg.sh "pnpm typecheck && pnpm lint && pnpm test"
set -euo pipefail

PGDATA_DIR=/tmp/taflux-verify-pg
PORT=55432

rm -rf "$PGDATA_DIR"
install -d -o postgres -g postgres "$PGDATA_DIR"
su postgres -c "initdb -D '$PGDATA_DIR' -U postgres --auth=trust >/dev/null"
su postgres -c "pg_ctl -D '$PGDATA_DIR' -l '$PGDATA_DIR/server.log' -w \
  -o '-c shared_preload_libraries=pg_search -c listen_addresses=127.0.0.1 \
      -c port=$PORT -c max_connections=1000 -c fsync=off \
      -c synchronous_commit=off -c full_page_writes=off' start >/dev/null"

stop() {
  su postgres -c "pg_ctl -D '$PGDATA_DIR' -m fast -w stop >/dev/null" || true
  rm -rf "$PGDATA_DIR"
}
trap stop EXIT

export TAFLUX_TEST_PG_URL="postgres://postgres@127.0.0.1:$PORT/postgres"
bash -c "$1"
