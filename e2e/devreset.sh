#!/bin/bash
# dev-reset end to end: scripts/dev-reset.sh previews, then --yes empties Foundry's data (copied to
# /tmp first) and reloads it, so a project made before is gone and Foundry answers again.
source "$(dirname "$0")/lib.sh"
fresh_work "$FOUNDRY_HOME"
trap stop_daemon EXIT

log "start daemon on $PORT ($HARNESS), dev mode on"
start_daemon
install_plugins
wait_for "any(e['kind']=='sdk_attached' for e in d['events'])" 60 "Foundry attached"
fresh_repo
fact project.create "{\"key\":\"SHT\",\"name\":\"Shout\",\"repo\":\"$WORK/repo\"}" >/dev/null
q "assert [p['key'] for p in d['projects']]==['SHT']; print('project ok')"

log "1. the preview lists what a reset removes and changes nothing"
out="$(bash "$ROOT/scripts/dev-reset.sh")"
echo "$out" | tail -5
echo "$out" | grep '"workspaces"' >/dev/null || { log "no plan in the preview"; exit 1; }
q "assert [p['key'] for p in d['projects']]==['SHT']; print('preview changed nothing')"

log "2. --yes resets"
bash "$ROOT/scripts/dev-reset.sh" --yes
wait_for "d.get('projects')==[] and not d.get('safe_mode')" 60 "Foundry back with no projects"
ls "${TMPDIR:-/tmp}"/foundry-reset-*.db >/dev/null || { log "no copy of the database taken"; exit 1; }
log "dev-reset test passed"
