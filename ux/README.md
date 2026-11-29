# Foundry UX: overview for design

This folder describes Foundry's screens as they work today, so a UI designer can polish each one. It
describes current behaviour, not a redesign. Where the code and the older spec disagree, these docs
follow the code (`plugin/client/`, `plugin/index.client.tsx`).

Read this page first, then the doc for the screen you're working on:

| # | Doc | Screen | Code |
|---|-----|--------|------|
| 1 | [01-welcome-and-projects.md](01-welcome-and-projects.md) | Foundry's first screen: welcome guide, or the list of projects | `client/home.tsx` (`Projects`, `Welcome`) |
| 2 | [02-project-home.md](02-project-home.md) | One project: its features, quick tasks and project settings | `client/home.tsx` (`Home`) |
| 3 | [03-feature.md](03-feature.md) | One feature: Clarify, spec, plan, task list, build, Verify, Ship | `client/feature.tsx` |
| 4 | [04-task-review.md](04-task-review.md) | One task: its loop, sign-off, your review, runs and diff | `client/review.tsx` |
| 5 | [05-project-manager.md](05-project-manager.md) | The project manager chat and its action cards | `client/chat.tsx` |
| 6 | [06-loops-library.md](06-loops-library.md) | The project's loops: list, duplicate, archive, delete | `client/loops.tsx` (`Library`) |
| 7 | [07-loop-page.md](07-loop-page.md) | One loop: canvas, step details, YAML, history | `client/loops.tsx` (`LoopPage`) |
| 8 | [08-loop-editor.md](08-loop-editor.md) | Editing and publishing a loop | `client/editor.tsx`, `client/canvas.tsx` |
| 9 | [09-settings.md](09-settings.md) | Settings → Foundry, including "Before you uninstall" | `client/settings.tsx`, `client/uninstall.tsx` |
| 10 | [10-sidebar-notifications-and-feedback.md](10-sidebar-notifications-and-feedback.md) | Sidebar entry and badge, push notifications, toasts, blocked states | `index.client.tsx`, `client/kit.tsx` |
| – | [components.md](components.md) | The shared building blocks every screen is made from | `client/kit.tsx`, `client/canvas.tsx` |

Screenshots are in [screenshots/](screenshots/). They were taken during development, so a few labels
differ slightly from today's code (for example "Pause" is now "Pause new tasks"). Each screen doc says
which screenshots apply.

## What Foundry is

Foundry is a plugin for [Paseo](https://github.com/getpaseo/paseo), an app for running AI coding agents
on your own machine. Foundry adds a product workflow on top of Paseo's agents:

1. **Loop 1, planning.** You describe a feature. A planner agent asks you a few clarifying questions,
   then writes a **spec**, a **plan** and a **task list**. You review and approve each one (or all three
   at once in the Quick flow).
2. **Loop 2, building.** Each task runs through a **loop** of steps: a builder agent writes the code,
   the project's checks run, a reviewer agent reads the change, and optional steps (a repro test, a page
   check, a human sign-off) run too. When the loop passes, the task waits for **your review**: accept it
   (it merges into the feature branch) or send it back with feedback.
3. **Verify and Ship.** When every task is done, Foundry verifies the feature against its requirements,
   then ships it as a GitHub pull request or a local merge into the base branch.
4. **A project manager agent** sits over both loops. You chat with it about progress, and it proposes
   **cards** (retry, cancel, reprioritise a task) that you approve.

Foundry runs inside Paseo. It has no window, login, navigation chrome or notifications of its own: it
registers screens, a sidebar entry and a settings page with Paseo, and draws everything with Paseo's
theme colours. This matters for design: the outer frame (sidebar, title bar, back button on phone,
push notifications) belongs to Paseo and can't be changed by Foundry.

## Who uses it

There is one kind of user: **a developer who owns a repo** and wants agents to build features in it
while they stay in control of what merges. They:

- set Foundry up once (choose which agent harness and model plays each role);
- start features and quick tasks;
- spend most of their time **reviewing**: approving docs, answering questions, accepting or reworking
  tasks, signing off gates, and deciding on Ship;
- check in from their phone through Paseo's mobile app, often just to see what waits on them and act
  on one item.

Most screens are therefore "inbox-like": what waits on you should be the first thing you see.

## Key concepts and vocabulary

Use these words in the UI; they are the names users see in copy, badges and errors.

