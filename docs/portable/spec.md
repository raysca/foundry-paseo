# Foundry portable spec

Version 0.1 (draft), derived from foundry-paseo at `cafd834`.

## 1. What Foundry is

Foundry is a workflow orchestrator for software changes made by coding agents. It turns intent (an
idea, a bug, a spec) into merged code through a fixed, inspectable flow, and it never takes an agent's
word for whether the work is good.

Three ideas carry the whole design:

1. **The runner decides, not the agent.** An agent proposes (a spec, a task graph, a diff, a verdict).
   The orchestrator validates the proposal, runs the gates itself, and moves state. An agent cannot mark
   its own work as passed.
2. **Everything is bound to a commit.** Every approval, review, sign-off and ship names the SHA it was
   made at. If the code moved, the action is refused and has to be made again.
3. **Loops are data.** What a task goes through (build, checks, review, a human gate) is a versioned
   definition, frozen onto the task when it starts, not code paths.

Foundry has two loops and one helper:

- **Loop 1, the feature flow.** Idea to shipped feature: Clarify, Spec, Plan, Tasks, Build, Verify,
  Ship, Done. Each document is approved by a person at a SHA.
- **Loop 2, the task loop.** One task, one isolated workspace, run through its loop's steps unattended
  until it comes back for review as a commit.
- **The project manager (PM).** A chat agent with read access to everything and a narrow, warn-first
  set of actions. It can never approve, accept, merge or ship.

## 2. Layers

```
┌───────────────────────────────────────────────────────────────┐
│ Surfaces (optional)  board, review, docs, loop editor, chat,  │
│                      CLI, slash commands, phone pushes        │
├───────────────────────────────────────────────────────────────┤
│ Foundry API          commands and queries (section 9)         │
├───────────────────────────────────────────────────────────────┤
│ Core                 model, state machines, loops, gates,     │
│                      validation, store, scheduler, recovery   │
├───────────────────────────────────────────────────────────────┤
│ Host capabilities    agents, workspaces, commands, tool       │
│ (section 8)          transport, human channel, + optional     │
├───────────────────────────────────────────────────────────────┤
│ Host                 Paseo │ Claude Code │ Codex │ CI │ …     │
└───────────────────────────────────────────────────────────────┘
```

- **Core** is everything in sections 3 to 7. It is the same on every host. It never imports a host SDK.
- **Host capabilities** (section 8) are the only way the core touches the outside world beyond git and
  its own store. A host adapter implements them.
- **Foundry API** (section 9) is the set of commands and queries a person, a UI, a CLI or an MCP client
  uses. It is host-independent too; a surface is a view over it.

## 3. Concepts

| Concept | What it is |
| --- | --- |
| **Project** | A git repository with a base branch, a short key (`SC`), a default loop and a ship mode (`pr` or `local_merge`). |
| **Feature** | A unit of loop 1. Has a slug, a stage, a status (`active`, `paused`, `cancelled`), a flow (`standard` or `quick`), one branch and one integration workspace where that branch is checked out. |
| **Doc** | One of a feature's three documents, `spec`, `plan`, `tasks`, kept as files in the feature folder (`.foundry/features/<slug>/`) on the feature branch. Status: `drafting`, `in_review`, `approved`, `stale`. |
| **Requirement** | A numbered requirement of the spec (`R1`, `R1.1`) with acceptance criteria in EARS form. Tasks cover requirements; Verify reports on each. |
| **Issue (task)** | A unit of loop 2. Key (`SC-12`), title, description, acceptance, requirement refs, dependencies, expected paths (`touches`), size, priority, loop, task-level checks, optional profile, status, reason, flag. Origin: `feature`, `quick` or `discovered`. |
| **Slice** | An optional ordered group of a feature's tasks that ships as its own PR. At most two slices are active (one-deep stack). |
| **Loop** | An ordered list of steps (section 5.3). Built-in or project-defined (`.foundry/loops/<name>.yaml` on base). |
| **Loop version** | An immutable, numbered snapshot of a loop. A task is pinned to one. |
| **Attempt** | One run of an issue through its loop: its frozen loop, builder agent, reviewer agent, task workspace, check workspace, current step, fix rounds, reworks, head SHA and tree SHA, outcome. |
| **Run** | One recorded unit of work inside an attempt or a feature: an agent turn, a check, a review, a plan turn, a verify. Has a status and, where it applies, the SHA it ran at. |
| **Verdict** | An agent's structured report: `pass`, `rework`, `fail`, or `human`, with a reason, findings and, for reviewers, the gates it could not run (`unverified`). |
| **Review** | A recorded decision on an attempt (an agent verdict, your accept, rework, sign-off or reject) with the head and tree SHA it was made at. |
| **Question** | A blocking question from an agent to a person, live (the agent waits) or waiting (the agent ended its turn). |
| **Milestone** | A named group of a project's features with a goal, an optional target date and a position. A feature is in at most one. The roadmap forecasts each from recent throughput (tasks Done in the last 14 days), in order, and states its basis. |
| **Card** | A PM proposal that changes work, with warnings, waiting for your yes. |
| **Event** | An append-only ledger entry: kind, actor, entity, detail. Every state change writes one. |
| **Actor** | Who made a change: `you` (the person), `system` (the orchestrator), `agent`, `pm`, `host-user` (someone acting through the host, outside Foundry). |
| **Role** | `builder`, `reviewer`, `planner`, `pm`. An agent has exactly one role for its life. |

