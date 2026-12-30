#!/bin/bash
# Brings taflux to the running inside server at Infomaniak (ADR 0122): the
# images of the last commit, and the Compose files of this folder. For every
# new version; create-app.sh calls it the first time.
#
#   bash deploy/infomaniak/build-images.sh
#   bash deploy/infomaniak/deploy-app.sh
#
# Only what is missing there is copied, over SSH. Knowledge base, database and
# passwords stay. The first time, it also asks for two secrets and creates the
# medium demo; for that it needs the IDs of the persons in Rauthy:
#   --ids <file>   written by docker/auth/rauthy/fill-demo.mjs --ids
#
# WARNING: only for a private demo, never in production.
set -euo pipefail
# shellcheck source=deploy/infomaniak/app/lib.sh
. "$(dirname "${BASH_SOURCE[0]}")/app/lib.sh"

check="" ids=""
while [ $# -gt 0 ]; do
  case $1 in
    --check) check=1 ;; # only what can be checked without the server
    --ids) shift; ids=${1:-}; [ -n "$ids" ] || fail "--ids needs a file." ;;
    *) fail "Unknown: $1. See the head of this script." ;;
  esac
  shift
done
images="postgres backup server editor-ui"
[ -z "$ids" ] || [ -r "$ids" ] || fail "Cannot read $ids."
docker info >/dev/null 2>&1 || fail "Docker is not running on this computer."
tag=$(git -C "$root" rev-parse --short=12 HEAD)
list=""
for name in $images; do
  docker image inspect "taflux/$name:$tag" >/dev/null 2>&1 ||
    fail "The images of commit $tag are missing. First: bash deploy/infomaniak/build-images.sh"
  list="$list taflux/$name:$tag"
done
if [ -n "$check" ]; then
  echo "   The images of commit $tag are ready"
  exit 0
fi

echo "a. Connecting"
signed_in
[ "$(status "$NAME")" = ACTIVE ] || fail "The server $NAME is not running. Start it: bash deploy/infomaniak/start-app.sh"
host=$(note taflux_host)
[ -n "$host" ] || fail "The server $NAME does not say which name it has."
open_firewall
read_addresses
connect
missing=$(remote sudo taflux-app missing)
case $missing in *demo*) [ -n "$ids" ] || fail "There is no knowledge base yet. Add: --ids <file with the IDs of the persons>" ;; esac

echo "b. Files and images of commit $tag"
remote mkdir -p taflux-upload
# The settings for Docker Compose, and nothing that Git does not know or this
# list does not name: no .env, no knowledge base.
# Without the attributes macOS adds: the tar of Linux warns about each one.
(cd "$root" && COPYFILE_DISABLE=1 tar --no-xattrs -czf - compose.yaml docker/compose/compose.models-external.yaml \
  docker/compose/compose.idp.yaml docker/compose/compose.https.yaml \
  docker/compose/compose.inside-host-sign-in.yaml docker/haproxy docker/rpxy \
  deploy/infomaniak/app/compose.app.yaml deploy/infomaniak/app/server.sh) |
  remote 'cat >taflux-upload/files.tgz'
sum=""
if remote sudo taflux-app has "$tag"; then
  echo "   The images are there already"
else
  # shellcheck disable=SC2086 # a list of names without spaces
  docker save -o "$work/images.tar" $list
  sum=$(openssl dgst -sha256 -r "$work/images.tar" | cut -d' ' -f1)
  echo "   Copying $(($(wc -c <"$work/images.tar") / 1000000)) MB"
  start=$SECONDS
  # shellcheck disable=SC2016 # JavaScript, not the shell
  node -e 'const fs = require("node:fs"), file = process.argv[1], size = fs.statSync(file).size;
    let sent = 0, next = 10;
    fs.createReadStream(file).on("data", (part) => {
      sent += part.length;
      for (; next <= (sent * 100) / size; next += 10) console.error(`   ${next} %`);
    }).pipe(process.stdout);' "$work/images.tar" | remote 'cat >taflux-upload/images.tar'
  rm -f "$work/images.tar"
  echo "   done after $((SECONDS - start)) s"
fi
# The version there may be older than the way of calling it here.
remote 'mkdir -p taflux-upload/new && tar -xzf taflux-upload/files.tgz -C taflux-upload/new'
remote "sudo bash taflux-upload/new/deploy/infomaniak/app/server.sh install $tag $sum"
remote 'rm -rf taflux-upload/new'

case $missing in
  *secrets*)
    echo "c. Two secrets. They go to the server over SSH, and are kept only there"
    read -rsp "   Key of the AI Services (not shown): " ai_key
    echo
    read -rsp "   Secret of the client taflux-editor in Rauthy (not shown): " client_secret
    echo
    printf '%s\n%s\n' "$ai_key" "$client_secret" | remote sudo taflux-app secrets
    ;;
esac
case $missing in
  *demo*)
    echo "d. Creating the medium demo"
    remote sudo taflux-app demo <"$ids" | sed 's/^/   /'
    ;;
esac

echo "e. Starting taflux; the first time takes some minutes"
remote sudo taflux-app up
remote sudo taflux-app wait 600
wait_until yes 60 editor_answers -4 "$host" "$address" || fail "https://$host does not answer from here."
if [ -n "$DNS_TOKEN" ]; then publish_ipv6 "$host"; fi
echo "OK: https://$host answers, with commit $tag"
after=$(remote 'sed -n s/^SHUTDOWN_AFTER_MIN=//p /etc/taflux/app.conf')
if [ "$after" -gt 0 ]; then
  echo "The server switches itself off $after minutes after each start. Longer: bash deploy/infomaniak/extend-app.sh <hours>"
fi
echo "Finished for today: bash deploy/infomaniak/stop-app.sh"
