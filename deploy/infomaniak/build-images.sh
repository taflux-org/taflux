#!/bin/bash
# Builds the images of taflux for the server at Infomaniak, on this computer.
#
#   bash deploy/infomaniak/build-images.sh
#
# It builds the last commit, not the working folder: no .env, no knowledge
# base and no uncommitted change can get into an image. All tests run on the
# way; if one fails, there is no image. Stopped halfway, the next run goes on
# where Docker has finished a step.
#
# Building pg_search for another processor takes long. So the script keeps the
# PostgreSQL image in a file whose name contains the versions, and takes the
# extensions out of it next time. The versions stand in
# docker/postgres/Dockerfile. With another version there, no file fits: it
# builds once and keeps a new file. It never changes or deletes an old one.
#
# Settings:
#   TAFLUX_IMAGE_STORE  the folder for these files, default ../taflux-docker
#   TAFLUX_BUILD_LOG    the whole output, default /tmp/taflux-images.log
#
# Needs Docker with buildx. Must work with bash 3.2, the version macOS contains.
set -euo pipefail
cd "$(dirname "${BASH_SOURCE[0]}")/../.."

fail() { echo "ERROR: $*" >&2; exit 1; }
log=${TAFLUX_BUILD_LOG:-/tmp/taflux-images.log}
case $log in /*) ;; *) log=$PWD/$log ;; esac
store=${TAFLUX_IMAGE_STORE:-../taflux-docker}
here=$(pwd -P)/deploy/infomaniak/app
docker buildx version >/dev/null 2>&1 || fail "Docker with buildx is missing."
docker info >/dev/null 2>&1 || fail "Docker is not running."
: 2>/dev/null >"$log" || fail "Cannot write the log $log. Choose another one with TAFLUX_BUILD_LOG."
TAG=$(git rev-parse --short=12 HEAD)
export TAG HERE="$here" READY=""

images="postgres backup server editor-ui"
all_there() { for name in $images; do docker image inspect "taflux/$name:$TAG" >/dev/null 2>&1 || return 1; done; }
if all_there; then
  echo "OK: the images of commit $TAG exist already"
  exit 0
fi

work=$(mktemp -d "${TMPDIR:-/tmp}/taflux-images.XXXXXX")
unfinished=""
trap 'rm -rf "${work:?}"; [ -z "$unfinished" ] || rm -f "$unfinished"' EXIT
work=$(cd "$work" && pwd -P)
source=$work/source
mkdir "$source"
git archive HEAD | tar -x -C "$source"
[ -z "$(git status --porcelain)" ] || echo "Note: uncommitted changes are not part of the images."

minutes() { echo "$((($(date +%s) - $1) / 60)) min"; }
bake() {
  (cd "$source" && docker buildx bake --progress plain --allow "fs.read=$work" --allow "fs.read=$here" \
    -f "$here/images.hcl" "$@") 2>&1
}
build() {
  local what=$1 start
  shift
  start=$(date +%s)
  echo "$what"
  # The console gets the names of the steps, the log gets everything.
  if ! bake --load "$@" | tee -a "$log" |
    { grep --line-buffered -E '^#[0-9]+ \[[^]]*[0-9]+/[0-9]+\]' || true; } | cut -c1-110 | sed 's/^/   /'; then
    echo "   The last lines:"
    tail -n 25 "$log" | cut -c1-200 | sed 's/^/   /'
    fail "$what failed after $(minutes "$start"). The whole output: $log"
  fi
  echo "   done after $(minutes "$start")"
}

# One value of docker/postgres/Dockerfile.
arg() { sed -n "s/^ARG $1=//p" "$source/docker/postgres/Dockerfile" | head -n 1; }
PG_VERSION_WANTED=$(arg PG_IMAGE | sed 's/^postgres:\([0-9.]*\).*/\1/')
PGVECTOR_VERSION=$(arg PGVECTOR_VERSION)
PG_SEARCH_VERSION=$(arg PG_SEARCH_VERSION)
export PG_VERSION_WANTED PGVECTOR_VERSION PG_SEARCH_VERSION
for v in "$PG_VERSION_WANTED" "${PGVECTOR_VERSION#v}" "$PG_SEARCH_VERSION"; do
  [[ $v =~ ^[0-9]+(\.[0-9]+)+$ ]] || fail "Cannot read the versions in docker/postgres/Dockerfile: «$v»."
