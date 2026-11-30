# 2. Project home

**Screen id:** `foundry` with `project=<KEY>` · **Title:** "Foundry" · **Code:** `plugin/client/home.tsx`
(`Home` and the cards it renders)

**Screenshots:** `screenshots/01-home.png` (desktop) and `screenshots/m35-phone-board.png` (phone) show the layout before the redesign.

## Purpose

The hub for one project: what is being built, what waits on you, and its few settings (behind a link). From
here you start features and quick tasks and open the project manager.

## Entry points

- A project card on [Foundry home](01-welcome-and-projects.md).
- The project crumb (or the "Foundry" crumb) on the feature, task, PM chat and loops screens.
- After adopting a project.

## Layout (top to bottom)

Banner cards appear only when they apply. Under them the page splits in two columns on a wide screen
(main and an aside of about a third); on a phone the aside stacks under the main column.

1. **Breadcrumb:** `Foundry › <Project name>`.
2. **Header:** the project name (24 px, bold) with a muted **Project settings** link beside it and, on
   the right (wrapping under on a phone), **New quick task** and **New feature** (primary). The project
   manager is the floating button (see [PM chat](05-project-manager.md)). No repo path: it is in Project settings.
3. **Banner cards**, most urgent first, each only when relevant:
   - **Foundry is stopped** (danger): all Foundry work was stopped from Settings. **Resume Foundry**.
   - **Setup needs attention** (see below).
   - **Auto-start paused** (warning): why (repeated infrastructure failures) and **Resume auto-start**.
   - **A loop file can't be used** (warning): one line per invalid file (`.foundry/loops/x.yaml`: why)
     and **Open Loops**.
   - **No checks run in this project** (warning): `paseo.json` has no check scripts; the detected
     toolchain and suggested commands, and **Create a task to add them**. Once that task exists:
     **Adding checks to this project**, "<KEY> is adding npm test and npm run lint to paseo.json
     (In Progress)" with **Open it**.
   - **What's new** card after an update (release notes, gates to acknowledge, **Dismiss**).
