#!/bin/bash
# Die fünf Prüfungen (docs/arbeitsweise.md §4) in einem Lauf.
# Aufruf aus dem Repository:  bash scripts/pruefungen.sh
# Startet die Test-Datenbank selbst (compose.dev.yaml) und setzt die
# TAFLUX_-Variablen für die Tests fest (siehe unten).
# Logs: /tmp/taflux-pruef/<Datum-Zeit>/<name>.log, je Lauf ein eigener
# Ordner; /tmp/taflux-pruef/letzter zeigt auf den neuesten. Bei einem Fehler nennt das Skript
# den Pfad zum Log und zeigt die Zeilen mit FAIL / Error daraus.
# Exit 0 nur, wenn Bau und alle fünf Prüfungen Exit 0 haben.
#
# ❯ grep -h -E "[0-9]+ (passed|failed)" /tmp/taflux-pruef/letzter/*.log | grep -v "Test Files"

set -u
cd "$(dirname "$0")/.." || exit 1

# Mac nicht schlafen lassen, solange das Skript läuft.
if command -v caffeinate >/dev/null 2>&1; then
  caffeinate -i -w $$ &
fi

# Test-Datenbank: das PostgreSQL aus docker/postgres (compose.dev.yaml,
# TEST.md §3.2). Läuft sie schon, tut der Befehl nichts.
echo "== Test-Datenbank (compose.dev.yaml) …"
if ! docker compose -f compose.dev.yaml up -d --wait; then
  echo "Test-Datenbank startet nicht. Läuft Docker?"
  exit 1
fi

# Feste Einstellungen für jeden Lauf (Nutzer, 2026-11-27). Anlass: Zwei
# Läufe am selben Tag hatten verschiedene TAFLUX_FTS_* aus der Shell und
# waren darum nicht vergleichbar. Sie überschreiben, was in der Shell steht.
# TAFLUX_MODEL_API_KEY brauchen nur die Prüf-Suchen (test:search-quality),
# nicht die fünf Prüfungen; die Anzeige unten lässt Schlüssel weg.
export TAFLUX_FTS_STOPWORDS=German
export TAFLUX_FTS_STEMMER=German
export TAFLUX_FTS_EXTRA_STOPWORDS="wer,was,wie,wo,für,über,würde,würden,können,müssen,dürfen,während"
export TAFLUX_TEST_PG_URL=postgres://postgres:test@127.0.0.1:55432/taflux_test
export TAFLUX_MODEL_API_KEY=$(cat ~/models/qwen3/api-keys.txt)

# Einstellungen der Suche aus der Shell wirken auf die Tests (Befund
# 2026-11-26). Darum stehen sie hier, damit man sie im Ergebnis sieht.
echo "== TAFLUX_-Variablen in dieser Shell:"
env | grep '^TAFLUX_' | grep -v -E 'KEY|TOKEN|PASSWORD|SECRET' | sed 's/^/   /' || true
env | grep -q '^TAFLUX_FTS_\|^TAFLUX_VECTOR_' && echo "   (Die Tests nehmen TAFLUX_FTS_* und TAFLUX_VECTOR_* mit.)"

# Je Lauf ein eigener Ordner (Nutzer, 2026-11-27). Bis dahin leerte jeder
# Start /tmp/taflux-pruef, und das Log eines roten Laufs war beim nächsten
# Lauf verloren, bevor jemand die Ursache lesen konnte. Die Ordner bleiben,
# bis der Mac neu startet (macOS leert /tmp dann).
LOGS=/tmp/taflux-pruef/$(date +%Y-%m-%d_%H-%M-%S)
mkdir -p "$LOGS"
ln -sfn "$LOGS" /tmp/taflux-pruef/letzter


fehler=0

lauf() {
  local name=$1; shift
  local log="$LOGS/$name.log"
  local start=$SECONDS
  echo "== $name: läuft …"
  pnpm "$@" >"$log" 2>&1
  local code=$?
  local dauer=$((SECONDS - start))
  if [ "$code" -eq 0 ]; then
    echo "== $name: EXIT 0 (${dauer} s)"
  else
    fehler=1
    echo "== $name: EXIT $code (${dauer} s)  ROT"
    echo "   Log: $log"
    grep -n -E "FAIL|✗|✘|✖|[[:space:]]error[[:space:]]|Error:|error TS|[0-9]+ failed" "$log" | head -20 | sed 's/^/   /'
  fi
  # Zahl der Tests (Vitest: «Tests  141 passed», Playwright: «134 passed»);
  # bei «pnpm -r» steht der Paketname vorne auf der Zeile.
  grep -h -E "[0-9]+ (passed|failed|flaky)" "$log" | grep -v "Test Files" | sed 's/^ */   /'
  return "$code"
}

if ! lauf build build; then
  echo "Bau rot, die Prüfungen laufen nicht. Log: $LOGS/build.log"
  exit 1
fi

lauf typecheck typecheck
lauf lint      lint
lauf test      test
lauf leak      test:leak
lauf e2e       --filter @taflux/editor test:e2e

echo
if [ "$fehler" -eq 0 ]; then
  echo "ALLE FÜNF GRÜN. Logs: $LOGS"
else
  echo "MINDESTENS EINE PRÜFUNG ROT. Logs: $LOGS"
fi
exit "$fehler"
