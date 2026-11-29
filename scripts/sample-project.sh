#!/bin/bash
# Development only: a throwaway Paseo with Foundry and a sample to-do app in every state a screen shows,
# to look at the screens with real data. Your own Paseo and Foundry data are untouched.
#
#   scripts/sample-project.sh          start it (deletes the previous sample first), then open its URL
#   scripts/sample-project.sh --stop   stop its daemon
#
# It runs the e2e kit (e2e/lib.sh: its own daemon home and the scripted harness standing in for the
# agents) with Paseo's web app on. Needs `cd e2e && npm ci` once.
# FOUNDRY_SAMPLE_WORK (folder, deleted on each run) and FOUNDRY_SAMPLE_PORT (default 6795) override.
#
# What it seeds, all copies of a small Python to-do app:
#   Todo (TODO)       "Due dates" building: TODO-1 waits for your review, TODO-2 waits on it
#                     "Tags" with its spec waiting for your review
#                     "Recurring to-dos" paused
#                     a quick task waiting for your review, and the discovered work its builder reported
#   Todo site (SITE)  used with Foundry, nothing in it yet, and no check scripts
#   notes             a Paseo project not used with Foundry
export FOUNDRY_E2E_WORK="${FOUNDRY_SAMPLE_WORK:-${TMPDIR:-/tmp}/foundry-sample}"
export FOUNDRY_E2E_PORT="${FOUNDRY_SAMPLE_PORT:-6795}"
export WEB_UI=1
source "$(dirname "$0")/../e2e/lib.sh"
[ -x "$PASEO_BIN" ] || { echo "sample-project: run 'cd e2e && npm ci' first (it installs the paseo CLI the kit uses)." >&2; exit 1; }

if [ "${1:-}" = "--stop" ]; then
  stop_daemon
  echo "Stopped the sample Paseo on port $PORT."
  exit 0
fi

stop_daemon
fresh_work "$FOUNDRY_HOME"
echo '{"questionWindowSeconds": 5}' > "$FOUNDRY_HOME/config.json"
trap 'rc=$?; [ $rc -eq 0 ] || { echo "sample-project: failed; stopping its daemon" >&2; stop_daemon; }' EXIT

log "starting a sample Paseo on port $PORT"
start_daemon
install_plugins
wait_for "any(e['kind']=='sdk_attached' for e in d['events'])" 60 "Foundry attached"

G() { git -C "$1" -c user.name=Sample -c user.email=sample@example.invalid "${@:2}"; }

# todo_app <dir>: a small to-do app (a list you add to and tick off) with a test, as a git repo on main,
# registered as a Paseo project.
todo_app() {
  local r="$WORK/$1"
  mkdir -p "$r/todo" "$r/tests"
  cat > "$r/README.md" <<'MD'
# Todo

A small to-do list: `python3 -m todo add Buy milk`, `python3 -m todo done 1`, `python3 -m todo list`.
MD
  : > "$r/todo/__init__.py"
  cat > "$r/todo/core.py" <<'PY'
import json
import os

PATH = os.environ.get("TODO_FILE", "todos.json")


def load():
    return json.load(open(PATH)) if os.path.exists(PATH) else []


def save(todos):
    json.dump(todos, open(PATH, "w"), indent=2)


def add(todos, title):
    todos.append({"id": len(todos) + 1, "title": title, "done": False})
    return todos[-1]


def complete(todos, id):
    for t in todos:
        if t["id"] == id:
            t["done"] = True
            return t
    raise KeyError(id)
PY
  cat > "$r/todo/__main__.py" <<'PY'
import sys

from todo.core import add, complete, load, save

cmd, *rest = sys.argv[1:] or ["list"]
todos = load()
if cmd == "add":
    add(todos, " ".join(rest))
elif cmd == "done":
    complete(todos, int(rest[0]))
for t in todos:
    print(f"{t['id']:>3} [{'x' if t['done'] else ' '}] {t['title']}")
save(todos)
PY
  cat > "$r/tests/test_core.py" <<'PY'
import unittest

from todo.core import add, complete


class TodoTest(unittest.TestCase):
    def test_add_and_complete(self):
        todos = []
        add(todos, "Buy milk")
        complete(todos, 1)
        self.assertEqual(todos, [{"id": 1, "title": "Buy milk", "done": True}])
PY
  echo '{"scripts": {"unittest": {"type": "script", "command": "python3 -m unittest discover -s tests"}}}' > "$r/paseo.json"
  printf 'todos.json\n__pycache__/\n' > "$r/.gitignore"
  git -C "$r" init -q -b main
  G "$r" add -A
  G "$r" commit -qm "A small to-do app"
  P run --provider scripted --cwd "$r" "hello" >/dev/null
}
todo_app todo
# The scripted planner writes this spec when it plans the "Tags" feature (e2e/scripted-harness: sampleSpec).
mkdir -p "$WORK/todo/.sample"
cat > "$WORK/todo/.sample/tags.spec.md" <<'MD'
# Tags

