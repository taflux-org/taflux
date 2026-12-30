#!/bin/bash
# The five checks (docs/technical/guides/run-tests.md) in one run.
# Run from the repository:  bash scripts/checks.sh
# Starts the test database itself (compose.dev.yaml) and fixes the
# TAFLUX_ variables for the tests (see below).
# Logs: /tmp/taflux-checks/<date-time>/<name>.log, one folder per run;
# /tmp/taflux-checks/latest points to the newest. On a failure the script
# names the path to the log and shows its lines with FAIL / Error.
# How long each test file and test took: test-durations.log in the same
# folder (scripts/test-durations.mjs).
# Exit 0 only when the build and all five checks exit 0.
#
# All numbers of tests at a glance:
#   grep -h -E "[0-9]+ (passed|failed)" /tmp/taflux-checks/latest/*.log | grep -v "Test Files"

set -u
cd "$(dirname "$0")/.." || exit 1

# Keep the Mac from sleeping while the script runs.
if command -v caffeinate >/dev/null 2>&1; then
  caffeinate -i -w $$ &
fi

# Test database: the PostgreSQL from docker/postgres (compose.dev.yaml,
# TEST.md). If it is already running, the command does nothing.
echo "== test database (compose.dev.yaml) …"
if ! docker compose -f docker/compose/compose.dev.yaml up -d --wait; then
  echo "The test database does not start. Is Docker running?"
  exit 1
fi

# An aborted run leaves its test databases behind (names as in
# packages/retrieval/src/testing.ts, freshTestDatabase). They take disk space.
# The script only names the command: another run may be using them right now.
leftover=$(docker compose -f docker/compose/compose.dev.yaml exec -T postgres psql -U postgres -tAF ' ' -c "
  SELECT count(*), pg_size_pretty(coalesce(sum(pg_database_size(oid)), 0))
  FROM pg_database WHERE datname ~ '^taflux_.*_[0-9]+_[0-9]+_[a-z0-9]+\$'" 2>/dev/null)
if [ "${leftover%% *}" -gt 5 ] 2>/dev/null; then
  echo "== NOTE: ${leftover%% *} test databases of aborted runs are still there (${leftover#* })."
  echo "   Throw them away when no other test is running (the demos are not affected):"
  echo "   docker compose -f docker/compose/compose.dev.yaml down -v"
fi

# Fixed settings for every run: with different TAFLUX_FTS_* from the shell,
# two runs are not comparable. They override what the shell has.
# TAFLUX_MODEL_API_KEY is needed only by the test searches
# (test:search-quality), not by the five checks; the display below leaves
# keys out.
export TAFLUX_FTS_STOPWORDS=German
export TAFLUX_FTS_STEMMER=German
export TAFLUX_FTS_EXTRA_STOPWORDS="wer,was,wie,wo,für,über,würde,würden,können,müssen,dürfen,während"
export TAFLUX_TEST_PG_URL=postgres://postgres:test@127.0.0.1:55432/taflux_test
export TAFLUX_MODEL_API_KEY=$(cat ~/models/qwen3/api-keys.txt)

# Search settings from the shell act on the tests. So they are shown here,
# to be seen in the result.
echo "== TAFLUX_ variables in this shell:"
env | grep '^TAFLUX_' | grep -v -E 'KEY|TOKEN|PASSWORD|SECRET' | sed 's/^/   /' || true
env | grep -q '^TAFLUX_FTS_\|^TAFLUX_VECTOR_' && echo "   (TAFLUX_FTS_* and TAFLUX_VECTOR_* act on the tests.)"

# One folder per run, so the log of a red run is not lost at the next
# start before anyone could read the cause. The folders stay until the Mac
# restarts (macOS empties /tmp then).
LOGS=/tmp/taflux-checks/$(date +%Y-%m-%d_%H-%M-%S)
mkdir -p "$LOGS"
ln -sfn "$LOGS" /tmp/taflux-checks/latest

failed=0

check() {
  local name=$1; shift
  local log="$LOGS/$name.log"
  local start=$SECONDS
  echo "== $name: running …"
  pnpm "$@" >"$log" 2>&1
  local code=$?
  local took=$((SECONDS - start))
  if [ "$code" -eq 0 ]; then
    echo "== $name: EXIT 0 (${took} s)"
  else
    failed=1
    echo "== $name: EXIT $code (${took} s)  FAILED"
    echo "   Log: $log"
    grep -n -E "FAIL|✗|✘|✖|[[:space:]]error[[:space:]]|Error:|error TS|[0-9]+ failed" "$log" | head -20 | sed 's/^/   /'
  fi
  # The number of tests (Vitest: «Tests  141 passed», Playwright:
  # «134 passed»); with «pnpm -r» the package name leads the line.
  grep -h -E "[0-9]+ (passed|failed|flaky)" "$log" | grep -v "Test Files" | sed 's/^ */   /'
  return "$code"
}

if ! check build build; then
  echo "The build failed, so the checks do not run. Log: $LOGS/build.log"
  exit 1
fi

check typecheck typecheck
check lint      lint
# Every package runs, also after a red one (--no-bail): one run then shows all
# failures. The report of each package holds the time of every test.
rm -f packages/*/.vitest/durations.json
check test      -r --no-bail run test \
  --reporter=default --reporter=json --outputFile.json=.vitest/durations.json
node scripts/test-durations.mjs "$LOGS" || echo "   The durations could not be read; this does not change the result."
# The leak tests have just run in `test`: their result is read from its report,
# instead of running them again. A file that is missing there counts as failed.
check leak      test:leak --report "$LOGS/durations-mcp-server.json"
check e2e       --filter @taflux/editor test:e2e

echo
if [ "$failed" -eq 0 ]; then
  echo "ALL FIVE PASSED. Logs: $LOGS"
else
  echo "AT LEAST ONE CHECK FAILED. Logs: $LOGS"
fi
exit "$failed"
