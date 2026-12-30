#!/bin/bash
# Stops the inside server of taflux at Infomaniak and the identity provider,
# and gives back the IPv4 address of the inside server (ADR 0122). All data
# stay.
#
#   bash deploy/infomaniak/stop-app.sh
#
# Also useful after the server has switched itself off: its address costs
# something until then.
#
# WARNING: only for a private demo, never in production.
set -euo pipefail
# shellcheck source=deploy/infomaniak/app/lib.sh
. "$(dirname "${BASH_SOURCE[0]}")/app/lib.sh"

echo "1. Checking"
signed_in
[ -n "$(status "$NAME")" ] || fail "There is no server $NAME."
host=$(note taflux_host)
[ -n "$host" ] || fail "The server $NAME does not say which name it has."
if [ -z "$DNS_TOKEN" ]; then
  echo "   Without a token, just press Enter: the servers stop, and the address is kept and billed."
  read -rsp "   API token for the DNS (not shown): " DNS_TOKEN || true
  echo
fi
if [ -z "$DNS_TOKEN" ]; then
  echo "   No token: the address is kept"
elif ! check_token "$host"; then
  echo "   The token does not work: the servers stop, and the address is kept"
  DNS_TOKEN=""
fi

switch_off() {
  case $(status "$1") in
    SHUTOFF) echo "   $1 is off already" ;;
    ACTIVE) openstack server stop "$1" && echo "   $1 is shutting down" ;;
    *) fail "The server $1 is in an unexpected state: $(status "$1")" ;;
  esac
}
echo "2. Switching off both servers at the same time"
since=$SECONDS
switch_off "$NAME"
servers=$NAME
if [ -n "$(status "$IDP")" ]; then
  switch_off "$IDP"
  servers="$servers $IDP"
fi

echo "3. DNS, while they shut down"
# If it fails, the servers stop all the same, and the address stays ours.
give_back=""
if [ -n "$DNS_TOKEN" ] && park_name "$host"; then
  give_back=yes
else
  echo "   Not changed"
fi

echo "4. Waiting until they are off"
for server in $servers; do
  watch_for "$server" SHUTOFF 240 "$since" status "$server" ||
    fail "The server $server does not stop. See: openstack server show $server"
done

echo "5. Giving back the address"
if [ -z "$give_back" ]; then
  echo "Both servers are off. The address is kept, because the DNS still leads to it, and costs something. To give it back, run this script again with a token."
  exit 0
fi
give_back_address
echo "OK: both servers are off, and the address is given back, after $SECONDS s. Still billed: the two volumes and the address of $IDP."
