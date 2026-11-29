# 2. Project home

**Screen id:** `foundry` with `project=<KEY>` · **Title:** "Foundry" · **Code:** `plugin/client/home.tsx`
(`Home` and the cards it renders)

**Screenshots:** `screenshots/01-home.png` (desktop) and `screenshots/m35-phone-board.png` (phone) show the layout before the redesign.

## Purpose

The hub for one project: what is being built, what waits on you, and the project's few settings. From
here you start features and quick tasks, open the project manager and manage loops.

## Entry points

- A project card on [Foundry home](01-welcome-and-projects.md).
- The project crumb (or the "Foundry" crumb) on the feature, task, PM chat and loops screens.
- After adopting a project.

## Layout (top to bottom)

Banner cards appear only when they apply. Under them the page splits in two columns on a wide screen
(main and an aside of about a third); on a phone the aside stacks under the main column.

1. **Breadcrumb:** `Foundry › <Project name>`.
2. **Header:** the project name (24 px, bold), the project line under it (mono, muted, 12 px:
   `SHT · /path/to/repo · base main`) and, on the right (wrapping under on a phone), **Project manager**
   ("Project manager · 2 cards" with proposed cards waiting), **Loops**, **New quick task** and
   **New feature** (primary).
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
4. **New feature / New quick task form**, under the banners while open (see below).
5. **Main column:**
   - **Waiting on you (n):** one card of rows, each with what it is and its action (see below). Hidden
     when nothing waits.
   - **Features:** stage tabs "Pending 1 · In progress 2 · Completed 4" (opens on the first stage with
     something in it, In progress first), a **Spec changed only** tick box and a **Status** dropdown
     (Active · Paused · Cancelled · Any status), then the feature cards of that stage. Under them, with the
     status filter on Active, a collapsed **▸ Paused or cancelled (n)** that expands in place.
6. **Aside:**
   - **Quick tasks** with **New** on the right of its title.
   - **Project settings:** **Ship features by** (GitHub pull request · Local merge into <base>, applied
     at once; "Uses gh, when the repo has a remote." under the first) and **Default loop** (`backend`,
     "of 5 loops", **Manage** → Loops library).

## Waiting on you

One row per thing, each: key (mono) when it is a task, title (bold), a muted line, then its buttons.

| What | Line | Buttons |
|------|------|---------|
| Task in review | "Ready for your review · <feature>" | **Review** → [task review](04-task-review.md) |
| Task with a question | "Has a question for you · <feature>" | **Answer** → task review |
| Discovered work (badge "discovered") | "Found in SHT-2. Start it or drop it." (or what it waits on) | **Start it**, **Open**, **Drop** (confirms in place: "Drop SHT-7? It is cancelled and can't be started again." → **Yes, drop it**) |
| A feature's doc in review | "spec.md is in review" | **Read the spec** / plan / task list → [feature](03-feature.md) |
| Clarify questions, Verify or Ship waiting, planning failed | "Clarify questions for you", "Ready to ship", "Verify: 1 check failed", "Planning failed" | **Open** → feature |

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

A card under the banners, opened by **New feature** (header or empty state), with × to close:

- Title "New feature" and help: "The first line is the title. The project manager can ask you Clarify
  questions before it writes the spec."
- **Describe it:** multiline field (placeholder "Shout mode / Let the CLI print its input in upper case.").
- **Flow:** "Standard: approve the spec, plan and task list one by one" or "Quick: one approval for all three".
- **Clarify questions:** None · One round · Up to two rounds (the last only in Standard).
- **Cancel** and **Create feature** (primary, disabled until text is entered; "Creating…" while running).

Create opens the new feature's page.

## New quick task form

Same card shape, opened by **New quick task** or the Quick tasks **New**: "One task, no spec. It gets its
own branch from main and ships on its own, as a pull request." (or "merged into main"); **Title**;
**Description** (optional); **Loop** (project default or a named loop) with "The steps the task runs
through: build, checks, review."; **Cancel** and **Create and start**.

## Quick tasks

Newest 12 quick tasks (no feature; discovered work is in Waiting on you), one card of rows, each
tappable → [task review](04-task-review.md): key (mono), status badge, supervision badges ("waiting on
permission in Paseo", "waiting on your sign-off", "retry 2 at 14:10"), title, then "Review it" when In
Review, "PR open", what it waits on, or a **Start** button for one in Backlog with nothing to wait on.
Empty: "No quick tasks yet."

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
| Nothing in the project yet | No columns: a card "Nothing is being built here yet", what a feature and a quick task are, **New quick task** / **New feature**, and "Ships as a GitHub pull request · default loop backend" with **Change** (opens Project settings in place). The header drops its two New buttons. |
| No features in a stage | "None." (Completed: "Nothing shipped yet.") |
| Filters hide everything | Same empty lines; no "clear filters" affordance |
| Action refused | Toast `CODE: message` |

## Actions summary

| Action | Result |
|--------|--------|
| Project manager | Opens [PM chat](05-project-manager.md) |
| Loops | Opens [Loops library](06-loops-library.md) |
| Change ship mode | Saved at once |
| New feature → Create feature | Opens the [feature](03-feature.md) |
| New quick task → Create and start | Task appears in the list and starts |
| Start / Drop discovered work | Starts it, or cancels it |
| Tap a feature card | [Feature](03-feature.md) |
| Tap a quick task card / Open | [Task review](04-task-review.md) |
| Resume Foundry / Resume auto-start | Clears the banner |
| Create a task to add them (checks) | Creates a quick task; toast "Quick task created" |

## Desktop and phone

- Desktop: two columns up to 1100 px; the header buttons sit on the right of the name.
- Phone: one column. Header buttons wrap under the name; Waiting on you and Features come before Quick
  tasks and Project settings.
