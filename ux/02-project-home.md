# 2. Project home

**Screen id:** `foundry` with `project=<KEY>` · **Title:** "Foundry" · **Code:** `plugin/client/home.tsx`
(`Home` and the cards it renders)

**Screenshots:** the UI e2e run saves `home.png` (empty project), `home-work.png`, `home-settings.png` and `home-work-phone.png`.

## Purpose

The hub for one project: what is being built, what waits on you, and its few settings. From
here you start features and quick tasks and open the project manager.

## Entry points

- A project card on [Foundry home](01-welcome-and-projects.md).
- The project crumb (or the "Foundry" crumb) on the feature, task, PM chat and loops screens.
- After adopting a project.

## Layout (top to bottom)

Banners appear only when they apply. Under them the page splits in two on a wide screen: the main column
and a 300 px aside; on a phone the aside stacks under the main column.

1. **Breadcrumb:** `Foundry › <Project name>`.
2. **Header**, one line: the project name (26 px, bold), the key as a mono pill and a branch icon with
   the base branch. On the right, icon buttons **Loops** (→ [Loops library](06-loops-library.md)) and
   **Project settings** (a gear; shows the Project settings card at the top of the aside, and again
   hides it), then **+ Quick task** and **+ New feature** (primary). An empty project shows only the two
   icons.
3. **Banners**, most urgent first, each one row: a tinted icon tile, the bold title and a short line
   after " · ", its one button on the right. Tinted by urgency:
   - **Foundry is stopped** (danger, a stop square): "nothing starts, is supervised or followed until you
     resume". **▶ Resume** (danger; "Resume Foundry" to a screen reader).
   - **Setup needs attention** (danger, see below).
   - **Auto-start paused** (warning, pause icon): why, "running tasks carry on". **▶ Resume** ("Resume
     auto-start").
   - **A loop file can't be used** (warning): one line per invalid file under it (`.foundry/loops/x.yaml`:
     why) and **Open Loops**.
   - **No checks run here** (warning): "suggested `npm test`, `npm run lint`" and **+ Add checks**
     ("Create a task to add them"). Once that task exists: **Adding checks** (info, a spinner icon),
     "<KEY> is adding npm test and npm run lint (In Progress)" and a › icon that opens it.
   - **What's new** after an update: a sparkle tile, "Foundry was updated. See what's new." and an ×
     icon (Dismiss) (see [Foundry home](01-welcome-and-projects.md)).
