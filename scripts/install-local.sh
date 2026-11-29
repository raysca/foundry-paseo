#!/bin/bash
# Install Foundry into your own Paseo, or update it in place. Run it again after pulling new code.
#
#   scripts/install-local.sh            install, or update and reload
#   scripts/install-local.sh --pull     git pull --ff-only first
#   scripts/install-local.sh --dev      also turn on Foundry's development helpers (dev reset)
#
# Options combine (--pull --dev). Without --dev the data folder is left exactly as it is.
# PASEO_HOME picks a daemon home other than ~/.paseo; PASEO_BIN a paseo CLI other than the one on PATH.
# Paseo runs a directory plugin from this checkout, so the checkout must stay where it is.
set -euo pipefail
PULL=0 DEV=0
for a in "$@"; do
  case "$a" in
    --pull) PULL=1 ;;
    --dev) DEV=1 ;;
    *) printf 'install-local: unknown option %s (use --pull and/or --dev)\n' "$a" >&2; exit 2 ;;
  esac
done
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
PLUGIN="$ROOT/plugin"
PASEO_BIN="${PASEO_BIN:-paseo}"
# No arrays: macOS ships bash 3.2, where an empty "${a[@]}" under set -u kills the script silently.
P() {
  if [ -n "${PASEO_HOME:-}" ]; then "$PASEO_BIN" --home "$PASEO_HOME" "$@"; else "$PASEO_BIN" "$@"; fi
}
trap 'rc=$?; [ $rc -eq 0 ] || printf "install-local: stopped (exit code %s); the step above it failed\n" "$rc" >&2' EXIT
say() { printf '\033[1m%s\033[0m\n' "$*"; }
die() { printf 'install-local: %s\n' "$*" >&2; exit 1; }

command -v "$PASEO_BIN" >/dev/null || die "no paseo CLI found. Install Paseo, or set PASEO_BIN to its CLI."
command -v node >/dev/null || die "Node.js is needed (22 or newer)."
node -e 'process.exit(Number(process.versions.node.split(".")[0]) >= 22 ? 0 : 1)' || die "Node.js 22 or newer is needed (node:sqlite); found $(node -v)."
# Pull first: the new code may need a newer Paseo than the code checked out now (BUGS I3).
if [ "$PULL" = 1 ]; then
  say "Pulling the latest code"
  git -C "$ROOT" pull --ff-only
fi
# Foundry needs the Paseo version named in plugin/paseo-plugin.json (requirements.paseo).
NEED="$(node -e 'const r=require(process.argv[1]).requirements?.paseo??"";process.stdout.write(r.replace(/^[^0-9]*/,""))' "$PLUGIN/paseo-plugin.json")"
HAVE="$("$PASEO_BIN" --version 2>/dev/null | grep -Eo '[0-9]+\.[0-9]+\.[0-9]+' | head -1 || true)"
if [ -n "$NEED" ] && [ -n "$HAVE" ]; then
  node -e 'const [h,n]=process.argv.slice(1).map(v=>v.split(".").map(Number));for(let i=0;i<3;i++){if(h[i]!==n[i])process.exit(h[i]>n[i]?0:1)}' "$HAVE" "$NEED" \
    || die "Foundry needs Paseo $NEED or newer, and this Paseo is $HAVE. Update the Paseo app (it updates the CLI and daemon), then run this again."
fi
P plugin ls >/dev/null 2>&1 || die "your Paseo daemon isn't running. Open Paseo (or run: $PASEO_BIN daemon start) and try again."

# npm ci empties node_modules before it fetches, and Paseo runs the plugin from this folder: a failed
# install leaves Foundry unable to load at the next reload. So it runs only when the lock file changed
# since the last good install (or the dependencies are missing), and a failure says so (BUGS IN5).
deps_ok() { [ -f "$PLUGIN/node_modules/yaml/package.json" ] && [ -f "$PLUGIN/node_modules/@getpaseo/client/package.json" ]; }
STAMP="$PLUGIN/node_modules/.foundry-lock-sha256"
LOCK_SUM="$(node -e 'const f=process.argv[1];try{process.stdout.write(require("crypto").createHash("sha256").update(require("fs").readFileSync(f)).digest("hex"))}catch{}' "$PLUGIN/package-lock.json")"
if [ -n "$LOCK_SUM" ] && [ -f "$STAMP" ] && [ "$(cat "$STAMP")" = "$LOCK_SUM" ] && deps_ok; then
  say "The plugin's dependencies are up to date"
