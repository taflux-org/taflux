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

# Both servers start at the same time. The entrance for agents may be ready a
# little later than the editor: it tries again until the identity provider
# answers.
echo "2. Identity provider"
idp_since=$SECONDS
switch_on_idp
echo "   $IDP is switched on"

echo "3. Firewall and address"
open_firewall
if [ "$state" = SHUTOFF ]; then
  # Always a new network card, also after the server has switched itself off:
  # with the old one, it got no address at its next start.
  if [ -n "$(port_id)" ]; then
    echo "   The server had switched itself off. It gives back its old address"
    park_name "$host" || fail "The DNS could not be changed. The old address is kept."
    give_back_address
  fi
  openstack port create --network ext-net1 --security-group "$NAME" "$NAME" >/dev/null
  openstack server add port "$NAME" "$NAME"
  # shellcheck disable=SC2329 # wait_until calls it
  attached() { [ -z "$(openstack port show "$NAME" -f value -c device_id)" ] || echo yes; }
  wait_until yes 60 attached || fail "The server does not take the port."
elif [ -z "$(port_id)" ]; then
  fail "The server is running without the port $NAME. Stop it first: stop-app.sh"
fi
read_addresses

echo "4. Server"
if [ "$state" = SHUTOFF ]; then
  # The hours added last time do not count any more.
  openstack server set --property taflux_extra_hours=0 "$NAME"
  openstack server start "$NAME"
  wait_until ACTIVE 60 status "$NAME" || fail "The server does not start. See: openstack server show $NAME"
fi
since=$SECONDS
echo "   $NAME is switched on"

echo "5. DNS, while both servers start"
if [ "$state" = SHUTOFF ]; then dns remove "$host" AAAA; fi
dns set "$host" A "$address"

echo "6. Waiting for both"
watch_for "Network" yes "$NETWORK_LIMIT" "$since" in_network ||
  start_failed "The server has no network after $NETWORK_LIMIT s."
in_network_since=$SECONDS
wait_for_idp "$idp" "$idp_since"
watch_for "Editor" yes "$START_LIMIT" "$in_network_since" editor_answers -4 "$host" "$address" ||
  start_failed "The editor does not answer $START_LIMIT s after the network was there."
publish_ipv6 "$host"

# Whoever asked for the name before may remember the old answer for a minute.
known() { curl -fsS -m 5 "https://$host/health" >/dev/null && echo yes; }
watch_for "New address known to this computer" yes 180 "$SECONDS" known ||
  fail "https://$host does not answer from here yet, but the server does. Try again in some minutes."
echo "READY: https://$host, after $SECONDS s"
