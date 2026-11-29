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
2. Name (18 px bold) and badges: `v2` (or "v1 (not the latest)" in warning when viewing an old
   version), "built-in, read only", "archived", "invalid on base". A muted line: "3 steps · 2 tasks on
   this version · ran 5 attempts".
3. Invalid: "⚠ The file on base can't be used: <errors>".
4. **Edit** (primary; "Continue draft" when a draft exists), only for project loops on their latest
   version. Built-ins say "Built-in loops are read only. Duplicate one from the library to change it."
   A publish in progress shows "publish waiting on PR #3".
5. **Canvas** (see [components](components.md#loop-canvas)). Tapping a step selects it.
6. Toggle **Step** · **YAML**.
   - Step: a details card for the selected step (kind, what it runs, prompt, sends back to, max
     reworks, max fix rounds, timeout, paths) as label/value rows. None selected: "Select a step on the
     canvas."
   - YAML: the loop file in mono.
7. **History (N):** one card per version, newest first: `v3`, "viewing", source badge ("built-in
   v1.2", "published in Foundry", "file edit on base"), "Ray · 28 Nov, 14:05 · 3 steps · on it: SHT-3,
   SHT-5", the note. **View** (switch the page to that version) and **Changes from v2** (the YAML diff
   inline; "No change to the steps." when equal).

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

- Desktop: the canvas shows four or five steps at once.
- Phone: the canvas scrolls sideways and shows about one and a half steps (see `m35-phone-loop.png`);
  the step details card's 120 px label column leaves little room for values.
