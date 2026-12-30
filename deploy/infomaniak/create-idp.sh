#!/bin/bash
# Creates the server of the identity provider at Infomaniak (ADR 0084), or
# replaces it: an update is a new server with the same address and volume.
#
#   bash deploy/infomaniak/create-idp.sh idp.example.com
#
# Before: sign in with `openstack`, reserve the address once, and let the name
# in the DNS lead to it:
#   openstack port create --network ext-net1 taflux-idp
#
# To replace the server, delete it first. The port and the volume with the
# accounts stay:
#   openstack server delete --wait taflux-idp
#
# Settings:
#   TAFLUX_SHUTDOWN_AFTER_MIN  default 175 (Infomaniak bills every hour begun);
#                              0 means never
#   TAFLUX_CONSOLE_LOG         where the console log goes if setting up fails
set -euo pipefail

NAME=taflux-idp
IMAGE="Debian 13 trixie"
FLAVOR=a1-ram2-disk20-perf1
VOLUME_GB=5
INTERVAL=${TAFLUX_POLL_SECONDS:-5}
shutdown_after=${TAFLUX_SHUTDOWN_AFTER_MIN:-175}
here=$(cd "$(dirname "$0")" && pwd)
root=$(cd "$here/../.." && pwd)

fail() { echo "ERROR: $*" >&2; exit 1; }
host=${1:-}
[[ $host =~ ^[a-z0-9.-]+\.[a-z]+$ ]] || fail "Usage: bash deploy/infomaniak/create-idp.sh <name of the server in the DNS>"
[[ $shutdown_after =~ ^[0-9]+$ ]] || fail "TAFLUX_SHUTDOWN_AFTER_MIN must be a number of minutes."
[ -n "${OS_AUTH_URL:-}" ] && [ -n "${OS_PASSWORD:-}" ] || fail "Sign in first: openrc and OS_PASSWORD are missing in this window."

# Says what is wrong with a password, one line each; nothing if it is good.
password_problems() {
  local p=$1
  [ "${#p}" -ge 14 ] || echo "too short: ${#p} characters, at least 14"
  [ "${#p}" -le 128 ] || echo "too long: ${#p} characters, at most 128"
  [[ $p =~ [a-z] ]] || echo "no small letter"
  [[ $p =~ [A-Z] ]] || echo "no capital letter"
  [[ $p =~ [0-9] ]] || echo "no digit"
  [[ ! $p =~ [^A-Za-z0-9_-] ]] || echo "contains a character other than letters, digits, - and _"
}

# Runs a command every few seconds until it prints the wanted text.
wait_until() {
  local want=$1 limit=$2 start=$SECONDS got
  shift 2
  while :; do
    got=$("$@" 2>/dev/null || true)
    [ "$got" = "$want" ] && return 0
    [ "$got" = ERROR ] || [ "$got" = error ] && return 1
    [ $((SECONDS - start)) -lt "$limit" ] || return 1
    sleep "$INTERVAL"
  done
}

echo "1. Checking what exists"
servers=$(openstack server list --name "^$NAME\$" -f value -c ID)
# A server that is just being deleted stays in the list for a moment.
start=$SECONDS
while [ -n "$servers" ] && [ $((SECONDS - start)) -lt 60 ]; do
  state=$(openstack server show "$servers" -f value -c OS-EXT-STS:task_state 2>/dev/null || echo gone)
  case $state in deleting | gone) sleep "$INTERVAL" ;; *) break ;; esac
  servers=$(openstack server list --name "^$NAME\$" -f value -c ID)
done
[ -z "$servers" ] || fail "The server $NAME exists already. To replace it: openstack server delete --wait $NAME"
port=$(openstack port list --name "$NAME" -f value -c ID)
[ "$(echo "$port" | grep -c .)" = 1 ] || fail "There must be exactly one port $NAME: openstack port create --network ext-net1 $NAME"
address=$(openstack port show "$port" -f value -c fixed_ips | grep -oE '([0-9]{1,3}\.){3}[0-9]{1,3}' | head -1)
[ -n "$address" ] || fail "The port $NAME has no IPv4 address."
volume=$(openstack volume list --name "$NAME" -f value -c ID)
[ "$(echo "$volume" | grep -c .)" -le 1 ] || fail "There are several volumes $NAME."
known=$(dig +short "$host" A | tail -1)
[ "$known" = "$address" ] || fail "In the DNS, $host leads to ${known:-nothing}, not to $address."
echo "   $host = $address, region ${OS_REGION_NAME:-?}"

echo "2. The first account"
email="" password=""
if [ -n "$volume" ]; then
  echo "   The volume $NAME exists. If it contains accounts already, just press Enter."
fi
read -rp "   E-mail address of the administrator: " email
if [ -n "$email" ]; then
  [[ $email =~ ^[A-Za-z0-9._+-]+@[A-Za-z0-9.-]+$ ]] || fail "This is no e-mail address."
  # Only for the first sign-in: OpenStack keeps what a server gets at its
  # creation, so it must be changed afterwards. Other special characters would
  # have a meaning of their own in the .env file of Docker Compose.
  echo "   Rules for the password:"
  echo "     - 14 to 128 characters"
  echo "     - at least one small letter (a-z), one capital letter (A-Z) and one digit (0-9)"
  echo "     - of the special characters only - and _; no space, no umlaut"
  while :; do
    read -rsp "   Password for the first sign-in (not shown): " password || fail "No password entered."
    echo
    [ -n "$(password_problems "$password")" ] || break
    echo "   This password does not work:"
    password_problems "$password" | sed 's/^/     - /'
  done