4. **Main column:**
   - **Waiting on you:** a card with a warm border, its title and a warm count pill, then one row per thing
     (see below), the one that unblocks the most work first; a row that unblocks tasks ends its line with
     "· unblocks 3 tasks". Hidden when nothing waits.
   - **Milestones:** one card per milestone in order (see below), **New milestone** at the right of
     the heading, and under them the throughput basis ("14 tasks reached Done in the last 14 days: 1 a
     day…"). With none yet, one line on what milestones are for.
   - **Features:** one card. Its header: "Features", underline stage tabs each with a count pill
     (Pending · In progress · Done; opens on the first stage with something in it, In progress first) and
     a filter icon. The filter icon shows a row with a status pick (Active · Paused · Cancelled · Any
     status; Active by default) and a **Spec changed only** checkbox; it is drawn filled while a filter
     other than the default is on. The features of that stage are rows under it, and with Active picked
     the last row is **› Paused or cancelled · n**, which expands in place.
5. **Aside (300 px):**
   - **Project settings**, only while the gear is on: a card. **Ship features by**: two radio cards,
     **GitHub pull request** ("Uses gh, when the repo has a remote") and **Local merge into main**, saved
     at once. **Default loop**: the loop name as a chip, "of 5 loops" and **Manage** (→ [Loops
     library](06-loops-library.md)).
   - **Quick tasks:** a card with a + icon in its header (see below).

The project manager is a round floating button at the bottom right of every Foundry screen, with a red
count bubble (like an app icon's) while it has proposed cards you haven't answered.

New feature and New quick task open as dialogs over the page (full-screen sheets on a phone).

## Waiting on you

One row per thing, each: a tinted icon tile for its kind, the title, a mono line under it, then its
buttons. On a phone a row is one tap target that opens the task or feature, ending in a › icon.

| What | Tile | Line | Buttons |
|------|------|------|---------|
| Task in review | eye (accent) | "SHT-4 · <feature>" | **Review** (primary) → [task review](04-task-review.md) |
| Task with a question | question bubble (warning) | "SHT-4 · <feature>" | **Answer** (primary) → task review |
| Discovered work | sparkle (muted) | "SHT-7 · found in SHT-2" (and "waits on …") | Tap the title to open it; a ▶ icon (Start it) and a quiet × icon (Drop; confirms in place: "Drop SHT-7? It is cancelled and can't be started again." → **Yes, drop it**) |
| A feature's doc in review | document (warning) | "spec.md" | a › icon (Read the spec / plan / task list) → [feature](03-feature.md) |
| Clarify questions, Verify or Ship waiting, planning failed | question bubble, dot, or alert (danger) | "Clarify questions", "Ready to ship", "Verify: 1 check failed", "Planning failed" | a › icon (Open) → feature |

## Milestone card

- **Name** (bold) with a badge: "done" (success), "N days late" (danger), "on track" (success), "forecast
  6 Dec" (info, no target date) or "no forecast yet"; then "due 20 Dec" (muted) when it has a date.
- The goal, then "5 tasks left (4 estimated) · forecast 6 Dec" and the basis in words (muted, 12 px).
- Its features, one row each (tap opens the [feature](03-feature.md)): title, then "build · 3 of 6 left",
  "spec · ~4 tasks (no task list yet)" or a "shipped" badge.
- **Add a feature…** (a pick of the features in no milestone), **Edit** (name, goal, target date
  YYYY-MM-DD, **Save**, **Delete** which confirms in place: "Delete Beta? Its features stay, in no
  milestone."), and **↑ / ↓** to reorder.

## Feature row

A row of the Features card (a card of its own on a phone), opens the [feature](03-feature.md).

- One line: the **title** (bold, 15 px), then on the right a "planning failed" badge (danger) and the
  status when not active ("paused", "cancelled"), a changed-document icon when the spec changed
  (warning), a person icon with the number waiting on you (warning), and where it is (muted, 12 px),
  the first that applies:
  - delivery: "Verify running", "Verified", "Ready to ship", "Ship prepared", Verify failure…
  - planning: "Clarify", "Spec in review", "Plan being written"…
  - progress: "3/5" (tasks done of all).
- While the planner is writing: "The project manager is writing spec.md, since 14:05".
- **Progress bar** (6 px) split by task status: done (success), in review/in progress (accent),
  waiting (warning), failed/blocked (danger), not started (surface).

Which bucket a feature is in: **Pending** before Build (Clarify, Spec, Plan, Task list), **In progress**
in Build, Verify or Ship (or with an open spec change once it has tasks), **Done** when Done.

## New feature form

Opened by **New feature** (header or empty state). On a desktop it is a 620 px dialog over the project
home (dimmed backdrop; a tap outside, **×** or **Cancel** closes it); on a phone (under 700 px) a
full-screen sheet with **Cancel** top-left, "New feature" centred and **Create feature** full width at
the bottom.

- Title "New feature" and "The first line is the title. The project manager can ask you Clarify
  questions before it writes the spec." (on a phone only "The first line is the title.", under the field).
- **Describe it**: a multiline field (placeholder "Shout mode / Let the CLI print its input in upper case.").
- **Flow**: two radio cards, **Standard** ("Approve the spec, plan and task list one by one") and
  **Quick** ("One approval for all three").
- **Clarify questions**: None · One round · Up to two rounds ("Two rounds" on a phone), always all three.
- **Cancel** and **Create feature** (primary, disabled until text is entered; "Creating…" while running).

Create opens the new feature's page.

## New quick task form

The same dialog as New feature (full-screen sheet on a phone): "New quick task", "One task, no spec. It
gets its own branch from `main` and ships on its own, as a pull request." (or "merged into main");
**Title**; **Description** (optional); **Loop**: a pick, "Project default (backend)" then each loop, with
"The steps the task runs through: build, checks, review." under it; **Cancel** and **Create and start**
on the right.

## Quick tasks

A card titled "Quick tasks" with a + icon (opens the New quick task form) in its header. The newest 12
quick tasks (no feature; discovered work waiting for a start is in Waiting on you), one row each, tappable
→ [task review](04-task-review.md): a status mark (dashed ring: Backlog; half-filled ring in the status
colour: under way; green check: Done), the title (muted when done) with what it waits on and any
supervision badges under it, then one icon: an eye (Review, In Review), a question bubble (Answer,
Awaiting Human), ▶ (Start, Backlog with nothing to wait on) or a pull-request icon (PR open). With none:
"None yet. A quick task is one change with no spec."

## Setup needs attention

Shown when the setup check has warnings or errors: red when one stops work, amber when they only warn.
If an agent profile is missing: "Agents aren't set up · no agent can start" and **Set up** ("Set up
Foundry's agents"; goes to [Foundry home](01-welcome-and-projects.md), which shows the agents step).
Otherwise "Setup needs attention" (an error) or "A setup warning" / "2 setup warnings", then "· Settings
→ Foundry checks again". Under it, one line per finding after a red cross (error) or amber warning icon,
with **How to fix ⌄** at its end, which unfolds the fix under it.

## States

| State | Shows |
|-------|-------|
| Loading | Spinner |
| Unknown project key | Breadcrumb and "No Foundry project <KEY>." |
| Nothing in the project yet | No columns: a dashed panel with a sparkle tile, "Nothing is being built here yet", one line on what a feature and a quick task are, **+ Quick task** / **+ New feature**, and icon chips "Pull request" (or "Merge into main") and the default loop `backend`, then **Change** (shows the Project settings card under it). The header drops its two New buttons. |
| No features in a stage | "None." (Done: "Nothing shipped yet.") |
| Action refused | Toast `message · CODE` |

## Actions summary

| Action | Result |
|--------|--------|
| Project manager (floating button) | Opens the PM popup |
| Gear | Shows or hides Project settings |
| Loops, or Manage in Project settings | Opens [Loops library](06-loops-library.md) |
| Change ship mode | Saved at once |
| New feature → Create feature | Opens the [feature](03-feature.md) |
| New quick task → Create and start | Task appears in the list and starts |
| Start / Drop discovered work | Starts it, or cancels it |
| Tap a feature card | [Feature](03-feature.md) |
| Tap a quick task card or a discovered row | [Task review](04-task-review.md) |
| Resume Foundry / Resume auto-start | Clears the banner |
| Add checks | Creates a quick task; toast "Quick task created" |

## Desktop and phone

- Desktop: the main column and a 300 px aside, up to 1100 px.
- Phone (under 600 px): one column. The header is the name, key pill and branch with plain Loops and gear
  icons on the right; **+ Quick task** and **+ New feature** side by side under it (Paseo owns the
  scroll, so they are not pinned to the bottom). The gear shows Project settings under them. Features
  are a filter icon, segmented tabs and one card per feature. Quick tasks come last.
