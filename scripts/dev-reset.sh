#!/bin/bash
# Development only: put Foundry back to a fresh install so onboarding can be tested again.
#
#   scripts/dev-reset.sh             show what a reset would remove, change nothing
#   scripts/dev-reset.sh --yes       reset Foundry in your Paseo: archive its workspaces, remove the foundry-*
#                                    agent profiles, copy its database to /tmp and empty it, reload the plugin
#   scripts/dev-reset.sh --sandbox   leave your Paseo alone: start a separate, throwaway Paseo daemon with a
#                                    fresh Foundry, and open its web app in a browser
#
# --yes and the preview need dev mode: scripts/install-local.sh --dev, or a daemon started with FOUNDRY_DEV=1.
# Run without dev mode, this offers to turn it on (it writes the dev-mode file in Foundry's data folder).
# FOUNDRY_DAEMON_URL picks the daemon (default ws://127.0.0.1:6767/ws); PASEO_BIN a paseo CLI not on PATH.
# --sandbox uses FOUNDRY_SANDBOX (folder, deleted on each run) and FOUNDRY_SANDBOX_PORT if set.
set -euo pipefail
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
PLUGIN="$ROOT/plugin"
PASEO_BIN="${PASEO_BIN:-paseo}"
trap 'rc=$?; [ $rc -eq 0 ] || printf "dev-reset: stopped (exit code %s); the step above it failed\n" "$rc" >&2' EXIT
say() { printf '\033[1m%s\033[0m\n' "$*"; }
die() { printf 'dev-reset: %s\n' "$*" >&2; exit 1; }
# The args default to {} without a "${2:-{\}}" default: bash 3.2 (macOS) keeps that backslash and
# sends {\}, which isn't JSON.
fact() { local args="${2:-}"; [ -n "$args" ] || args='{}'; (cd "$PLUGIN" && node bin/foundry.mjs act "$1" "$args"); }
DATA="${FOUNDRY_HOME:-$HOME/.foundry-paseo}"
# Dev mode on? Foundry reads its dev-mode file on each call, so writing it needs no reload.
need_dev() {
  if (cd "$PLUGIN" && node bin/foundry.mjs act dev.reset_plan '{}' 2>&1) | grep -q UNKNOWN_ACTION; then
    printf 'Foundry is not in dev mode. Turn it on by writing %s/dev-mode? [y/N] ' "$DATA"
    read -r ok
    case "$ok" in y|Y|yes) mkdir -p "$DATA" && touch "$DATA/dev-mode" ;; *) die "dev mode is off; nothing changed." ;; esac
    if (cd "$PLUGIN" && node bin/foundry.mjs act dev.reset_plan '{}' 2>&1) | grep -q UNKNOWN_ACTION; then
      die "Foundry still isn't in dev mode. The daemon may use another FOUNDRY_HOME than $DATA; set FOUNDRY_HOME here to match it."
    fi
  fi
}
[ -f "$PLUGIN/node_modules/@getpaseo/client/package.json" ] || die "run scripts/install-local.sh first (it installs the plugin's dependencies)."

case "${1:-}" in
  --sandbox)
    # FOUNDRY_SANDBOX, not a generic SANDBOX that may already be set to something else: the folder is
    # deleted, and only when it is empty or one this script made (BUGS IN1).
    SANDBOX="${FOUNDRY_SANDBOX:-${TMPDIR:-/tmp}/foundry-sandbox}"
    PORT="${FOUNDRY_SANDBOX_PORT:-${SANDBOX_PORT:-6799}}"
    S() { "$PASEO_BIN" --home "$SANDBOX/paseo" "$@"; }
    if [ -n "${FOUNDRY_SANDBOX:-}" ] && [ -e "$SANDBOX" ] && [ ! -f "$SANDBOX/.foundry-sandbox" ] && [ -n "$(ls -A "$SANDBOX" 2>/dev/null)" ]; then
      die "$SANDBOX isn't a Foundry sandbox (no .foundry-sandbox marker); nothing was deleted. Set FOUNDRY_SANDBOX to an empty or new folder."
    fi
    if [ -d "$SANDBOX/paseo" ]; then S daemon stop >/dev/null 2>&1 || true; fi
    rm -rf "$SANDBOX" && mkdir -p "$SANDBOX/paseo" "$SANDBOX/data" && : > "$SANDBOX/.foundry-sandbox"
    # A daemon of its own: its own home, port and Foundry data, with Paseo's web app on.
    node -e '
      const [path, port] = process.argv.slice(1);
      const c = { version: 1, pluginsEnabled: true, daemon: { listen: `127.0.0.1:${port}`, relay: { enabled: false } }, features: { webUi: { enabled: true } } };
      require("fs").writeFileSync(path, JSON.stringify(c, null, 2));' "$SANDBOX/paseo/config.json" "$PORT"
    say "Starting a sandbox Paseo daemon on port $PORT"
    FOUNDRY_HOME="$SANDBOX/data" FOUNDRY_DEV=1 FOUNDRY_DAEMON_URL="ws://127.0.0.1:$PORT/ws" S start --timeout 300 >/dev/null
    S plugin install "$PLUGIN" >/dev/null
    say "Sandbox ready."
    echo "Open http://127.0.0.1:$PORT in a browser (Paseo's web app), add a git project, then open Foundry."
    echo "Your own Paseo is untouched. Stop the sandbox with: $PASEO_BIN --home $SANDBOX/paseo daemon stop"
    echo "Run this again for a clean sandbox."
    ;;
  --yes)
    need_dev
    say "Resetting Foundry"
    # A reset needs the token from a fresh plan (BUGS U14).
    plan="$(fact dev.reset_plan)" || die "couldn't read the reset plan from Foundry (see the error above)."
    token=$(printf '%s' "$plan" | node -e 'let s="";process.stdin.on("data",d=>s+=d).on("end",()=>{let j;try{j=JSON.parse(s)}catch{j={}}if(!j.token){console.error(s||"(no answer)");process.exit(1)}process.stdout.write(j.token)})') || die "Foundry's reset plan had no token; its answer is above."
    fact dev.reset "{\"token\":\"$token\"}"
    sleep 2
    say "Done. Open Foundry in Paseo: the welcome guide starts again."
    ;;
  "")
    need_dev
    say "A reset would remove this (run again with --yes to do it, or --sandbox to leave your Paseo alone):"
    fact dev.reset_plan
    ;;
  *) die "unknown option $1 (use --yes or --sandbox)";;
esac