## 4. Loop 1: the feature flow

### 4.1 Stages

```
clarify ─► spec ─► plan ─► tasks ─► build ─► verify ─► ship ─► done
            ▲        ▲       ▲        │        │  ▲      │
            └────────┴───────┴── spec change ──┘  └──────┘ (base moved, PR got new commits)
```

| Stage | Who works | Leaves when |
| --- | --- | --- |
| `clarify` | Planner asks at most 7 questions in one round (`ask_questions`), each with a recommended answer. | You answer, or the planner has none. |
| `spec` | Planner writes `spec.md` and its requirements (`propose_requirements`). Requirements MUST pass EARS lint. | You approve the spec at its SHA. |
| `plan` | Planner writes `plan.md`. | You approve the plan at its SHA. |
| `tasks` | Planner proposes the task graph (`propose_tasks`). The core validates it; nothing is recorded until it passes. | You approve the proposal at its SHA (you may cut tasks first). Issues are created, pinned to loop versions. |
| `build` | Loop 2 runs the feature's tasks. Each accepted task merges into the feature branch (or its slice's branch). | Every task of the front slice is `Done` or `Cancelled`. |
| `verify` | The core merges base in, runs every task's checks plus the default loop's check step at the merged head on a fresh check workspace (no fix rounds), then a reviewer reports per requirement (`report_requirements`). | All pass, or you choose to ship with gaps, or you turn a failure into a task (back to `build`). |
| `ship` | The core prepares the ship: a PR (ship mode `pr` with a remote) or a local merge into base. | The PR merges, or you accept the local merge at the SHA you read. |
| `done` | | A spec edit reopens the feature on a new branch from base. |

The **quick flow** writes spec, plan and task list in one planner turn and asks for one approval.

### 4.2 Rules of loop 1

- One planner session per feature, working in the feature's integration workspace.
- **Write guard.** After every planner turn the core resets anything outside the feature folder, undoes
  any commit the planner made, then commits the docs itself. Reverted paths are recorded (`write_guard`).
- **SHA-bound approvals.** `approveSpec`, `approvePlan` and `approveTasks` name the SHA you read. A moved
  doc is `STALE_APPROVAL`; a changed proposal is `PROPOSAL_CHANGED`.
- **Task graph validation** (no LLM): every requirement covered, refs exist, no cycles, dependencies
  valid, loops exist (`TASKS_INVALID`, `REQUIREMENTS_MISSING`, `UNKNOWN_REQUIREMENT`). The core returns
  waves, the critical path and warnings (two tasks touching the same paths, for example). Priority comes
  from the critical path.
- **Spec change during build.** Editing an approved spec opens a spec change. The planner proposes a
  change set: each existing task tagged `keep`, `update`, `flag` or `cancel`, plus new tasks tagged
  `new`, `followup` or `removal`. Renumbering requirements is refused (`REQUIREMENTS_RENUMBERED`). While a
  change is open, accepting a task of that feature is `FEATURE_BUSY` and open PRs are left alone.
- **Base integration.** A local-merge ship merges at the SHA you read. If base moved since Verify, the
  ship is refused and Verify runs again (`BASE_MOVED`). A PR that gets new commits sends the feature
  back to Verify.
- **Slices** (optional). The front slice lives on the feature branch and the feature's stage mirrors it.
  While the front slice is in Ship, the next one builds on a branch cut from it, and its PR is stacked
  on the front's. When the front ships, the next is promoted and its PR retargeted at base. A task of a
  slice that can't start yet is `SLICE_ORDER`.

## 5. Loop 2: the task loop

### 5.1 Issue statuses

```
Backlog ⇄ Ready ─► In_Progress ⇄ Awaiting_Human
                      │   ▲            │
                      ▼   │            ▼
                   In_Review ◄─────────┘
                      │
                      ▼
                    Done          (any non-terminal) ─► Cancelled
In_Progress / Awaiting_Human ─► Failed ─► Ready | In_Progress
In_Progress / Ready          ─► Blocked ─► Ready | In_Progress
```

Every allowed move, with who may make it. Anything else MUST be refused with `INVALID_TRANSITION`
(carrying the current status and the allowed moves).

| From | To | Actors |
| --- | --- | --- |
| Backlog | Ready | you, system, pm |
| Ready | Backlog | system, you |
| Ready | In_Progress | you, system |
| In_Progress | Awaiting_Human | system |
| Awaiting_Human | In_Progress | you, system |
| In_Progress, Awaiting_Human | In_Review | system |
| In_Progress, Awaiting_Human | Failed | system |
| In_Progress, Ready | Blocked | system |
| In_Review | Done | you, system |
| In_Review | In_Progress | you, system |
| Failed, Blocked | Ready | you, pm, system |
| Failed, Blocked | In_Progress | you, system |
| any non-terminal | Cancelled | you, pm, system |

