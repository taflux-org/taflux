#!/bin/bash
# Schreibt die pgBackRest-Konfiguration und uebergibt an den Original-
# Einstiegspunkt des postgres-Abbilds. Kein eigener Prozess, kein eigenes
# Verhalten darueber hinaus.
set -euo pipefail
/usr/local/bin/write-pgbackrest-conf.sh
exec /usr/local/bin/docker-entrypoint.sh "$@"
