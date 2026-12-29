#!/bin/bash
# Starts the inside server of taflux at Infomaniak, and the identity provider
# with it (ADR 0122). It gets new addresses and enters them into the DNS.
#
#   bash deploy/infomaniak/start-app.sh
#
# Does no harm if the server is running already: then it only opens the
# firewall for the present address of this computer.
#
# WARNING: only for a private demo, never in production. The API token with
# `dns:write` can change the DNS of every domain in the account at Infomaniak,
# and the address of the server changes with every start.
set -euo pipefail
# shellcheck source=deploy/infomaniak/app/lib.sh
. "$(dirname "${BASH_SOURCE[0]}")/app/lib.sh"

echo "1. Checking"
signed_in
state=$(status "$NAME")
case $state in
  ACTIVE | SHUTOFF) ;;
  "") fail "There is no server $NAME. Create it: create-app.sh" ;;
  *) fail "The server $NAME is in an unexpected state: $state" ;;
esac
host=$(note taflux_host) idp=$(note taflux_idp)
[ -n "$host" ] && [ -n "$idp" ] || fail "The server $NAME does not say which names it has."
ask_token "$host"
start_idp "$idp"

echo "2. Firewall"
open_firewall

echo "3. Address and DNS"
if [ -z "$(port_id)" ]; then
  [ "$state" = SHUTOFF ] || fail "The server is running without the port $NAME. Stop it first: stop-app.sh"
  openstack port create --network ext-net1 --security-group "$NAME" "$NAME" >/dev/null
fi
read_addresses
attached() { [ -z "$(openstack port show "$NAME" -f value -c device_id)" ] || echo yes; }
if [ "$(attached)" != yes ]; then
  openstack server add port "$NAME" "$NAME"
  wait_until yes 120 attached || fail "The server does not take the port."
fi
if [ "$state" = SHUTOFF ]; then dns remove "$host" AAAA; fi
dns set "$host" A "$address"

echo "4. Server"
if [ "$state" = SHUTOFF ]; then
  # The hours added last time do not count any more.
  openstack server set --property taflux_extra_hours=0 "$NAME"
  openstack server start "$NAME"
  wait_until ACTIVE 180 status "$NAME" || fail "The server does not start. See: openstack server show $NAME"
fi
wait_until yes 420 editor_answers -4 "$host" "$address" ||
  fail "The editor does not answer. See: openstack console log show $NAME"
publish_ipv6 "$host"

echo "5. Waiting until this computer knows the new address too"
known() { curl -fsS -m 5 "https://$host/health" >/dev/null && echo yes; }
wait_until yes 180 known || fail "https://$host does not answer from here yet, but the server does. Try again in some minutes."
echo "READY: https://$host"
