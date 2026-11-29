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

## Layout (reading mode)

1. Breadcrumb `Foundry › Project › Loops › <name>`.
2. **Header:** the name (mono, 22 px bold) and badges: `v2` (or "v1 (not the latest)" in warning when
   viewing an old version), "built-in, read only" or "project", "archived", "invalid on base", "draft
   pending", "waiting on PR #3". A muted line: "3 steps · 2 tasks on this version · ran 5 attempts"
   ("read only" instead of the attempts on an old version). On the right: **Back to the latest** (on
   an old version), **Duplicate** (opens the duplicate form under the header) and **Edit** (primary;
   "Continue draft" when a draft exists), Edit only for project loops on their latest version.
3. Notes under the header: built-ins "Built-in loops are read only. Duplicate one to change it."; a
   draft "You have unpublished changes from 27 Nov."; a publish in progress "The next version publishes
   when PR #3 merges. Editing waits until then."
4. Invalid: a danger card "⚠ The file on base can't be used" with each error.
5. **Canvas** (see [components](components.md#loop-canvas)), full width. Tapping a step selects it.
6. Two columns (stacked on a phone):
   - **Step card:** its title is the selected step ("4. review") or "YAML · v2", with the **Step** ·
     **YAML** toggle beside it. Step: the selected step's kind, what it runs, prompt, sends back to,
     max reworks, max fix rounds, timeout and paths as label/value rows; none selected: "Select a step
     on the canvas." YAML: the loop file in mono.
   - **History (N)** card: one row per version, newest first: `v3`, "viewing", source badge ("built-in
     v1.2", "published in Foundry", "file edit on base"), "Ray · 28 Nov, 14:05 · 3 steps · on it:
     SHT-3, SHT-5", the note. **View** (switch the page to that version) and **Changes from v2** (the
     YAML diff inline; "No change to the steps." when equal).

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
- Phone: the canvas scrolls sideways and shows about one and a half steps; the step card and history
  stack. The step card's 120 px label column leaves little room for values.