| Term | Meaning |
|------|---------|
| Project | A git repo registered in Paseo that Foundry is used with. Has a short **key** (e.g. `SHT`), a **base branch** (e.g. `main`), a **ship mode** (PR or local merge) and a **default loop**. |
| Feature | A unit of product work with a spec, plan and tasks. Moves through **stages**: Clarify → Spec → Plan → Task list → Build → Verify → Ship → Done. Its **status** is active, paused or cancelled. |
| Flow | Standard (approve spec, plan and task list one by one) or Quick (one approval of all three). |
| Spec / plan / task list | Markdown docs the planner writes (`spec.md`, `plan.md`, `tasks.md`), each with a status: being written, in review, approved, stale. |
| Requirement | An item in the spec (`R1`, `R2`…) with acceptance criteria. Tasks **cover** requirements; Verify checks them. |
| Slice | A feature can be split into slices that ship one after another as separate PRs, in a **merge order**. |
| Task (issue) | One unit of build work, keyed like `SHT-3`. Statuses: Backlog, Ready, In Progress, Awaiting Human, In Review, Done, Failed, Blocked, Cancelled. |
| Quick task | A task with no feature or spec, shipped on its own. |
| Discovered work | A task an agent found outside its own task; lands in Backlog for you to start or drop. |
| Attempt | One run of a task through its loop. A task can have several attempts. |
| Loop | The steps a task runs through: `agent`, `check`, `repro`, `page`, `review`, `human`. Built-ins: backend, frontend, bugfix, docs. Projects can add their own. Each loop has **versions**; a task is **pinned** to one. |
| Human gate / sign-off | A `human` step in a loop that waits for you to sign off or reject. |
| Card | A change the project manager proposes (retry, cancel, set priority) that waits for your yes. |
| SHA | A commit id. Approvals and reviews name the SHA you read; if it moved since, Foundry refuses and shows the new one. Short SHAs (7 characters) appear throughout the UI. |
| Error codes | CAPS names such as `STALE_APPROVAL`, `LOOP_IN_USE`, `BASE_CHECKED_OUT`. They are shown to users in toasts and badges and must keep their names. |

## Main journeys

### A. First run
Sidebar "Foundry" → Welcome guide → **1. Set up your agents** (pick harness and model for Builder,
Reviewer, Planner, Project manager → Continue) → **2. Pick a project** (tap a project card → read what
Foundry will do → "Start using Foundry here") → **3. Start a first feature** ("Open <project>").
Screens: [01](01-welcome-and-projects.md) → [02](02-project-home.md).

### B. Plan a feature (loop 1)
Project home → **New feature** (idea, flow, number of question rounds) → Create → Feature page.
Answer **Clarify** questions → read **spec.md** → approve it, request a revision, comment on lines,
or edit it → same for **plan.md** → review the **proposed tasks** (cut, move between slices, change
loop) → approve **tasks.md**. In the Quick flow you approve all three at once on tasks.md.
Screens: [02](02-project-home.md) → [03](03-feature.md).

### C. Build and review tasks (loop 2)
Tasks start by themselves. When one needs you (a question, a sign-off, or ready for review) the
sidebar badge counts it, Paseo sends a push notification, and the task card says "review it". Open the
task → read the loop progress, verdicts and diff → **Accept <sha>** or **Send back for rework** with
feedback. Message the builder at any time.
Screens: [03](03-feature.md) → [04](04-task-review.md).

### D. Verify and ship
When every task is Done, Verify runs. If it passed: **Prepare the ship** → either a PR opens (merge it
on GitHub; Foundry notices) or **Ship <sha>** merges locally. If it failed: **Ship with the gaps**, **Turn
a failure into a task**, or **Run Verify again**. Multi-slice features ship slice by slice in the merge
order. Screen: [03](03-feature.md).

### E. Quick task
Project home → **New quick task** (title, description, loop) → Create and start → review it like any
task → Accept ships it on its own (PR or merge into base). Screens: [02](02-project-home.md) → [04](04-task-review.md).

### F. Something went wrong
A task fails or blocks → Foundry posts it in the project manager's **Updates** thread → the PM
proposes a card (retry, cancel) → you tap **Yes, apply**. From a failed task page, "Ask the project
manager" opens the chat about that task. Screens: [04](04-task-review.md) → [05](05-project-manager.md).

### G. Customise a loop
Project home → **Loops** → Duplicate a built-in → the editor opens on the draft → add, reorder and
configure steps on the canvas (or in YAML) → **Publish** with a note, ticking which waiting tasks move
to the new version. Screens: [06](06-loops-library.md) → [07](07-loop-page.md) → [08](08-loop-editor.md).

