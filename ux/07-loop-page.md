# 7. Loop page

**Screen id:** `foundry-loops` with `project=<KEY>&loop=<name>` · **Title:** "Loop <name>" · **Code:**
`plugin/client/loops.tsx` (`LoopPage`, `StepDetails`, `History`), `plugin/client/canvas.tsx`

**Screenshots:** `screenshots/loops-loop-page.png` (desktop), `screenshots/m35-phone-loop.png` (phone)

## Purpose

Read one loop: its steps drawn on a canvas, the details of each step, its YAML, and every version with
the changes between them. It is also where you start editing.

## Entry points

- **Open** on a loop card, or a new-loop card, in the [library](06-loops-library.md).
- **Create draft** after a duplicate opens this screen straight in editing mode (`edit=1`).

## Layout (reading mode, desktop)

1. Breadcrumb `Foundry › Project › Loops › <name>`.
2. **Header:** the name (mono, 22 px bold) and badges: the version (`v1` too; "v1 (not the latest)" in
   warning when viewing an old version), "project" (info) or "built-in, read only", "project default"
   (success), "archived", "invalid on base", "draft pending", "waiting on PR #3". A muted line: "3 steps
   · 2 tasks on this version · ran 5 attempts" ("read only" instead of the attempts on an old version).
   On the right: **Back to v2** (on an old version), **Duplicate** (project loops; opens the duplicate
   row under the header) and **Edit** (primary; project loops on their latest version with no draft).
3. Banners under the header, each a card with its button:
   - a built-in: "Built-in loops are read only. Duplicate one to change it." **Duplicate**;
   - a draft: "You have unpublished changes from 27 Nov." **Continue draft** (primary);
   - a publish in progress: "v4 publishes when PR #3 merges into main. Editing waits until then."
     **Open PR #3** (or "when main takes the commit");
   - invalid: a red-bordered, red-tinted alert with a warning triangle, "The file on base can't be used", each error as a
     bullet, then **View v3 (last good)** (history icon; toggles to "Show the file on base") and **Fix it in the
     editor** (primary, pencil).
4. **Canvas** (see [components](components.md#loop-canvas)), full width. Tapping a step selects it. When
   the file on base is invalid it shows that file's steps, the steps at fault with a red border and a warning triangle.
5. Two columns:
   - **Step card:** its title is the selected step with its kind's icon (a check for "4. review") or "YAML · v2",
     with the **Step** · **YAML** toggle beside it. Step: rows with a line between them: Kind (the raw
     kind, mono), Profile, Runs (checks, repro, page check), Prompt, "Sends back to: 1. build
     `back_to: build`", Max reworks, Max fix rounds, Timeout, Paths; the step's errors above them in red.
     None selected: "Select a step on the canvas." YAML: the file in a code box headed
     "# .foundry/loops/<name>.yaml on main" ("# <name> v1" for an old version), then **Changes from
     v1** with "+4 −1" and the diff ("No change to the steps." when equal).
   - **History (N)** card, always: one entry per version, newest first: `v3`, "viewing", source badge
     ("built-in v1.2", "published in Foundry", "file edit on base"); under it "Ray · 28 Nov, 14:05 · 3
     steps · on it: SHT-3, SHT-5"; the note; text links **View** and **Changes from v2** (the diff
     inline, "Hide changes from v2" to close).

## Phone (under 600 px)

- A top bar: a chevron "Back to loops", the name (mono) over "v2 · project default · 5 steps", and a pencil
  "Edit this loop" when it can be edited.
- Tabs **Steps** · **YAML** · **History** (the open one underlined in the accent colour).
- Steps: a vertical list with a rail of kind icons in their colours. Each step is a card: "1. build"
  with its kind at the right, the summary in mono, and its edge back after an undo arrow ("on failure → 1. build · 2 fix
  rounds" in warning, "on rework → 1. build · up to 2" or "on reject → 1. build" in danger). Tapping
  a card opens its settings in place (accent border).
- YAML: the code box and the changes, as on a desktop.
- History: one card per version (the one you're viewing has an accent border) with View and the
  changes inline.
- The banners sit above the open tab.

## States

| State | Shows |
|-------|-------|
| Loading | "Loading…" |
| Loop failed to load | "Could not load loop <name>" with Retry |
| History loading / failed | "Loading the history…" / "Could not load this loop's history" with Retry |
| Diff loading / failed | "Loading the changes…" / "Could not load the changes from v2" with Retry |
| New loop never published | Opens straight into the [editor](08-loop-editor.md) |

## Flows to other screens

- Edit / Continue draft → [Loop editor](08-loop-editor.md) (same screen, editing mode)
- Crumbs → [Loops library](06-loops-library.md), [Project home](02-project-home.md)

## Desktop and phone

- Desktop: the canvas shows four or five steps at once; the step card and history sit side by side.
- Phone: no canvas; see [Phone](#phone-under-600-px).
