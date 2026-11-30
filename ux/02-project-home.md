# 2. Project home

**Screen id:** `foundry` with `project=<KEY>` · **Title:** "Foundry" · **Code:** `plugin/client/home.tsx`
(`Home` and the cards it renders)

**Screenshots:** the UI e2e run saves `home.png` (empty project), `home-work.png` and `home-work-phone.png`.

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
2. **Header:** the project name (26 px, bold) over a mono line "WEB · ~/code/web-app · base main". On
   the right: **Project manager** (with a "2 cards" pill when it has proposed cards; opens the PM popup,
   see [PM chat](05-project-manager.md)), **Loops** (→ [Loops library](06-loops-library.md)), **New
   quick task** and **New feature** (primary). An empty project shows only Project manager and Loops.
3. **Banners**, most urgent first, each one row: a bold title and what it means, its one button on the
   right (under the text on a phone). Tinted by urgency:
   - **Foundry is stopped** (danger): all Foundry work was stopped from Settings. **Resume Foundry** (danger).
   - **Setup needs attention** (danger, see below).
   - **Auto-start paused** (warning): why (repeated infrastructure failures) and **Resume auto-start**.
   - **A loop file can't be used** (warning): one line per invalid file (`.foundry/loops/x.yaml`: why)
     and **Open Loops**.
   - **No checks run in this project** (warning): `paseo.json` has no check scripts; the detected
     toolchain and suggested commands, and **Create a task to add them**. Once that task exists:
     **Adding checks to this project** (info), "<KEY> is adding npm test and npm run lint to paseo.json
     (In Progress)" with **Open it**.
   - **What's new** after an update: a neutral strip "New · Foundry was updated. See what's new." with
     **Dismiss** (see [Foundry home](01-welcome-and-projects.md)).
4. **Main column:**
   - **Waiting on you:** a card with a warm border, its title and a count badge, then one row per thing
     (see below), the one that unblocks the most work first; a row that unblocks tasks ends its line with
     "· unblocks 3 tasks". Hidden when nothing waits.
   - **Milestones:** one card per milestone in order (see below), **New milestone** at the right of
     the heading, and under them the throughput basis ("14 tasks reached Done in the last 14 days: 1 a
     day…"). With none yet, one line on what milestones are for.
   - **Features:** one card. Its header: "Features", underline stage tabs "Pending 1 · In progress 2 ·
     Completed 4" (opens on the first stage with something in it, In progress first), a **Spec changed
     only** checkbox and a status pick (Active · Paused · Cancelled · Any status; Active by default). The
     features of that stage are rows under it, and with Active picked the last row is **› Paused or
     cancelled (n)**, which expands in place.
5. **Aside (300 px):**
   - **Quick tasks:** a card with **New** in its header (see below).
   - **Project settings:** a card. **Ship features by**: two radio cards, **GitHub pull request** ("Uses
     gh, when the repo has a remote") and **Local merge into main**, saved at once. **Default loop**: the
     loop name as a chip, "of 5 loops" and **Manage** (→ [Loops library](06-loops-library.md)).

New feature and New quick task open as dialogs over the page (full-screen sheets on a phone).

## Waiting on you

One row per thing, each: a dot for its kind (accent: review; warning: a question or a feature doc; muted:
discovered; danger: planning failed), the key (mono) when it is a task, the title, a muted line, then its
buttons. On a phone a row is one tap target that opens the task or feature: title, "KEY · what" and a ›.

| What | Line | Buttons |
|------|------|---------|
| Task in review | "Ready for your review · <feature>" | **Review** → [task review](04-task-review.md) |
| Task with a question | "Has a question for you · <feature>" | **Answer** → task review |
| Discovered work (badge "discovered") | "Found in SHT-2. Start it or drop it." (or what it waits on) | Tap the title to open it; **Start it**, **Drop** (a quiet text button; confirms in place: "Drop SHT-7? It is cancelled and can't be started again." → **Yes, drop it**) |
| A feature's doc in review | "spec.md is in review" | **Read the spec** / plan / task list (secondary) → [feature](03-feature.md) |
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

## Feature row

A row of the Features card (a card of its own on a phone), opens the [feature](03-feature.md).

- **Title** (bold, 15 px) with badges: "spec changed" (warning), "N waiting on you" (info; "N waiting" on a phone), "planning failed"
  (danger), and the status when not active ("paused", "cancelled").
- **One status line** (muted, 13 px), the first that applies:
  - delivery: "Verify running", "Verified", "Ready to ship", "Ship prepared", Verify failure…
  - planning: "Clarify", "Spec in review", "Plan being written"…
  - progress: "60% · 3 of 5 tasks done"
  - prefixed with "Slice 2 of 3 · " for a sliced feature, and followed by " · 2 of 4 requirements covered"
    (not on a phone).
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

The same dialog as New feature (full-screen sheet on a phone): "New quick task", "One task, no spec. It
gets its own branch from `main` and ships on its own, as a pull request." (or "merged into main");
**Title**; **Description** (optional); **Loop**: a pick, "Project default (backend)" then each loop, with
"The steps the task runs through: build, checks, review." under it; **Cancel** and **Create and start**
on the right.

## Quick tasks

A card titled "Quick tasks" with **New** (opens the New quick task form) in its header. The newest 12
quick tasks (no feature; discovered work waiting for a start is in Waiting on you), one row each, tappable
→ [task review](04-task-review.md): key (mono) with the status badge on the right (and supervision badges
such as "waiting on permission in Paseo"), the title, then **Review it** (In Review), **Answer it**
(Awaiting Human), "PR open", what it waits on, or a **Start** button for one in Backlog with nothing to
wait on. With none: "None yet. A quick task is one change with no spec."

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
| Nothing in the project yet | No columns: a dashed panel "Nothing is being built here yet", what a feature and a quick task are, **New quick task** / **New feature**, and "Ships as a GitHub pull request · default loop `backend` · Change" (**Change** shows the Project settings card under it). The header drops its two New buttons. |
| No features in a stage | "None." (Completed: "Nothing shipped yet.") |
| Action refused | Toast `message · CODE` |

## Actions summary

| Action | Result |
|--------|--------|
| Project manager | Opens the PM popup |
| Loops, or Manage in Project settings | Opens [Loops library](06-loops-library.md) |
| Change ship mode | Saved at once |
| New feature → Create feature | Opens the [feature](03-feature.md) |
| New quick task → Create and start | Task appears in the list and starts |
| Start / Drop discovered work | Starts it, or cancels it |
| Tap a feature card | [Feature](03-feature.md) |
| Tap a quick task card or a discovered row | [Task review](04-task-review.md) |
| Resume Foundry / Resume auto-start | Clears the banner |
| Create a task to add them (checks) | Creates a quick task; toast "Quick task created" |

## Desktop and phone

- Desktop: the main column and a 300 px aside, up to 1100 px.
- Phone (under 600 px): one column. The header is the name over "WEB · base main · ships as PR", with a
  project manager icon (a count badge for proposed cards) and **⋯** (Loops, Project settings) on the
  right; **Quick task** and **New feature** side by side under it (Paseo owns the scroll, so they are not
  pinned to the bottom). Features are a status pick, segmented tabs ("Done" for Completed) and one card
  per feature. Quick tasks come last; Project settings show only when opened from ⋯.
