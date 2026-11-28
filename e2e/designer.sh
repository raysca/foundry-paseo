#!/bin/bash
# Loop designer exit test on a real daemon. Duplicate backend to "careful" and add a human gate, publish
# v1 to base. Plan a feature whose two tasks run on careful: both are pinned to v1. Publish v2 (the gate
# gets two reworks) keeping the tasks on v1; the first task runs v1. Move the second task to v2: it runs
# v2, waits at the gate, is rejected and reworked, signed off and passes. A publish from a draft based on
# v1 is LOOP_STALE. Deleting careful while a task is pinned is LOOP_IN_USE; archived, the pinned task still
# runs, and once it's done the delete goes through. A hand edit to a loop file on base becomes a version
# with source "file", and editing a built-in is LOOP_READ_ONLY.
source "$(dirname "$0")/lib.sh"
rm -rf "$WORK" && mkdir -p "$WORK" "$FOUNDRY_HOME"
trap stop_daemon EXIT
echo '{"questionWindowSeconds": 5}' > "$FOUNDRY_HOME/config.json"
export FAKE_DESIGNER=1

start_daemon
install_plugins
wait_for "any(e['kind']=='sdk_attached' for e in d['events'])" 60 "Foundry attached"
fresh_repo
R="$WORK/repo"
ok() { python3 -c "import json,sys;r=json.load(sys.stdin);assert 'error' not in r, r;print('$1')"; }
code() { python3 -c "import json,sys;r=json.load(sys.stdin);assert r.get('error',{}).get('code')=='$1', r;print('refused:', r['error']['code'], '-', r['error']['message'])"; }
ver() { q "print([v['id'] for v in d['loop_versions'] if v['name']=='$1' and v['n']==$2][0])"; }

log "a loop file edited by hand on base becomes a new version (source: file)"
mkdir -p "$R/.foundry/loops"
printf 'steps:\n  - kind: agent\n    name: build\n  - kind: review\n    name: review\n' > "$R/.foundry/loops/handmade.yaml"
git -C "$R" add -A && git -C "$R" commit -q -m "a handmade loop"
fact project.create "{\"key\":\"SHT\",\"name\":\"Shout\",\"repo\":\"$R\"}" >/dev/null
fact loop.list '{"project":"SHT"}' | ok "loops synced"
printf 'steps:\n  - kind: agent\n    name: build\n    prompt: Keep it short.\n  - kind: review\n    name: review\n' > "$R/.foundry/loops/handmade.yaml"
git -C "$R" commit -q -am "handmade: a prompt"
fact loop.history '{"project":"SHT","name":"handmade"}' | python3 -c "import json,sys;r=json.load(sys.stdin);v=[(x['n'],x['source']) for x in r['versions']];assert v==[(2,'file'),(1,'file')], v;print('handmade versions', v)"

log "a built-in is read only"
fact loop.draft_save '{"project":"SHT","name":"backend","yaml":"steps:\n  - kind: agent\n    name: build\n","base_version_id":null}' | code LOOP_READ_ONLY

log "duplicate backend to careful, add a human gate after the checks, publish v1"
fact loop.duplicate '{"project":"SHT","from":"backend","to":"careful"}' | ok "duplicated"
STEPS='[{"kind":"agent","name":"build"},{"kind":"check","name":"check"},{"kind":"human","name":"sign-off","prompt":"Read the page.","back_to":"build","max_reworks":0},{"kind":"review","name":"review","back_to":"build","max_reworks":1}]'
fact loop.draft_save "{\"project\":\"SHT\",\"name\":\"careful\",\"steps\":$STEPS,\"base_version_id\":null}" \
  | python3 -c "import json,sys;r=json.load(sys.stdin);assert not r.get('errors') and [s['kind'] for s in r['steps']]==['agent','check','human','review'], r;print('draft has a gate')"
fact loop.publish '{"project":"SHT","name":"careful","base_version_id":null,"note":"a sign-off gate"}' | code BASE_CHECKED_OUT
fact loop.publish '{"project":"SHT","name":"careful","base_version_id":null,"note":"a sign-off gate","confirm":true}' \
  | python3 -c "import json,sys;r=json.load(sys.stdin);assert r['version']['n']==1 and r['version']['source']=='editor', r;print('careful v1 on base')"
git -C "$R" show main:.foundry/loops/careful.yaml | grep -q "kind: human" && echo "the file on base has the gate"
V1=$(ver careful 1)