done
versions="PostgreSQL $PG_VERSION_WANTED, pgvector ${PGVECTOR_VERSION#v}, pg_search $PG_SEARCH_VERSION"
kept=$store/taflux-pg-amd64-$PG_VERSION_WANTED-${PGVECTOR_VERSION#v}-$PG_SEARCH_VERSION.tar.gz

# The checksum of the one image in a saved file; unpacks the file into $2.
unpack() {
  mkdir "$2" && tar -xzf "$1" -C "$2" 2>>"$log" || return 1
  digest=$(grep -oE '"digest":"sha256:[0-9a-f]{64}"' "$2/index.json" 2>/dev/null | cut -d'"' -f4)
  [ "$(echo "$digest" | grep -c .)" = 1 ]
}
# Sets READY if the image in this file has the versions wanted.
use() {
  local file=$1 answer folder
  [ -e "$file" ] || return 1
  [ -r "$file" ] || fail "No permission to read $file."
  folder=$work/$(basename "$file" .tar.gz)
  unpack "$file" "$folder" || fail "$file is damaged. Move it away, then a new one is built."
  READY=oci-layout://$folder@$digest
  if answer=$(bake _extensions); then return 0; fi
  echo "$answer" >>"$log"
  READY=""
  rm -rf "${folder:?}"
  # The words of postgres-ready.Dockerfile. Everything else is an error.
  grep -qE '^#[0-9]+ .*The ready image has [A-Za-z]' <<<"$answer" ||
    fail "Cannot check $file. The whole output: $log"
  return 1
}

begin=$(date +%s)
echo "Commit $TAG, for linux/amd64. The whole output: $log"
if use "$kept"; then
  echo "$versions: from $kept"
elif use "$store/taflux-pg-test-amd64.tar.gz"; then
  echo "$versions: from $store/taflux-pg-test-amd64.tar.gz"
else
  # Said now, and not after a long build.
  advice="Correct it, or choose another folder with TAFLUX_IMAGE_STORE."
  mkdir -p "$store" 2>>"$log" || fail "Cannot create the folder $store. $advice"
  unfinished=$(mktemp "$store/.taflux-pg-amd64.XXXXXX" 2>>"$log") || fail "No permission to write into $store. $advice"
  echo "$versions: no file in $store has them. They are built now, once, which takes long."
fi
build "1. PostgreSQL" postgres

if [ -n "$unfinished" ]; then
  echo "   Keeping it as $kept"
  # Before the tests: if one fails, this work is not lost.
  if docker save "taflux/postgres:$TAG" 2>>"$log" | gzip >"$unfinished" 2>>"$log" &&
    unpack "$unfinished" "$work/check" && chmod 0644 "$unfinished" && mv -n "$unfinished" "$kept" && [ ! -e "$unfinished" ]; then
    unfinished=""
  else
    echo "WARNING: The file could not be written (is the disk full?). The image is fine, but the next build may take long again. See $log" >&2
  fi
  rm -rf "${work:?}/check"
fi

build "2. Backup" backup
build "3. taflux and editor, with all tests" server editor-ui

echo "4. Checking"
for name in $images; do
  image=taflux/$name:$TAG
  platform=$(docker image inspect --format '{{.Os}}/{{.Architecture}}' "$image") || fail "$image is missing."
  [ "$platform" = linux/amd64 ] || fail "$image is built for $platform."
  echo "   $image  $(($(docker image inspect --format '{{.Size}}' "$image") / 1000000)) MB"
done
echo "OK: 4 images after $(minutes "$begin")"
