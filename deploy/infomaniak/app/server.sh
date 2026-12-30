#!/bin/bash
# taflux-app: runs taflux on the inside server. deploy-app.sh calls it over
# SSH, systemd at every start. Installed as /usr/local/sbin/taflux-app.
#
#   taflux-app compose …       docker compose with all files, e.g. `compose ps`
#   taflux-app up              start, or take over what has changed
#   taflux-app missing         what is still needed: `secrets`, `demo`
#   taflux-app install <tag> <sha256>   take over files and images
#   taflux-app has <tag>       are the images of this commit here?
#   taflux-app secrets         two secrets from stdin; it creates the others
#   taflux-app demo            create the medium demo; the IDs from stdin
#   taflux-app wait            wait until the editor answers
set -euo pipefail

# shellcheck source=/dev/null
. /etc/taflux/app.conf
DATA=/srv/taflux
APP=/opt/taflux
UPLOAD=/home/debian/taflux-upload
SECRETS=$DATA/app.env
RUN_AS=taflux
RUN_AS_UID=2000
TAFLUX_UID=$((200000 + 10001 - 1))

fail() { echo "ERROR: $*" >&2; exit 1; }
[ "$(id -u)" = 0 ] || fail "Run it with sudo."
# Not in the home of the operator, which the user who runs Docker cannot read.
cd /
# An empty folder in place of the volume would look like a new installation.
mountpoint -q "$DATA" || fail "The volume is not mounted at $DATA."
docker() {
  runuser -u "$RUN_AS" -- env HOME="/home/$RUN_AS" XDG_RUNTIME_DIR="/run/user/$RUN_AS_UID" \
    DOCKER_HOST="unix:///run/user/$RUN_AS_UID/docker.sock" docker "$@"
}
wait_for() {
  local limit=$1 start=$SECONDS
  shift
  until "$@" >/dev/null 2>&1; do
    [ $((SECONDS - start)) -lt "$limit" ] || return 1
    sleep 5
  done
}
compose() {
  cd "$APP"
  docker compose --project-name taflux --project-directory "$APP" \
    --env-file "$SECRETS" --env-file "$APP/host.env" \
    -f compose.yaml -f docker/compose/compose.models-external.yaml \
    -f docker/compose/compose.idp.yaml -f docker/compose/compose.https.yaml \
    -f docker/compose/compose.inside-host-sign-in.yaml -f compose.app.yaml "$@"
}
tag() { cat "$APP/tag" 2>/dev/null || true; }
has_images() {
  local name
  for name in postgres backup server editor-ui; do docker image inspect "taflux/$name:$1" >/dev/null 2>&1 || return 1; done
}
missing() {
  [ -s "$SECRETS" ] || echo secrets
  [ -d "$DATA/bundle/.git" ] || echo demo
}
# Not secret. Written anew at every start, because the identity provider may
# have another address then.
write_host_env() {
  local idp
  idp=$(getent ahostsv4 "$IDP_HOST" | awk 'NR == 1 { print $1 }') || true
  [ -n "$idp" ] || idp=$(sed -n 's/^TAFLUX_IDP_ADDRESS=//p' "$APP/host.env" 2>/dev/null || true)
  [ -n "$idp" ] || fail "$IDP_HOST has no IPv4 address in the DNS."
  cat >"$APP/host.env" <<EOS
TAFLUX_TAG=$(tag)
TAFLUX_APP_DATA=$DATA
TAFLUX_BUNDLE_DIR=$DATA/bundle
TAFLUX_BACKUP_DIR=$DATA/backups
BACKUP_PROFILE=sparse
TAFLUX_HTTPS_HOST=$HOST
TAFLUX_HTTPS_DIR=$DATA/https
TAFLUX_CLOUD_CA_DIR=$DATA/https/ca
TAFLUX_HTTPS_BIND_EDITOR=0.0.0.0
TAFLUX_HTTPS_BIND_LOCAL=0.0.0.0
TAFLUX_HTTPS_PORT_EDITOR=443
TAFLUX_EDITOR_PUBLIC_URL=https://$HOST
TAFLUX_IDP_HOST=$IDP_HOST
TAFLUX_IDP_ADDRESS=$idp
TAFLUX_IDP_PORT=443
TAFLUX_IDP_ISSUER=$IDP_HOST/auth/v1
TAFLUX_OIDC_DISCOVERY_URL=https://$IDP_HOST/auth/v1/.well-known/openid-configuration
TAFLUX_GIT_AUTHOR_NAME=taflux
TAFLUX_GIT_AUTHOR_EMAIL=editor@taflux.invalid
TAFLUX_MODELS_EXTERNAL_HOST=api.infomaniak.com
TAFLUX_EMBED_EXTERNAL_PATH=/2/ai/$AI_PRODUCT/openai/v1/embeddings
TAFLUX_EMBED_EXTERNAL_MODEL=Qwen/Qwen3-Embedding-8B
TAFLUX_EMBED_EXTERNAL_DIMENSION=4096
TAFLUX_RERANK_EXTERNAL_PATH=/2/ai/$AI_PRODUCT/cohere/v2/rerank
TAFLUX_RERANK_EXTERNAL_MODEL=Qwen/Qwen3-Reranker-0.6B
EOS
}
answers_at() { curl -fsS -m 5 --resolve "$HOST:443:$1" "https://$HOST/health"; }
answers() {
  answers_at 127.0.0.1 || answers_at "$(ip -4 route get 1.1.1.1 | sed -n 's/.* src \([0-9.]*\).*/\1/p')"
}

