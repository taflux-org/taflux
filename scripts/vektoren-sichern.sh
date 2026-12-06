#!/bin/bash
# Saves the vector cache of a deployment with Docker Compose (the table
# cache.embeddings in the database taflux_closed), compressed and encrypted
# with age, to S3. Restore with scripts/vektoren-einspielen.sh.
# Why and how: docs/betrieb-container.md#tfx-6a395bb.
#
#   AGE_RECIPIENT=age1… bash scripts/vektoren-sichern.sh s3://<bucket>/<ordner>/
#
# WHAT is saved: one line per vector (hash of the text sent to the model,
# model, preparation version, vector). No text of a section: the hash
# cannot be turned back into the text. The vectors themselves do say
# something about the texts, hence the encryption.
#
# Needs on this machine: docker, age (brew install age) and the AWS CLI
# with credentials (aws configure; AWS_ENDPOINT_URL for an S3 other than
# Amazon's). TAFLUX_PG_CONTAINER names the PostgreSQL container when more
# than one service called postgres runs.
#
# Reads only: the database and the running services stay as they are.
set -euo pipefail

ZIEL="${1:-}"
case "$ZIEL" in
  s3://*/) ;;
  *) echo "Aufruf: AGE_RECIPIENT=age1… bash scripts/vektoren-sichern.sh s3://<bucket>/<ordner>/" >&2; exit 2 ;;
esac
: "${AGE_RECIPIENT:?AGE_RECIPIENT fehlt: der öffentliche Schlüssel (age1…), siehe docs/betrieb-container.md}"
for cmd in docker age aws gzip; do
  command -v "$cmd" >/dev/null || { echo "Programm fehlt: $cmd" >&2; exit 2; }
done

# The PostgreSQL of the deployment: the one container of the Compose
# service postgres, unless named.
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

echo "== Vektoren in $C, Datenbank taflux_closed:"
psql_closed -tAc "SELECT count(*) || ' Vektoren, Modell ' || model || ', Aufbereitung ' || prep_version
                    FROM cache.embeddings GROUP BY model, prep_version ORDER BY model, prep_version"

TMPD=$(mktemp -d)
trap 'rm -rf "$TMPD"' EXIT
DATEI="vektoren-$(date +%Y%m%d-%H%M).tsv.gz.age"
# Unencrypted, the vectors only pass through the pipe; on disk they are
# encrypted.
psql_closed -c "COPY (SELECT input_hash, model, prep_version, vector::text
                        FROM cache.embeddings ORDER BY input_hash, model, prep_version)
                TO STDOUT" \
  | gzip | age -r "$AGE_RECIPIENT" -o "$TMPD/$DATEI"
echo "== verschlüsselt: $(du -h "$TMPD/$DATEI" | cut -f1)"

aws s3 cp "$TMPD/$DATEI" "$ZIEL$DATEI"
echo "== Fertig: $ZIEL$DATEI"