## Goal
Label to-dos with tags and list only the ones with a tag.

## User stories
As a user I can tag a to-do and list only the to-dos with that tag.

## Requirements

R1 Tag a to-do
- WHEN a to-do is added with #words THE app SHALL store each #word as a tag

R2 Filter by tag
- WHERE list is given --tag NAME THE app SHALL show only to-dos with that tag

## Out of scope
Renaming tags.

## Decisions
- Tags are lower-cased.
MD
G "$WORK/todo" add -A
G "$WORK/todo" commit -qm "Sample spec for the Tags feature"
todo_app todo-site
todo_app notes
# The site has no check scripts, so its home shows the "No checks run" banner.
echo '{"scripts": {}}' > "$WORK/todo-site/paseo.json"
G "$WORK/todo-site" commit -qam "No check scripts"

fact project.create "{\"key\":\"TODO\",\"name\":\"Todo\",\"repo\":\"$WORK/todo\"}" >/dev/null
fact project.create "{\"key\":\"SITE\",\"name\":\"Todo site\",\"repo\":\"$WORK/todo-site\"}" >/dev/null

st() { echo "[i['status'] for i in d['issues'] if i['key']=='$1'][0]"; }
row() { echo "[r for r in d['overview']['rows'] if r['title']=='$1'][0]"; }

log "Todo: a feature building, a spec in review, a paused feature, a quick task and discovered work"
fact dev.seed_feature '{"project":"TODO","slug":"due-dates","title":"Due dates","requirements":[
  {"ref":"R1","title":"Set a due date","criteria":["WHEN a to-do is added with --due DATE THE app SHALL store that date"]},
  {"ref":"R2","title":"Overdue first","criteria":["WHEN the list is shown THE app SHALL list overdue to-dos first"]}],"tasks":[
  {"title":"Store an optional due date on each to-do","requirement_refs":["R1"]},
  {"title":"List overdue to-dos first","depends_on":[0],"requirement_refs":["R2"]}]}' >/dev/null
fact feature.create '{"project":"TODO","idea":"Tags\nLabel to-dos with tags and list only the ones with a tag.","grill":"none","flow":"standard"}' >/dev/null
PAUSED=$(fact dev.seed_feature '{"project":"TODO","slug":"recurring","title":"Recurring to-dos","tasks":[{"title":"Repeat a to-do every day or week"}]}' | python3 -c "import json,sys;print(json.load(sys.stdin)['feature']['id'])")
fact feature.pause "{\"id\":$PAUSED}" >/dev/null
# "(report discovered work)" makes the scripted builder report a second task it found on the way.
QUICK=$(fact issue.create_quick '{"project":"TODO","title":"Sort the list by creation date (report discovered work)","description":"Oldest first, so the list reads top to bottom."}' | python3 -c "import json,sys;print(json.load(sys.stdin)['key'])")

wait_for "$(st TODO-1)=='In_Review'" 300 "TODO-1 waits for your review"
wait_for "$(st "$QUICK")=='In_Review'" 300 "$QUICK waits for your review"
wait_for "any(i['origin']=='discovered' for i in d['issues'])" 60 "discovered work reported"
wait_for "$(row Tags)['planning_label']=='Spec in review'" 300 "Tags' spec in review"

trap - EXIT
log "ready"
echo
echo "Open http://127.0.0.1:$PORT (Paseo's web app), skip its setup, then open Foundry in the sidebar."
echo "Stop it with: scripts/sample-project.sh --stop"
