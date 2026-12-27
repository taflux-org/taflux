#!/bin/bash
# One backup run: $1 = auto | full | diff | incr.
#
#   auto  what cron calls every hour, and the entrypoint at start: decides
#         from the backups in the repo what is due (see below), so a run
#         missed while the computer slept is made up at the next hour.
#   full | diff | incr  forces a database backup of that type (by hand).
#
# Every run backs up two things:
#  1. the database (pgBackRest into the encrypted repo on /backups), if a
#     database backup is due — the index can be derived from the tree, but
#     restoring without a rebuild was asked for explicitly;
#  2. the source of truth, the bundle tree /bundle, as a restic snapshot
#     (always encrypted), on every run. With BACKUP_TARGET=s3 the pgBackRest
#     repo goes along as a directory — so the database backup is offsite
#     too, without the postgres container ever needing the network.
#     A snapshot made together with a database backup carries its label as
#     the tag db:<label>, so the two that belong together can be found.
#
# Before both, the encrypted log of what agents received goes into a
# repository of its own (delivery-log.sh, ADR 0113). If that fails, the rest
# still runs, and the run ends with exit code 1.
#
# What is due (BACKUP_PROFILE; times UTC). A "day" starts at 02:37, so the
# nightly backup is due once per day from 02:37 on, and a missed one is made
# at the next hourly run:
#   default  full when the last full is 7 days back (by day), otherwise
#            once a day diff, otherwise every hour incr.
#   sparse   full when the last full is BACKUP_RETENTION_FULL (30) days
#            back, otherwise once a day incr; no hourly database backup
#            (the WAL covers the time since the last backup).
# Expiry: pgBackRest after every backup (write-pgbackrest-conf.sh); restic
# after every full or daily backup (RESTIC_KEEP_*).
set -euo pipefail

MODE="${1:?usage: taflux-backup.sh auto|full|diff|incr}"
case "$MODE" in
  auto|full|diff|incr) ;;
  *) echo "Unknown run '$MODE' (auto, full, diff or incr)" >&2; exit 2 ;;
esac

# The postgres shell reads the environment (repo, passwords, retention)
# itself from /etc/taflux-backup-env: `su` does not pass it on reliably.
set -a; source /etc/taflux-backup-env; set +a

run_pg() {
  su -s /bin/bash postgres -c "set -a; source /etc/taflux-backup-env; set +a; $*"
}
log() { echo "[taflux-backup] $(date -Is) $*"; }

# One run at a time: a full backup may take longer than the hour until the
# next cron run, and the entrypoint's run may meet the first cron run.
exec 9>/tmp/taflux-backup.lock
if ! flock -n 9; then
  log "another run has not finished yet, skipping this one"
  exit 0
fi

DELIVERY_LOG_FAILED=0
/usr/local/bin/taflux-delivery-log-backup.sh || DELIVERY_LOG_FAILED=1

export TZ=UTC
readonly DAY_STARTS_AT="02:37"
readonly DAY_OFFSET=$(( (10#${DAY_STARTS_AT%:*} * 60 + 10#${DAY_STARTS_AT#*:}) * 60 ))

case "${BACKUP_PROFILE:-default}" in
  default) FULL_EVERY_DAYS=7; DAILY_TYPE=diff; HOURLY_TYPE=incr ;;
  sparse)  FULL_EVERY_DAYS="${BACKUP_RETENTION_FULL:-30}"; DAILY_TYPE=incr; HOURLY_TYPE="" ;;
  *) echo "Unknown BACKUP_PROFILE '${BACKUP_PROFILE}' (default or sparse)" >&2; exit 1 ;;
esac

# The backup day (as a day number) a moment in epoch seconds belongs to.
backup_day() { echo $(( ($1 - DAY_OFFSET) / 86400 )); }

# The repo's backups as JSON; an empty list if there is no stanza yet.
backups_json() {
  run_pg "pgbackrest --stanza=taflux --output=json info" 2>/dev/null \
    | jq -c '.[0].backup // []' 2>/dev/null || echo '[]'
}

# Stop time (epoch seconds) of the newest backup of the given types, 0 if none.
last_stop() {
  local types=$1
  jq -r --arg types "$types" \
    '[.[] | select(.type as $t | $types | split(",") | index($t)) | .timestamp.stop] | max // 0' \
    <<<"$BACKUPS"
}

TYPE=""
PRUNE=0
if [ "$MODE" = "auto" ]; then
  BACKUPS=$(backups_json)
  today=$(backup_day "$(date +%s)")
  last_full=$(last_stop full)
  last_daily=$(last_stop "full,$DAILY_TYPE")
  if [ "$last_full" = 0 ] || [ $(( today - $(backup_day "$last_full") )) -ge "$FULL_EVERY_DAYS" ]; then
    TYPE=full; PRUNE=1
  elif [ "$(backup_day "$last_daily")" -lt "$today" ]; then
    TYPE=$DAILY_TYPE; PRUNE=1
  else
    TYPE=$HOURLY_TYPE
  fi
else
  TYPE=$MODE
  [ "$TYPE" = "full" ] && PRUNE=1
fi

RESTIC_TAGS=""
if [ -n "$TYPE" ]; then
  log "pgbackrest --type=$TYPE (profile ${BACKUP_PROFILE:-default})"
  run_pg "pgbackrest --stanza=taflux --type=$TYPE backup"
  BACKUPS=$(backups_json)
  label=$(jq -r 'max_by(.timestamp.stop) | .label // empty' <<<"$BACKUPS")
  [ -n "$label" ] && RESTIC_TAGS="--tag db:$label"
else
  log "no database backup due (profile ${BACKUP_PROFILE:-default})"
fi

SOURCES="/bundle"
if [ "$BACKUP_TARGET" = "s3" ]; then
  SOURCES="$SOURCES /backups/pgbackrest"
fi
log "restic backup $SOURCES $RESTIC_TAGS"
run_pg "restic backup --no-scan $RESTIC_TAGS $SOURCES"

if [ "$PRUNE" = 1 ]; then
  # A keep value of 0 means: no such rule. Grouped by path only, not by
  # host: snapshots from before the fixed host name (a random one per
  # container) fall under the same rules.
  KEEP=""
  [ "${RESTIC_KEEP_HOURLY:-0}" -gt 0 ] && KEEP="$KEEP --keep-hourly $RESTIC_KEEP_HOURLY"
  [ "${RESTIC_KEEP_DAILY:-0}" -gt 0 ] && KEEP="$KEEP --keep-daily $RESTIC_KEEP_DAILY"
  [ "${RESTIC_KEEP_WEEKLY:-0}" -gt 0 ] && KEEP="$KEEP --keep-weekly $RESTIC_KEEP_WEEKLY"
  if [ -n "$KEEP" ]; then
    log "restic forget/prune$KEEP"
    run_pg "restic forget --prune --group-by paths$KEEP"
  fi
fi
if [ "$DELIVERY_LOG_FAILED" = 1 ]; then
  log "done (${TYPE:-bundle only}), but the delivery log was NOT backed up (see above)"
  exit 1
fi
log "done (${TYPE:-bundle only})"
