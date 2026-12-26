#!/bin/bash
# Starts the model servers (llama-server) by themselves after a restart: with
# launchd on a Mac, with systemd on Linux. Why and how:
# docs/technical/guides/run-the-models-on-a-mac.md and
# docs/technical/guides/run-the-models-on-linux.md.
#
#   bash scripts/models.sh install               # all three models
#   bash scripts/models.sh install embedding     # only the ones named
#   bash scripts/models.sh status
#   bash scripts/models.sh stop                  # frees the memory for now
#   bash scripts/models.sh start                 # again, after `stop`
#   bash scripts/models.sh uninstall             # no automatic start any more
#
# Every command takes the names of single models, as `install` does.
#
# The models: embedding (port 8081), reranker (8082), suggestions (8083).
# `install` can be repeated, for example after a change of a setting below.
# `stop` keeps the automatic start: after a restart of the computer, the
# models run again. `uninstall` removes it; the files and the key stay.
#
# Settings, read by `install`:
#   TAFLUX_MODELS_DIR     folder of the model files and api-keys.txt,
#                         default ~/models/qwen3
#   TAFLUX_RERANKER_FILE  file of the reranker in that folder
#   TAFLUX_MODELS_HOST    address the servers listen on. Default: 127.0.0.1
#                         on a Mac, the address of the Docker bridge on Linux.
#                         `status` needs it too if it was set.
#
# Runs as the person whose computer it is, without administrator rights.
# Must work with bash 3.2, the version macOS contains.
set -euo pipefail

readonly MODELS="embedding reranker suggestions"
readonly MODELS_DIR=${TAFLUX_MODELS_DIR:-$HOME/models/qwen3}
readonly RERANKER_FILE=${TAFLUX_RERANKER_FILE:-Qwen3-Reranker-4B-Q8_0.gguf}
readonly KEY_FILE=$MODELS_DIR/api-keys.txt

say() { printf '%s\n' "$*"; }
fail() { printf 'models.sh: %s\n' "$*" >&2; exit 1; }

case "$(uname -s)" in
  Darwin) SYSTEM=launchd ;;
  Linux) SYSTEM=systemd ;;
  *) fail "only macOS and Linux are supported" ;;
esac
readonly SYSTEM

# On a Mac, a container reaches 127.0.0.1 of the Mac. On Linux it does not:
# the servers listen on the address compose.linux.yaml points to. Never on
# 0.0.0.0, which would offer the models to the whole network.
model_host() {
  if [ -n "${TAFLUX_MODELS_HOST:-}" ]; then
    printf '%s' "$TAFLUX_MODELS_HOST"
  elif [ "$SYSTEM" = launchd ]; then
    printf '127.0.0.1'
  else
    docker network inspect bridge --format '{{(index .IPAM.Config 0).Gateway}}' 2>/dev/null ||
      fail "Docker does not answer. Start it, or set TAFLUX_MODELS_HOST."
  fi
}

port_of() {
  case "$1" in
    embedding) printf 8081 ;;
    reranker) printf 8082 ;;
    suggestions) printf 8083 ;;
  esac
}

# Fills ARGS with the arguments of llama-server for one model.
set_args() {
  case "$1" in
    embedding)
      ARGS=(-m "$MODELS_DIR/Qwen3-Embedding-4B-Q8_0.gguf" --embedding --pooling last -c 8192 -ub 8192) ;;
    reranker)
      ARGS=(-m "$MODELS_DIR/$RERANKER_FILE" --reranking --pooling rank -c 8192 -ub 8192) ;;
    suggestions)
      ARGS=(-hf lmstudio-community/gemma-4-26B-A4B-it-QAT-GGUF:Q4_0 --jinja -c 16384) ;;
  esac
  # The name under which taflux calls; web pages in a browser stay out.
  local origin=http://models:8080
  [ "$1" = suggestions ] && origin=http://llm-bridge:8080
  # Only warnings and errors: nobody shortens the log, and llama-server
  # otherwise writes several lines for every request.
  ARGS+=(-ngl 99 --host "$HOST" --port "$(port_of "$1")" --api-key-file "$KEY_FILE"
    --cors-origins "$origin" --no-cors-credentials --log-verbosity 2)
}

# ---- launchd and systemd ----------------------------------------------------
# The entry calls llama-server directly, not this script: the project may be on
# a disk that is not there yet at login, or that macOS keeps launchd out of.

