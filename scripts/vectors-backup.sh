#!/bin/bash
# Backs up the vector cache of a Docker Compose deployment (the table
# cache.embeddings in the database taflux_closed), compressed and encrypted
# with age, to S3 or to the local file system. Restore with
# scripts/vectors-restore.sh. Why and how: docs/technical/guides/save-the-vectors.md.
#
#   AGE_RECIPIENT=age1… bash scripts/vectors-backup.sh                         # -> <repo>/backups/
#   AGE_RECIPIENT=age1… bash scripts/vectors-backup.sh /path/to/dir            # -> local directory
#   AGE_RECIPIENT=age1… bash scripts/vectors-backup.sh s3://<bucket>/<prefix>/ # -> S3
#
# The target is S3 when it matches s3://…, otherwise a local directory
# (created if missing). The file is named vectors-YYYY-MM-DD-vN.tsv.gz.age;
# N starts at 1 and counts up for each further backup to the same target on
# the same day.
#
# WHAT is saved: one line per vector (hash of the text sent to the model,
# model, preparation version, vector). No text of a section: the hash
# cannot be turned back into the text. The vectors themselves do say
# something about the texts, hence the encryption.
#
# Needs on this machine: docker, age (brew install age), gzip, and for S3
# targets the AWS CLI with credentials (aws configure; AWS_ENDPOINT_URL for
# an S3 other than Amazon's). TAFLUX_PG_CONTAINER names the PostgreSQL
# container when more than one service called postgres runs.
#
# Read-only: the database and the running services stay as they are.
set -euo pipefail

readonly SCRIPT_DIR=$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)
readonly REPO_ROOT=$(cd "$SCRIPT_DIR/.." && pwd)
readonly DEFAULT_BACKUP_DIR="$REPO_ROOT/backups"
readonly S3_TARGET_RE='^s3://[^/]+(/.*)?$'
readonly FILE_PREFIX="vectors"
readonly FILE_SUFFIX=".tsv.gz.age"

usage() {
  cat <<EOF
Usage: AGE_RECIPIENT=age1… bash scripts/vectors-backup.sh [TARGET]

TARGET  s3://<bucket>/<prefix>/  upload to S3
        <directory>              write to a local directory (created if missing)
        (omitted)                write to $DEFAULT_BACKUP_DIR

Options:
  -h, --help  show this help
EOF
}

case "${1:-}" in
  -h|--help) usage; exit 0 ;;
  -*) echo "Unknown option: $1" >&2; usage >&2; exit 2 ;;
esac
[ $# -le 1 ] || { usage >&2; exit 2; }

TARGET="${1:-$DEFAULT_BACKUP_DIR}"
if [[ $TARGET =~ $S3_TARGET_RE ]]; then
  TARGET_KIND="s3"
  [[ $TARGET == */ ]] || TARGET="$TARGET/"
else
  TARGET_KIND="fs"
  TARGET="${TARGET%/}"
fi

: "${AGE_RECIPIENT:?AGE_RECIPIENT is missing: the public key (age1…), see docs/technical/guides/save-the-vectors.md}"
REQUIRED_CMDS="docker age gzip"
[ "$TARGET_KIND" = "s3" ] && REQUIRED_CMDS="$REQUIRED_CMDS aws"
for cmd in $REQUIRED_CMDS; do
  command -v "$cmd" >/dev/null || { echo "Program missing: $cmd" >&2; exit 2; }
done

# The PostgreSQL of the deployment: the one container of the Compose
# service postgres, unless named.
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

# Lists the names of existing backups of the given day in the target.
list_existing() {
  local day=$1 f
  if [ "$TARGET_KIND" = "s3" ]; then
    # "aws s3 ls" exits 1 when nothing matches the prefix.
    aws s3 ls "${TARGET}${FILE_PREFIX}-${day}-v" | awk '{print $NF}' || true
  else
    for f in "$TARGET/${FILE_PREFIX}-${day}-v"*"$FILE_SUFFIX"; do
      [ -e "$f" ] && echo "${f##*/}"
    done
  fi
}

# Prints the next free version number for the given day (1 if none exists).
next_version() {
  local day=$1 max=0 name v
  local re="^${FILE_PREFIX}-${day}-v([0-9]+)\\.tsv\\.gz\\.age\$"
  while IFS= read -r name; do
    if [[ $name =~ $re ]]; then
      v=$((10#${BASH_REMATCH[1]}))
      if [ "$v" -gt "$max" ]; then max=$v; fi
    fi
  done < <(list_existing "$day")
  echo $((max + 1))
}

PG_CONTAINER=$(pg_container)
psql_closed() { docker exec -i "$PG_CONTAINER" psql -U postgres -d taflux_closed -X -v ON_ERROR_STOP=1 "$@"; }

echo "== Vectors in $PG_CONTAINER, database taflux_closed:"
psql_closed -tAc "SELECT count(*) || ' vectors, model ' || model || ', preparation ' || prep_version
                    FROM cache.embeddings GROUP BY model, prep_version ORDER BY model, prep_version"

if [ "$TARGET_KIND" = "fs" ]; then
  mkdir -p "$TARGET"
fi
DAY=$(date +%Y-%m-%d)
FILE_NAME="${FILE_PREFIX}-${DAY}-v$(next_version "$DAY")${FILE_SUFFIX}"

TMP_DIR=$(mktemp -d)
trap 'rm -rf "$TMP_DIR"' EXIT
# Unencrypted, the vectors only pass through the pipe; on disk they are
# encrypted.
psql_closed -c "COPY (SELECT input_hash, model, prep_version, vector::text
                        FROM cache.embeddings ORDER BY input_hash, model, prep_version)
                TO STDOUT" \
  | gzip | age -r "$AGE_RECIPIENT" -o "$TMP_DIR/$FILE_NAME"
echo "== encrypted: $(du -h "$TMP_DIR/$FILE_NAME" | cut -f1)"

if [ "$TARGET_KIND" = "s3" ]; then
  DESTINATION="$TARGET$FILE_NAME"
  aws s3 cp "$TMP_DIR/$FILE_NAME" "$DESTINATION"
else
  DESTINATION="$TARGET/$FILE_NAME"
  # Never overwrite: another backup may have taken the name meanwhile.
  [ ! -e "$DESTINATION" ] || { echo "Already exists, not overwritten: $DESTINATION" >&2; exit 1; }
  mv "$TMP_DIR/$FILE_NAME" "$DESTINATION"
fi
echo "== Done: $DESTINATION"