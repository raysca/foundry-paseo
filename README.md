# Foundry on Paseo

Foundry is a [Paseo](https://github.com/getpaseo/paseo) plugin that adds a product workflow on top of
Paseo's agents: features with specs, plans and task graphs you approve (loop 1), a deterministic task
loop of builder, checks and reviewer (loop 2), and a project manager agent over both.

It runs on upstream Paseo with no core patches, and it duplicates nothing Paseo already does:

- worktrees are Paseo workspaces, and setup, teardown and checks are the project's `paseo.json` scripts;
  a project whose `paseo.json` has no check scripts says so on its page, with scripts suggested for its
  toolchain (Rust, Node, Go, Python) and a quick task that adds them;
- roles come from Paseo agent profiles named `foundry-builder`, `foundry-reviewer`, `foundry-planner`
  (optional, falls back to `foundry-pm`) and `foundry-pm`;
- concurrency, terminals, notifications and settings are Paseo's.

Foundry owns only the workflow: features, specs, requirements, the task graph, issues, attempts,
SHA-bound reviews, cards and the ledger, in a SQLite store inside the plugin process.

The behaviour spec and the milestone plan live in the project's Claude Docs. This repo is built
milestone by milestone: Milestone 1 is a thin vertical slice of both loops and the PM, and Milestone 2
completes loop 1 (the Quick flow, line comments, editing a spec at any stage, Ship by GitHub PR).
Milestone 3 adds task flows to loop 2, and the loop designer builds on them; both are described below.

## Task flows

Each task runs through a loop: its steps and their limits, frozen on the attempt when it starts.

- **Built-in loops.** `backend` (build, check, review), `frontend` (adds a page step), `bugfix` (adds a
  repro step) and `docs` (no project checks). The project manager picks one per task; change it on the
  proposed task list or on a task that isn't running, and set a project default on the project page.
- **Project loops.** A `.foundry/loops/<name>.yaml` on base adds a loop with the same step kinds
  (`agent`, `check`, `repro`, `page`, `review`). Copy a built-in and edit it; an invalid file is listed
  on the project page with its errors.
- **Repro.** On `bugfix`, Foundry runs the new test with the fix reverted (it must fail) and with it (it
  must pass), and review shows both runs. Otherwise the task is flagged `REPRO_FAILED`.
- **Page checks.** On `frontend`, Foundry starts the project's `paseo.json` service through Paseo and
  runs its `page-check` script with `FOUNDRY_PAGE_URL`, `FOUNDRY_PAGES` and `FOUNDRY_SCREENSHOTS`. The
  script owns the browser; the screenshots it saves show at review. Failure is `PAGE_CHECK_FAILED`.
- **Supervision.** A silent (15 min) or overlong (60 min) turn is interrupted, then stopped. Timeouts and
  infrastructure errors are retried with backoff (twice by default), then Blocked. Repeated
  infrastructure errors pause auto-start until you resume it. Paseo's permission card stays where you
  answer permissions; Foundry only shows that a task waits on one.
- **Quick tasks.** One task with no spec, from the project page or the PM, on its own branch from base,
  shipped on its own: its own PR, or a local merge. Discovered work a builder or reviewer reports lands
  in Backlog. Messages to a running builder queue for its next turn and can be taken back until sent.

## Loop designer

Open **Loops** on the project page to manage a project's loops.

- **Versions.** Foundry keeps every version of each loop: a built-in, a file in `.foundry/loops` on base
  (a hand edit merged on base is a new version too) or a publish from the editor. A task is pinned to
  the version it was planned with, so changing a loop never changes what an upcoming task runs.
- **Library.** Every loop with its steps, latest version, the tasks pinned to it and any draft. Open one
  for its canvas, YAML, history and the diff between versions. Built-ins are read only
  (`LOOP_READ_ONLY`): duplicate one to make your own. A rename is a duplicate plus archiving the old one.
- **Editor.** A palette of step kinds, the steps in order, the properties of the selected step and the
  YAML, with problems shown on their step. The draft saves as you go. Publish commits the file to base
  the way the project ships (a PR, or a local merge) with a note, and you tick the waiting tasks that
  move to the new version; the rest stay where they are. A publish from a draft whose loop changed on
  base meanwhile is `LOOP_STALE`: review the change and rebase.
- **Protection.** Deleting a loop that unfinished tasks or a proposed task list still use is
  `LOOP_IN_USE`: move them, or archive it instead. An archived loop (`archived: true` in its file) is
  left out of every picker (`LOOP_ARCHIVED`) while the tasks pinned to it finish on it.
- **Human gate.** A `human` step waits for your sign-off at the task's commit. Sign off and the loop
  carries on; reject with a note and it goes back to `back_to` as a rework, up to `max_reworks`, then
  the attempt ends `GATE_REJECTED`.
- **Profiles per step.** The first agent step and review steps can name the Paseo profile their agent
  runs on. A task's own profile still wins.
- **Replay.** A task's review page draws the attempt on its loop's canvas (steps done, the one it's on
  or stopped at) above a timeline of its runs and gate verdicts.

## Milestones and the roadmap

Milestones live on the project page, under Waiting on you. A milestone has a name, a goal, an optional
target date and its features; you create, edit, order and fill them there (or pick one when you create a
feature, or on the feature's page), and the project manager proposes the same changes as cards.

- **Forecast.** Arithmetic only: the tasks that reached Done in the last 14 days give a rate per day, and
  each milestone's forecast is the tasks left in it and in every milestone before it, over that rate. A
  feature with no task list yet counts as the project's average tasks per planned feature (5 with none to
  go by). Every forecast shows its basis in words, and a milestone past its target date says how many days.
- **No throughput, no forecast.** With no task done in the last 14 days, the roadmap says so instead of
  guessing.
- Deleting a milestone keeps its features, in no milestone. The project manager reads the roadmap with
  `get_roadmap`.
- **Ask the project manager.** "Start a feature for CSV export", "add a Beta milestone for 15 January",
  "move offline mode to the next milestone": it drafts each as a Yes/No card in its chat, and nothing
  changes until you say yes. Yes on a feature draft creates the feature and starts Clarify. Creating
  features and changing milestones or dates are never applied by the project manager on its own; when it
  sees a date at risk it says so, with the forecast's basis, and changes nothing.

## Waiting on you and the daily digest

- **Waiting on you, across projects.** Foundry's home lists everything that needs you in every project
  (reviews, questions, sign-offs, discovered work, docs in review, Clarify questions, failed planning,
  Verify or Ship, cards), ordered by how much downstream work each one unblocks (unfinished tasks that
  depend on it, or a feature's tasks left), then oldest first. A project's own list uses the same order.
- **Daily digest.** At a set local time (Settings → Foundry → Daily digest, 08:30 by default; empty turns
  it off) Foundry posts that list to each project's Main thread with the last day's done count and each
  milestone's forecast, and sends one push. If the daemon was off at that time, the digest goes when it's
  back the same day. **Send now** sends it at once.
- **Stall nudges.** Something that has waited 24 hours (configurable, 0 turns it off) gets one push and a
  note in its project's chat. Items that had already stalled before nudges started aren't pushed in a burst;
  the digest lists them.
- Digest posts and nudges are notes for you: the project manager isn't asked about them.

## Use Foundry from your phone

Foundry has no remote access of its own: it uses Paseo's. Paseo's app for iOS and Android shows
Foundry's screens, reaches your machine from anywhere through Paseo's end-to-end encrypted relay, and
gets Paseo's push notifications. There's no VPN, port, certificate or tunnel to set up.

1. Install the Paseo app on your phone.
2. On the machine running Paseo, run `paseo daemon pair` and scan the QR code with the app (or open
   the link it prints).
3. Allow notifications for Paseo on the phone.

Foundry is in the app's sidebar. Pushes come when no Paseo window is in front: a task's push names it
(key and title) and says what it needs (a question, a sign-off, your review, a block); a feature's or the
project manager's says the same for them. Tapping one opens that task, feature or chat thread. Work
still runs on your machine, so shipping by PR uses `gh` as signed in there. While the app is in the
background Foundry stops polling, and it catches up as soon as you open it.

### Phone checklist

Run this on the phone, off your home network (mobile data), with the app paired:

- [ ] Create a quick task, start it, answer its question, review the diff and accept it as a PR,
      without touching the laptop.
- [ ] With the app closed, a push arrives within 10 seconds of an agent asking a question, names the
      task, and opens its question when tapped.
- [ ] A feature runs end to end from the phone: answer Clarify, approve the spec, plan and task list,
      sign off a gate, accept the tasks, and ship.
- [ ] Lock the phone for 5 minutes while a task runs; after unlocking, the board shows where it got to
      without a reload.

## Layout

| Path | What |
| --- | --- |
| `plugin/` | The Paseo plugin (`paseo-plugin.json`, server and client entries) |
| `plugin/server/core/` | Host-independent core: model, store, setup check, runtime. Never imports Paseo |
| `plugin/server/adapter/` | The only code that knows Paseo's SDK: workspaces, agents, scripts, hooks, tools |
| `plugin/shared/` | Plugin RPC and settings shared by server and client |
| `plugin/client/` | Screens inside Paseo's app |
| `plugin/test/` | Unit tests (`node --test`) |
| `e2e/` | A real Paseo daemon, the scripted harness and the Shout fixture repo |

## Develop

```sh
cd plugin && npm install
npm run typecheck
npm test
```

End to end, against a real Paseo 0.18 daemon on its own home and port (needs zsh, git, python3):

```sh
(cd e2e && npm install) && (cd e2e/scripted-harness && npm install)
# Scratch folder and port: FOUNDRY_E2E_WORK (default $TMPDIR/foundry-e2e, emptied on each run) and FOUNDRY_E2E_PORT (6790)
bash e2e/smoke.sh                 # scripted harness, as CI runs it
HARNESS=claude bash e2e/smoke.sh  # real Claude Code, on a Mac
bash e2e/loop2.sh                 # loop 2: two tasks through checks, review, a question and accept; PM chat and a card
bash e2e/loop1.sh                 # loop 1: idea to approved task list, its tasks, Verify, then Ship by local merge
bash e2e/quick.sh                 # Quick flow: spec, plan and task list in one turn, approved once
bash e2e/ship-pr.sh               # M2 exit test: Ship by GitHub PR with a fake gh, then reopen the Done feature by
                                  # editing its spec, turn a failed Verify requirement into a task, merge a second PR
bash e2e/slices.sh                # slices exit test: three slices as stacked PRs, promoted and retargeted in order,
                                  # a spec change landing in the building slice
bash e2e/pages.sh                 # page checks: a frontend task's page step against its Paseo service, with a screenshot
bash e2e/supervision.sh           # supervision: a silent builder is stopped and retried, and the retry passes
bash e2e/quicktasks.sh            # quick tasks: one ships as its own PR; discovered work lands in Backlog
bash e2e/flows.sh                 # M3 exit test: a task list on frontend and bugfix with one loop changed before approving,
                                  # a page check with its screenshot, a repro, a project loop whose silent builder is
                                  # retried, and a quick task shipped as its own PR
bash e2e/lead.sh                  # M3.6 exit test: the daily digest at its local time, ranked by what each item unblocks;
                                  # the roadmap answer, and a feature draft and a move as Yes/No cards
bash e2e/exit.sh                  # M1 exit test: loop 1 with a spec edit during Build, through Verify and Ship
bash e2e/ui.sh                    # the same scenario clicked through Foundry's screens in Paseo's web app (needs Playwright)
bash e2e/designer-ui.sh           # the loop designer's screens: library, canvas, an edit published with a task moved
bash e2e/designer.sh              # loop designer exit test: a duplicated loop with a gate, pinned versions, a task moved
                                  # to v2, LOOP_STALE, LOOP_IN_USE then archive and delete, a hand edit, LOOP_READ_ONLY
bash e2e/devreset.sh              # dev-reset: the preview changes nothing; --yes empties Foundry's data and reloads it
```

## Install on your own Paseo

```sh
scripts/install-local.sh          # install, or update and reload after you pull
scripts/install-local.sh --pull   # git pull --ff-only first
scripts/install-local.sh --dev    # also turn on the development helpers (scripts/dev-reset.sh, Settings → reset)
```

It installs the plugin's dependencies, type-checks, then installs Foundry into your running Paseo
(or reloads it if it's already there) and waits until Paseo reports it running. `PASEO_HOME` picks a
daemon home other than `~/.paseo`. Paseo runs the plugin from this checkout, so keep it in place.

Foundry appears in Paseo's sidebar. On a first install it asks for its **agent profiles** (required):
for each role (builder, reviewer, planner, project manager) pick a harness and a model from what Paseo has
on this machine, or copy one role's choice to all. **Create agent profiles** adds only the missing
profiles to Paseo's settings, plus a `foundry-<harness>` provider that hides Paseo's own agent tools from
Foundry's agents. Existing profiles are never changed. You can point a profile at any Paseo provider
later: when it names a built-in harness bare (say `opencode`), the setup check adds `foundry-opencode` and
Foundry runs the profile through it. A plugin's provider (say `antigravity`) can't be wrapped, because Paseo
lets a provider extend only its built-in harnesses; the setup check warns that its agents see Paseo's tools.

Then it lists your Paseo projects. The first time you use one, Foundry says what it will do in that repo
and waits for your yes.

Then: the features overview, a feature's docs and approvals, the review panel for each task, Verify and
Ship, and the project manager's chat with its cards. After an update, a one-time What's new card lists
the changes; a change to how Foundry acts on your code waits for Got it before those actions run. If its
database can't be opened or upgraded, Foundry changes nothing and starts in safe mode, naming the backup.

### Shipping by GitHub pull request

A project that ships by PR uses the `gh` CLI on the machine the Paseo daemon runs on, with that
machine's own GitHub login. Foundry stores no GitHub token. Set it up once on that machine with
`gh auth login`, and check it with `gh auth status`. Foundry pushes over the repo's own git remote and
credentials (SSH key or credential helper), so `git push` from the repo must work without a prompt. If
`gh` is missing or signed out, Ship stops with `GH_MISSING` or with gh's own message. Projects that ship by local merge
don't need `gh`.

To uninstall, use Settings → Foundry → Before you uninstall, or the script. Uninstalling on its own
deletes nothing, so reinstalling picks up where you left off:

```sh
scripts/uninstall-local.sh           # list what Foundry left behind, then remove the plugin
scripts/uninstall-local.sh --purge   # first stop its work, remove the profiles it added that nobody changed,
                                     # and delete its data (a final copy is kept beside the folder)
```

Branches in your repos are never deleted, and Foundry's providers stay in Paseo's settings (a plugin
can't delete them).

To test onboarding from scratch (development installs only):

```sh
scripts/dev-reset.sh             # show what a reset would remove
scripts/dev-reset.sh --yes       # archive Foundry's workspaces, remove foundry-* profiles, empty its data (copied to /tmp), reload
scripts/dev-reset.sh --sandbox   # a separate throwaway Paseo daemon with a fresh Foundry; your Paseo is untouched
```

To look at the screens with real data, start a throwaway Paseo with a sample to-do app (needs `cd e2e && npm ci`
once; the scripted harness stands in for the agents). It seeds a Todo project with a feature building, a spec
in review, a paused feature, a quick task in review and discovered work; an empty project with no checks; and
a repo not used with Foundry yet:

```sh
scripts/sample-project.sh          # then open http://127.0.0.1:6795 (Paseo's web app)
scripts/sample-project.sh --stop
```

Foundry keeps its data in `~/.foundry-paseo/foundry.db` (`FOUNDRY_HOME` moves it). It refuses a database that another program made, such as the older Go Foundry's `~/.foundry`, rather than change it.

The setup check lists anything missing (role profiles, a
provider that leaves Paseo's orchestration tools on, MCP injection off, a daemon shell that isn't zsh)
and how to fix it.
