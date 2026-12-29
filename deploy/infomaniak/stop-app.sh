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

stop_server() {
  case $(status "$1") in
    SHUTOFF) ;;
    ACTIVE)
      openstack server stop "$1"
      wait_until SHUTOFF 240 status "$1" || fail "The server $1 does not stop. See: openstack server show $1"
      ;;
    *) fail "The server $1 is in an unexpected state: $(status "$1")" ;;
  esac
  echo "   $1 is off"
}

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

echo "2. DNS"
# First the name, then the address: whoever gets the address next must not
# also get the name. If the DNS fails, the servers stop all the same, and the
# address stays ours.
give_back=""
if [ -n "$DNS_TOKEN" ] && dns remove "$host" AAAA && dns set "$host" A "$PARKED"; then
  give_back=yes
else
  echo "   Not changed"
fi

echo "3. Servers"
stop_server "$NAME"
if [ -n "$(status "$IDP")" ]; then stop_server "$IDP"; fi

echo "4. Giving back the address"
if [ -z "$give_back" ]; then
  echo "Both servers are off. The address is kept, because the DNS still leads to it, and costs something. To give it back, run this script again with a token."
  exit 0
fi
port=$(port_id)
if [ -n "$port" ]; then
  openstack server remove port "$NAME" "$port" 2>/dev/null || true # was not attached
  free() { [ -n "$(openstack port show "$port" -f value -c device_id)" ] || echo yes; }
  wait_until yes 120 free || fail "The server does not let go of the port $NAME."
  openstack port delete "$port"
fi
[ -z "$(port_id)" ] || fail "The port $NAME still exists: openstack port delete $NAME"
echo "OK: both servers are off, and the address is given back. Still billed: the two volumes and the address of $IDP."
