#!/bin/bash
# Writes .env.team for the large demo «Ingenieurbüro» with Rauthy
# (05-demo-szenarien.md): random values, only for this demo.
# Run it in the project folder:
#   bash docs/getting-started-demo/umgebung-team.sh
# Must work with bash 3.2, the version macOS contains.
set -euo pipefail
fail() { echo "FEHLER: $*" >&2; exit 1; }
DATEI=.env.team
KEYS="$HOME/models/qwen3/api-keys.txt"
[ -f compose.yaml ] || fail "Bitte im Projektordner ausführen."
# The databases keep their first passwords: never replace the file.
[ ! -e "$DATEI" ] || fail "$DATEI gibt es schon, sie bleibt unverändert."
[ -s "$KEYS" ] || fail "$KEYS fehlt (Schlüssel der Suchmodelle, 00-vorbereitung.md)."
mkdir -p daten/team/sicherung
h() { openssl rand -hex "$1"; }
CLOUD="$(h 24)"
ENC_ID="$(h 4)"
umask 077
cat > "$DATEI" <<EOF
# Large demo with Rauthy. Demo values only, nothing productive.
POSTGRES_SUPER_PASSWORD=$(h 24)
TAFLUX_PG_CLOSED_PASSWORD=$(h 24)
TAFLUX_PG_CLOUD_PASSWORD=$CLOUD
TAFLUX_PG_INDEXER_PASSWORD=$(h 24)
TAFLUX_PG_AUTH_PASSWORD=$(h 24)
TAFLUX_INDEXER_TOKEN=$(h 32)
TAFLUX_INBOX_TOKEN=$(h 32)
BACKUP_CIPHER_PASS=$(h 32)
RESTIC_PASSWORD=$(h 32)
TAFLUX_MODEL_API_KEY=$(head -1 "$KEYS")
TAFLUX_GIT_AUTHOR_NAME=taflux Editor
TAFLUX_GIT_AUTHOR_EMAIL=editor@ingenieurbuero.test
TAFLUX_BUNDLE_DIR=./daten/team/bundle
TAFLUX_BACKUP_DIR=./daten/team/sicherung
BACKUP_TARGET=posix
BACKUP_PROFILE=sparse

# The cloud model may search (schema/trust-spaces.md of the demo allows it too)
TAFLUX_CLOUD_PROFILE=read-write
TAFLUX_CLOUD_PG_URL=postgres://taflux_cloud:$CLOUD@postgres-cloud:5432/taflux_cloud

# Sign-in via Rauthy. The secret comes from Rauthy in a later step.
TAFLUX_OIDC_DISCOVERY_URL=http://rauthy.localhost:8080/auth/v1/.well-known/openid-configuration
TAFLUX_OIDC_CLIENT_ID=taflux-editor
TAFLUX_OIDC_CLIENT_SECRET=noch-offen
TAFLUX_AUTH_SECRET=$(h 32)
RAUTHY_ADMIN_EMAIL=admin@localhost
RAUTHY_ADMIN_PASSWORD=Ta-$(h 12)
RAUTHY_SECRET_RAFT=$(h 16)
RAUTHY_SECRET_API=$(h 16)
RAUTHY_ENC_KEY=$ENC_ID/$(openssl rand -base64 32)
RAUTHY_ENC_KEY_ID=$ENC_ID
RAUTHY_API_KEY_SECRET=$(h 32)
EOF
echo "ANGELEGT: $DATEI mit $(grep -c '^[A-Z]' "$DATEI") Werten"