command=${1:-}
[ $# -eq 0 ] || shift
case $command in
  compose) compose "$@" ;;

  missing) missing ;;

  has) has_images "${1:?tag}" ;;

  install)
    new=${1:?tag} sum=${2:-}
    [[ $new =~ ^[0-9a-f]{7,40}$ ]] || fail "Unexpected tag."
    if [ -n "$sum" ]; then
      [ "$(sha256sum "$UPLOAD/images.tar" | cut -d' ' -f1)" = "$sum" ] ||
        fail "The images were damaged on the way. Run the script again."
      docker load -q <"$UPLOAD/images.tar"
      rm -f "$UPLOAD/images.tar"
    fi
    has_images "$new" || fail "The images of $new are missing."
    rm -rf "$APP/new"
    mkdir "$APP/new"
    tar -xzf "$UPLOAD/files.tgz" -C "$APP/new" --no-same-owner
    # `docker/` holds nothing but these settings; an old file must not stay.
    rm -rf "$APP/docker"
    mv "$APP/new/docker" "$APP/docker"
    # The same for Compose files that used to be here.
    rm -f "${APP:?}/"compose*.yaml
    install -m 0644 "$APP/new/compose.yaml" "$APP/new/deploy/infomaniak/app/compose.app.yaml" "$APP/"
    install -m 0755 "$APP/new/deploy/infomaniak/app/server.sh" /usr/local/sbin/taflux-app.new
    mv /usr/local/sbin/taflux-app.new /usr/local/sbin/taflux-app
    chmod -R a+rX "$APP/docker"
    rm -rf "$APP/new" "$UPLOAD/files.tgz"
    echo "$new" >"$APP/tag"
    ;;

  secrets)
    [ ! -s "$SECRETS" ] || fail "There are secrets already. Nothing changed."
    # With other passwords, nobody would get into the database any more.
    [ -z "$(ls -A "$DATA/pgdata")" ] || fail "There is a database on the volume, but not its passwords. Nothing changed."
    IFS= read -r ai_key
    IFS= read -r client_secret
    for v in "$ai_key" "$client_secret"; do
      [[ -n $v && $v != *[\'[:space:]]* ]] || fail "A secret is empty, or contains a space or an apostrophe."
    done
    (
      umask 077
      {
        # In single quotes, Docker Compose takes every character as it is.
        echo "TAFLUX_MODELS_EXTERNAL_API_KEY='$ai_key'"
        echo "TAFLUX_OIDC_CLIENT_SECRET='$client_secret'"
        # The last three belong to services that do not run here; Compose
        # asks for them all the same.
        for name in POSTGRES_SUPER_PASSWORD TAFLUX_PG_CLOSED_PASSWORD TAFLUX_PG_INDEXER_PASSWORD \
          TAFLUX_PG_AUTH_PASSWORD TAFLUX_INDEXER_TOKEN TAFLUX_AUTH_SECRET BACKUP_CIPHER_PASS RESTIC_PASSWORD \
          TAFLUX_PG_CLOUD_PASSWORD TAFLUX_INBOX_TOKEN TAFLUX_MODEL_API_KEY; do
          echo "$name=$(openssl rand -hex 32)"
        done
      } >"$SECRETS.new"
    )
    chown "$RUN_AS:$RUN_AS" "$SECRETS.new"
    chmod 0400 "$SECRETS.new"
    mv "$SECRETS.new" "$SECRETS"
    ;;

  demo)
    [ -z "$(ls -A "$DATA/bundle")" ] || fail "There is a knowledge base already. Nothing changed."
    # Not in /run: Docker without root sees a copy of that folder.
    ids=$(mktemp "$DATA/.ids.XXXXXX")
    trap 'rm -f "$ids"' EXIT
    cat >"$ids"
    chmod 0644 "$ids"
    # Beside it first: an interrupted attempt must not look like a finished one.
    rm -rf "${DATA:?}/bundle.new"
    install -d -m 0750 -o "$TAFLUX_UID" -g "$TAFLUX_UID" "$DATA/bundle.new"
    docker run --rm -i --network none --cap-drop ALL -v "$DATA/bundle.new:/bundle" -v "$ids:/ids.yaml:ro" \
      "taflux/server:$(tag)" bash -s <<'EOS'
set -euo pipefail
node packages/mcp-server/dist/bin/taflux.js demo init /bundle --size medium --ids /ids.yaml
# The consent of the operator that every text may go to the models at the
# provider (ADR 0120). Without it, taflux does not start.
spaces=/bundle/schema/trust-spaces.md
awk '{ print } /^    max_classification: secret$/ { print "    embedder: external\n    reranker: external" }' "$spaces" >/tmp/spaces
grep -q '^    embedder: external$' /tmp/spaces
cat /tmp/spaces >"$spaces"
git -C /bundle -c user.name="taflux setup" -c user.email=setup@taflux.invalid \
  commit -q -m "Allow the models at the provider (ADR 0120)" -- schema/trust-spaces.md
EOS
    rmdir "$DATA/bundle"
    mv "$DATA/bundle.new" "$DATA/bundle"
    ;;

  up)
    if [ -z "$(tag)" ] || [ -n "$(missing)" ]; then
      echo "Nothing to start yet: deploy-app.sh has not finished."
      exit 0
    fi
    wait_for 180 docker info || fail "Docker does not start."
    write_host_env
    compose up -d --quiet-pull --remove-orphans
    ;;

  wait)
    if ! wait_for "${1:-300}" answers; then
      compose ps --all --format '{{.Service}}: {{.Status}}'
      fail "The editor does not answer."
    fi
    ;;

  *) fail "Unknown command: ${command:-none}. See the head of $0." ;;
esac