entry_of() {
  if [ "$SYSTEM" = launchd ]; then
    printf '%s' "$HOME/Library/LaunchAgents/taflux.model.$1.plist"
  else
    printf '%s' "${XDG_CONFIG_HOME:-$HOME/.config}/systemd/user/taflux-model-$1.service"
  fi
}

xml() { printf '%s' "$1" | sed -e 's/&/\&amp;/g' -e 's/</\&lt;/g' -e 's/>/\&gt;/g'; }
# In a unit file, % and $ have a meaning of their own.
unit() { printf '"%s"' "$(printf '%s' "$1" | sed -e 's/[\\"]/\\&/g' -e 's/%/%%/g' -e 's/\$/$$/g')"; }

write_entry() {
  local name=$1 file arg
  file=$(entry_of "$name")
  mkdir -p "$(dirname "$file")"
  if [ "$SYSTEM" = launchd ]; then
    local log=$HOME/Library/Logs/taflux/model-$name.log
    mkdir -p "$(dirname "$log")"
    {
      say '<?xml version="1.0" encoding="UTF-8"?>'
      say '<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">'
      say '<plist version="1.0"><dict>'
      say "  <key>Label</key><string>taflux.model.$name</string>"
      say '  <key>ProgramArguments</key><array>'
      for arg in "$SERVER" "${ARGS[@]}"; do say "    <string>$(xml "$arg")</string>"; done
      say '  </array>'
      say '  <key>RunAtLoad</key><true/>'
      # Started again after a crash, at most every 30 seconds.
      say '  <key>KeepAlive</key><true/>'
      say '  <key>ThrottleInterval</key><integer>30</integer>'
      say "  <key>StandardOutPath</key><string>$(xml "$log")</string>"
      say "  <key>StandardErrorPath</key><string>$(xml "$log")</string>"
      say '</dict></plist>'
    } > "$file"
  else
    {
      say '[Unit]'
      say "Description=taflux model server ($name)"
      # Never give up: after a restart, the address of the Docker bridge
      # exists only once Docker runs, and a unit of a person cannot wait
      # for a unit of the system.
      say 'StartLimitIntervalSec=0'
      say ''
      say '[Service]'
      printf 'ExecStart=%s' "$(unit "$SERVER")"
      for arg in "${ARGS[@]}"; do printf ' %s' "$(unit "$arg")"; done
      say ''
      say 'Restart=always'
      say 'RestartSec=30'
      say ''
      say '[Install]'
      say 'WantedBy=default.target'
    } > "$file"
  fi
}

start_entry() {
  if [ "$SYSTEM" = launchd ]; then
    launchctl bootstrap "gui/$(id -u)" "$(entry_of "$1")"
  else
    systemctl --user daemon-reload
    systemctl --user enable --now "taflux-model-$1.service"
  fi
}

# Whether launchd or systemd looks after the server right now: it runs, or it
# is started again after a crash. Not so after `stop`.
is_active() {
  if [ "$SYSTEM" = launchd ]; then
    launchctl print "gui/$(id -u)/taflux.model.$1" >/dev/null 2>&1
  else
    case "$(systemctl --user is-active "taflux-model-$1.service" 2>/dev/null || true)" in
      active | activating) return 0 ;;
      *) return 1 ;;
    esac
  fi
}

# Stops the server and leaves the entry, which starts it at the next sign-in.
# Ending the process would not do: it would be started again. launchd answers
# before the server has ended, so wait: a new start would be refused until then.
stop_entry() {
  if [ "$SYSTEM" = launchd ]; then
    local tries=0
    launchctl bootout "gui/$(id -u)/taflux.model.$1" 2>/dev/null || true
    while is_active "$1"; do
      tries=$((tries + 1))
      [ "$tries" -le 30 ] || fail "$1: the old server does not stop"
      sleep 1
    done
  else
    systemctl --user stop "taflux-model-$1.service"
  fi
}

# ---- State ------------------------------------------------------------------

# The HTTP status of /health, which needs no key: 200 ready, 503 loading,
# 000 when nothing answers.
health() {
  curl -s -o /dev/null -w '%{http_code}' --noproxy '*' --max-time 3 \
    "http://$HOST:$(port_of "$1")/health" 2>/dev/null || true
}

