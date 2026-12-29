# shellcheck shell=bash
# What the scripts for the inside server at Infomaniak have in common. They
# run on the operator's computer, with bash 3.2, the version macOS contains.
#
# shellcheck disable=SC2034 # some variables are for the scripts that read this
#
# WARNING: only for a private demo, never in production (ADR 0122). The server
# gets another address at every start, and the token that enters it into the
# DNS can change every domain in the account at Infomaniak.

NAME=taflux-app
IDP=taflux-idp
# Reserved for examples (RFC 5737): it belongs to nobody. While the server is
# off, its name must not lead to an address that somebody else may get.
PARKED=192.0.2.1
INTERVAL=${TAFLUX_POLL_SECONDS:-5}
# Seconds until a server that was switched on is in the network, and from then
# on until what runs on it answers. The network of Infomaniak gives a server its
# address after 10 seconds, or only after 90.
NETWORK_LIMIT=180
START_LIMIT=90
KEY=${TAFLUX_SSH_KEY:-$HOME/.ssh/taflux-app}
KNOWN_HOSTS=$KEY-known_hosts
lib=$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd -P)
root=$(cd "$lib/../../.." && pwd -P)

fail() { echo "ERROR: $*" >&2; exit 1; }

# A short path: the one of an SSH connection may have about 100 characters.
work=$(mktemp -d /tmp/taflux.XXXXXX)
address=""
clean_up() {
  [ -z "$address" ] || ssh -o ControlPath="$work/ssh" -O exit "debian@$address" 2>/dev/null || true
  rm -rf "${work:?}"
}
trap clean_up EXIT

