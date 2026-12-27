#!/bin/bash
# Opens the encrypted log of the sections agents received (ADR 0113).
#
#   bash scripts/open-delivery-log.sh <private key file> <folder or day file> […]
#
# Prints one JSON object per answer, oldest day first. Run it on a computer
# that is NOT the server: the private key must never be there.
#
# Needs only age (brew install age, apt install age) and openssl. Without
# this script: every line of a day file is one message, so
#   echo "<line>" | openssl base64 -d -A | age -d -i <private key file>
#
# A line that cannot be opened is named on stderr and skipped; the exit code
# is then 1. That is a line cut off by a crash or a full disk, or a line for
# another key.
set -euo pipefail

if [ $# -lt 2 ]; then
  echo "Usage: bash scripts/open-delivery-log.sh <private key file> <folder or day file> […]" >&2
  exit 2
fi
key=$1
shift
[ -r "$key" ] || { echo "The key file cannot be read: $key" >&2; exit 2; }
for tool in age openssl; do
  command -v "$tool" >/dev/null || { echo "$tool is missing (brew install age, or apt install age)" >&2; exit 2; }
done

files=()
for arg in "$@"; do
  if [ -d "$arg" ]; then
    for f in "$arg"/[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9].log; do
      [ -e "$f" ] && files+=("$f")
    done
  elif [ -r "$arg" ]; then
    files+=("$arg")
  else
    echo "Not found: $arg" >&2
    exit 2
  fi
done
[ ${#files[@]} -gt 0 ] || { echo "No day file (YYYY-MM-DD.log) found." >&2; exit 2; }

bad=0
for f in "${files[@]}"; do
  n=0
  # `|| [ -n "$line" ]`: the last line of a file may have no line break.
  while IFS= read -r line || [ -n "$line" ]; do
    n=$((n + 1))
    [ -n "$line" ] || continue
    if text=$(printf '%s' "$line" | openssl base64 -d -A 2>/dev/null | age -d -i "$key" 2>/dev/null); then
      printf '%s\n' "$text"
    else
      echo "Cannot be opened: $f, line $n" >&2
      bad=$((bad + 1))
    fi
  done <"$f"
done
if [ "$bad" -gt 0 ]; then
  echo "$bad line(s) could not be opened." >&2
  exit 1
fi