need_free_port() {
  [ "$(health "$1")" = 000 ] ||
    fail "$1: port $(port_of "$1") is in use. End the server you started by hand, then run this again."
}

# ---- Commands ---------------------------------------------------------------

install() {
  local name
  SERVER=$(command -v llama-server) || fail "llama-server is missing. Install llama.cpp first."
  [ -s "$KEY_FILE" ] || fail "$KEY_FILE is missing or empty. Create the key first."
  # Everything is checked before anything is changed.
  for name in $NAMES; do
    set_args "$name"
    if [ "${ARGS[0]}" = -m ] && [ ! -s "${ARGS[1]}" ]; then
      fail "$name: ${ARGS[1]} is missing. Download it, or name only the models you want, for example: install embedding"
    fi
    is_active "$name" || need_free_port "$name"
  done
  for name in $NAMES; do
    ! is_active "$name" || stop_entry "$name"
    set_args "$name"
    write_entry "$name"
    start_entry "$name"
    say "$name: starts now and after every restart"
  done
  case " $NAMES " in
    *' suggestions '*) say "suggestions: the first start downloads the model. This can take a long time." ;;
  esac
  if [ "$SYSTEM" = systemd ] && [ "$(loginctl show-user "$(id -un)" -p Linger --value 2>/dev/null || true)" != yes ]; then
    say "So that the models also start when nobody signs in: sudo loginctl enable-linger $(id -un)"
  fi
  say "Loading takes a moment. Then: bash scripts/models.sh status"
}

status() {
  local name how what bad=0
  for name in $NAMES; do
    if [ -e "$(entry_of "$name")" ]; then how="automatic start"; else how="no automatic start"; fi
    case "$(health "$name")" in
      200) what="ready" ;;
      503) what="loading" ;;
      000) if [ -e "$(entry_of "$name")" ] && ! is_active "$name"; then what="stopped"; else what="does not answer"; fi ;;
      *) what="something else answers at this port" ;;
    esac
    [ "$what" = ready ] || [ "$what" = stopped ] || [ "$how" = "no automatic start" ] || bad=1
    printf '%-12s %s  %-19s %s\n' "$name" "$(port_of "$name")" "$how" "$what"
  done
  if [ "$bad" = 1 ]; then
    if [ "$SYSTEM" = launchd ]; then
      say "Log: $HOME/Library/Logs/taflux/"
    else
      say "Log: journalctl --user -u 'taflux-model-*'"
    fi
  fi
  return "$bad"
}

stop() {
  local name
  for name in $NAMES; do
    if [ ! -e "$(entry_of "$name")" ]; then
      say "$name: has no automatic start. If you started it by hand, end it there."
    elif is_active "$name"; then
      stop_entry "$name"
      say "$name: stopped until the next sign-in, or until: bash scripts/models.sh start $name"
    else
      say "$name: was already stopped"
    fi
  done
}

start() {
  local name
  for name in $NAMES; do
    if [ ! -e "$(entry_of "$name")" ]; then
      say "$name: has no automatic start. Set it up with: bash scripts/models.sh install $name"
    elif is_active "$name"; then
      say "$name: runs already"
    else
      need_free_port "$name"
      start_entry "$name"
      say "$name: starts now"
    fi
  done
}

uninstall() {
  local name file
  for name in $NAMES; do
    file=$(entry_of "$name")
    if [ -e "$file" ]; then
      ! is_active "$name" || stop_entry "$name"
      [ "$SYSTEM" = launchd ] || systemctl --user disable "taflux-model-$name.service" 2>/dev/null || true
      rm "$file"
      say "$name: stopped, no automatic start any more"
    else
      say "$name: had no automatic start"
    fi
  done
  [ "$SYSTEM" = launchd ] || systemctl --user daemon-reload
}

COMMAND=${1:-}
[ $# -eq 0 ] || shift
NAMES=${*:-$MODELS}
for name in $NAMES; do
  case " $MODELS " in
    *" $name "*) ;;
    *) fail "unknown model: $name (known: $MODELS)" ;;
  esac
done

case "$COMMAND" in
  install | status | start) HOST=$(model_host) && "$COMMAND" ;;
  stop | uninstall) "$COMMAND" ;;
  *) fail "say what to do: install, status, stop, start or uninstall" ;;
esac