signed_in() {
  [ -n "${OS_AUTH_URL:-}" ] && [ -n "${OS_PASSWORD:-}" ] ||
    fail "Sign in to OpenStack first: openrc and OS_PASSWORD are missing in this window."
  openstack token issue -f value -c expires >/dev/null || fail "OpenStack does not accept the sign-in."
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

# The same, and shows how long it has been waiting. The seconds count from
# $4, a value of SECONDS; it tries at least once.
#   watch_for <what> <wanted text> <limit> <since> <command …>
watch_for() {
  local what=$1 want=$2 limit=$3 start=$4 got
  shift 4
  while :; do
    got=$("$@" 2>/dev/null || true)
    if [ "$got" = "$want" ]; then
      show_line "   $what: after $((SECONDS - start)) s"
      echo
      return 0
    fi
    if [ $((SECONDS - start)) -ge "$limit" ]; then
      [ ! -t 1 ] || echo
      return 1
    fi
    [ ! -t 1 ] || show_line "   $what: waiting, $((SECONDS - start)) s of at most $limit s"
    sleep "$INTERVAL"
  done
}
# Writes over the line before, but only in a terminal.
show_line() { if [ -t 1 ]; then printf '\r%-78s' "$1"; else printf '%s' "$1"; fi; }

# ACTIVE, SHUTOFF, …, or nothing if there is no such server.
status() { openstack server show "$1" -f value -c status 2>/dev/null || true; }
# A value the scripts have noted at the server.
note() { openstack server show "$NAME" -f json -c properties | sed -n "s/.*\"$1\": \"\([^\"]*\)\".*/\1/p"; }

DNS_TOKEN=${DNS_TOKEN:-}
export -n DNS_TOKEN
ask_token() {
  if [ -z "$DNS_TOKEN" ]; then
    read -rsp "API token for the DNS (not shown): " DNS_TOKEN || fail "No token entered."
    echo
    [ -n "$DNS_TOKEN" ] || fail "No token entered."
  fi
  check_token "$1"
}
# The number of characters shows a token pasted twice or only in part.
check_token() {
  echo "   Token received (${#DNS_TOKEN} characters). Infomaniak is checking it …"
  dns check "$1" || return 1
  echo "   The token is valid"
}
dns() { DNS_TOKEN=$DNS_TOKEN node "$lib/dns.mjs" "$@"; }

# Sets address and address6 to those of the port.
read_addresses() {
  local ips
  ips=$(openstack port show "$NAME" -f json -c fixed_ips)
  address=$(echo "$ips" | grep -oE '([0-9]{1,3}\.){3}[0-9]{1,3}' | head -n 1 || true)
  address6=$(echo "$ips" | grep -oE '"[0-9a-f]{1,4}:[0-9a-f:]+"' | tr -d '"' | head -n 1 || true)
  [ -n "$address" ] || fail "The port $NAME has no IPv4 address."
}
port_id() { openstack port list --name "$NAME" -f value -c ID; }

# First the name, then the address: whoever gets the address next must not
# also get the name.
park_name() { dns remove "$1" AAAA && dns set "$1" A "$PARKED"; }
# Only after park_name, and only while the server is off.
give_back_address() {
  local port
  port=$(port_id)
  [ -n "$port" ] || return 0
  openstack server remove port "$NAME" "$port" 2>/dev/null || true # was not attached
  # shellcheck disable=SC2329 # wait_until calls it
  port_is_free() { [ -n "$(openstack port show "$port" -f value -c device_id)" ] || echo yes; }
  wait_until yes 120 port_is_free || fail "The server does not let go of the port $NAME."
  openstack port delete "$port"
  [ -z "$(port_id)" ] || fail "The port $NAME still exists: openstack port delete $NAME"
}

# Who may do what: everybody the editor (443), Let's Encrypt its check (80),
# only this computer SSH (22) and the endpoint for agents (8849), which hands
# out everything the person may read.
open_firewall() {
  local mine mine6 id range port wanted
  mine=$(curl -4 -fsS -m 10 https://1.1.1.1/cdn-cgi/trace | sed -n 's/^ip=//p') ||
    fail "Cannot find out the IPv4 address of this computer."
  [[ $mine =~ ^[0-9.]+$ ]] || fail "Unexpected address of this computer: $mine"
  mine6=$(curl -6 -fsS -m 10 'https://[2606:4700:4700::1111]/cdn-cgi/trace' 2>/dev/null | sed -n 's/^ip=//p' || true)
  if [ -z "$(openstack security group list -f value -c Name | grep -x "$NAME" || true)" ]; then
    openstack security group create "$NAME" --description "taflux: inside server" >/dev/null
  fi
  allow() {
    openstack security group rule create --ingress --ethertype "$1" --protocol tcp --dst-port "$2" \
      --remote-ip "$3" "$NAME" >/dev/null 2>&1 || true # exists already
  }
  for port in 80 443; do
    allow IPv4 "$port" 0.0.0.0/0
    allow IPv6 "$port" ::/0
  done
  allow IPv4 22 "$mine/32"
  allow IPv4 8849 "$mine/32"
  wanted="$mine/32"
  if [ -n "$mine6" ]; then
    # The network of this connection: a Mac changes the second half every day.
    # shellcheck disable=SC2016 # JavaScript, not the shell
    mine6=$(node -e 'const h = new URL(`http://[${process.argv[1]}]`).hostname.slice(1, -1);
      const [a, b = ""] = h.split("::"); const l = a.split(":"), r = b.split(":").filter(Boolean);
      const all = h.includes("::") ? [...l.filter(Boolean), ...Array(8 - l.filter(Boolean).length - r.length).fill("0"), ...r] : l;
      console.log(new URL(`http://[${all.slice(0, 4).join(":")}::]`).hostname.slice(1, -1) + "/64")' "$mine6")
    allow IPv6 8849 "$mine6"
    wanted="$wanted $mine6"
  fi
  # Another address yesterday: that one belongs to somebody else today.
  openstack security group rule list --ingress "$NAME" -f value -c ID -c "IP Range" -c "Port Range" |
    while read -r id range port; do
      case $port in
        80:80 | 443:443) ;;
        22:22 | 8849:8849)
          case " $wanted " in *" $range "*) ;; *) openstack security group rule delete "$id" ;; esac ;;
        *) echo "Unexpected rule in the security group $NAME: $range $port" >&2; exit 1 ;;
      esac
    done || fail "The firewall is not as expected."
  # What must be there is there, too: a failed `allow` was silent above.
  [ "$(openstack security group rule list --ingress "$NAME" -f value -c "IP Range" -c "Port Range" |
    grep -cxE "$mine/32 (22:22|8849:8849)")" = 2 ] || fail "The rules for this computer are missing."
  echo "   Editor open for everybody; SSH and the endpoint for agents only for $wanted"
}

