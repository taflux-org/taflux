#!/bin/bash
# Prueft die Trennung der Netze (docs/entwurf/cloud-endpunkt-und-verzeichnis.md,
# Schritt 13, Entscheid 16): Aus dem Cloud-Container muessen die
# Verbindungen zum PostgreSQL mit taflux_closed, zum Indexdienst und zum
# Server des Editors scheitern. Zur Gegenprobe muss die eigene Datenbank
# (postgres-cloud) erreichbar sein; sonst hiesse «scheitert» nur, dass der
# Container gar nichts erreicht.
#
# Aufruf bei laufendem Stack, aus dem Ordner mit compose.yaml:
#   bash docker/check-separation.sh
#   bash docker/check-separation.sh -f compose.yaml -f compose.idp.yaml …
# Die Argumente gehen an `docker compose` (welche Dateien).
#
# Geprueft wird mit node im Container (das Laufzeit-Abbild hat weder nc
# noch curl): eine TCP-Verbindung, 3 Sekunden Zeit. Ein Name, den der
# Container nicht aufloesen kann, zaehlt als gescheitert; das ist die
# Trennung.
#
# Ende 0: alles wie erwartet. Ende 1: mindestens eine Verbindung, die
# scheitern muesste, ging durch, oder die Gegenprobe scheiterte.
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
# would report a separation it never tested (seen 2026-11-20 after a failed
# build). So first: is the cloud container running at all?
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