`Done` and `Cancelled` are terminal. `Failed` and `Blocked` carry a **reason**: `HARNESS_MISSING`,
`INFRA_ERROR`, `AGENT_ERROR`, `TIMEOUT`, `INTERRUPTED`, `MERGE_CONFLICT`, `SETUP_FAILED`, `REVIEW_FAIL`,
`LOOP_MISSING`. `In_Review` and `Awaiting_Human` may carry a **flag** saying why it came to you:
`CHECKS_FAILED`, `REPRO_FAILED`, `PAGE_CHECK_FAILED`, `REVIEW_REWORK`, `REVIEW_HUMAN`,
`REVIEW_UNVERIFIED`, `NO_REVIEW_VERDICT`, `NO_REVIEWER`, `NO_VERDICT`, `BUILDER_NEEDS_HUMAN`,
`GATE_REJECTED`, `MERGE_CONFLICT`, `SPEC_CHANGED`, `LOOP_MISSING`.

### 5.2 Scheduling

- A Backlog issue whose dependencies are all `Done` moves to `Ready`.
- Ready issues start by priority, then age, when: dependencies are done, setup has no errors, auto-start
  is not paused, and (for a feature task) its slice allows it. Quick tasks and discovered work never
  start on their own.
- A double start MUST NOT create two attempts (checked again inside the transaction that creates one).
- Concurrency (how many agents run at once) is a host or configuration limit, not a loop rule.

### 5.3 Step kinds

A loop is an ordered list of named steps. The first step MUST be `agent`. Step names are unique.

| Kind | What the core does | Fields |
| --- | --- | --- |
| `agent` | A builder turn. The first `agent` step starts the builder session in a new task workspace; later ones continue the same session. After the turn the core commits the workspace itself. | `prompt`, `profile` (first agent step only) |
| `check` | Runs the project's checks (or the named ones, plus the task's own) at the committed SHA in a separate check workspace. Every check runs; failures are collected. Required `paths` must exist. | `scripts`, `paths`, `max_fix_rounds`, `timeout_minutes` |
| `repro` | Runs the reproducing test with the fix reverted (it MUST fail) and with it (it MUST pass). | `script`, `max_fix_rounds`, `timeout_minutes` |
| `page` | Starts the app as a service, runs the page-check script against its URL (`FOUNDRY_PAGE_URL`, `FOUNDRY_PAGES`, `FOUNDRY_SCREENSHOTS`) and keeps the screenshots for review. | `service`, `script`, `max_fix_rounds`, `timeout_minutes` |
| `review` | Starts a reviewer in the task workspace with the diff, check results and screenshots. It calls `report_verdict` once. | `prompt`, `back_to`, `max_reworks`, `profile` |
| `human` | The task waits for your sign-off at its current commit. Reject sends it back to `back_to`. | `prompt`, `back_to`, `max_reworks` |

Loop validation (the same rules for the runner, the editor and a hand-edited file): at least one step;
first is `agent`; known kinds; unique names; only the first agent step names a profile; `back_to` names
an earlier `agent` step; limits are whole numbers ≥ 0. A loop that fails is `LOOP_INVALID`; one that
doesn't exist is `LOOP_MISSING`; an archived one is `LOOP_ARCHIVED` for new picks.

Built-in loops: `backend` (build, check, review), `frontend` (+ page), `bugfix` (fix, repro, check,
review), `docs` (write, check with no scripts, review). Built-ins are read only (`LOOP_READ_ONLY`).

### 5.4 Running an attempt

```
start ─► agent ─► commit ─► [check | repro | page]* ─► review ─► [human] ─► finish
            ▲                    │ fail                  │ rework     │ reject
            └──── fix round ─────┘                       └─ back_to ──┴─ back_to
```

- **Start.** Pin (or read) the task's loop version, freeze the loop onto the attempt, create the
  attempt and move the issue to `In_Progress` in one transaction, then start the builder with a
  pre-assigned agent id in a new workspace branched from the feature's (or slice's, or base) head.
- **After a builder turn.** Commit everything with Foundry's identity and record head and tree SHA.
  Then: a waiting question ends the attempt as `needs_human` (`Awaiting_Human`); a turn that didn't
  complete is `AGENT_ERROR` or `INTERRUPTED`; a builder verdict `fail` fails it, `human` sends it to you
  (`BUILDER_NEEDS_HUMAN`); otherwise advance. After a fix round, re-run from the step that failed.
- **Fix rounds.** A failed check, repro or page step sends its output to the builder as the next turn,
  up to `max_fix_rounds` (default from settings, 2). Then the attempt ends and comes to you flagged.
- **Review.** `pass` advances; `rework` sends findings back to `back_to` up to `max_reworks`, then comes
  to you as `REVIEW_REWORK`; `fail` fails it (`REVIEW_FAIL`); `human` comes to you (`REVIEW_HUMAN`); no
  verdict advances flagged `NO_REVIEW_VERDICT`; a `pass` with anything `unverified` comes to you as
  `REVIEW_UNVERIFIED`. If the head moved while it was reviewed, the checks and review run again.