# SSH to the server, checked by its key and not by its address.
remote() {
  ssh -i "$KEY" -o IdentitiesOnly=yes -o UserKnownHostsFile="$KNOWN_HOSTS" -o HostKeyAlias="$NAME" \
    -o StrictHostKeyChecking=yes -o ConnectTimeout=10 -o ServerAliveInterval=15 \
    -o ControlMaster=auto -o ControlPersist=300 -o ControlPath="$work/ssh" "debian@$address" "$@"
}
connect() {
  local start=$SECONDS
  [ -f "$KEY" ] && [ -f "$KNOWN_HOSTS" ] || fail "The key $KEY or $KNOWN_HOSTS is missing on this computer."
  # The first try shows its question for the passphrase and its errors.
  until remote true; do
    [ $((SECONDS - start)) -lt 120 ] || fail "No SSH connection to $address."
    sleep "$INTERVAL"
  done
}

# Switches the identity provider on and does not wait for it.
switch_on_idp() {
  case $(status "$IDP") in
    ACTIVE) ;;
    SHUTOFF) openstack server start "$IDP" ;;
    "") fail "There is no server $IDP. The editor needs it for the sign-in." ;;
    *) fail "The server $IDP is in an unexpected state: $(status "$IDP")" ;;
  esac
}
# wait_for_idp <name> <since>
wait_for_idp() {
  # shellcheck disable=SC2329 # wait_until calls it
  idp_answers() { curl -fsS -m 5 "https://$1/auth/v1/.well-known/openid-configuration" >/dev/null && echo yes; }
  # Nothing else on it answers from here, so both limits count together.
  local limit=$((NETWORK_LIMIT + START_LIMIT))
  watch_for "Identity provider" yes "$limit" "$2" idp_answers "$1" ||
    fail "https://$1 does not answer within $limit s. See: openstack console log show $IDP"
}
start_idp() {
  local since=$SECONDS
  switch_on_idp
  wait_for_idp "$1" "$since"
}

# SSH answers earlier than the editor and needs nothing of taflux.
in_network() { [ -z "$(ssh-keyscan -T 3 -t ed25519 "$address" 2>/dev/null)" ] || echo yes; }
# Saved at once: the log is gone as soon as the server starts again.
start_failed() {
  local log=${TAFLUX_CONSOLE_LOG:-/tmp/taflux-app-console.log}
  openstack console log show "$NAME" >"$log" 2>&1 || true
  fail "$1 The console log is in $log. The server is still running and costs something: bash deploy/infomaniak/stop-app.sh"
}
editor_answers() { curl "$1" -fsS -m 5 --resolve "$2:443:$3" "https://$2/health" >/dev/null && echo yes; }
# Enters the IPv6 address only if the editor answers there. A browser tries
# IPv6 first, so an address that does not work would slow down every visit.
publish_ipv6() {
  if [ -n "$address6" ] && wait_until yes 10 editor_answers -6 "$1" "[$address6]"; then
    dns set "$1" AAAA "$address6"
  else
    echo "   Not reachable over IPv6 from here: only the IPv4 address is in the DNS"
    dns remove "$1" AAAA
  fi
}