else
  say "Installing the plugin's dependencies"
  if ! (cd "$PLUGIN" && if [ -f package-lock.json ]; then npm ci --no-audit --no-fund --loglevel=error; else npm install --no-audit --no-fund --loglevel=error; fi); then
    die "installing the plugin's dependencies failed, and npm may have emptied $PLUGIN/node_modules. The running Foundry keeps working until Paseo reloads it, but won't load after that. Fix the cause above (network, registry), then run this script again."
  fi
  deps_ok || die "npm finished but the plugin's dependencies are missing from $PLUGIN/node_modules. Run this script again."
  [ -n "$LOCK_SUM" ] && printf '%s' "$LOCK_SUM" > "$STAMP"
fi

say "Type-checking"
(cd "$PLUGIN" && npm run --silent typecheck)

# Is Foundry installed already, and from where?
INSTALLED="$(P plugin ls --json 2>/dev/null | node -e '
  let s = ""; process.stdin.on("data", (d) => (s += d)).on("end", () => {
    try {
      const j = JSON.parse(s); const rows = Array.isArray(j) ? j : (j.plugins ?? j.rows ?? []);
      const f = rows.find((r) => r.id === "foundry");
      process.stdout.write(f ? String(f.path ?? f.installation?.identity?.path ?? "?") : "");
    } catch { process.stdout.write(""); }
  });')"

# --dev marks this as a development install: it turns on Foundry's dev helpers (scripts/dev-reset.sh, and
# the reset button in Settings). Opt in only, so a normal install never gets a button that wipes data (BUGS I1).
# The daemon reads FOUNDRY_HOME from its own environment, not this shell's, so a mismatch is pointed out.
DATA="${FOUNDRY_HOME:-$HOME/.foundry-paseo}"
if [ "$DEV" = 1 ]; then
  mkdir -p "$DATA" && touch "$DATA/dev-mode"
  echo "Development helpers on: wrote $DATA/dev-mode"
  [ -n "${FOUNDRY_HOME:-}" ] && echo "Note: this uses FOUNDRY_HOME from this shell ($FOUNDRY_HOME). If the Paseo daemon was started without it, Foundry reads ~/.foundry-paseo instead and dev mode stays off."
fi

if [ -z "$INSTALLED" ]; then
  say "Installing Foundry into Paseo"
  P plugin install "$PLUGIN"
else
  if [ "$INSTALLED" != "?" ] && [ "$(cd "$INSTALLED" 2>/dev/null && pwd -P)" != "$(cd "$PLUGIN" && pwd -P)" ]; then
    say "Foundry is installed from $INSTALLED; switching it to this checkout"
    P plugin remove foundry >/dev/null
    P plugin install "$PLUGIN"
  else
    say "Reloading Foundry"
    P plugin reload foundry >/dev/null
  fi
fi

# Wait for it to come up and report what Paseo says.
for _ in $(seq 1 30); do
  ROW="$(P plugin ls 2>/dev/null | awk '$1=="foundry"')"
  case "$ROW" in *running*) break ;; esac
  sleep 1
done
echo "$ROW"
case "$ROW" in
  *running*) ;;
  *) echo; P plugin logs foundry 2>/dev/null | tail -20; die "Foundry didn't start; its last log lines are above." ;;
esac

# Paseo shows Foundry as running in safe mode too (it couldn't open its database): ask Foundry itself (BUGS IN7).
if [ -z "${FOUNDRY_DAEMON_URL:-}" ] && [ -n "${PASEO_HOME:-}" ]; then
  LISTEN="$(node -e 'try{const c=require(process.argv[1]);process.stdout.write((c.daemon&&c.daemon.listen)||"")}catch{}' "$PASEO_HOME/config.json")"
  case "$LISTEN" in *:[0-9]*) export FOUNDRY_DAEMON_URL="ws://$LISTEN/ws" ;; esac
fi
SAFE="$(cd "$PLUGIN" && node bin/foundry.mjs state '{"lean":true}' 2>/dev/null | node -e 'let s="";process.stdin.on("data",d=>s+=d).on("end",()=>{try{const m=JSON.parse(s).safe_mode;if(m)process.stdout.write(`${m.code}: ${m.message}${m.backup?`\nThe copy taken before the last upgrade: ${m.backup}`:""}`)}catch{}})' || true)"
if [ -n "$SAFE" ]; then
  printf '\n%s\n\n' "$SAFE" >&2
  die "Foundry is running in safe mode: it couldn't open its data, and changed nothing. Open Foundry in Paseo for what to do."
fi

say "Done."
echo "In Paseo: open Foundry in the sidebar. On a first install a welcome guide sets up its agents."
echo "After pulling new code, run this script again; it reloads Foundry without losing its data."
if [ "$DEV" = 1 ]; then echo "To test onboarding from scratch: scripts/dev-reset.sh (see its header)."; fi
