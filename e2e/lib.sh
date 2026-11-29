#!/bin/bash
# Shared helpers for Foundry's e2e suite. Runs a SEPARATE Paseo daemon home and port, so a normal
# Paseo setup on the same machine is untouched.
set -euo pipefail
export E2E="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
export ROOT="$(cd "$E2E/.." && pwd)"
# Overrides use Foundry's own names: a generic WORK or PORT already in the environment (HPC and CI set
# $WORK, dev shells often set $PORT) is ignored, because the suite deletes $WORK (BUGS IN1).
export WORK="${FOUNDRY_E2E_WORK:-${TMPDIR:-/tmp}/foundry-e2e}"
export PHOME="$WORK/paseo-home"
export FOUNDRY_HOME="$WORK/foundry-home"
export PORT="${FOUNDRY_E2E_PORT:-6790}"
export FOUNDRY_DAEMON_URL="ws://127.0.0.1:${PORT}/ws"
export FOUNDRY_SCRIPTED_LOG="$WORK/scripted.log"
# Enables test-only actions (dev.seed_feature) until Loop 1 can plan a feature.
export FOUNDRY_DEV=1
# Paseo reports script exit codes only under zsh (scorecard: upstream ask).
export SHELL="$(command -v zsh)"
# A clean zsh startup for the test daemon's terminals. On CI runners compinit stops at an
# "insecure directories" prompt that eats the start of the first command Paseo types (exit 127).
export ZDOTDIR="$WORK/zdotdir"
PASEO_BIN="${PASEO_BIN:-$E2E/node_modules/.bin/paseo}"
HARNESS="${HARNESS:-scripted}"   # scripted (CI) or claude (Mac)

P() { "$PASEO_BIN" --home "$PHOME" "$@"; }

# Empty $WORK for a run. A folder named with FOUNDRY_E2E_WORK is deleted only when it is empty or one
# this suite made (it holds the marker file written below); anything else stops the run untouched
# (BUGS IN1).
fresh_work() {
  # The default folder is the suite's own by name (runs from before the marker have none).
  if [ -n "${FOUNDRY_E2E_WORK:-}" ] && [ -e "$WORK" ] && [ ! -f "$WORK/.foundry-e2e" ] && [ -n "$(ls -A "$WORK" 2>/dev/null)" ]; then
    echo "Refusing to delete $WORK: it isn't a Foundry e2e folder (no .foundry-e2e marker). Set FOUNDRY_E2E_WORK to an empty or new folder." >&2
    exit 1
  fi
  rm -rf "$WORK" && mkdir -p "$WORK" "$@" && : > "$WORK/.foundry-e2e"
}
log() { echo "[$(date +%H:%M:%S)] $*"; }
fstate() { node "$ROOT/plugin/bin/foundry.mjs" state; }
fsetup() { node "$ROOT/plugin/bin/foundry.mjs" setup; }
# No "${2:-{\}}" default: bash 3.2 (macOS) keeps the backslash and sends {\}, which isn't JSON.
fact() { local args="${2:-}"; [ -n "$args" ] || args='{}'; node "$ROOT/plugin/bin/foundry.mjs" act "$1" "$args"; }
# q 'python expression using d (the state)'
q() { fstate | python3 -c "import json,sys;d=json.load(sys.stdin);$1"; }
wait_for() {
  local expr="$1" t="${2:-120}" label="${3:-$1}" i=0
  while [ "$i" -lt "$t" ]; do
    if [ "$(q "print(bool($expr))" 2>/dev/null)" = "True" ]; then log "ok: $label (${i}s)"; return 0; fi
    sleep 2; i=$((i + 2))
  done
  log "TIMEOUT: $label after ${t}s"; return 1
}

# Write the test daemon's config: MCP injection on, plugins on, Foundry's providers with Paseo's
# orchestration tools disabled, and the four foundry-* role profiles.
write_daemon_config() {
  mkdir -p "$PHOME"
  python3 - "$PHOME/config.json" "$PORT" "$HARNESS" "$ROOT/plugin/server/adapter/paseo-tools.json" <<'PY'
import json, sys, os
path, port, harness, tools_path = sys.argv[1:5]
tools = json.load(open(tools_path))
c = json.load(open(path)) if os.path.exists(path) else {"version": 1}
d = c.setdefault("daemon", {})
d["listen"] = f"127.0.0.1:{port}"
d["relay"] = {"enabled": False}
d["mcp"] = {"enabled": True, "injectIntoAgents": True}
c["pluginsEnabled"] = True
if os.environ.get("WEB_UI") == "1":
    # Paseo's web app on the daemon's port, for the screens test (e2e/ui.sh).
    c["features"] = {"webUi": {"enabled": True}}
prov = c.setdefault("agents", {}).setdefault("providers", {})
if harness == "scripted":
    # `extends` doesn't work for plugin providers (scorecard), so the tools are disabled on "scripted" itself.
    prov["scripted"] = {"paseoTools": {"disabledTools": tools}}
    provider, model = "scripted", "script-1"
else:
    prov[f"foundry-{harness}"] = {"extends": harness, "label": f"Foundry {harness}", "paseoTools": {"disabledTools": tools}}
    provider, model = f"foundry-{harness}", os.environ.get("FOUNDRY_MODEL", "claude-sonnet-5-5")
d["agentProfiles"] = [
    {"id": f"foundry-{r}", "name": f"Foundry {r}", "provider": provider, "model": model}
    for r in ("builder", "reviewer", "planner", "pm")
]
json.dump(c, open(path, "w"), indent=2)
PY
}

start_daemon() {
  mkdir -p "$ZDOTDIR" && : > "$ZDOTDIR/.zshrc" && echo 'skip_global_compinit=1' > "$ZDOTDIR/.zshenv"
  write_daemon_config
  P daemon status >/dev/null 2>&1 && P daemon stop >/dev/null 2>&1 || true
  P start --timeout 300 >/dev/null
  for _ in $(seq 1 60); do P daemon status >/dev/null 2>&1 && return 0; sleep 1; done
  log "daemon did not start"; return 1
}

install_plugins() {
  if [ "$HARNESS" = "scripted" ]; then
    P plugin ls 2>/dev/null | grep foundry-scripted >/dev/null || P plugin install "$E2E/scripted-harness"
  fi
  P plugin ls 2>/dev/null | grep -E '^foundry[[:space:]]' >/dev/null || P plugin install "$ROOT/plugin"
  P plugin reload foundry >/dev/null 2>&1 || true
}

fresh_repo() {
  rm -rf "$WORK/repo" && git clone -q "$E2E/fixture/shout.bundle" "$WORK/repo" -b main
  git -C "$WORK/repo" remote remove origin 2>/dev/null || true
}

stop_daemon() { P daemon stop >/dev/null 2>&1 || true; }