4. **Main column:**
   - **Waiting on you (n):** one card of rows, each with what it is and its action (see below), the one
     that unblocks the most work first; a row that unblocks tasks ends its line with "· unblocks 3
     tasks". Hidden when nothing waits.
   - **Milestones:** one card per milestone in order (see below), **New milestone** at the right of
     the heading, and under them the throughput basis ("14 tasks reached Done in the last 14 days: 1 a
     day…"). With none yet, one line on what milestones are for.
   - **Features:** stage tabs "Pending 1 · In progress 2 · Completed 4" (opens on the first stage with
     something in it, In progress first), then the active feature cards of that stage. Under them a
     collapsed **▸ Paused or cancelled (n)** that expands in place.
5. **Aside:** **Quick tasks**, only when there are some not already in Waiting on you.

**One thing at a time:** New feature, New quick task and Project settings each take the page to
themselves: breadcrumb, project name and the form, nothing else. Cancel (or Done) brings the page back.

## Waiting on you

One row per thing, each: key (mono) when it is a task, title (bold), a muted line, then its buttons.

| What | Line | Buttons |
|------|------|---------|
| Task in review | "Ready for your review · <feature>" | **Review** → [task review](04-task-review.md) |
| Task with a question | "Has a question for you · <feature>" | **Answer** → task review |
| Discovered work (badge "discovered") | "Found in SHT-2. Start it or drop it." (or what it waits on) | Tap the title to open it; **Start it**, **Drop** (confirms in place: "Drop SHT-7? It is cancelled and can't be started again." → **Yes, drop it**) |
| A feature's doc in review | "spec.md is in review" | **Read the spec** / plan / task list → [feature](03-feature.md) |
| Clarify questions, Verify or Ship waiting, planning failed | "Clarify questions for you", "Ready to ship", "Verify: 1 check failed", "Planning failed" | **Open** → feature |

## Milestone card

- **Name** (bold) with a badge: "done" (success), "N days late" (danger), "on track" (success), "forecast
  6 Dec" (info, no target date) or "no forecast yet"; then "due 20 Dec" (muted) when it has a date.
- The goal, then "5 tasks left (4 estimated) · forecast 6 Dec" and the basis in words (muted, 12 px).
- Its features, one row each (tap opens the [feature](03-feature.md)): title, then "build · 3 of 6 left",
  "spec · ~4 tasks (no task list yet)" or a "shipped" badge.
- **Add a feature…** (a pick of the features in no milestone), **Edit** (name, goal, target date
  YYYY-MM-DD, **Save**, **Delete** which confirms in place: "Delete Beta? Its features stay, in no
  milestone."), and **↑ / ↓** to reorder.

## Feature card

Tappable card, opens the [feature](03-feature.md).

- **Title** (bold) with badges: "spec changed" (warning), "N waiting on you" (info), "planning failed"
  (danger), and the status when not active ("paused", "cancelled").
- **One status line** (muted, 13 px), the first that applies:
  - delivery: "Verify running", "Verified", "Ready to ship", "Ship prepared", Verify failure…
  - planning: "Clarify", "Spec in review", "Plan being written"…
  - progress: "60% · 3 of 5 tasks done"
  - prefixed with "Slice 2 of 3 · " for a sliced feature, and followed by " · 2 of 4 requirements covered".
- While the planner is writing: "The project manager is writing spec.md, since 14:05".
- **Progress bar** (6 px) split by task status: done (success), in review/in progress (accent),
  waiting (warning), failed/blocked (danger), not started (surface).

Which bucket a feature is in: **Pending** before Build (Clarify, Spec, Plan, Task list), **In progress**
in Build, Verify or Ship (or with an open spec change once it has tasks), **Completed** when Done.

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

Alone on the page, opened by **New quick task**: "One task, no spec. It ships on its own as a pull
request." (or "into main"); **Title**; **Description** (optional); **▸ Options · loop backend** (folded:
the project default or a named loop); **Cancel** and **Create and start**.

## Project settings

Alone on the page, opened by the **Project settings** link: **Ship features by** (GitHub pull request ·
Local merge into <base>, applied at once; "Uses gh, when the repo has a remote." under the first),
**Loop** ("Tasks run `backend` unless they pick another." with **Manage loops** → [Loops
library](06-loops-library.md)), **Repository** (path, base and key, mono) and **Done**.

## Quick tasks

Newest 12 quick tasks that don't wait on you (no feature; In Review, Awaiting Human and discovered work
are in Waiting on you), one card of rows, each tappable → [task review](04-task-review.md): key (mono),
status badge, supervision badges ("waiting on permission in Paseo", "retry 2 at 14:10"), title, then "PR
open", what it waits on, or a **Start** button for one in Backlog with nothing to wait on. Hidden when
there are none.

## Setup needs attention

Shown when the setup check has warnings or errors. If an agent profile is missing: "Foundry's agent
profiles aren't all set up, so no agent can start." and **Set up Foundry's agents** (goes to
[Foundry home](01-welcome-and-projects.md), which shows the agents step). Other findings are listed as
lines. Footer: "Settings → Foundry runs the check again."

## States

| State | Shows |
|-------|-------|
| Loading | Spinner |
| Unknown project key | Breadcrumb and "No Foundry project <KEY>." |
| Nothing in the project yet | No columns: a card "Nothing is being built here yet", what a feature and a quick task are, **New quick task** / **New feature**. The header drops its two New buttons. |
| No features in a stage | "None." (Completed: "Nothing shipped yet.") |
| Action refused | Toast `message · CODE` |

## Actions summary

| Action | Result |
|--------|--------|
| Project settings | Settings alone on the page |
| Manage loops (in Project settings) | Opens [Loops library](06-loops-library.md) |
| Change ship mode | Saved at once |
| New feature → Create feature | Opens the [feature](03-feature.md) |
| New quick task → Create and start | Task appears in the list and starts |
| Start / Drop discovered work | Starts it, or cancels it |
| Tap a feature card | [Feature](03-feature.md) |
| Tap a quick task card or a discovered row | [Task review](04-task-review.md) |
| Resume Foundry / Resume auto-start | Clears the banner |
| Create a task to add them (checks) | Creates a quick task; toast "Quick task created" |

## Desktop and phone

- Desktop: two columns up to 1100 px; the header buttons sit on the right of the name.
- Phone: one column. Header buttons wrap under the name; Waiting on you and Features come before Quick
  tasks.
