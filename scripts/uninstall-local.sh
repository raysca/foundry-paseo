#!/bin/bash
# Uninstall Foundry from your Paseo. On its own this deletes nothing: it lists what Foundry left behind
# and removes the plugin, so reinstalling picks up where you left off.
#
#   scripts/uninstall-local.sh           list what Foundry left, then remove the plugin from Paseo
#   scripts/uninstall-local.sh --purge   first stop Foundry's work, remove the profiles it added that nobody
#                                        changed, and delete its data (a final copy is kept beside the folder)
#
# Branches in your repos are never deleted. Only Foundry's own files in its data folder are deleted.
# PASEO_HOME / PASEO_BIN as in install-local.sh. With PASEO_HOME, Foundry is reached at the daemon
# address in its config.json; FOUNDRY_DAEMON_URL overrides that.
set -euo pipefail
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
PLUGIN="$ROOT/plugin"
PASEO_BIN="${PASEO_BIN:-paseo}"
P() {
  if [ -n "${PASEO_HOME:-}" ]; then "$PASEO_BIN" --home "$PASEO_HOME" "$@"; else "$PASEO_BIN" "$@"; fi
}
trap 'rc=$?; [ $rc -eq 0 ] || printf "uninstall-local: stopped (exit code %s); the step above it failed\n" "$rc" >&2' EXIT
say() { printf '\033[1m%s\033[0m\n' "$*"; }
die() { printf 'uninstall-local: %s\n' "$*" >&2; exit 1; }
# The args default to {} without a "${2:-{\}}" default: bash 3.2 (macOS) keeps that backslash and
# sends {\}, which isn't JSON.
fact() { local args="${2:-}"; [ -n "$args" ] || args='{}'; (cd "$PLUGIN" && node bin/foundry.mjs act "$1" "$args"); }
# Fails (non-zero) when Foundry answered with an error.
ok() { node -e 'let s="";process.stdin.on("data",d=>s+=d).on("end",()=>{const j=JSON.parse(s);if(j&&j.error){console.error(j.error.code+": "+j.error.message);process.exit(1)}console.log(process.argv[1]?eval(process.argv[1]):JSON.stringify(j,null,2))})' "${1:-}"; }
[ -f "$PLUGIN/node_modules/@getpaseo/client/package.json" ] || die "the plugin's dependencies aren't installed (run scripts/install-local.sh once)."
# The CLI's --home and Foundry's RPC URL must name the same daemon: with PASEO_HOME set, the URL comes
# from that home's config, so --purge never deletes data through another Paseo (BUGS IN6).
if [ -n "${PASEO_HOME:-}" ] && [ -z "${FOUNDRY_DAEMON_URL:-}" ]; then
  LISTEN="$(node -e 'try{const c=require(process.argv[1]);process.stdout.write((c.daemon&&c.daemon.listen)||"")}catch{}' "$PASEO_HOME/config.json")"
  case "$LISTEN" in
    *:[0-9]*) export FOUNDRY_DAEMON_URL="ws://$LISTEN/ws" ;;
    *) die "PASEO_HOME is set, but $PASEO_HOME/config.json names no daemon address. Set FOUNDRY_DAEMON_URL to that daemon (ws://host:port/ws)." ;;
  esac
fi
P plugin ls >/dev/null 2>&1 || die "your Paseo daemon isn't running."
P plugin ls 2>/dev/null | grep -qE '^foundry[[:space:]]' || die "Foundry isn't installed in this Paseo."

say "What Foundry left behind"
LEFT="$(fact uninstall.leftovers)"
echo "$LEFT" | ok

if [ "${1:-}" = "--purge" ]; then
  say "Stopping Foundry's work"
  fact uninstall.stop_work | ok '`archived ${j.archived.length} workspaces`'
  IDS="$(echo "$LEFT" | node -e 'let s="";process.stdin.on("data",d=>s+=d).on("end",()=>{const j=JSON.parse(s);process.stdout.write(JSON.stringify(j.profiles.filter(p=>p.state==="unedited").map(p=>p.id)))})')"
  say "Removing the profiles Foundry added that nobody changed"
  fact uninstall.remove_profiles "{\"ids\":$IDS}" | ok '`removed: ${j.removed.join(", ")||"none"}`'
  HOME_DIR="$(echo "$LEFT" | node -e 'let s="";process.stdin.on("data",d=>s+=d).on("end",()=>process.stdout.write(JSON.parse(s).data.home))')"
  say "Deleting Foundry's data in $HOME_DIR"
  fact uninstall.delete_data "{\"confirm\":\"$(basename "$HOME_DIR")\"}" | ok '`deleted; final copy: ${j.backup}`'
elif [ -n "${1:-}" ]; then
  die "unknown option $1 (use --purge)"
fi

say "Removing Foundry from Paseo"
P plugin remove foundry
say "Done."
[ "${1:-}" = "--purge" ] || echo "Foundry's data and profiles are still there; reinstalling picks them up. Use --purge to remove them."
