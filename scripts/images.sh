#!/bin/bash
# Names newer versions of the images of other projects.
#
#   bash scripts/images.sh
#
# The Dockerfiles and the Compose files name every image with its checksum, so
# every build uses the same one. The price: security updates no longer arrive
# by themselves. Run this once a month, and before a release.
#
# It only asks the registries and GitHub, and changes nothing. To update, replace the old
# line with the new one everywhere it stands, build and test:
# docs/technical/guides/update-the-dependencies.md#images.
#
# Exit status: 0 nothing newer, 1 something newer, 2 no answer about an image.
# Needs Docker with buildx, and curl. Must work with bash 3.2, the version macOS contains.
set -euo pipefail
cd "$(dirname "${BASH_SOURCE[0]}")/.."

digest() { docker buildx imagetools inspect "$1" --format '{{.Manifest.Digest}}' 2>/dev/null; }

# The version inside an image, from the variable its makers set in it.
version() {
  docker buildx imagetools inspect "$1" --format '{{json .Image}}' 2>/dev/null |
    grep -oE "$2=[0-9]+(\.[0-9]+)+" | head -n1 | cut -d= -f2
}

result=0
newer() { say "newer  $1" "       $2"; [ "$result" = 2 ] || result=1; }
silent() { say "?      $1" "       no answer for $2"; result=2; }
say() { printf '%s\n' "$@"; }

# Node.js, PostgreSQL and HAProxy: the newest of the same line (HAProxy: 3.4,
# which gets updates for years). A new line is a decision of its own.
follow() {
  local pinned=$1 moving=$2 variable=$3 now number
  if ! now=$(digest "$moving"); then
    silent "${pinned%@*}" "$moving"
  elif [ "$now" = "${pinned#*@}" ]; then
    say "ok     ${pinned%@*}"
  else
    number=$(version "$moving" "$variable") || number="<version>"
    newer "${pinned%@*}" "${moving%%:*}:$number-${moving#*-}@$now"
  fi
}

# The version a project marks as its latest release, without the «v». All of
# them publish on GitHub under the name of the image. Not the tag `latest` of
# the registry: it does not always point to the latest release.
release() {
  curl -sSfL --max-time 20 "https://api.github.com/repos/$1/releases/latest" 2>/dev/null |
    grep -oE '"tag_name": *"[^"]+"' | head -n1 | cut -d'"' -f4 | sed 's/^v//'
}

# llama.cpp has several releases a day, and an image for only some of them: the
# newest one with an image, from the latest release back to the version in use.
with_image() {
  local oldest=${2#b} number=${3#b} tries=0
  while [ "$number" -gt "$oldest" ] && [ "$tries" -lt 50 ]; do
    if digest "$1b$number" >/dev/null; then break; fi
    number=$((number - 1)) tries=$((tries + 1))
  done
  echo "b$number"
}

# The others: is there a later release, or was the same version built again?
compare() {
  local name=${1%@*} pinned=${1#*@} repository=${1#*/} latest now
  repository=${repository%%:*}
  local version=${name##*:} prefix=
  # llama.cpp: the release «b123» is the image «server-b123», if there is one.
  case "$version" in server-*) prefix=server- version=${version#server-} ;; esac
  if ! latest=$(release "$repository") || [ -z "$latest" ]; then
    silent "$name" "the releases of $repository"
    return
  fi
  # The project may mark an update of an older line as the latest.
  latest=$(printf '%s\n' "$version" "$latest" | sort -V | tail -n1)
  [ -z "$prefix" ] || latest=$(with_image "${name%:*}:$prefix" "$version" "$latest")
  if ! now=$(digest "${name%:*}:$prefix$latest"); then
    silent "$name" "${name%:*}:$prefix$latest"
  elif [ "$latest" != "$version" ]; then
    newer "$name" "${name%:*}:$prefix$latest@$now"
  elif [ "$now" != "$pinned" ]; then
    newer "$name" "$name@$now  (the same version, built again)"
  else
    say "ok     $name"
  fi
}

# The names contain no space.
# shellcheck disable=SC2013
for image in $(grep -hoE '[a-z0-9./-]+:[A-Za-z0-9._-]+@sha256:[0-9a-f]{64}' \
  Dockerfile docker/*/Dockerfile compose.yaml docker/compose/*.yaml | sort -u); do
  case "$image" in
    node:*) follow "$image" node:26-trixie-slim NODE_VERSION ;;
    postgres:*) follow "$image" postgres:18-trixie PG_VERSION ;;
    haproxy:*) follow "$image" haproxy:3.4-trixie HAPROXY_VERSION ;;
    *) compare "$image" ;;
  esac
done
exit "$result"
