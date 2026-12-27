#!/bin/bash
# Backs up the encrypted log of the sections agents received (ADR 0113) into
# a restic repository of its own, with the same period as the log itself.
# Called by taflux-backup.sh in every run, before everything else.
#
# One snapshot holds one day file and carries its day as the tag
# day:YYYY-MM-DD. The day decides when it goes, not the age of the snapshot:
# a file backed up late (the computer was off) is not kept longer for it.
# Only a file that changed since its last snapshot gets a new one. The older
# snapshots of a day stay until its period is over: if somebody deletes
# lines on the server, they are still there.
#
# Runs as root: only taflux itself may read the files.
set -euo pipefail

ENVFILE="${TAFLUX_BACKUP_ENVFILE:-/etc/taflux-backup-env}"
SOURCE="${TAFLUX_DELIVERY_LOG_SOURCE:-/delivery-log}"
set -a; source "$ENVFILE"; set +a
export TZ=UTC

log() { echo "[taflux-backup] $(date -Is) delivery log: $*"; }

DAYS="${TAFLUX_DELIVERY_LOG_DAYS:-90}"
if ! [[ $DAYS =~ ^[1-9][0-9]{0,3}$ ]]; then
  log "TAFLUX_DELIVERY_LOG_DAYS must be a whole number, not '$DAYS'" >&2
  exit 1
fi
# Beside the repository of the knowledge base; in S3 below it, because a
# bucket of another name may not exist.
if [ "$BACKUP_TARGET" = "s3" ]; then
  export RESTIC_REPOSITORY="${RESTIC_REPOSITORY%/}/delivery-log"
else
  export RESTIC_REPOSITORY="${RESTIC_REPOSITORY%/}-delivery-log"
fi
# A cache of its own: the one of the knowledge base belongs to postgres.
export RESTIC_CACHE_DIR="${RESTIC_CACHE_DIR:-/tmp/restic-cache}-delivery-log"

shopt -s nullglob
files=("$SOURCE"/[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9].log)

# Exit code 10: there is no repository yet. Anything else (a wrong password,
# no connection) is an error and must not look like an empty one.
code=0
restic cat config >/dev/null 2>/tmp/delivery-log-restic.err || code=$?
if [ "$code" = 10 ]; then
  [ "${#files[@]}" -gt 0 ] || exit 0
  restic init --quiet
elif [ "$code" != 0 ]; then
  cat /tmp/delivery-log-restic.err >&2
  exit 1
fi
# Removes only locks left behind by a run that was stopped.
restic unlock --quiet

# The first day that is still kept, as in delivery-log.ts.
cutoff=$(date -d "-$DAYS days" +%F)
snapshots=$(restic snapshots --json)

for file in ${files[@]+"${files[@]}"}; do
  day=$(basename "$file" .log)
  [[ $day < $cutoff ]] && continue
  last=$(jq -r --arg tag "day:$day" \
    '[.[] | select(.tags // [] | index($tag)) | .time[0:19] + "Z" | fromdate] | max // 0' <<<"$snapshots")
  if [ "$(stat -c %Y "$file")" -ge "$last" ]; then
    restic backup --quiet --host taflux-backup --tag "day:$day" "$file"
    log "$day backed up"
  fi
done

mapfile -t old < <(jq -r --arg cutoff "day:$cutoff" \
  '.[] | select((.tags // [])[0] | . != null and startswith("day:") and . < $cutoff) | .id' <<<"$snapshots")
if [ "${#old[@]}" -gt 0 ]; then
  # --max-unused 0: by default, restic keeps some data nobody needs any more.
  restic forget --quiet --prune --max-unused 0 "${old[@]}"
  log "${#old[@]} snapshot(s) from before $cutoff deleted"
fi
