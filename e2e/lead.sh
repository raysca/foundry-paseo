#!/bin/bash
# M3.6 exit test, the project lead, on a real daemon with the scripted harness:
# - the daily digest arrives at the configured local time as a push and lists a question that blocks three
#   tasks above one that blocks none (exit criterion 5);
# - "What's left for Beta?" answers from the roadmap with the forecast and its basis (1);
# - "Start a feature for CSV export" is a Yes/No card with the draft; Yes creates it and starts Clarify;
#   "move shout-mode to the next milestone" moves it, because you said yes (2).
source "$(dirname "$0")/lib.sh"
fresh_work "$FOUNDRY_HOME"
trap stop_daemon EXIT
# The digest is due a few minutes from now (local time, as the daemon reads it); no stall nudges.
DIGEST_AT=$(python3 -c "import datetime;print((datetime.datetime.now()+datetime.timedelta(minutes=3)).strftime('%H:%M'))")
echo "{\"questionWindowSeconds\": 5, \"digestTime\": \"$DIGEST_AT\", \"stallHours\": 0}" > "$FOUNDRY_HOME/config.json"

start_daemon
install_plugins
wait_for "any(e['kind']=='sdk_attached' for e in d['events'])" 60 "Foundry attached"
fresh_repo
fact project.create "{\"key\":\"SHT\",\"name\":\"Shout\",\"repo\":\"$WORK/repo\"}" >/dev/null
# Shout mode: its first task asks a question, and three tasks wait on it. Quiet mode: one task that asks,
# with nothing waiting on it.
fact dev.seed_feature '{"project":"SHT","slug":"shout-mode","title":"Shout mode","tasks":[
  {"title":"Add --shout flag to the CLI with a test"},
  {"title":"Document --shout in the README","depends_on":[0]},
  {"title":"Add a --shout example","depends_on":[0]},
  {"title":"Mention --shout in the changelog","depends_on":[2]}]}' >/dev/null
fact dev.seed_feature '{"project":"SHT","slug":"quiet-mode","title":"Quiet mode","tasks":[
  {"title":"Add a --quiet flag to the CLI with a test"}]}' >/dev/null

st() { echo "[i['status'] for i in d['issues'] if i['key']=='$1'][0]"; }
log "both questions wait on you; the one blocking three tasks comes first"
wait_for "$(st SHT-1)=='Awaiting_Human' and $(st SHT-5)=='Awaiting_Human'" 240 "SHT-1 and SHT-5 Awaiting_Human" || { q "print([(i['key'],i['status'],i['reason']) for i in d['issues']]); print([(e['kind'],e['issue_key'],e['detail'][:150]) for e in d['events'][-25:]])"; exit 1; }
q "w=[(i['key'],i['unblocks']) for i in d['waiting'] if i['kind']=='question']; assert w==[('SHT-1',3),('SHT-5',0)], w; print('waiting', w)"

log "the digest arrives at $DIGEST_AT as a push"
wait_for "any(e['kind']=='digest_sent' for e in d['events'])" 300 "digest sent"
q "import json
n=[json.loads(e['detail']) for e in d['events'] if e['kind']=='notified' and 'waiting on you' in json.loads(e['detail']).get('title','')]
assert n, 'no digest push'; print('push:', n[-1]['title'])"
q "m=[c for c in d['chat'] if c['role']=='system' and 'Daily digest' in c['text']][-1]['text']
lines=m.split('\n'); a=[n for n,l in enumerate(lines) if 'SHT-1 ' in l][0]; b=[n for n,l in enumerate(lines) if 'SHT-5 ' in l][0]
assert a<b and 'unblocks 3 tasks' in lines[a] and 'unblocks' not in lines[b], m; print(lines[a]); print(lines[b])"

log "milestones: Beta holds Shout mode, Launch comes next"
BETA=$(fact milestone.create '{"project":"SHT","name":"Beta","goal":"Shout works end to end","target_date":"2030-01-01"}' | python3 -c "import json,sys;print(json.load(sys.stdin)['id'])")
fact milestone.create '{"project":"SHT","name":"Launch"}' >/dev/null
SHOUT=$(q "print([f['id'] for f in d['features'] if f['slug']=='shout-mode'][0])")
fact feature.set_milestone "{\"id\":$SHOUT,\"milestone\":$BETA}" >/dev/null
q "r=[x for x in d['roadmaps'] if x['milestones']][0]; m=r['milestones'][0]; assert m['name']=='Beta' and m['tasks_left']==4, m; print('Beta:', m['basis'])"

pmsays() { echo "[m['text'] for m in d['chat'] if m['role']=='pm']"; }
log "\"What's left for Beta?\" lists its features and tasks with the forecast and its basis"
fact pm.send '{"project":"SHT","text":"What'"'"'s left for Beta?"}' >/dev/null
wait_for "any(t.startswith('Beta: Shout mode (4 left)') and 'Basis:' in t for t in $(pmsays))" 90 "the PM answered from the roadmap"

log "\"Start a feature for CSV export\" is a card; nothing changes until you say yes"
fact pm.send '{"project":"SHT","text":"Start a feature for CSV export in Beta"}' >/dev/null
wait_for "any(c['status']=='proposed' for c in d['cards'])" 90 "the PM proposed a feature draft"
CARD=$(q "import json; c=[c for c in d['cards'] if c['status']=='proposed'][0]; a=json.loads(c['actions'])[0]; assert a['action']=='create_feature' and a['title']=='CSV export', a; print(c['id'])")
q "assert not any(f['title']=='CSV export' for f in d['features']); print('nothing created yet')"
fact card.accept "{\"id\":$CARD}" | python3 -c "import json,sys;r=json.load(sys.stdin);assert r.get('status')=='accepted', r;print('yes')"
q "f=[f for f in d['features'] if f['title']=='CSV export'][0]; assert f['milestone_id']==$BETA, f; print('CSV export created in Beta, stage', f['stage'])"
wait_for "any(r['kind']=='plan' for r in d['runs'] if r['feature_id']==[f['id'] for f in d['features'] if f['title']=='CSV export'][0])" 60 "Clarify started"

log "\"move shout-mode to the next milestone\" moves it, once you say yes"
fact pm.send '{"project":"SHT","text":"move shout-mode to the next milestone"}' >/dev/null
wait_for "len([c for c in d['cards'] if c['status']=='proposed'])==1" 90 "the PM proposed the move"
CARD=$(q "print([c for c in d['cards'] if c['status']=='proposed'][0]['id'])")
q "assert [f['milestone_id'] for f in d['features'] if f['slug']=='shout-mode'][0]==$BETA; print('still in Beta')"
fact card.accept "{\"id\":$CARD}" >/dev/null
q "m={x['name']:x['id'] for r in d['roadmaps'] for x in r['milestones']}; assert [f['milestone_id'] for f in d['features'] if f['slug']=='shout-mode'][0]==m['Launch']; print('moved to Launch')"
log "lead passed"