- **Human gate.** The issue goes to `Awaiting_Human` at the head SHA. Sign-off at that SHA advances;
  reject needs a note (`FEEDBACK_REQUIRED`) and sends it back as a rework, or ends it `GATE_REJECTED`.
- **Finish.** The attempt ends `passed` if any check ran or a reviewer passed it, else `completed` with
  `NO_VERDICT`. Either way the issue goes to `In_Review` for you.
- **Your review.** Accept (merge into the feature or slice branch; fast-forward, else a merge commit; a
  conflict aborts and is flagged `MERGE_CONFLICT`), rework with feedback (the builder continues in its
  session), follow up, or cancel. Each names head and tree SHA (`STALE_REVIEW` if moved). A quick task
  accepted ships on its own: its own PR, or a local merge into base.

### 5.5 Supervision and recovery

- A turn with no activity for `idleTimeout` (15 min) or running longer than `turnTimeout` (60 min,
  excluding time waiting on a person or a host permission prompt) is interrupted, then stopped after a
  grace period, and the attempt ends `TIMEOUT`.
- `TIMEOUT`, `INFRA_ERROR` and `AGENT_ERROR` are retried with exponential backoff (2 retries, first
  after 1 min), then the issue is `Blocked`. A person starting it again resets the retries.
- **Breaker.** Three infrastructure failures in ten minutes pause auto-start until a person resumes it.
- **Recovery.** On start the core reloads its store and reconciles every active attempt, planning turn,
  verify and PM turn with the host's agent status. Unknown status (the host didn't answer) is retried; it
  is not treated as gone.
- **Untracked turns.** A turn the core didn't start (someone typed into the agent through the host) is
  recorded and committed apart with a distinct identity. It never advances a loop or a stage.

### 5.6 Questions

`ask_human` holds the builder's tool call open for the question window (default 10 min). An answer in
time is returned as the tool result. Otherwise the tool tells the agent to end its turn, the attempt
ends `needs_human` (`Awaiting_Human`), and the answer later resumes the same session as a new turn.
This two-phase pattern MUST work on every host: it is what lets an agent wait for a person who is away.

## 6. The PM

- One chat per project (threads allowed), on its own branch.
- Read tools over everything: overview, board, feature, issue, run log tails.
- `propose_actions` (`set_priority`, `retry`, `cancel`) and `create_quick_task`. An action that touches
  no active work applies at once (`applied`); one that touches an active task, its workspace or a
  feature branch becomes a **card** with warnings that waits for your yes. All actions of one call apply
  together or not at all.
- Planning proposals in `propose_actions` (`create_feature`, `create_milestone`, `update_milestone`,
  `move_feature`) always become a Yes/No card, whatever they touch: you are the product owner and decide
  what gets built and when. Yes on `create_feature` creates the feature (and starts Clarify) after the
  card's other actions commit. A card may name a milestone an earlier action of the same card creates.
  A new target date before the milestone's forecast is a warning with the forecast's basis. When the PM
  spots a risk to a date on its own it says so and changes nothing.
