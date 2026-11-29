# 8. Loop editor

**Screen id:** `foundry-loops` with `project`, `loop` and optionally `edit=1` (editing mode of the loop
page) · **Title:** "Loop <name>" · **Code:** `plugin/client/editor.tsx`, `plugin/client/canvas.tsx`

**Screenshots:** `screenshots/loops-editor.png`, `screenshots/loops-editor-publish.png`

## Purpose

Change a project loop as a **draft**, visually or as YAML, see problems on the step they belong to, and
**publish** it as a new version, choosing which waiting tasks move to it. The draft saves itself as you
go.

## Entry points

- **Edit** / **Continue draft** on the [loop page](07-loop-page.md).
- **Create draft** from New loop or Duplicate in the [library](06-loops-library.md).
- Opening a loop that only exists as a draft.

## Layout

1. Breadcrumb as on the loop page, then a header row: the name (mono, 20 px bold), an "editing" badge
   and, on the right, the **Canvas** · **YAML** toggle.
2. **Toolbar card:**
   - badge "draft · based on v2" or "draft · new loop";
   - save state: "Saving…", "Unsaved changes" or "Draft saved";
   - "valid" (success) or "N problems" (danger);
   - right-aligned: **Close editor**, **Discard draft** (danger, confirms in place), **Publish**
     (primary; enabled when valid and saved). With problems, "Fix the problem to publish." under them.
   - A refused save: danger card "Your last change wasn't saved: <code>: <message>" with **Retry save**
     (and **Close and lose it** / **Keep editing** if you tried to close).
   - Problems that belong to no step, as "⚠" lines.
3. **Publish panel** (when Publish is pressed), see below.

### Canvas view

- The **canvas** at the top, with the selected step outlined in accent and steps with problems in danger
  and a ⚠.
- Below it, two columns that stack on a narrow screen:
  - **Left (about 300 px):**
    - **ADD A STEP** card: one button per kind (**+ Agent**, **+ Checks**, **+ Repro**, **+ Page
      check**, **+ Review**, **+ Human gate**) and "A new step goes after the selected one."
    - **STEPS** card: one row per step: "1. build" (tap to select; the selected row is highlighted with
      an accent edge), a ⚠ when it has a problem, its kind, then **↑**, **↓** and **✕** ("Move build
      up", "Move build down", "Remove build"; remove confirms in place). Empty: "No steps yet: add an
      agent first."
  - **Right:** the **properties** card of the selected step: "5. sign-off" with its kind muted, its
    problems in a danger box (and a danger border on the card), then its fields. A draft opens with
    its first step selected; with none, "Select a step to edit it."

### Properties by kind

| Kind | Fields |
|------|--------|
| All | Name (mono; "Lower case words; reviews name the step they send back to.") and the step's problems |
| Agent (first one) / Review | Paseo profile: toggles of profiles, default `foundry-builder` / `foundry-reviewer`, with a warning when the named profile doesn't exist |
| Agent / Review | Prompt (multiline) |
| Human gate | Prompt: what you check before signing off (shown on the sign-off card) |
| Checks | Scripts it runs: Every script · These scripts · None; script names; "Only when the change touches" paths |
| Repro | Test script |
| Page check | Service; page check script |
| Checks / Repro / Page check | Fix rounds before it comes to you; timeout (minutes) |
| Review / Human gate | On rework/reject, send back to: "nowhere (comes to you)" or an earlier agent step; max reworks |

### YAML view

A note ("The draft as it will be written to .foundry/loops/<name>.yaml…"), the YAML in a mono multiline
field, and the problems as "⚠" lines. Edits show on the canvas once they parse.

## Publish panel

- Title "Publish <name>".
- "What changed" field (shown in history and the commit).
- Tasks waiting on an older version, as toggle buttons "☐ SHT-3" / "☑ SHT-3", plus **Tick all** /
  **Untick all**. None: "No tasks are waiting on an older version."
- **Publish** (primary) and **Cancel**.
- **Stale draft** (`LOOP_STALE`): the loop changed on base meanwhile; shows the diff and **Rebase draft on v3**.
- Base checked out in your checkout: asks before committing there (**Commit there** / **Cancel**).
- **Result:** "Published careful v3; SHT-3 moved to it." or "Opened PR #3 (<url>). The new version is
  used once it merges…", then **Done** (back to the loop page).

## States

| State | Shows |
|-------|-------|
| Saving | Toolbar "Saving…"; Close disabled |
| Unsaved | Toolbar "Unsaved changes"; Publish disabled |
| Invalid | "N problems", red step outlines; Publish disabled |
| Save refused | Danger card with Retry |
| Discard (published loop) | Back to the loop page |
| Discard (never-published loop) | Back to the library |

## Flows to other screens

- Close editor / Done after publishing → [Loop page](07-loop-page.md)
- Discard a new loop → [Loops library](06-loops-library.md)

## Desktop and phone

- Desktop: canvas on top, the palette and steps on the left and properties on the right.
- Phone: the columns stack (palette and steps first, properties below), so editing a step's
  properties means scrolling past the step list. The toolbar's buttons wrap under the badges. The
  editor is usable on a phone but designed for desktop.
