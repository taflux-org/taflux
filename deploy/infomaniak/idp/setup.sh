#!/bin/bash
# Sets up the server of the identity provider on its first start: the volume,
# Docker without root, the certificate, Rauthy (ADR 0084, ADR 0117).
# cloud-init runs it as root; create.sh hands it over.
#
# There is no SSH on this server. What happened stands in the console log:
#   openstack console log show taflux-idp
# No secret may ever be printed here.
set -euo pipefail

# Not secret: HOST, VOLUME_ID, ADMIN_EMAIL, SHUTDOWN_AFTER_MIN.
# shellcheck source=/dev/null
. /etc/taflux/idp.conf

DATA=/srv/taflux
RUN_AS=taflux
RUN_AS_UID=2000
# Fixed, so that the files on the volume still belong to the same user after
# the server has been replaced. User n in a container is SUBUID + n - 1 here.
SUBUID=200000
RAUTHY_UID=$((SUBUID + 10001 - 1))
APP=/opt/taflux-idp

console=/dev/ttyS0
[ -w "$console" ] || console=/dev/null
STEP=start
say() { echo "TAFLUX-IDP $*" | tee -a "$console"; }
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

step "switch off SSH"
systemctl disable --now ssh.service ssh.socket 2>/dev/null || true
apt-get purge -y openssh-server >/dev/null

step "shut down after $SHUTDOWN_AFTER_MIN minutes, counted from every start"
if [ "$SHUTDOWN_AFTER_MIN" -gt 0 ]; then
  cat >/etc/systemd/system/taflux-shutdown.service <<EOF
[Unit]
Description=Switch this server off, so that it costs no further hour
[Service]
Type=oneshot
ExecStart=/usr/bin/systemctl poweroff
EOF
  cat >/etc/systemd/system/taflux-shutdown.timer <<EOF
[Unit]
Description=Switch this server off some time after every start
[Timer]
OnBootSec=${SHUTDOWN_AFTER_MIN}min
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
  lsblk -d -n -o NAME,SIZE,TYPE,SERIAL | sed 's/^/TAFLUX-IDP The disk /' | tee -a "$console"
  exit 1
fi
# Formats an empty volume only. blkid says 2 when it finds nothing; every
# other failure stops here, because the accounts may be on it.
found=0
type=$(blkid -p -s TYPE -o value "$disk") || found=$?
if [ "$found" = 2 ] && [ -z "$type" ]; then
  say "The volume is empty and gets a file system"
  mkfs.ext4 -q -L taflux-idp "$disk"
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
# Before, Rauthy would see everybody at one address, and locking out one
# attacker would lock out everybody.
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

step "create the keys of Rauthy, or take those on the volume"
install -d -m 0755 "$DATA/https" "$DATA/https/server"
install -d -m 0700 -o "$RAUTHY_UID" -g "$RAUTHY_UID" "$DATA/rauthy"
env_file=$DATA/idp.env
if [ -s /etc/taflux/admin-password ] && [ -s "$env_file" ]; then
  if [ -z "$(ls -A "$DATA/rauthy")" ]; then
    # An earlier attempt failed before Rauthy started. There is nothing to
    # lose yet, and the password entered last is the one that must work.
    rm -f "$env_file"
  else
    say "The accounts exist already; the password entered now is not used"
  fi
fi
if [ ! -s "$env_file" ]; then
  if [ -n "$(ls -A "$DATA/rauthy")" ]; then
    say "There are accounts on the volume, but not their keys. Nothing changed."
    exit 1
  fi
  [ -s /etc/taflux/admin-password ] || { say "The first password of the admin is missing"; exit 1; }
  key_id=$(openssl rand -hex 4)
  (
    umask 077
    cat >"$env_file.new" <<EOF
RAUTHY_ADMIN_EMAIL=$ADMIN_EMAIL
RAUTHY_ADMIN_PASSWORD=$(cat /etc/taflux/admin-password)
RAUTHY_SECRET_RAFT=$(openssl rand -hex 16)
RAUTHY_SECRET_API=$(openssl rand -hex 16)
RAUTHY_ENC_KEY=$key_id/$(openssl rand -base64 32)
RAUTHY_ENC_KEY_ID=$key_id
EOF
  )
  mv "$env_file.new" "$env_file"
