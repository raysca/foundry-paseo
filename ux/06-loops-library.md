# 6. Loops library

**Screen id:** `foundry-loops` with `project=<KEY>` (no `loop`) · **Title:** "Loops" · **Code:**
`plugin/client/loops.tsx` (`Library`, `LoopCard`, `Duplicate`)

**Screenshot:** `screenshots/loops-library.png`

## Purpose

Every loop a project's tasks can run on: the four built-ins (backend, frontend, bugfix, docs) and the
project's own (files in `.foundry/loops/` on base). From here you open a loop, make one the project
default, duplicate one to customise it, and archive or delete project loops.

## Entry points

- **Loops** on the [project home](02-project-home.md).
- The "Loops" crumb on a [loop page](07-loop-page.md).

## Layout

1. Breadcrumb `Foundry › Project › Loops`.
2. **Header:** "Loops" (26 px bold) with a muted explanation under it (tasks keep the version they were
   planned with; publishing makes a new version and you choose which waiting tasks move; built-ins are
   read only, duplicate one to make your own), and **New loop** (primary) on the right.
3. Filter toggles **Active 5** · **Archived 0** · **Invalid 0**.
4. **New loop form** (when open): "New loop, starting from" + a toggle of existing loops, a name field
   (mono, default "<loop>-copy") with inline validation ("Use lower case letters, digits and dashes.",
   "That name is taken."), **Create draft** and **Cancel**. Creating opens the editor.
5. **NOT PUBLISHED YET** (Active only): dashed cards with the name (mono) and "draft, not published"
   (warning), "publishing" or "waiting on PR #3" (info), and ›. Tap → [loop page](07-loop-page.md)
   (opens in the editor).
6. **PROJECT LOOPS**, then **BUILT IN**: loop cards for the current filter, two to a row when there's room.

## Loop card

- Name (mono, bold) and badges: "built-in, read only" or "project", `v2`, "project default" (success),
  "archived", "deleted from base", "invalid" (danger), and the draft state ("draft pending", "publishing",
  "waiting on PR #3").
- The steps as small boxes joined by arrows: `1. build` over `Agent`, → `2. check` over `Checks`, …
  wrapping when they don't fit.
- Invalid: "⚠ <errors>". Deleted from base: what that means for pinned tasks.
- Footer: a muted line "2 tasks on it (1 waiting, 1 running) · v2 published by Ray 28 Nov · <note>", or
  "No tasks on it · v1 ships with Foundry", then **Open** · **Duplicate** · **⋯** ("More actions for
  <loop>").
- **⋯** reveals **Make default** · **Archive** / **Unarchive** (project loops) · **Delete** (danger,
  project loops).
- **Duplicate** expands a small form in the card ("Duplicate backend as a draft named:", name, **Create draft**).

## Delete flow

1. **Delete** expands a card: "Delete careful? Its file is removed from main. Its versions stay in
   Foundry…" → **Delete** (danger) / **Cancel**.
2. If tasks or a proposed task list still use it, the card turns into the `LOOP_IN_USE` view:
   - badge `LOOP_IN_USE`, which tasks use it and what to do;
   - for a proposed task list: "Change the loop on the proposed task list first…";
   - for running tasks: they can't move now, delete once they finish or archive;
   - "Move the ones not running to:" + loop toggle + **Move 2 and delete** (or **Move 2**);
   - **Archive instead** and **Cancel**.
3. Writing to base when base is checked out in the user's own checkout asks first: "Base is checked out
   at <path>. Foundry will commit the loop change there…" → **Commit there** / **Cancel**.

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
- Phone: one card to a row; the steps wrap, and Duplicate and ⋯ wrap under the footer line.