log "plan a feature: two docs tasks on careful, pinned to v1"
FID=$(fact feature.create '{"project":"SHT","idea":"Shout docs\nDocument the CLI and its flags."}' | python3 -c "import json,sys;r=json.load(sys.stdin);assert 'error' not in r, r;print(r['id'])")
feat() { echo "[f for f in d['features'] if f['id']==$FID][0]"; }
docsha() { q "print([x['head_sha'] for x in d['docs'] if x['feature_id']==$FID and x['kind']=='$1'][0])"; }
wait_for "any(x['feature_id']==$FID and x['status']=='waiting' for x in d['questions'])" 120 "Clarify question waiting"
fact feature.answer "{\"id\":$FID,\"answers\":{\"short_flag\":\"\"}}" | ok "answered (recommended)"
wait_for "$(feat)['stage']=='spec'" 120 "spec ready"
fact feature.approve_spec "{\"id\":$FID,\"sha\":\"$(docsha spec)\"}" | ok "spec approved"
wait_for "any(x['feature_id']==$FID and x['kind']=='plan' and x['status']=='in_review' for x in d['docs'])" 120 "plan ready"
fact feature.approve_plan "{\"id\":$FID,\"sha\":\"$(docsha plan)\"}" | ok "plan approved"
wait_for "any(x['feature_id']==$FID and x['kind']=='tasks' and x['status']=='in_review' for x in d['docs'])" 120 "task list ready"
PROP=$(q "print([p for p in d['proposals'] if p['feature_id']==$FID and p['status']=='proposed'][0]['id'])")
fact feature.approve_tasks "{\"id\":$FID,\"proposal\":$PROP,\"sha\":\"$(docsha tasks)\"}" | ok "task list approved"
key() { q "print([i['key'] for i in d['issues'] if i['feature_id']==$FID and i['title'].startswith('$1')][0])"; }
T1=$(key "Document the CLI"); T2=$(key "Document the flags")
q "p={i['key']: i['loop_version_id'] for i in d['issues'] if i['feature_id']==$FID}; assert p=={'$T1':$V1,'$T2':$V1}, p; print('both pinned to careful v1', p)"
st() { echo "[i['status'] for i in d['issues'] if i['key']=='$1'][0]"; }
att() { echo "[a for a in d['attempts'] if a['issue_key']=='$1'][0]"; }

log "$T1 runs careful v1 and waits at the gate"
wait_for "$(st "$T1")=='Awaiting_Human' and $(att "$T1")['waiting']=='signoff'" 300 "$T1 at the gate"
q "a=$(att "$T1"); assert a['loop_version_id']==$V1, a; print('$T1 attempt runs v1')"

log "edit careful (the gate gets two reworks) and publish v2, keeping the tasks on v1"
STEPS2=$(echo "$STEPS" | sed 's/"max_reworks":0/"max_reworks":2/')
fact loop.draft_save "{\"project\":\"SHT\",\"name\":\"careful\",\"steps\":$STEPS2,\"base_version_id\":$V1}" | ok "draft v2 saved"
fact loop.publish "{\"project\":\"SHT\",\"name\":\"careful\",\"base_version_id\":$V1,\"note\":\"two reworks at the gate\",\"move\":[],\"confirm\":true}" \
  | python3 -c "import json,sys;r=json.load(sys.stdin);assert r['version']['n']==2, r;print('careful v2 on base')"
V2=$(ver careful 2)
q "p={i['key']: i['loop_version_id'] for i in d['issues'] if i['feature_id']==$FID}; assert p=={'$T1':$V1,'$T2':$V1}, p; print('tasks still on v1')"

log "a publish from a draft based on v1 is stale"
fact loop.draft_save "{\"project\":\"SHT\",\"name\":\"careful\",\"yaml\":\"steps:\\n  - kind: agent\\n    name: build\\n\",\"base_version_id\":$V1}" | ok "stale draft saved"
fact loop.publish "{\"project\":\"SHT\",\"name\":\"careful\",\"base_version_id\":$V1,\"confirm\":true}" | code LOOP_STALE
fact loop.draft_discard '{"project":"SHT","name":"careful"}' | ok "stale draft discarded"

log "move $T2 to v2 (a running task can't move)"
fact loop.move_tasks "{\"project\":\"SHT\",\"keys\":[\"$T1\"],\"version_id\":$V2}" | python3 -c "import json,sys;r=json.load(sys.stdin);assert 'error' in r, r;print('refused:', r['error']['code'])"
fact loop.move_tasks "{\"project\":\"SHT\",\"keys\":[\"$T2\"],\"version_id\":$V2}" | ok "$T2 moved"
q "p={i['key']: i['loop_version_id'] for i in d['issues'] if i['feature_id']==$FID}; assert p=={'$T1':$V1,'$T2':$V2}, p; print('$T1 on v1, $T2 on v2')"

