#!/bin/bash
# Creates the inside server of taflux at Infomaniak and brings taflux there
# (ADR 0122), or replaces the server: the volume with the knowledge base, the
# database and the passwords stays.
#
#   bash deploy/infomaniak/create-app.sh app.example.com idp.example.com --ids demo-ids.yaml
#
# WARNING: only for a private demo, never in production. The API token with
# `dns:write` can change the DNS of every domain in the account at Infomaniak,
# and the address of the server changes with every start.
#
# Before: sign in with `openstack`, set up the identity provider
# (create-idp.sh), and build the images (build-images.sh).
#
# To replace the server, stop and delete it first:
#   bash deploy/infomaniak/stop-app.sh
#   openstack server delete --wait taflux-app
#
# Settings:
#   TAFLUX_AI_PRODUCT          the number of the product «AI Services»; it asks otherwise
#   TAFLUX_SHUTDOWN_AFTER_MIN  default 175 (Infomaniak bills every hour begun);
#                              0 means never
#   TAFLUX_SSH_KEY             default ~/.ssh/taflux-app; created if missing
#   TAFLUX_CONSOLE_LOG         where the console log goes if setting up fails
set -euo pipefail
# shellcheck source=deploy/infomaniak/app/lib.sh
. "$(dirname "${BASH_SOURCE[0]}")/app/lib.sh"

IMAGE="Debian 13 trixie"
FLAVOR=a4-ram8-disk50-perf1
VOLUME_GB=20
shutdown_after=${TAFLUX_SHUTDOWN_AFTER_MIN:-175}
usage="Usage: bash deploy/infomaniak/create-app.sh <name of the server> <name of the identity provider> --ids <file>"
host=${1:-} idp=${2:-}
for n in "$host" "$idp"; do [[ $n =~ ^[a-z0-9-]+(\.[a-z0-9-]+)+$ ]] || fail "$usage"; done
shift 2
[[ $shutdown_after =~ ^[0-9]+$ ]] || fail "TAFLUX_SHUTDOWN_AFTER_MIN must be a number of minutes."

echo "1. Checking what exists"
signed_in
bash "$root/deploy/infomaniak/deploy-app.sh" --check "$@"
[ -z "$(status "$NAME")" ] || fail "The server $NAME exists already. To bring a new version of taflux there: deploy-app.sh"
ports=$(port_id)
[ "$(echo "$ports" | grep -c .)" -le 1 ] || fail "There are several ports $NAME."
volume=$(openstack volume list --name "$NAME" -f value -c ID)
[ "$(echo "$volume" | grep -c .)" -le 1 ] || fail "There are several volumes $NAME."
product=${TAFLUX_AI_PRODUCT:-}
[ -n "$product" ] || read -rp "   Number of the product «AI Services»: " product
[[ $product =~ ^[0-9]+$ ]] || fail "The number of the product consists of digits only."
ask_token "$host"
start_idp "$idp"
if [ ! -f "$KEY" ]; then
  echo "   A key for SSH is created: $KEY. A passphrase protects it if somebody copies the file."
  mkdir -p "$(dirname "$KEY")"
  ssh-keygen -q -t ed25519 -f "$KEY" -C "$NAME"
fi

echo "2. Firewall"
open_firewall

echo "3. Volume for the data, $VOLUME_GB GB"
if [ -z "$volume" ]; then
  volume=$(openstack volume create --size "$VOLUME_GB" --description "taflux: knowledge base, database, passwords" -f value -c id "$NAME")
fi
wait_until available 120 openstack volume show "$volume" -f value -c status ||
  fail "The volume is not available: $(openstack volume show "$volume" -f value -c status)"

echo "4. Address and DNS"
[ -n "$ports" ] || openstack port create --network ext-net1 "$NAME" >/dev/null
openstack port set --no-security-group --security-group "$NAME" "$NAME"
read_addresses
dns remove "$host" AAAA
dns set "$host" A "$address"

echo "5. Server $FLAVOR, $IMAGE"
data=$work/user-data
# One file of cloud-init: its path, its rights, its content from stdin.
file() { printf '  - { path: %s, permissions: "%s", encoding: b64, content: %s }\n' "$1" "$2" "$(base64 | tr -d '\n')"; }
{
  echo "#cloud-config"
  echo "# Written by deploy/infomaniak/create-app.sh. OpenStack keeps it: no secret may be in here."
  echo "ssh_authorized_keys:"
  echo "  - $(cat "$KEY.pub")"
  echo "write_files:"
  printf 'HOST=%s\nIDP_HOST=%s\nVOLUME_ID=%s\nAI_PRODUCT=%s\nSHUTDOWN_AFTER_MIN=%s\n' \
    "$host" "$idp" "$volume" "$product" "$shutdown_after" | file /etc/taflux/app.conf 0644
  file /opt/taflux-setup/setup.sh 0700 <"$lib/setup.sh"
  file /usr/local/sbin/taflux-app 0755 <"$lib/server.sh"
  file /usr/local/sbin/taflux-shutdown 0755 <"$lib/shutdown.sh"
  echo "runcmd:"
  echo "  - [/opt/taflux-setup/setup.sh]"
} >"$data"
server=$(openstack server create --image "$IMAGE" --flavor "$FLAVOR" --port "$NAME" --config-drive True \
  --property "taflux_host=$host" --property "taflux_idp=$idp" --property taflux_extra_hours=0 \
  --user-data "$data" -f value -c id "$NAME")
wait_until ACTIVE 300 status "$server" || fail "The server does not start. See: openstack server show $NAME"
openstack server add volume "$server" "$volume" >/dev/null

# Saved at once: the log is gone as soon as somebody deletes the server.
setup_failed() {
  local log=${TAFLUX_CONSOLE_LOG:-/tmp/taflux-app-console.log}
  openstack console log show "$server" >"$log" 2>&1 || true
  fail "$1 The console log is in $log. Afterwards: openstack server delete --wait $NAME"
}
echo "6. The server sets itself up; this takes some minutes"
shown=0
start=$SECONDS
while :; do
  lines=$(openstack console log show "$server" 2>/dev/null | tr -d '\r' | grep -oE 'TAFLUX-APP (STEP|READY|ERROR|HOSTKEY|The|There|Unexpected|Docker|Let).*' | awk '!seen[$0]++' || true)
  count=$(echo "$lines" | grep -c . || true)
  if [ "$count" -gt "$shown" ]; then
    echo "$lines" | tail -n +$((shown + 1)) | grep -v HOSTKEY | sed 's/^TAFLUX-APP /   /' || true
    shown=$count
  fi
  case $lines in
    *"TAFLUX-APP READY"*) break ;;
    *"TAFLUX-APP ERROR"*) setup_failed "Setting up failed." ;;
  esac
  [ $((SECONDS - start)) -lt 1500 ] || setup_failed "Not ready after 25 minutes."
  sleep "$INTERVAL"
done
hostkey=$(echo "$lines" | sed -n 's/^TAFLUX-APP HOSTKEY \(ssh-ed25519 [A-Za-z0-9+/=]*\).*/\1/p' | head -n 1)
[ -n "$hostkey" ] || setup_failed "The console log does not contain the key of the server."
echo "$NAME $hostkey" >"$KNOWN_HOSTS"

echo "7. Bringing taflux there. If this stops, go on with: bash deploy/infomaniak/deploy-app.sh $*"
clean_up
trap - EXIT
export DNS_TOKEN
exec bash "$root/deploy/infomaniak/deploy-app.sh" "$@"
