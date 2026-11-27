#!/bin/bash
# Startet einen PostgreSQL fuer die Pruefung im Docker-Bau, fuehrt einen
# Befehl aus und haelt PostgreSQL danach wieder an (entschieden 2026-11-20,
# docs/entwurf/cloud-endpunkt-und-verzeichnis.md §1.3).
#
# WARUM: Seit 2026-11-20 brauchen die Tests PostgreSQL (SQLite ist entfernt).
# Die Stufe `verify` im Dockerfile laesst ein Abbild nur entstehen, wenn
# alle Tests und die Leckversuche bestanden sind (docs/arbeitsweise.md#tfx-277dd97).
# Dafuer laeuft sie auf dem PostgreSQL-Abbild aus docker/postgres, mit
# pgvector, pg_search und pg_trgm, und dieses Skript startet die Datenbank
# im selben RUN-Schritt wie die Tests: Jeder RUN-Schritt ist ein eigener
# Prozess, ein Dienst aus einem frueheren Schritt laeuft nicht mehr.
#
# WER: nur der Docker-Bau. Die Datenbank liegt in /tmp, hoert nur auf
# 127.0.0.1 und nimmt jede Verbindung ohne Passwort an (trust); sie lebt
# nur so lange wie der Befehl und kommt nicht ins Abbild.
#
# Aufruf: verify-with-pg.sh "pnpm typecheck && pnpm lint && pnpm test"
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
