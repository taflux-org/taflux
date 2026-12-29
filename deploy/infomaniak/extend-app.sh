#!/bin/bash
# Lets the inside server of taflux at Infomaniak run longer than planned
# (ADR 0122). It takes effect at once, without a restart, but only while the
# server is still running. The hours add up, and end with the next start.
#
#   bash deploy/infomaniak/extend-app.sh 2      two hours more
set -euo pipefail
# shellcheck source=deploy/infomaniak/app/lib.sh
. "$(dirname "${BASH_SOURCE[0]}")/app/lib.sh"

more=${1:-}
[[ $more =~ ^[1-9][0-9]?$ ]] || fail "Usage: bash deploy/infomaniak/extend-app.sh <hours>"
signed_in
[ "$(status "$NAME")" = ACTIVE ] || fail "The server $NAME is not running."
now=$(note taflux_extra_hours)
[[ $now =~ ^[0-9]+$ ]] || now=0
total=$((now + more))
# shutdown.sh on the server takes no more either.
[ "$total" -le 24 ] || fail "At most 24 hours more per start; there are $now already."
openstack server set --property "taflux_extra_hours=$total" "$NAME"
[ "$(note taflux_extra_hours)" = "$total" ] || fail "OpenStack did not take the change."
echo "OK: $total hours more than planned since the last start"
echo "The identity provider has its own time. If it is off: openstack server start $IDP"