### H. Check in from the phone
A push notification ("Ready for your review", "Needs your sign-off", "the project manager has 2
questions") opens the right screen directly: the task, the feature, or the PM chat. See
[10](10-sidebar-notifications-and-feedback.md).

## Screen map and navigation

```
Paseo sidebar: "Foundry" row (badge = items waiting on you)
│
└─ Foundry home (screen id `foundry`, no params)
   ├─ Welcome guide            (until agents are set up / first feature started)
   └─ Projects list
      ├─ Project card ──────────────► Project home (`foundry`, project=KEY)
      └─ Other Foundry projects ───►  Project home
                                      │
                                      ├─ Project manager ──────► PM chat (`foundry-chat`, project, [thread], [feature], [issue])
                                      ├─ Loops ─────────────────► Loops library (`foundry-loops`, project)
                                      │                            └─ Open / Duplicate ─► Loop page (`foundry-loops`, project, loop, [edit=1])
                                      │                                                    └─ Edit ─► Loop editor (same screen, editing mode)
                                      ├─ Feature card / Create ──► Feature (`foundry-feature`, id)
                                      │                            ├─ Ask the project manager ─► PM chat (about this feature)
                                      │                            └─ Task card ──────────────► Task review (`foundry-issue`, key)
                                      └─ Quick task card / Open ─► Task review
                                                                   ├─ Open the builder/reviewer ─► Paseo's own agent view
                                                                   └─ Ask the project manager ───► PM chat (about this task)

Paseo Settings → "Foundry" (settings screen): setup check, task loop settings, Before you uninstall
```

Navigation rules today:

- Every Foundry screen opens as a Paseo screen (a tab or panel on desktop, a pushed page with a back
  arrow on phone). Paseo supplies the title bar; Foundry sets the title ("Foundry", "Feature", the task
  key, "Project manager", "Loops" or "Loop <name>").
- Inside the page, a **breadcrumb** row is the only in-app navigation: `Foundry › Project › Feature ›
  Slice › SHT-3`. Every crumb but the last is a link.
- There are no tabs, bottom bars or menus. Each screen is one vertical scroll.
- Notifications and some refusals deep-link straight to a screen (a task, a feature, the PM chat, or
  Foundry's home).

## Layout: desktop and phone

Foundry uses one responsive layout for both; there are no breakpoints or separate phone screens.

- **Page.** Content is a single column, 16 px padding, 16 px gap between blocks, centred with a
  maximum width of 1100 px. On a phone it fills the width.
- **Rows wrap.** Rows of buttons, badges and choices wrap onto new lines when they don't fit. On a
  phone a row of filter chips becomes two or three lines (see `screenshots/m35-phone-board.png`).
- **Cards stack.** Everything is a card in a vertical list. The only multi-column layouts are the
  project cards (fixed 300 px wide, wrapping into a grid) and the loop editor (a 260 px left column
  and a ≥320 px right column that wrap under each other on a phone).
- **Wide content scrolls sideways.** The loop canvas scrolls horizontally (each step is 168 px wide).
  Diffs and YAML are monospace and wrap or overflow inside their box.
- **Touch targets.** Buttons are drawn 36 px tall with hit slop to 44 px; breadcrumb links get slop to
  44 px. The keyboard never swallows a tap on a button (`keyboardShouldPersistTaps="handled"`).
- **Polling.** Screens refresh every 2 s while the app is in front and stop in the background; a phone
  refreshes the moment it wakes. Designers don't need loading states for these refreshes: data updates
  in place.
- **Theme.** All colours come from Paseo's theme (light and dark): surfaces 0/1/2, border, foreground,
  muted foreground, accent, success, warning, danger. Foundry uses no fixed colours.

Phone screenshots: `m35-phone-board.png` (project home), `m35-phone-review.png` (task review),
`m35-phone-loop.png` (loop page).

## States every screen shares

| State | What shows today |
|-------|------------------|
| Loading (first load) | Paseo's `Loading` spinner, or a muted line "Loading…". |
| Foundry unreachable | A warning card "Foundry isn't reachable: <error>" with **Retry** and **Open Foundry's home**. |
| Data deleted | A card "Foundry's data was deleted" with what to do (uninstall or reload in Paseo's plugin settings). |
| Safe mode | A danger card: Foundry couldn't open its data, changed nothing and is paused; where the data and backup are; what to do next. |
| Not found | A plain line: "No feature 12.", "No task SHT-9.", "No Foundry project ABC." |
| Section failed to load | A danger card "Could not load <what>" with the error and **Retry**. |
| Empty list | A muted line ("None.", "Nothing shipped yet.", "No quick tasks yet.", "No messages in this thread yet."). |
| Action refused | A toast `CODE: message`. Some refusals are shown inline instead, next to the action (stale doc, stale edit, base checked out). |
| Action running | Other buttons in the same part disable; the button that started it may say "Creating…", "Accepting…", "Saving…". |

Details in [10-sidebar-notifications-and-feedback.md](10-sidebar-notifications-and-feedback.md) and
[components.md](components.md).

## Opportunities a designer will notice

These docs don't prescribe changes, but some things stand out and are worth a look while polishing:

- Every screen is one long scroll of cards with similar weight. The project home and the feature page
  in particular put configuration (ship mode, default loop) and filters above the content.
- Status is spread across badges, muted text lines and emoji-like glyphs (✓ ● ○ ⚠ ☑).
- Buttons have three kinds (primary, secondary, danger) and are often many per row; on a phone these
  wrap into stacks.
- The stage indicator on a feature is a single line of text with glyphs.
- Phone and desktop share the exact same layout.
