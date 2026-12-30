#!/bin/bash
# Loads vectors saved by scripts/vectors-backup.sh into the vector cache of a
# Docker Compose deployment (table cache.embeddings in the database
# taflux_closed). Why and how: docs/technical/guides/save-the-vectors.md.
#
#   bash scripts/vectors-restore.sh                                        # newest in <repo>/backups/
#   bash scripts/vectors-restore.sh /path/to/vectors-2026-12-07-v1.tsv.gz.age
#   bash scripts/vectors-restore.sh s3://<bucket>/<prefix>/vectors-2026-12-07-v1.tsv.gz.age
#
# The source is S3 when it matches s3://….age, otherwise a local file.
# Without a source, the newest backup in <repo>/backups/ is used (latest
# date, then highest version).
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
# Needs on this machine: docker, age, gzip, the age key file (AGE_IDENTITY,
# default ~/.config/taflux/vektoren-age.key), and for S3 sources the AWS
# CLI. TAFLUX_PG_CONTAINER names the PostgreSQL container when more than one
# service called postgres runs.
set -euo pipefail

readonly SCRIPT_DIR=$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)
readonly REPO_ROOT=$(cd "$SCRIPT_DIR/.." && pwd)
readonly DEFAULT_BACKUP_DIR="$REPO_ROOT/backups"
readonly S3_SOURCE_RE='^s3://[^/]+/.+\.age$'
readonly BACKUP_NAME_RE='^vectors-([0-9]{4}-[0-9]{2}-[0-9]{2})-v([0-9]+)\.tsv\.gz\.age$'

usage() {
  cat <<EOF
Usage: bash scripts/vectors-restore.sh [SOURCE]

SOURCE  s3://<bucket>/<prefix>/<file>.age  download from S3
        <file>.age                         read a local file
        (omitted)                          newest backup in $DEFAULT_BACKUP_DIR

Environment:
  AGE_IDENTITY         age key file (default ~/.config/taflux/vektoren-age.key)
  TAFLUX_PG_CONTAINER  PostgreSQL container, if more than one postgres runs

Options:
  -h, --help  show this help
EOF
}

# Prints the newest backup in a directory (latest date, then highest
# version), or nothing if there is none.
latest_backup() {
  local dir=$1 best="" best_key="" f name key
  for f in "$dir"/vectors-*.tsv.gz.age; do
    [ -f "$f" ] || continue
    name=${f##*/}
    [[ $name =~ $BACKUP_NAME_RE ]] || continue
    key=$(printf '%s-%08d' "${BASH_REMATCH[1]}" "$((10#${BASH_REMATCH[2]}))")
    if [ -z "$best_key" ] || [[ $key > $best_key ]]; then
      best_key=$key
      best=$f
    fi
  done
  printf '%s' "$best"
}

case "${1:-}" in
  -h|--help) usage; exit 0 ;;
  -*) echo "Unknown option: $1" >&2; usage >&2; exit 2 ;;
esac
[ $# -le 1 ] || { usage >&2; exit 2; }

SOURCE="${1:-}"
if [ -z "$SOURCE" ]; then
  SOURCE=$(latest_backup "$DEFAULT_BACKUP_DIR")
  [ -n "$SOURCE" ] || { echo "No backup found in $DEFAULT_BACKUP_DIR" >&2; usage >&2; exit 2; }
  echo "== Newest backup: $SOURCE"
fi
if [[ $SOURCE =~ $S3_SOURCE_RE ]]; then
  SOURCE_KIND="s3"
else
  SOURCE_KIND="fs"
  case "$SOURCE" in
    *.age) ;;
    *) echo "Not an age-encrypted backup (*.age): $SOURCE" >&2; usage >&2; exit 2 ;;
  esac
  [ -r "$SOURCE" ] || { echo "File not found or not readable: $SOURCE" >&2; exit 2; }
fi

AGE_IDENTITY="${AGE_IDENTITY:-$HOME/.config/taflux/vektoren-age.key}"
[ -r "$AGE_IDENTITY" ] || { echo "Key file missing: $AGE_IDENTITY (AGE_IDENTITY)" >&2; exit 2; }
REQUIRED_CMDS="docker age gzip"
[ "$SOURCE_KIND" = "s3" ] && REQUIRED_CMDS="$REQUIRED_CMDS aws"
for cmd in $REQUIRED_CMDS; do
  command -v "$cmd" >/dev/null || { echo "Program missing: $cmd" >&2; exit 2; }
done

# Fail-closed: a running index service would compute the vectors anyway.
running=$(docker ps --filter label=com.docker.compose.service=taflux-indexer --format '{{.Names}}')
if [ -n "$running" ]; then
  echo "The index service is running ($running). Stop it first, for example: docker stop $running" >&2
  exit 2
fi

pg_container() {
  if [ -n "${TAFLUX_PG_CONTAINER:-}" ]; then echo "$TAFLUX_PG_CONTAINER"; return; fi
  local found
  found=$(docker ps --filter label=com.docker.compose.service=postgres --format '{{.Names}}')
  if [ "$(printf '%s\n' "$found" | grep -c .)" != 1 ]; then
    echo "Not exactly one container of the service postgres is running (${found:-none}). Set TAFLUX_PG_CONTAINER." >&2
    exit 2
  fi
  echo "$found"
}
PG_CONTAINER=$(pg_container)
psql_closed() { docker exec -i "$PG_CONTAINER" psql -U postgres -d taflux_closed -X -v ON_ERROR_STOP=1 "$@"; }

TMP_DIR=$(mktemp -d)
trap 'rm -rf "$TMP_DIR"' EXIT
if [ "$SOURCE_KIND" = "s3" ]; then
  ENCRYPTED_FILE="$TMP_DIR/vectors.age"
  aws s3 cp "$SOURCE" "$ENCRYPTED_FILE"
else
  ENCRYPTED_FILE="$SOURCE"
fi

# Not one query with CASE: PostgreSQL resolves the table name of the
# second branch even when the first one is taken.
count_before=0
if [ "$(psql_closed -tAc "SELECT to_regclass('cache.embeddings') IS NOT NULL")" = "t" ]; then
  count_before=$(psql_closed -tAc "SELECT count(*) FROM cache.embeddings")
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
CREATE TEMP TABLE vectors_import (input_hash text, model text, prep_version integer, vector text);
COPY vectors_import FROM STDIN;
SQL
  age -d -i "$AGE_IDENTITY" "$ENCRYPTED_FILE" | gunzip
  cat <<'SQL'
\.
INSERT INTO cache.embeddings (input_hash, model, prep_version, vector)
  SELECT input_hash, model, prep_version, vector::halfvec FROM vectors_import
  ON CONFLICT DO NOTHING;
COMMIT;
SQL
} | psql_closed -q

count_after=$(psql_closed -tAc "SELECT count(*) FROM cache.embeddings")
echo "== Vectors in cache: before $count_before, now $count_after"
psql_closed -tAc "SELECT count(*) || ' vectors, model ' || model || ', preparation ' || prep_version
                    FROM cache.embeddings GROUP BY model, prep_version ORDER BY model, prep_version"
echo "== Now start the index service."