log "deleting careful while tasks are pinned to it is refused; archive it instead"
fact loop.delete '{"project":"SHT","name":"careful","confirm":true}' \
  | python3 -c "import json,sys;r=json.load(sys.stdin);e=r['error'];assert e['code']=='LOOP_IN_USE' and set(e['detail']['tasks'])=={'$T1','$T2'}, r;print('refused: LOOP_IN_USE', e['detail']['tasks'])"
fact loop.archive '{"project":"SHT","name":"careful","confirm":true}' | ok "careful archived"
fact project.loops '{"project":"SHT"}' | python3 -c "import json,sys;r=json.load(sys.stdin);n=[x['name'] for x in r['loops']];assert 'careful' not in n, n;print('the picker leaves careful out:', n)"
fact issue.create_quick '{"project":"SHT","title":"Nope","loop":"careful"}' | code LOOP_ARCHIVED

log "sign off $T1 at v1 and accept it"
H=$(q "print($(att "$T1")['head_sha'])")
fact issue.signoff "{\"key\":\"$T1\",\"decision\":\"approve\",\"sha\":\"$H\"}" | ok "$T1 signed off"
wait_for "$(st "$T1")=='In_Review'" 300 "$T1 In_Review"
ARGS=$(q "a=$(att "$T1"); import json; print(json.dumps({'key':'$T1','head_sha':a['head_sha'],'tree_sha':a['tree_sha']}))")
fact issue.accept "$ARGS" | ok "$T1 accepted"

log "$T2 runs v2 although careful is archived: rejected at the gate, reworked, signed off"
wait_for "$(st "$T2")=='Awaiting_Human' and $(att "$T2")['waiting']=='signoff'" 300 "$T2 at the gate"
q "a=$(att "$T2"); assert a['loop_version_id']==$V2, a; print('$T2 attempt runs v2')"
H=$(q "print($(att "$T2")['head_sha'])")
fact issue.signoff "{\"key\":\"$T2\",\"decision\":\"reject\",\"sha\":\"$H\",\"note\":\"Add an example.\"}" | ok "$T2 rejected (v1 would have failed it: no reworks)"
wait_for "$(st "$T2")=='Awaiting_Human' and $(att "$T2")['reworks']==1 and $(att "$T2")['step']=='gate'" 300 "$T2 back at the gate"
H=$(q "print($(att "$T2")['head_sha'])")
fact issue.signoff "{\"key\":\"$T2\",\"decision\":\"approve\",\"sha\":\"$H\"}" | ok "$T2 signed off"
wait_for "$(st "$T2")=='In_Review'" 300 "$T2 In_Review"
fact issue.review "{\"key\":\"$T2\"}" | python3 -c "import json,sys;r=json.load(sys.stdin);k=[e['kind'] for e in r['events'] if e['attempt_id']==r['attempt']['id']];assert {'gate_waiting','gate_rejected','gate_signed_off'}<=set(k), k;print('the replay has the gate events')"
q "import json; n=[x for x in (json.loads(e['detail']) for e in d['events'] if e['kind']=='notified') if x['title']=='$T2 Document the flags']; s=[x['result']['status'] for x in n]; assert s.count('sent')>=3 and 'deduplicated' not in s, s; print('$T2 pushes (named by its title, none dropped as repeats):', s)"
ARGS=$(q "a=$(att "$T2"); import json; print(json.dumps({'key':'$T2','head_sha':a['head_sha'],'tree_sha':a['tree_sha']}))")
fact issue.accept "$ARGS" | ok "$T2 accepted"

log "nothing is pinned to careful now: delete goes through"
fact loop.delete '{"project":"SHT","name":"careful","confirm":true}' | ok "careful deleted"
git -C "$R" cat-file -e main:.foundry/loops/careful.yaml 2>/dev/null && { echo "careful.yaml still on base"; exit 1; } || echo "careful.yaml gone from base"
q "a={x['issue_key']: x['loop_version_id'] for x in d['attempts'] if x['issue_key'] in ('$T1','$T2')}; assert a=={'$T1':$V1,'$T2':$V2}, a; print('attempts keep their versions', a)"
log "designer passed"
