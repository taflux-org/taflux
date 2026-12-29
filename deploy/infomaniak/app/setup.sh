#!/bin/bash
# Sets up the inside server on its first start: the volume, Docker without
# root, the certificate, SSH for the operator (ADR 0084, ADR 0122). taflux
# itself is brought by deploy-app.sh. cloud-init runs this as root;
# create-app.sh hands it over.
#
# What happened stands in the console log:
#   openstack console log show taflux-app
# No secret may ever be printed here, and OpenStack hands over none.
set -euo pipefail

# Not secret: HOST, IDP_HOST, VOLUME_ID, AI_PRODUCT, SHUTDOWN_AFTER_MIN.
# shellcheck source=/dev/null
. /etc/taflux/app.conf

DATA=/srv/taflux
RUN_AS=taflux
RUN_AS_UID=2000
# Fixed, so that the files on the volume still belong to the same user after
# the server has been replaced. User n in a container is SUBUID + n - 1 here.
SUBUID=200000

console=/dev/ttyS0
[ -w "$console" ] || console=/dev/null
STEP=start
say() { echo "TAFLUX-APP $*" | tee -a "$console"; }
step() { STEP=$1; say "STEP $STEP"; }
# The command as it is written here, without its values.
FAILED=""
trap 'FAILED=$BASH_COMMAND' ERR
on_exit() {
  local code=$?
  [ "$code" != 0 ] || return 0
  [ -z "$FAILED" ] || say "The command that failed: $(head -n 1 <<<"$FAILED")"
  say "ERROR in step: $STEP (exit code $code)"
}
trap on_exit EXIT

# Tries a command every 5 seconds until it succeeds or the time is up.
wait_for() {
  local limit=$1 start=$SECONDS
  shift
  until "$@" >/dev/null 2>&1; do
    [ $((SECONDS - start)) -lt "$limit" ] || return 1
    sleep 5
  done
}

export DEBIAN_FRONTEND=noninteractive
# Debian may be updating itself right now; wait for it instead of failing.
echo 'DPkg::Lock::Timeout "300";' >/etc/apt/apt.conf.d/50taflux-lock

step "SSH with a key only"
cat >/etc/ssh/sshd_config.d/10-taflux.conf <<'EOS'
PasswordAuthentication no
KbdInteractiveAuthentication no
PermitRootLogin no
AllowUsers debian
EOS
systemctl reload ssh.service 2>/dev/null || systemctl restart ssh.service
# create-app.sh reads it from here: whoever answers at the address of the
# server must then have this key.
say "HOSTKEY $(cut -d' ' -f1,2 /etc/ssh/ssh_host_ed25519_key.pub)"

step "take any network card at the next start"
# Each start gives the server a new card with new addresses (start-app.sh).
# cloud-init would remember the first one.
cat >/etc/systemd/network/05-taflux.network <<'EOS'
[Match]
Name=en* eth*
[Network]
DHCP=yes
IPv6AcceptRA=yes
EOS
echo 'network: { config: disabled }' >/etc/cloud/cloud.cfg.d/99-taflux-network.cfg
rm -f /etc/netplan/50-cloud-init.yaml /etc/network/interfaces.d/50-cloud-init
systemctl enable systemd-networkd.service 2>/dev/null

step "shut down after $SHUTDOWN_AFTER_MIN minutes, counted from every start"
if [ "$SHUTDOWN_AFTER_MIN" -gt 0 ]; then
  cat >/etc/systemd/system/taflux-shutdown.service <<EOF
[Unit]
Description=Switch this server off when its time is up
[Service]
Type=oneshot
ExecStart=/usr/local/sbin/taflux-shutdown
EOF
  cat >/etc/systemd/system/taflux-shutdown.timer <<EOF
[Unit]
Description=Look every minute whether the time of this server is up
[Timer]
OnBootSec=${SHUTDOWN_AFTER_MIN}min
OnUnitActiveSec=1min
AccuracySec=1s
[Install]
WantedBy=timers.target
EOF
  systemctl daemon-reload
  systemctl enable --now taflux-shutdown.timer
fi

