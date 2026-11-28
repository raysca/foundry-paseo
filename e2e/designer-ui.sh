#!/bin/bash
# The loop designer's screens in Paseo's web app (needs Playwright with Chromium): the Loops library, a
# project loop on the canvas, an edit published as v2 with one waiting task moved, and a new loop.
# Screenshots go to $WORK/ui-loops.
source "$(dirname "$0")/lib.sh"
export WEB_UI=1
stop_daemon; rm -rf "$WORK" && mkdir -p "$WORK" "$FOUNDRY_HOME"
trap stop_daemon EXIT
echo '{"questionWindowSeconds": 5}' > "$FOUNDRY_HOME/config.json"

start_daemon
install_plugins
wait_for "any(e['kind']=='sdk_attached' for e in d['events'])" 60 "Foundry attached"
fresh_repo
R="$WORK/repo"
mkdir -p "$R/.foundry/loops"
cat > "$R/.foundry/loops/careful.yaml" <<'YAML'
steps:
  - kind: agent
    name: build
    prompt: Work carefully. Keep the change small.
  - kind: check
    name: check
    max_fix_rounds: 2
  - kind: review
    name: review
    back_to: build
    max_reworks: 2
YAML
git -C "$R" add -A && git -C "$R" commit -q -m "careful loop"
P run --provider scripted --cwd "$R" "hello" >/dev/null
fact project.create "{\"key\":\"SHT\",\"name\":\"Shout\",\"repo\":\"$R\"}" >/dev/null
fact issue.create_quick '{"project":"SHT","title":"Document the CLI","loop":"careful","start":false}' >/dev/null

node "$E2E/ui/loops.cjs" "http://127.0.0.1:${PORT}/" "$WORK/ui-loops"
log "the edit is careful v2, published in Foundry, and the task moved to it; strict is a new loop"
q "v={(x['name'],x['n']):x for x in d['loop_versions']}; c=v[('careful',2)]; assert c['source']=='editor' and c['note']=='three reworks', c; assert v[('strict',1)]['source']=='editor'; i=d['issues'][0]; assert i['loop_version_id']==c['id'], i; print('careful v2 (three reworks), SHT-1 on it, strict v1')"
git -C "$R" show main:.foundry/loops/careful.yaml | grep -q "max_reworks: 3"
git -C "$R" log --format=%an main -2 | grep -q "Foundry loops"
log "designer-ui passed"
