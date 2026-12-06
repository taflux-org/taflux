#!/bin/bash
# Loads vectors saved by scripts/vektoren-sichern.sh into the vector cache
# of a deployment with Docker Compose (table cache.embeddings in the
# database taflux_closed). Why and how: docs/betrieb-container.md#tfx-6a395bb.
#
#   bash scripts/vektoren-einspielen.sh s3://<bucket>/<ordner>/vektoren-<datum>.tsv.gz.age
#
# WHEN: with the index service stopped. It asks the cache once, at the
# start of a pass, which vectors are missing; a pass already running
# computes them anyway. The script refuses while the service runs. Then
# start the index service: it finds the vectors and asks the model only
# for texts that are new.
#
# WHAT it changes: it adds vectors, never replaces or removes one (a vector
# already there stays, ON CONFLICT DO NOTHING, as in the cache itself). A
# vector of another model or preparation is never used: the cache looks
# vectors up by model and preparation version.
#
# Needs on this machine: docker, age, the AWS CLI, and the age key file
# (AGE_IDENTITY, default ~/.config/taflux/vektoren-age.key).
# TAFLUX_PG_CONTAINER names the PostgreSQL container when more than one
# service called postgres runs.
set -euo pipefail

QUELLE="${1:-}"
case "$QUELLE" in
  s3://*.age) ;;
  *) echo "Aufruf: bash scripts/vektoren-einspielen.sh s3://<bucket>/<ordner>/vektoren-<datum>.tsv.gz.age" >&2; exit 2 ;;
esac
AGE_IDENTITY="${AGE_IDENTITY:-$HOME/.config/taflux/vektoren-age.key}"
[ -r "$AGE_IDENTITY" ] || { echo "Schlüsseldatei fehlt: $AGE_IDENTITY (AGE_IDENTITY)" >&2; exit 2; }
for cmd in docker age aws gzip; do
  command -v "$cmd" >/dev/null || { echo "Programm fehlt: $cmd" >&2; exit 2; }
done

# Fail-closed: a running index service would compute the vectors anyway.
running=$(docker ps --filter label=com.docker.compose.service=taflux-indexer --format '{{.Names}}')
if [ -n "$running" ]; then
  echo "Der Indexdienst läuft ($running). Zuerst anhalten, zum Beispiel: docker stop $running" >&2
  exit 2
fi

pg_container() {
  if [ -n "${TAFLUX_PG_CONTAINER:-}" ]; then echo "$TAFLUX_PG_CONTAINER"; return; fi
  local found
  found=$(docker ps --filter label=com.docker.compose.service=postgres --format '{{.Names}}')
  if [ "$(printf '%s\n' "$found" | grep -c .)" != 1 ]; then
    echo "Nicht genau ein Container des Dienstes postgres läuft (${found:-keiner}). TAFLUX_PG_CONTAINER setzen." >&2
    exit 2
  fi
  echo "$found"
}
C=$(pg_container)
psql_closed() { docker exec -i "$C" psql -U postgres -d taflux_closed -X -v ON_ERROR_STOP=1 "$@"; }

TMPD=$(mktemp -d)
trap 'rm -rf "$TMPD"' EXIT
aws s3 cp "$QUELLE" "$TMPD/vektoren.age"

# Not one query with CASE: PostgreSQL resolves the table name of the
# second branch even when the first one is taken.
vorher=0
if [ "$(psql_closed -tAc "SELECT to_regclass('cache.embeddings') IS NOT NULL")" = "t" ]; then
  vorher=$(psql_closed -tAc "SELECT count(*) FROM cache.embeddings")
fi

# One transaction: all vectors or none.
#  - The schema and the table belong to the index service's role
#    (SET ROLE), as when the service creates them; created by the
#    superuser, the service could not write into them.
#  - The table is the one the service creates (CachingEmbedder.init in
#    packages/retrieval/src/embedding-cache.ts; a test compares the two).
#  - The reading role taflux_closed gets no right on the cache, as in
#    ensureCacheSchema and CachingEmbedder.init; the service sets this
#    again at its start.
{
  cat <<'SQL'
BEGIN;
CREATE EXTENSION IF NOT EXISTS vector;
SET ROLE taflux_indexer;
CREATE SCHEMA IF NOT EXISTS cache;
REVOKE ALL ON SCHEMA cache FROM PUBLIC;
REVOKE ALL ON SCHEMA cache FROM taflux_closed;
CREATE TABLE IF NOT EXISTS cache.embeddings (
        input_hash text NOT NULL,
        model text NOT NULL,
        prep_version integer NOT NULL,
        vector halfvec NOT NULL,
        PRIMARY KEY (input_hash, model, prep_version)
      );
REVOKE ALL ON cache.embeddings FROM taflux_closed;
CREATE TEMP TABLE einspielen (input_hash text, model text, prep_version integer, vector text);
COPY einspielen FROM STDIN;
SQL
  age -d -i "$AGE_IDENTITY" "$TMPD/vektoren.age" | gunzip
  cat <<'SQL'
\.
INSERT INTO cache.embeddings (input_hash, model, prep_version, vector)
  SELECT input_hash, model, prep_version, vector::halfvec FROM einspielen
  ON CONFLICT DO NOTHING;
COMMIT;
SQL
} | psql_closed -q

nachher=$(psql_closed -tAc "SELECT count(*) FROM cache.embeddings")
echo "== Vektoren im Cache: vorher $vorher, jetzt $nachher"
psql_closed -tAc "SELECT count(*) || ' Vektoren, Modell ' || model || ', Aufbereitung ' || prep_version
                    FROM cache.embeddings GROUP BY model, prep_version ORDER BY model, prep_version"
echo "== Jetzt den Indexdienst starten."
