#!/bin/bash
# Runs one command and looks at its log every 10 seconds, instead of waiting
# blindly for its end (docs/arbeitsweise.md#tfx-64b85bd).
#
#   bash scripts/lauf-pruefen.sh <max seconds> <log file> <command> [args …]
#   bash scripts/lauf-pruefen.sh 400 /tmp/unit.log pnpm --filter @taflux/editor test
#
# It stops the command with everything it started at the first sign of an
# error in the log, and when the time is up: a run that is red after 20
# seconds would otherwise cost its full time.
#
# Exit code: that of the command; 1 after an error in the log; 124 when the
# time was up (as `timeout` has it); 2 when called wrongly.

set -u
if [ $# -lt 3 ] || ! [ "$1" -gt 0 ] 2>/dev/null; then
  echo "Aufruf: bash scripts/lauf-pruefen.sh <Sekunden> <Logdatei> <Befehl> [Argumente …]"
  exit 2
fi
max=$1
log=$2
shift 2

# Vitest (×, FAIL), Playwright (✘), TypeScript, pnpm; with `pnpm -r` the name
# of the package leads the line.
muster='^([^ ]+ [^ ]+: )? *(FAIL|×|✘) |error TS[0-9]+|ELIFECYCLE'

# A process group of its own, so that its children end with it.
set -m
"$@" >"$log" 2>&1 &
pid=$!
set +m

beenden() {
  kill -TERM -- "-$pid" 2>/dev/null
  for _ in 1 2 3 4 5; do
    kill -0 -- "-$pid" 2>/dev/null || return 0
    sleep 1
  done
  kill -KILL -- "-$pid" 2>/dev/null
}
trap 'beenden; exit 130' INT TERM

start=$SECONDS
while kill -0 "$pid" 2>/dev/null; do
  dauer=$((SECONDS - start))
  if grep -qE "$muster" "$log"; then
    beenden
    echo "FEHLER im Log nach ${dauer} s, abgebrochen. Log: $log"
    grep -nE -A 3 "$muster" "$log" | head -30
    exit 1
  fi
  if [ "$dauer" -ge "$max" ]; then
    beenden
    echo "ZEIT ABGELAUFEN (${max} s), abgebrochen. Log: $log"
    tail -n 15 "$log"
    exit 124
  fi
  # Every second whether it still runs, every ten whether its log is clean.
  for _ in 1 2 3 4 5 6 7 8 9 10; do
    kill -0 "$pid" 2>/dev/null || break
    [ $((SECONDS - start)) -ge "$max" ] && break
    sleep 1
  done
done

wait "$pid"
code=$?
echo "EXIT $code ($((SECONDS - start)) s). Log: $log"
if [ "$code" -ne 0 ]; then
  grep -nE -A 3 "$muster" "$log" | head -30
fi
grep -hE "[0-9]+ (passed|failed|flaky)" "$log" | tail -n 10
exit "$code"
