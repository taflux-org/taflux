#!/bin/bash
# Checks the separation of the networks
# (docs/graveyard/entwurf/cloud-endpunkt-und-verzeichnis.md, Schritt 13, Entscheid 16):
# from the cloud container, the connections to the PostgreSQL with
# taflux_closed, to the index service and to the editor's server must
# fail. As the counter-check, its own database (postgres-cloud) must be
# reachable; otherwise «fails» would only mean the container reaches
# nothing at all.
#
# Run with the stack up, from the folder with compose.yaml:
#   bash docker/check-separation.sh
#   bash docker/check-separation.sh -f compose.yaml -f docker/compose/compose.idp.yaml …
# The arguments go to `docker compose` (which files).
#
# Checked with node in the container (the runtime image has neither nc nor
# curl): a TCP connection, 3 seconds. A name the container cannot resolve
# counts as failed; that is the separation.
#
# Exit 0: everything as expected. Exit 1: at least one connection that
# should fail went through, or the counter-check failed.
set -uo pipefail

compose=(docker compose "$@")
from=taflux-cloud

probe() {
  "${compose[@]}" exec -T "$from" node -e '
    const net = require("node:net");
    const [host, port] = process.argv.slice(1);
    const s = net.connect({ host, port: Number(port) });
    const done = (code) => { s.destroy(); process.exit(code); };
    s.setTimeout(3000, () => done(2));
    s.on("connect", () => done(0));
    s.on("error", () => done(1));
  ' "$1" "$2" >/dev/null 2>&1
}

# Without a running container every connection «fails», and the check
# would report a separation it never tested (seen after a failed build).
# So first: is the cloud container running at all?
if ! "${compose[@]}" exec -T "$from" true >/dev/null 2>&1; then
  echo "FEHLER  $from laeuft nicht: erst den Stack starten (docker compose up -d)"
  exit 1
fi

fail=0
expect_blocked() {
  if probe "$1" "$2"; then
    echo "FEHLER  $from erreicht $1:$2 ($3)"
    fail=1
  else
    echo "ok      $from erreicht $1:$2 nicht ($3)"
  fi
}
expect_open() {
  if probe "$1" "$2"; then
    echo "ok      $from erreicht $1:$2 ($3, Gegenprobe)"
  else
    echo "FEHLER  $from erreicht $1:$2 nicht ($3, Gegenprobe)"
    fail=1
  fi
}

expect_blocked postgres 5432 "PostgreSQL mit taflux_closed"
expect_blocked taflux-indexer 8850 "Indexdienst"
expect_blocked "${TAFLUX_INDEXER_INSIDE_IP:-172.30.10.10}" 8850 "Indexdienst, feste Adresse innen"
expect_blocked taflux-editor 8848 "Server des Editors"
expect_blocked taflux-local 8848 "lokaler Endpunkt"
expect_open postgres-cloud 5432 "eigene Datenbank"

exit "$fail"