- **Waiting on you** spans projects: each item (task review, question, sign-off, discovered work, a
  feature's doc in review, Clarify questions, failed planning, Verify or Ship, a card) carries how many
  unfinished tasks it unblocks (transitive dependents, or a feature's tasks left with estimates), and the
  list is ordered by that, then oldest first. A **daily digest** at a set local time posts the list to each
  project's Main thread as a note the PM isn't asked about, with one push; a **stall nudge** pushes an item
  once after it has waited a set number of hours.
- No tool exists for approving docs, accepting reviews, merging or shipping. The PM periodically triages
  new failures and discovered work into chat posts: one post per task in the Updates thread, carrying
  the task, a status (Failed, Flagged or Done) and a one-line summary for the developer, with the full
  report for the PM. A task reaching Done is posted for the developer only and starts no PM turn.

## 7. Invariants

These hold on every host. A conforming implementation MUST enforce each in the core, not rely on the
host or the agent to respect it. Where enforcement needs a host capability, section 8 says so.

**State**

- **I1. Transitions are checked.** Every issue status change goes through one function that applies the
  transition table (5.1) with an actor and writes an event. Multi-row changes that must be
  all-or-nothing happen in one store transaction.
- **I2. Everything is ledgered.** Every status change, approval, verdict, review, reset, question and
  card writes an event with its actor.
- **I3. Durable and recoverable.** The store is the source of truth. A restart loses no decided state,
  resumes or cleanly ends every running thing, and never runs a step twice. Agent ids are assigned by the
  core before the agent starts, so its first turn and any crash are recognised.
- **I4. Upgrades never corrupt.** Store migrations are append-only, each in its own transaction, after a
  backup. A newer or foreign database is refused untouched.

**Gates**

- **I5. The runner decides.** Only the core runs checks and only the core moves a task forward. A
  builder can report `fail` or `human`, never `pass`.
- **I6. Builders can't change how they're checked.** Check definitions are read from base, not from the
  task branch. Before running, the check workspace restores from base the check catalog file and every
  file the check commands name; a catalog the task added is removed. Checks run in a separate workspace
  at the committed SHA, so the builder's live workspace can't influence them.
- **I7. Reviewers can't change code.** After a review turn, any uncommitted change and any commit the
  reviewer made is reset to the reviewed head (`reviewer_changes_reset`).
- **I8. Reviewers can't pass without gates.** If no checks ran, the reviewer is told to run the
  project's gates itself. A `pass` that lists gates it couldn't run goes to a person
  (`REVIEW_UNVERIFIED`). An attempt with neither checks nor a reviewer pass is flagged `NO_VERDICT`. A
  verdict on a head that moved doesn't count.
- **I9. Planners write only docs.** The write guard (4.2) runs after every planner turn, tracked or not.
- **I10. Loops are frozen.** An attempt runs the loop frozen on it at start; a task is pinned to a loop
  version. Editing a loop never changes a running or pinned task. Moving tasks to a new version is an
  explicit act.
- **I11. Bounded.** Fix rounds, reworks, retries, turn time and idle time all have limits. No loop can
  run forever.

**Authority**

- **I12. Commit-bound actions.** Approvals, accepts, reworks, sign-offs, cancels at review and ships name
  the SHA (and for reviews, tree SHA) they were made at, and are refused if it moved (`STALE_APPROVAL`,
  `STALE_REVIEW`, `STALE_HEAD`, `BASE_MOVED`).
- **I13. Role-bound tools.** Each role gets only its own tools (8.2). Every tool call is checked against
  the core's record of the calling agent's role and refused otherwise (`TOOL_REFUSED`).
- **I14. People-only actions.** Approving a doc, accepting or reworking a task, signing off a gate,
  accepting a card and shipping are actions of `you`. No agent tool performs them.
- **I15. Warn first.** An agent action that touches active work becomes a card for a person.
- **I16. Foreign input never drives.** Turns and merges made outside Foundry are recorded and contained,
  never treated as Foundry's own progress.
- **I17. Never destructive by default.** Foundry never deletes branches in your repo, never overwrites
  host configuration it didn't create, and never ships a merge nobody verified.

## 8. Host capabilities

A host adapter gives the core the capabilities below. **Required** ones are needed for loop 2 to run
at all. **Optional** ones improve the experience; the "without it" column is the behaviour a conforming
core MUST fall back to, so an adapter can start small.

The interface is described in TypeScript for precision; an adapter can be written in any language as
long as the semantics hold.

### 8.1 Required

| # | Capability | Contract | Paseo today |
| --- | --- | --- | --- |
| R1 | **Agent sessions** | Start an agent with a core-assigned id, a role, a place (new workspace from a ref, an existing workspace, or a directory), a prompt and an optional profile. Send it a message (starts a new turn in the same session). Interrupt. Kill. Status (`running`, `idle`, `error`, `gone`, `unknown`). Last reply text. | Paseo agents and profiles |
| R2 | **Turn events** | Tell the core when an agent's turn ends, with outcome (`completed`, `failed`, `canceled`, plus message) and whether the core started it. | `agent.turn.before/after` hooks |
| R3 | **Tool transport with caller identity** | Expose the role's tools (8.2) to the agent, and tell the core which agent made each call. | Paseo agent tools, attached in `agent.open.before` |
| R4 | **Isolated workspaces** | Create a worktree workspace from a ref (new branch named from a slug) or on an existing branch; archive it. Return its path and branch. The orchestrator MUST be able to run git in that path. | Paseo worktree workspaces |
| R5 | **Command runner** | Run a named check in a workspace with env and timeout, wait for its exit code and output. | `paseo.json` scripts via the daemon |
| R6 | **Check catalog** | Name the checks a project has at a given ref, with their commands, so the core can resolve and pin them (I6). | `paseo.json` `scripts` of type `script` |
| R7 | **Human channel** | A way for a person to see what waits on them (questions, reviews, approvals, gates, cards) and act on it through the Foundry API (section 9). It can be a UI, a CLI, slash commands or chat. | Foundry's screens in Paseo |

R4 and R5 have a **core default**: a host that offers nothing better can let the core create git
worktrees itself and run checks as shell commands. R6 has a **portable default** too:
`.foundry/checks.yaml` on base, used when the host has no native catalog.

### 8.2 The agent tool contract

Tools are the only way an agent changes Foundry's state. Names, inputs and refusals are part of the
spec; schemas live with the core and are bound to each host's transport by the adapter.

| Role | Tools |
| --- | --- |
| builder | `ask_human(question, choices?)`, `report_verdict(decision: fail \| human, reason, action_required?)`, `report_discovered_work(title, description, why?)` |
| reviewer | `report_verdict(decision: pass \| rework \| fail \| human, reason, findings?, action_required?, unverified?)`, `report_requirements(results[])` (Verify only), `report_discovered_work(...)` |
| planner | `ask_questions(questions[])`, `propose_requirements(requirements[])`, `propose_tasks(tasks[], slices?)`, `comment_on_doc(doc, line, body)` |
| pm | `get_project_overview`, `get_roadmap`, `get_board`, `get_feature`, `get_issue`, `get_run_log_tail`, `propose_actions(reason, actions[])`, `create_quick_task(title, description?, loop?)` |

A refusal comes back as a tool error whose text starts with the error code (`TOOL_REFUSED: …`,
`TASKS_INVALID: …`), so the agent can react and try again.

**Tool isolation.** Foundry's agents SHOULD NOT have the host's own orchestration tools (spawning
agents, creating workspaces, merging). If they do, an agent could step around the loop.

### 8.3 Optional

| # | Capability | What it gives | Without it |
| --- | --- | --- | --- |
| O1 | **Activity marker** | A value that changes whenever the agent does something, so silent turns are caught. | Only the turn timeout applies; idle detection is off. |
| O2 | **Services** | Start a long-running app script in a workspace on a free port and wait until it answers. | `page` steps are skipped with a hint (`check_skipped`), never silently passed. |
| O3 | **Notifications** | Tell the person something needs them, with a target (task, feature, chat). | The human channel shows it next time they look. |
| O4 | **Timeline annotations** | Show check results, verdicts and questions inline in the agent's transcript. | Events stay in the ledger and review views. |
| O5 | **Untracked turn detection** | Say whether a turn was started by the core or by someone else. | Every turn on a Foundry agent is treated as the core's; the host SHOULD then not let people type into Foundry agents. |
| O6 | **Permission-wait signal** | Tell the core an agent waits on a host permission prompt. | Supervision clocks keep running; a long prompt can time the turn out. |
| O7 | **Native question routing** | Route the harness's own "ask the user" tool into Foundry's question flow. | Agents are told to use `ask_human`; a native question goes wherever the host sends it. |
| O8 | **Tool restriction** | Run Foundry's agents with the host's orchestration tools hidden. | The setup check warns; tool isolation (8.2) relies on prompts. |
| O9 | **Agent profiles** | List harnesses and models; create the role profiles on onboarding; remove only the ones the core created. | Roles use the host's default agent, configured by the person. |
| O10 | **Lifecycle events** | Workspace archived, agent archived (by a person, outside Foundry). | Discovered on the next status check or recovery. |
| O11 | **Remote delivery** | Push a branch and open, follow and retarget pull requests. | Ship mode `local_merge` only (`GH_MISSING` for `pr`). Paseo uses the core's `gh` default. |
| O12 | **Workspace setup** | Run the project's setup when a workspace is created. | The core runs the catalog's setup command itself, or none. |
| O13 | **Rich UI** | Board, docs with line comments, review with diff and replay, loop editor, PM chat. | The API through any human channel (CLI, slash commands, MCP tools). |
| O14 | **Concurrency** | The host caps how many agents run at once. | The core caps it (`maxConcurrent`). |

### 8.4 Interface sketch

```ts
interface Host {
  // R1, R2
  startAgent(spec: {
    agentId: string; role: Role; prompt: string; title: string; profile?: string | null;
    place: { kind: "new-worktree"; repo: string; slug: string; fromRef: string }
         | { kind: "workspace"; workspaceId: string }
         | { kind: "directory"; path: string };
    env?: Record<string, string>; refs: { issueKey?: string; attemptId?: number; featureId?: number };
  }): Promise<{ agentId: string; workspaceId: string; path: string; branch?: string }>;
  send(agentId: string, text: string): Promise<void>;
  interrupt(agentId: string): Promise<void>;
  kill(agentId: string): Promise<void>;
  agentStatus(agentId: string): Promise<"running" | "idle" | "error" | "gone" | "unknown">;
  lastReply(agentId: string): Promise<string>;
  // R4
  createWorktree(o: { repo: string; slug?: string; from?: string; branch?: string; purpose: string }):
    Promise<{ workspaceId: string; path: string; branch: string }>;
  archiveWorkspace(workspaceId: string): Promise<void>;
  // R5, R6
  checkCatalog(repo: string, ref: string): Promise<{ checks: Check[]; services: string[]; file?: string } | null>;
  runCheck(o: { workspaceId: string; check: string; env: Record<string, string>; timeoutMs: number }):
    Promise<{ code: number; output: string; ref?: string }>;
  // Optional: each may be absent
  agentActivity?(agentId: string): Promise<string | null>;                     // O1
  startService?(o: { workspaceId: string; script: string; timeoutMs: number }): Promise<ServiceStart>; // O2
  stopService?(workspaceId: string, script: string): Promise<void>;
  notify?(n: { title: string; body: string; key: string; target?: EntityRef }): Promise<void>; // O3
  annotate?(agentId: string, rowId: string, data: TimelineData): Promise<void>; // O4
  agents?: { harnesses(): Promise<Harness[]>; writeProfiles(c: ProfileChoice[]): Promise<…>; removeProfiles(ids: string[]): Promise<string[]> }; // O9
  delivery?: { push(repo: string, branch: string): Promise<void>; openPr(…): Promise<PrInfo>; viewPr(…): Promise<PrInfo>; retarget(…): Promise<void> }; // O11
  facts(): Promise<{ findings: Finding[] }>; // host-specific setup findings, judged by the adapter
}

// What the adapter calls on the core (R2, R3 and the optional events)
interface HostEvents {
  onTurnStart(agentId: string, tracked: boolean): void;
  onTurnEnd(agentId: string, outcome: { kind: "completed" | "failed" | "canceled"; message?: string }, tracked: boolean): Promise<void>;
  callTool(agentId: string, tool: string, input: unknown, signal?: AbortSignal): Promise<ToolResult>;
  onPermission?(agentId: string, waiting: boolean): void;      // O6
  onNativeQuestion?(agentId: string, text: string): Promise<string | null>; // O7
  onWorkspaceArchived?(workspaceId: string): Promise<void>;    // O10
  onAgentArchived?(agentId: string): Promise<void>;
}
```

### 8.5 Drive modes

How agents get started differs by host. The core supports two modes; an adapter picks one.

**Push** (the core starts agents). The core calls `startAgent`, the host runs the agent, and turn ends
come back as events. The core's process lives as long as the host and ticks its scheduler on a timer.
Paseo works this way, and so does any host where a program can start agent sessions: the Claude Agent
SDK, headless `claude -p` sessions with resume, `codex exec`, a CI job.

**Pull** (the host's own agent loop asks for work). The host cannot be told to start an agent; instead
its main session asks the core what to do next and runs it, for example as a subagent. The adapter turns
`startAgent` into a queued work item:

```
next()          → { agentId, role, path, prompt, token } | { wait: "person", items: [...] } | { idle: true }
turn_end(agentId, outcome)  ← from a hook (e.g. SubagentStop) or an explicit tool call
```

Pull mode is weaker and a conforming adapter MUST say which guarantees it loses:

- **Identity** (R3) is a bearer token the core puts in the agent's prompt and every tool call carries,
  unless the host attests the calling agent itself.
- **Supervision** (5.5) only applies when the host reports activity or turn ends; the core can't
  interrupt a subagent it can't reach.
- **Ticks** happen on each call into the core, not on a timer.

Push is the recommended mode wherever the host allows a program to start agent sessions.

### 8.6 Where each host's capabilities come from

| Capability | Paseo (current) | Claude Code plugin (proposed) | Codex (proposed) |
| --- | --- | --- | --- |
| Core process | Paseo plugin server | MCP server bundled in the plugin, started with the session (or a small local daemon the MCP server attaches to, so work survives the session) | MCP server, or a local daemon |
| R1 agents | Paseo agents + profiles | Push: headless Claude Code sessions (Agent SDK or `claude -p --resume`). Pull: subagents defined by the plugin (`foundry-builder`, `foundry-reviewer`, …) | Push: `codex exec` sessions with resume |
| R2 turn events | Paseo hooks | Push: the session's stream ends. Pull: `SubagentStop` hook calls `turn_end` | Push: process exit / stream end |
| R3 tools + identity | Paseo agent tools, caller attested | Foundry's MCP server, with a per-agent token (push sessions can be given their own MCP config with the token in env, which is attested enough) | MCP server, per-agent token |
| R4 workspaces | Paseo worktrees | Core default (git worktrees) | Core default |
| R5 commands | `paseo.json` via daemon | Core default (shell) | Core default |
| R6 check catalog | `paseo.json` | `.foundry/checks.yaml` (or `package.json` scripts, `Makefile` targets, by adapter choice) | Same |
| R7 human channel | Foundry screens in Paseo app | Slash commands (`/foundry:board`, `/foundry:review SC-12`, `/foundry:approve spec`) plus MCP tools the main session can call on your behalf, scoped so only you trigger people-only actions | Custom prompts / slash commands + MCP tools |
| O1 activity | Timeline marker | Push: stream events | Push: stream events |
| O3 notify | Paseo pushes (desktop and phone) | Terminal notification hook, or none | None |
| O8 tool restriction | `foundry-<harness>` provider with `disabledTools` | Per-session `--allowedTools` / `--disallowedTools` in push mode; subagent `tools:` list in pull mode | Sandbox and approval policy per session |
| O11 delivery | Core `gh` default | Core `gh` default | Core `gh` default |
| O13 UI | Full | None (an optional local web view over the API could come later) | None |

The Claude Code and Codex columns are a design proposal to be checked against each tool's current
plugin surface when an adapter is built. Mechanisms named there are examples, not commitments.

**People-only actions on chat hosts.** On a host where the human channel is the same agent session that
could call tools, I14 needs care: the API's people-only commands MUST NOT be exposed as tools to
Foundry's role agents, and when exposed to the person's main session they SHOULD require a typed
confirmation (a slash command the person runs, or a confirmation token shown only to the person).

## 9. Foundry API

The commands and queries every surface uses. Each command takes an actor (`you` from a surface) and
returns the new state or a coded error. People-only commands are marked ●.

| Area | Commands | Queries |
| --- | --- | --- |
| Projects | adopt repo, set default loop, set ship mode, resume auto-start | projects, setup findings |
| Features | create (idea, flow), answer Clarify, ● approve spec/plan/tasks (SHA), cut task, revise doc (note, comments), comment on a line (SHA), edit doc (base SHA), discard change, pause/cancel, ● ship with gaps, task from a Verify failure, verify, prepare ship, ● accept ship (head, tree) | features overview, feature, doc, revisions, doc diff |
| Tasks | create quick task, start, answer question, ● accept (head, tree), ● rework (head, tree, feedback), follow up, ● cancel at review, ● sign off / reject gate (SHA), move to loop version | board, issue, review (diff, checks, verdicts, replay), attention |
| Loops | save draft, duplicate, ● publish (base version, move tasks), archive, delete, restore a file removed from base | loops, loop, history, diff |
| PM | send message, retry turn, ● accept card, reject card | chat threads |
| Install | acknowledge changes, stop all work, uninstall plan | what's new, leftovers |

## 10. Conformance

- **Core conformance.** The core's own test suite runs against a fake host that implements R1 to R6 with
  real git worktrees, scripted agents and shell checks. Every invariant in section 7 has a test.
- **Adapter conformance.** A shared scenario suite (a task through checks, a fix round, a review rework,
  a question answered after the window, a human gate, a reviewer edit reset, a builder weakening a check,
  a crash mid-turn, loop 1 to ship by local merge) runs against each adapter with a scripted harness. An
  adapter declares which optional capabilities it has; the suite checks the fallback for each one it
  doesn't.
- **Levels.** An adapter may ship in stages:
  - **L1: tasks.** Loop 2 and quick tasks, local merge.
  - **L2: features.** Loop 1, Verify and Ship (`local_merge`, and `pr` with O11).
  - **L3: full.** PM, loop editor, slices, supervision with O1, notifications.

## Appendix A. Stable error codes

Shown to people and agents; never rename one.

- **Transitions and state:** `INVALID_TRANSITION`, `NOT_FOUND`, `DEPENDENCIES_NOT_DONE`, `WRONG_STAGE`,
  `FEATURE_BUSY`, `FEATURE_CLOSED`, `BUSY`, `PM_BUSY`, `VERIFY_RUNNING`, `NOT_IN_REVIEW`, `NOT_AT_GATE`,
  `NOT_FLAGGED`, `NOTHING_TO_RETRY`, `SLICE_ORDER`, `SLICE_SHIPPED`, `SPEC_CHANGE_OPEN`, `NO_SPEC_CHANGE`.
- **Commit binding:** `STALE_REVIEW`, `STALE_APPROVAL`, `STALE_HEAD`, `STALE_EDIT`, `SHA_REQUIRED`,
  `BASE_MOVED`, `BASE_BEHIND`, `PROPOSAL_CHANGED`.
- **Validation:** `TASKS_INVALID`, `REQUIREMENTS_INVALID`, `REQUIREMENTS_MISSING`,
  `REQUIREMENTS_RENUMBERED`, `UNKNOWN_REQUIREMENT`, `QUESTIONS_INVALID`, `VERDICT_INVALID`,
  `SLICE_INVALID`, `LINE_INVALID`, `INVALID_ARGUMENT`, `INVALID_KEY`, `INVALID_FLOW`, `INVALID_PRIORITY`,
  `INVALID_SHIP_MODE`, `FEEDBACK_REQUIRED`, `TITLE_REQUIRED`, `IDEA_REQUIRED`, `ANSWER_EMPTY`,
  `MESSAGE_EMPTY`, `ACTIONS_EMPTY`.
- **Authority:** `TOOL_REFUSED`, `ACTION_NOT_ALLOWED`, `NEEDS_YES`, `ACK_REQUIRED`, `THREAD_READ_ONLY`.
- **Loops:** `LOOP_MISSING`, `LOOP_INVALID`, `LOOP_ARCHIVED`, `LOOP_READ_ONLY`, `LOOP_STALE`, `LOOP_IN_USE`.
- **Git and delivery:** `MERGE_CONFLICT`, `DIRTY_WORKTREE`, `INTEGRATION_DIRTY`, `BASE_DIRTY`,
  `BASE_CHECKED_OUT`, `NO_INTEGRATION`, `NOT_PREPARED`, `PR_OPEN`, `PUSH_FAILED`, `GH_MISSING`,
  `GH_FAILED`, `NOT_A_REPO`.
- **Setup and store:** `SETUP_INCOMPLETE`, `PROFILE_MISSING`, `PROFILE_EDITED`, `PROFILE_CHOICE_INVALID`,
  `STORE_LOCKED`, `STORE_TOO_NEW`, `STORE_INVALID`, `STORE_UNREADABLE`, `STORE_OPEN_FAILED`,
  `MIGRATION_FAILED`.

## Appendix B. Settings the core owns

`maxFixRounds` (2), `questionWindow` (10 min), `idleTimeout` (15 min, 0 = off), `turnTimeout` (60 min,
0 = off), `retries` (2), `retryBackoff` (1 min, doubling), `checkTimeout`, breaker (3 in 10 min),
`maxConcurrent` (only where the host has no concurrency of its own). Everything else (agents, models,
setup scripts, notifications) belongs to the host.
