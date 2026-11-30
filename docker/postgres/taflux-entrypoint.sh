#!/bin/bash
# Writes the pgBackRest configuration and hands over to the original entry
# point of the postgres image. No process of its own, no behaviour of its
# own beyond that.
set -euo pipefail
/usr/local/bin/write-pgbackrest-conf.sh
exec /usr/local/bin/docker-entrypoint.sh "$@"