elif [ -z "$volume" ]; then
  fail "A new volume needs an administrator."
fi

echo "3. Firewall: open are 443 (sign-in) and 80 (Let's Encrypt), nothing else"
[ -n "$(openstack security group list -f value -c Name | grep -x "$NAME" || true)" ] ||
  openstack security group create "$NAME" --description "taflux: identity provider" >/dev/null
for p in 80 443; do
  openstack security group rule create --ingress --ethertype IPv4 --protocol tcp --dst-port "$p" \
    --remote-ip 0.0.0.0/0 "$NAME" >/dev/null 2>&1 || true # exists already
done
open=$(openstack security group rule list --ingress "$NAME" -f value -c "Port Range" | sort -u | tr '\n' ' ')
[ "$open" = "443:443 80:80 " ] || fail "Unexpected rules in the security group $NAME: $open"
openstack port set --no-security-group --security-group "$NAME" "$port"

echo "4. Volume for the accounts, $VOLUME_GB GB"
if [ -z "$volume" ]; then
  volume=$(openstack volume create --size "$VOLUME_GB" --description "taflux: accounts of the identity provider" -f value -c id "$NAME")
fi
wait_until available 120 openstack volume show "$volume" -f value -c status ||
  fail "The volume is not available: $(openstack volume show "$volume" -f value -c status)"

echo "5. Server $FLAVOR, $IMAGE"
data=$(mktemp)
trap 'rm -f "$data"' EXIT
# One file of cloud-init: its path, its rights, its content from stdin.
file() { printf '  - { path: %s, permissions: "%s", encoding: b64, content: %s }\n' "$1" "$2" "$(base64 | tr -d '\n')"; }
{
  echo "#cloud-config"
  echo "# Written by deploy/infomaniak/create-idp.sh"
  echo "write_files:"
  printf 'HOST=%s\nVOLUME_ID=%s\nADMIN_EMAIL=%s\nSHUTDOWN_AFTER_MIN=%s\n' "$host" "$volume" "$email" "$shutdown_after" |
    file /etc/taflux/idp.conf 0600
  if [ -n "$password" ]; then printf '%s' "$password" | file /etc/taflux/admin-password 0600; fi
  file /opt/taflux-idp/compose.idp-host.yaml 0644 <"$root/docker/compose/compose.idp-host.yaml"
  file /opt/taflux-idp/compose.data.yaml 0644 <"$here/idp/compose.data.yaml"
  file /opt/taflux-idp/setup.sh 0700 <"$here/idp/setup.sh"
  echo "runcmd:"
  echo "  - [/opt/taflux-idp/setup.sh]"
} >"$data"
server=$(openstack server create --image "$IMAGE" --flavor "$FLAVOR" --port "$port" --config-drive True \
  --user-data "$data" -f value -c id "$NAME")
rm -f "$data"
wait_until ACTIVE 300 openstack server show "$server" -f value -c status || fail "The server does not start. See: openstack server show $NAME"
openstack server add volume "$server" "$volume" >/dev/null

# Saved at once: the log is gone as soon as somebody deletes the server.
setup_failed() {
  local log=${TAFLUX_CONSOLE_LOG:-${TMPDIR:-/tmp}/taflux-idp-console.log}
  openstack console log show "$server" >"$log" 2>&1 || true
  fail "$1 The console log is in $log"
}
echo "6. The server sets itself up; this takes some minutes"
shown=0
start=$SECONDS
while :; do
  lines=$(openstack console log show "$server" 2>/dev/null | tr -d '\r' | grep -oE 'TAFLUX-IDP (STEP|READY|ERROR|The|There|Unexpected|Docker|Rauthy|Let).*' | awk '!seen[$0]++' || true)
  count=$(echo "$lines" | grep -c . || true)
  if [ "$count" -gt "$shown" ]; then
    echo "$lines" | tail -n +$((shown + 1)) | sed 's/^TAFLUX-IDP /   /'
    shown=$count
  fi
  case $lines in
    *"TAFLUX-IDP READY"*) break ;;
    *"TAFLUX-IDP ERROR"*) setup_failed "Setting up failed." ;;
  esac
  [ $((SECONDS - start)) -lt 1500 ] || setup_failed "Not ready after 25 minutes."
  sleep "$INTERVAL"
done

echo "7. Checking from here"
issuer=$(curl -fsS -m 20 "https://$host/auth/v1/.well-known/openid-configuration" | sed -n 's/.*"issuer" *: *"\([^"]*\)".*/\1/p') ||
  fail "https://$host does not answer from here."
case $issuer in
  "https://$host/auth/v1" | "https://$host/auth/v1/") ;;
  *) fail "The tokens would contain another address: $issuer" ;;
esac
echo "OK: https://$host/auth/v1/ answers, and the tokens contain this address."
if [ "$shutdown_after" -gt 0 ]; then
  echo "The server switches itself off $shutdown_after minutes after each start. To start it again: openstack server start $NAME"
fi
