# 2. Project home

**Screen id:** `foundry` with `project=<KEY>` · **Title:** "Foundry" · **Code:** `plugin/client/home.tsx`
(`Home` and the cards it renders)

**Screenshots:** `screenshots/01-home.png` (desktop), `screenshots/m35-phone-board.png` (phone)

## Purpose

The hub for one project: what is being built, what waits on you, and the project's few settings. From
here you start features and quick tasks, open the project manager and manage loops.

## Entry points

- A project card on [Foundry home](01-welcome-and-projects.md), or "Open <project>" in the Welcome guide.
- The project crumb (or the "Foundry" crumb) on the feature, task, PM chat and loops screens.
- After adopting a project.

## Layout (top to bottom)

All blocks are in one column. Banner cards appear only when they apply.

1. **Breadcrumb:** `Foundry › <Project name>`.
2. **Project line** (mono, muted, 12 px): `SHT · /path/to/repo · base main`.
3. **Project manager** button. With proposed cards waiting it reads "Project manager (2 cards)".
4. **Banner cards**, each only when relevant:
   - **Stopped** (danger): all Foundry work was stopped from Settings. **Resume Foundry**.
   - **Auto-start paused** (badge "auto-start paused"): why (repeated infrastructure failures) and
     **Resume auto-start**.
   - **No checks run in this project** (warning): `paseo.json` has no check scripts. Shows the detected
     toolchain, the suggested scripts (mono) and **Create a task to add them**; or, if that task exists,
     "<KEY> is adding them (In Progress)" with **Open it**.
5. **Ship features by:** a two-option toggle: "GitHub pull request (gh, when the repo has a remote)" or
   "Local merge into base". Changing it applies at once.
6. **Default loop line:** "Tasks run on backend by default, out of 5 loops." and a **Loops** button.
   Under it, one warning line per invalid loop file ("⚠ .foundry/loops/x.yaml can't be used: …").
7. **What's new** card after an update (release notes, gates to acknowledge, **Dismiss**).
8. **Setup needs attention** card (see below).
9. **New feature** (primary). Expands in place into the new feature form.
10. **Quick tasks** section, with **New quick task** on the right of its title.
11. **Filters:** three toggle groups on one wrapping row:
    - bucket: All · Pending · In progress · Completed
    - status: Active · Paused · Cancelled · Any status
    - spec: Any spec · Spec changed
12. **Feature sections:** Pending (n), In progress (n), Completed (n). Each is a list of feature cards.
13. **Paused or cancelled (n):** shown under the sections when the status filter is Active.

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

Card that replaces the **New feature** button:

- Title "New feature" and help: "The first line is the title. The project manager can ask you Clarify
  questions before it writes the spec."
- Multiline field (placeholder "Shout mode / Let the CLI print its input in upper case.").
- **Flow:** "Standard (approve spec, plan, tasks)" or "Quick (one approval)".
- **Questions:** None · One round · Up to two rounds (the last only in Standard).
- **Create** (primary, disabled until text is entered; reads "Creating" while running) and **Cancel**.

Create opens the new feature's page.

## Quick tasks section

Shows quick tasks (no feature) and discovered work.

- **New quick task form:** explanation (one task, no spec, its own branch from base, ships on its own as
  a PR or a merge), a title field, an optional description, a **Loop** picker (project default or a named
  loop), **Create and start** and **Cancel**.
- **Discovered work cards** (badge "discovered"): key, title, "found in SHT-2", first line of the
  description, and what it waits on if anything. Actions: **Start it** (primary), **Open**, **Drop it**
  (confirms in place: "Drop SHT-7? It is cancelled and can't be started again." → **Yes, drop it** / **Keep it**).
- **Quick task cards** (newest 12, tappable → [task review](04-task-review.md)): key, title, status
  badge, "PR open", "review it" when In Review, supervision badges ("waiting on permission in Paseo",
  "waiting on your sign-off", "retry 2 at 14:10"), and a **Start** button for one in Backlog with nothing
  to wait on.
- Empty: "No quick tasks yet."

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
| No features | Each section shows "None." (Completed: "Nothing shipped yet.") |
| Filters hide everything | Same empty lines; no "clear filters" affordance |
| Action refused | Toast `CODE: message` |

## Actions summary

| Action | Result |
|--------|--------|
| Project manager | Opens [PM chat](05-project-manager.md) |
| Loops | Opens [Loops library](06-loops-library.md) |
| Change ship mode | Saved at once |
| New feature → Create | Opens the [feature](03-feature.md) |
| New quick task → Create and start | Task appears in the list and starts |
| Start / Drop discovered work | Starts it, or cancels it |
| Tap a feature card | [Feature](03-feature.md) |
| Tap a quick task card / Open | [Task review](04-task-review.md) |
| Resume Foundry / Resume auto-start | Clears the banner |
| Create a task to add them (checks) | Creates a quick task; toast "Quick task created" |

## Desktop and phone

- Desktop: a single centred column up to 1100 px. Filters fit on one or two lines.
- Phone: the ship-mode toggle's long first label takes a full line; the three filter groups wrap onto
  three or more lines and push the feature list well down the page (see `m35-phone-board.png`).
