#!/bin/bash
# Switches this server off when its time is up, so that it costs no further
# hour. A systemd timer runs it every minute (setup.sh). Installed as
# /usr/local/sbin/taflux-shutdown.
#
# The operator can add whole hours, at most 24, without a password on this
# server: extend-app.sh notes them at OpenStack, and every server may read its
# own notes. No answer means no extra hour: the server switches off.

# shellcheck source=/dev/null
. "${TAFLUX_CONF:-/etc/taflux/app.conf}"
notes=$(curl -fsS -m 5 --retry 3 http://169.254.169.254/openstack/latest/meta_data.json 2>/dev/null)
extra=$(python3 -c 'import json, sys; print(json.loads(sys.argv[1]).get("meta", {}).get("taflux_extra_hours", 0))' "$notes" 2>/dev/null)
[[ $extra =~ ^[0-9]{1,3}$ ]] || extra=0
[ "$extra" -le 24 ] || extra=24
read -r seconds _ <"${TAFLUX_UPTIME:-/proc/uptime}"
if [ $((${seconds%.*} / 60)) -ge $((SHUTDOWN_AFTER_MIN + extra * 60)) ]; then
  systemctl poweroff
fi