fi
rm -f /etc/taflux/admin-password
chown "$RUN_AS:$RUN_AS" "$env_file"
chmod 0400 "$env_file"
# Not secret and not on the volume: these belong to this server.
cat >"$APP/host.env" <<EOF
TAFLUX_HTTPS_HOST=$HOST
TAFLUX_HTTPS_PUBLIC_IDP=$HOST
TAFLUX_HTTPS_DIR=$DATA/https
TAFLUX_HTTPS_BIND_IDP=0.0.0.0
TAFLUX_HTTPS_PORT_IDP=443
TAFLUX_IDP_DATA_DIR=$DATA/rauthy
EOF
cat >/usr/local/sbin/taflux-idp-compose <<EOF
#!/bin/bash
# docker compose for Rauthy, as the user who runs it.
cd $APP
exec runuser -u $RUN_AS -- env HOME=$home XDG_RUNTIME_DIR=/run/user/$RUN_AS_UID \\
  DOCKER_HOST=unix:///run/user/$RUN_AS_UID/docker.sock \\
  docker compose --env-file $env_file --env-file $APP/host.env \\
  -f $APP/compose.idp-host.yaml -f $APP/compose.data.yaml "\$@"
EOF
chmod 0755 /usr/local/sbin/taflux-idp-compose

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
cat >/usr/local/sbin/taflux-idp-certificate <<EOF
#!/bin/bash
# Gives Rauthy the current certificate. certbot runs it after each renewal.
set -euo pipefail
live=/etc/letsencrypt/live/$HOST
to=$DATA/https/server
install -m 0444 "\$live/fullchain.pem" "\$to/cert.pem.new"
install -m 0400 -o $RAUTHY_UID -g $RAUTHY_UID "\$live/privkey.pem" "\$to/key.pem.new"
mv "\$to/key.pem.new" "\$to/key.pem"
mv "\$to/cert.pem.new" "\$to/cert.pem"
# Rauthy notices new files itself, but an old version missed some. A restart
# takes seconds and is needed only every two months.
if [ "\${1:-}" != first ]; then /usr/local/sbin/taflux-idp-compose restart rauthy; fi
EOF
chmod 0755 /usr/local/sbin/taflux-idp-certificate
certbot_args=(certonly --standalone --non-interactive --agree-tos
  --register-unsafely-without-email --keep-until-expiring -d "$HOST")
if [ ! -s "/etc/letsencrypt/live/$HOST/fullchain.pem" ]; then
  # First against the test system: failures there do not count.
  wait_for 300 certbot "${certbot_args[@]}" --dry-run ||
    { say "Let's Encrypt cannot reach http://$HOST"; exit 1; }
fi
certbot "${certbot_args[@]}" >/dev/null
/usr/local/sbin/taflux-idp-certificate first
install -d /etc/letsencrypt/renewal-hooks/deploy
ln -sf /usr/local/sbin/taflux-idp-certificate /etc/letsencrypt/renewal-hooks/deploy/taflux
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

step "start Rauthy"
taflux-idp-compose pull -q
taflux-idp-compose up -d --quiet-pull
answers() { curl -fsS -m 5 --resolve "$HOST:443:$1" "https://$HOST/auth/v1/.well-known/openid-configuration"; }
own_address=$(ip -4 route get 1.1.1.1 | sed -n 's/.* src \([0-9.]*\).*/\1/p' || true)
answers_here() { answers 127.0.0.1 || answers "$own_address"; }
if ! wait_for 180 answers_here; then
  taflux-idp-compose ps --format '{{.Service}} {{.State}} {{.Status}}' | tee -a "$console" || true
  say "Rauthy does not answer"
  exit 1
fi
# The first password has been used now. Rauthy reads it only with an empty
# database; the setting just must not be empty.
sed -i 's/^RAUTHY_ADMIN_PASSWORD=.*/RAUTHY_ADMIN_PASSWORD=used-at-the-first-start/' "$env_file"
chown "$RUN_AS:$RUN_AS" "$env_file"
chmod 0400 "$env_file"

say "READY https://$HOST/auth/v1/"