step "mount the volume"
# OpenStack attaches it only after the server has started. Depending on the
# kind of disk, its name is virtio-<ID> or scsi-…_<ID>, and the ID of the
# volume may be cut off after 20 characters.
disk=""
find_disk() {
  local link
  for link in /dev/disk/by-id/*"${VOLUME_ID:0:20}"*; do
    if [[ $link != *-part* ]] && [ -b "$link" ]; then
      disk=$link
      return 0
    fi
  done
  return 1
}
if ! wait_for 120 find_disk; then
  say "The volume $VOLUME_ID did not appear. Disks of this server:"
  lsblk -d -n -o NAME,SIZE,TYPE,SERIAL | sed 's/^/TAFLUX-APP The disk /' | tee -a "$console"
  exit 1
fi
# Formats an empty volume only. blkid says 2 when it finds nothing; every
# other failure stops here, because the knowledge base may be on it.
found=0
type=$(blkid -p -s TYPE -o value "$disk") || found=$?
if [ "$found" = 2 ] && [ -z "$type" ]; then
  say "The volume is empty and gets a file system"
  mkfs.ext4 -q -L taflux-app "$disk"
elif [ "$found" != 0 ] || [ "$type" != ext4 ]; then
  say "The volume contains something unexpected (blkid $found, type ${type:-none}). Nothing changed."
  exit 1
fi
mkdir -p "$DATA"
uuid=$(blkid -p -s UUID -o value "$disk")
grep -q " $DATA " /etc/fstab || echo "UUID=$uuid $DATA ext4 defaults,nofail,nodev,nosuid 0 2" >>/etc/fstab
systemctl daemon-reload
mountpoint -q "$DATA" || mount "$DATA"
mountpoint -q "$DATA"

step "install Docker"
apt-get update -q >/dev/null
apt-get install -yq ca-certificates curl gpg unattended-upgrades >/dev/null
key=/etc/apt/keyrings/docker.asc
install -d -m 0755 /etc/apt/keyrings
wait_for 120 curl -fsSL https://download.docker.com/linux/debian/gpg -o "$key"
chmod 0644 "$key"
# The key Docker publishes. Another one means that somebody else signs.
fingerprint=$(gpg --batch --with-colons --show-keys "$key" | awk -F: '$1 == "fpr" && !n++ { print $10 }')
[ "$fingerprint" = 9DC858229FC7DD38854AE2D88D81803C0EBFCD88 ] ||
  { say "Unexpected signing key of Docker"; exit 1; }
codename=$(sed -n 's/^VERSION_CODENAME=//p' /etc/os-release)
cat >/etc/apt/sources.list.d/docker.sources <<EOF
Types: deb
URIs: https://download.docker.com/linux/debian
Suites: $codename
Components: stable
Architectures: $(dpkg --print-architecture)
Signed-By: $key
EOF
apt-get update -q >/dev/null
apt-get install -yq docker-ce docker-ce-cli containerd.io docker-compose-plugin \
  docker-ce-rootless-extras uidmap dbus-user-session slirp4netns iptables >/dev/null
# From 29.5 on, Docker without root passes on the address of the visitor.
# Before, the gateways would see everybody at one address.
docker_version=$(dpkg-query -W -f '${Version}' docker-ce | sed 's/^[0-9]*://')
dpkg --compare-versions "$docker_version" ge 29.5 ||
  { say "Docker $docker_version is too old, 29.5 is needed"; exit 1; }
# The Docker that runs as root is not used.
systemctl disable --now docker.service docker.socket containerd.service
rm -f /var/run/docker.sock
# Security updates of Docker come with those of Debian.
cat >/etc/apt/apt.conf.d/60taflux <<'EOF'
Unattended-Upgrade::Origins-Pattern { "site=download.docker.com"; };
EOF

step "start Docker without root"
id "$RUN_AS" >/dev/null 2>&1 || useradd --uid "$RUN_AS_UID" --create-home --shell /bin/bash "$RUN_AS"
for f in /etc/subuid /etc/subgid; do
  sed -i "/^$RUN_AS:/d" "$f"
  echo "$RUN_AS:$SUBUID:65536" >>"$f"
done
echo 'net.ipv4.ip_unprivileged_port_start=443' >/etc/sysctl.d/60-taflux.conf
sysctl -q -p /etc/sysctl.d/60-taflux.conf
home=/home/$RUN_AS
install -d -o "$RUN_AS" -g "$RUN_AS" "$home/.config" "$home/.config/docker"
echo '{ "userland-proxy": false, "log-driver": "local" }' >"$home/.config/docker/daemon.json"
loginctl enable-linger "$RUN_AS"
wait_for 60 test -S "/run/user/$RUN_AS_UID/bus"
as_user() {
  runuser -u "$RUN_AS" -- env HOME="$home" PATH=/usr/sbin:/usr/bin:/sbin:/bin XDG_RUNTIME_DIR="/run/user/$RUN_AS_UID" \
    DBUS_SESSION_BUS_ADDRESS="unix:path=/run/user/$RUN_AS_UID/bus" \
    DOCKER_HOST="unix:///run/user/$RUN_AS_UID/docker.sock" "$@"
}
# Docker without root may use these modules, but not load them. Without
# br_netfilter it does not start when the userland proxy is off.
printf 'nf_tables\nbr_netfilter\n' >/etc/modules-load.d/taflux.conf
modprobe -a nf_tables br_netfilter
cd /
if ! as_user dockerd-rootless-setuptool.sh install || ! wait_for 120 as_user docker info; then
  say "Docker without root does not start. Its log:"
  journalctl --no-pager -o cat -n 40 _SYSTEMD_USER_UNIT=docker.service | tee -a "$console"
  exit 1
fi

step "prepare the folders on the volume"
# User n in a container is SUBUID + n - 1 here: 10001 is taflux, 900 is rpxy.
install -d -m 0755 "$DATA/https" "$DATA/https/server" "$DATA/https/ca"
install -d -m 0750 -o $((SUBUID + 10000)) -g $((SUBUID + 10000)) "$DATA/bundle"
# Root in a container is the user who runs Docker.
install -d -m 0755 -o "$RUN_AS" -g "$RUN_AS" "$DATA/pgdata" "$DATA/backups"
# The certificate of the identity provider comes from Let's Encrypt too.
cat /etc/ssl/certs/ISRG_Root_X1.pem /etc/ssl/certs/ISRG_Root_X2.pem >"$DATA/https/ca/ca.pem"
install -d -m 0755 /opt/taflux

step "get the certificate"
apt-get install -yq certbot >/dev/null
# On the volume: a replaced server takes the certificate along. Let's Encrypt
# issues only a few per week for the same name.
install -d -m 0700 "$DATA/letsencrypt"
if [ ! -L /etc/letsencrypt ]; then
  cp -an /etc/letsencrypt/. "$DATA/letsencrypt/" 2>/dev/null || true
  rm -rf /etc/letsencrypt
  ln -s "$DATA/letsencrypt" /etc/letsencrypt
fi
cat >/usr/local/sbin/taflux-certificate <<EOF
#!/bin/bash
# Gives the gateways the current certificate. certbot runs it after each renewal.
set -euo pipefail
live=/etc/letsencrypt/live/$HOST
to=$DATA/https/server
install -m 0444 "\$live/fullchain.pem" "\$to/cert.pem.new"
install -m 0400 -o $((SUBUID + 899)) -g $((SUBUID + 899)) "\$live/privkey.pem" "\$to/key.pem.new"
mv "\$to/key.pem.new" "\$to/key.pem"
mv "\$to/cert.pem.new" "\$to/cert.pem"
if [ "\${1:-}" != first ]; then /usr/local/sbin/taflux-app compose restart gateway-editor gateway-local; fi
EOF
chmod 0755 /usr/local/sbin/taflux-certificate
certbot_args=(certonly --standalone --non-interactive --agree-tos
  --register-unsafely-without-email --keep-until-expiring -d "$HOST")
if [ ! -s "/etc/letsencrypt/live/$HOST/fullchain.pem" ]; then
  # First against the test system: failures there do not count.
  wait_for 300 certbot "${certbot_args[@]}" --dry-run ||
    { say "Let's Encrypt cannot reach http://$HOST"; exit 1; }
fi
certbot "${certbot_args[@]}" >/dev/null
/usr/local/sbin/taflux-certificate first
install -d /etc/letsencrypt/renewal-hooks/deploy
ln -sf /usr/local/sbin/taflux-certificate /etc/letsencrypt/renewal-hooks/deploy/taflux
# This server runs for a few hours only. The timer of Debian waits up to half
# a day and would hardly ever run.
install -d /etc/systemd/system/certbot.timer.d
cat >/etc/systemd/system/certbot.timer.d/taflux.conf <<'EOF'
[Timer]
OnBootSec=10min
RandomizedDelaySec=5min
EOF
systemctl daemon-reload
systemctl restart certbot.timer

step "IPv6 for the gateways"
# Docker without root publishes its ports on IPv4 only. These pass IPv6 on;
# the gateways then see the address of this server instead of the visitor's.
for port in 443 8849; do
  cat >"/etc/systemd/system/taflux-v6-$port.socket" <<EOS
[Socket]
ListenStream=[::]:$port
BindIPv6Only=ipv6-only
[Install]
WantedBy=sockets.target
EOS
  cat >"/etc/systemd/system/taflux-v6-$port.service" <<EOS
[Unit]
Requires=taflux-v6-$port.socket
[Service]
ExecStart=/usr/lib/systemd/systemd-socket-proxyd 127.0.0.1:$port
DynamicUser=yes
EOS
done
cat >/etc/systemd/system/taflux-app.service <<'EOS'
[Unit]
Description=Start taflux, with the current address of the identity provider
Wants=network-online.target
After=network-online.target user@2000.service
[Service]
Type=oneshot
ExecStart=/usr/local/sbin/taflux-app up
[Install]
WantedBy=multi-user.target
EOS
systemctl daemon-reload
systemctl enable --now taflux-v6-443.socket taflux-v6-8849.socket
systemctl enable taflux-app.service

say "READY $HOST"
