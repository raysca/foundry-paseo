# 6. Loops library

**Screen id:** `foundry-loops` with `project=<KEY>` (no `loop`) · **Title:** "Loops" · **Code:**
`plugin/client/loops.tsx` (`Library`, `LoopCard`, `Duplicate`)

**Screenshot:** `screenshots/loops-library.png`

## Purpose

Every loop a project's tasks can run on: the four built-ins (backend, frontend, bugfix, docs) and the
project's own (files in `.foundry/loops/` on base). From here you open a loop, make one the project
default, duplicate one to customise it, and archive or delete project loops.

## Entry points

- **Manage loops** in the project home's [Project settings](02-project-home.md#project-settings), and
  **Open Loops** on its "A loop file can't be used" banner.
- The "Loops" crumb on a [loop page](07-loop-page.md).

## Layout

1. Breadcrumb `Foundry › Project › Loops` (on a phone, a bar instead: a chevron "Back to <project>", "Loops"
   over the project's name, and a plus "New loop").
2. **Header:** "Loops" (26 px bold), "The steps a task runs through. Tasks keep the version they were
   planned with; publishing makes a new version and you choose which waiting tasks move. Built-ins are
   read only: duplicate one to make your own." under it, and **New loop** (primary, plus icon) on the right.
3. Filter toggles, always: **Active 5** · **Archived 1** · **Invalid 0**.
4. **New loop card** (when open, accent border): "New loop, starting from" with a toggle of existing
   loops, a "Name" label, then the name field (mono, default "<loop>-copy"), **Cancel** and **Create
   draft** (plus icon) on one row; inline errors in red under the field ("Use lower case letters, digits and
   dashes.", "That name is taken. Try careful-2."); "A draft opens in the editor. Nothing changes for
   tasks until you publish it." Creating opens the editor.
5. **NOT PUBLISHED YET** (Active only; no title on a phone): dashed cards with the name (mono) and
   "draft, not published" ("draft" on a phone, warning), "publishing" or "waiting on PR #3" (info), and
   a chevron. Tap → [loop page](07-loop-page.md) (opens in the editor).
6. **PROJECT LOOPS** (no title on a phone), then **BUILT IN** ("BUILT IN · READ ONLY" on a phone): loop
   cards for the current filter, two to a row when there's room.

## Loop card

- The whole card opens the [loop page](07-loop-page.md).
- Name (mono, bold) and badges: "project" (info) or "built-in, read only", the version (`v1` too),
  "project default" (success), "archived", "deleted from base", "invalid" (danger), and the draft state
  ("draft pending", "publishing", "waiting on PR #3"). On a phone: name, "default", version and an ellipsis
  button ("Actions for <loop>").
- The steps as small chips joined by short lines, each with its kind's icon in the kind's colour:
  `1. build Agent`, `2. check Checks`, … wrapping when they don't fit.
- Invalid: a warning triangle and the errors in the warning colour. Deleted from base: "Removed from main. 1 task is pinned
  to v1 and keeps running on it. New tasks can't use it."
- Footer (desktop): "3 tasks on it (1 waiting, 2 running) · v2 published by Ray, 28 Nov" ("v1 ships with
  Foundry" for a built-in), then **Open** (**Open in the editor**, pencil, for an invalid project loop),
  **Restore the file** (undo icon; deleted from base: puts its last version's file back), **Duplicate**
  (copy icon) and an ellipsis icon button ("More actions for <loop>: make default, archive, delete";
  a cross "Close actions for <loop>" while open).
- The ellipsis reveals **Make default** (check) · **Archive** / **Unarchive** (project loops) · **Delete…**
  (danger, trash icon, project loops), right-aligned.
- Phone footer: "3 tasks on it · project loop". The ellipsis opens a bottom sheet: the name, "v2 · project
  default · 3 tasks on it", then rows, each with an icon, **Open**, **Restore the file** (when deleted), **Duplicate**,
  **Make default** (greyed out with "already default" when it is), **Archive**, **Delete…** (red).
- **Duplicate** opens a tinted row in the card: "Duplicate backend as a draft named [name] **Cancel**
  **Create draft**".

## Delete flow

1. **Delete…** opens a red-bordered, red-tinted row: "**Delete careful?** Its file is removed from main.
   Its versions stay in Foundry, so tasks that ran on it keep their history." → **Cancel** / **Delete**
   (danger).
2. If tasks or a proposed task list still use it, an amber panel: "careful is still in use" with
   `LOOP_IN_USE` (mono, warning) at the right, then bullets:
   - running tasks: "SHT-4 is running or waiting on you. It can't move now: delete once it finishes, or
     archive it.";
   - waiting tasks: "SHT-7, SHT-8 are waiting and can move.";
   - a proposed task list: change the loop on its feature's task list first.
   Then "Move the ones not running to:" + loop toggle, and right-aligned **Cancel**, **Archive instead**,
   **Move 2** (primary; **Move 2 and delete** when none is running).
3. Writing to base when base is checked out in the user's own checkout asks first, in a warning card:
   "**Base is checked out at <path>** Foundry will commit the loop change there. That checkout has no
   uncommitted changes (Foundry refuses when it has)." → **Cancel** / **Commit there**.

## States

| State | Shows |
|-------|-------|
| Loading / blocked | See [README](README.md#states-every-screen-shares) |
| Unknown project | "No Foundry project <KEY>." |
| List failed | "Could not load the loops" with Retry |
| Empty filter | "No loops." / "No archived loops." / "No invalid loops." |

## Flows to other screens

- Open / a new loop card → [Loop page](07-loop-page.md)
- Create draft (new or duplicate) → [Loop editor](08-loop-editor.md)
- Crumbs → [Project home](02-project-home.md)

## Desktop and phone

- Desktop: two cards to a row; the steps fit one line.
- Phone (under 600 px): the top bar, one card to a row, the steps wrap, and actions are in the ellipsis sheet.
