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

1. Breadcrumb as on the loop page, then a header row: the name (mono, 20 px bold), an **editing** badge
   (accent) and, on the right, the **Canvas** · **YAML** toggle.
2. **Status bar** (a card):
   - a warning badge "draft · based on v2" (or "draft · new loop"), then "✓ Draft saved" ("Saving…",
     "Unsaved changes" in the warning colour), then "N problems" (danger) only when there are problems;
   - right-aligned: **Close editor**, **Discard draft** (danger text) and **Publish** (primary; enabled
     when valid and saved). With problems, "Fix the problem to publish." under them.
3. **Alerts** under it, each a red box:
   - **Save refused:** "Your last change wasn't saved", the `<code>: <message>` in mono, **Retry save**
     (primary), **Keep editing**, **Close and lose it** (danger text). Close editor with a change that
     can't be saved shows this instead of closing.
   - **Discard draft:** "Discard this draft?", "Your changes since v2 are lost. v2 stays as it is." (a
     never-published loop: "<name> was never published, so the whole loop goes."), **Keep it** and
     **Discard** (danger).
   - Problems that belong to no step, as red "⚠" lines.
4. **Publish panel** (when Publish is pressed), see below.

### Canvas view

- The **canvas** at the top, with the selected step outlined in accent and steps with problems in danger
  and a ⚠.
- Below it, two columns that stack on a narrow screen:
  - **Left (about 300 px):**
    - **Add a step**: one dashed chip per kind with its icon (Agent, Checks, Repro, Page check, Review,
      Human gate; "Add a Page check step"…) and "A new step goes after the selected one." (no steps:
      "No steps yet: add an agent first.").
    - **Steps**: one row per step: the kind icon, "3. review" (selects it; the selected row has an
      accent tint and left bar), a red ⚠ when it has a problem, the kind muted, then **↑**, **↓** and
      **✕** ("Move review up", "Move review down", "Remove review"). ✕ asks in the row: "Remove review
      from the draft?" **Yes, remove it** / **Keep it**.
  - **Right:** the **properties** card of the selected step: the kind icon, "5. sign-off" and its kind
    muted, its problems in a red tinted box (and a danger border on the card), then its fields, each a
    short label with a hint under it. A draft opens with its first step selected.

### Properties by kind

| Kind | Fields |
|------|--------|
| All | Name (mono; "Lower case words; reviews name the step they send back to.") |
| Agent (first one) / Review | Paseo profile: toggles of profiles, default `foundry-builder` / `foundry-reviewer`; the hint warns when the named profile doesn't exist |
| Agent | Prompt ("The work domain the builder gets on top of the task.") |
| Review | What the reviewer checks ("Besides the task itself.") |
| Human gate | What to check before signing off ("Shown on the sign-off card.") |
| Checks | Scripts: Every script · These scripts · None; script names; "Only when the change touches" paths |
| Repro | Test script |
| Page check | Service; page check script |
| Checks / Repro / Page check | Fix rounds on failure and Timeout (minutes), side by side |
| Review / Human gate | "On rework (reject), send back to": an earlier agent step ("1. build") or "nowhere (comes to you)", and Max reworks beside it; a back_to that isn't an agent step turns the hint red ("Only agent steps can take work back.") |

### YAML view

A card: "YAML" with the problems badge, a note ("The draft as it will be written to
.foundry/loops/<name>.yaml. Edits show on the canvas once they parse."), the YAML in a mono multiline
field, and the problems as red "⚠" lines.

## Publish panel

- An accent-bordered card titled "Publish <name> v3".
- "What changed" ("Shown in the history and used as the commit message.").
- "Move waiting tasks to v3" with **Tick all** / **Untick all**, then one checkbox chip per task waiting
  on an older version: a box, the key in mono, "v2 · waiting". None: "No tasks are waiting on an older
  version."
- "Running tasks finish on the version they started with: WEB-4, WEB-5."
- A footer over a line: "Writes .foundry/loops/<name>.yaml to main.", **Cancel**, and the primary
  **Publish v3** ("Publish v3 and move 2" with tasks ticked).
- **Stale draft** (`LOOP_STALE`) replaces the panel with a warning box: "<name> changed on base since you
  started (now v3)" with `LOOP_STALE` on the right, "Someone published v3 while you edited. Rebasing keeps
  your changes on top of it; review the result, then publish again.", the diff, **Cancel** and **Rebase
  draft on v3** (primary).
- Base checked out in your checkout: asks before committing there (**Commit there** / **Cancel**).
- **Published:** a green box "✓ Published careful v3", "WEB-7 and WEB-8 moved to it.", **Done**.
- **Opened a PR:** an accent box "Opened PR #3", "The new version is used once the PR merges into main;
  WEB-7 and WEB-8 move then.", **Open PR #3** and **Done**.

## States

| State | Shows |
|-------|-------|
| Saving | Status bar "Saving…"; Close editor disabled |
| Unsaved | Status bar "Unsaved changes"; Publish disabled |
| Invalid | "N problems", red step outlines; Publish disabled |
| Save refused | Red alert with Retry save |
| Discard (published loop) | Back to the loop page |
| Discard (never-published loop) | Back to the library |

## Flows to other screens

- Close editor (or Done after publishing) → [Loop page](07-loop-page.md)
- Discard a new loop → [Loops library](06-loops-library.md)

## Desktop and phone

- Desktop: status bar, canvas, then Add a step and Steps on the left and properties on the right.
- Phone (narrower than 600 px), no breadcrumb:
  - A top bar: ‹ ("Close editor"), "Editing <name>" over "<project> · loops", and ⋯ (a sheet with
    **YAML view** / **Steps view**, **Discard draft**, **Close editor**).
  - A strip with the draft badge, "Draft saved" and the problems badge.
  - The steps as a rail of kind icons with a card each ("5. sign-off Human gate" over its summary, or
    "⚠ <problem>" in red with a red border), then a dashed **+ Add a step at the end** that opens the
    kinds; the new step opens.
  - **Publish** (primary, full width) at the bottom, with "Fix 1 problem to publish." under it.
  - A step opens its own screen: top bar "5. sign-off" over "Saved" with ‹ ("Back to steps"); a strip
    "Human gate · step 5 of 5" with ↑ ("Move this step up"), ‹ and › (previous and next step); its
    problems; its fields, where "send back to" is a list of radio rows (earlier agent steps marked
    "agent", a non-agent target in red marked "not an agent", and "Nowhere, it comes to you"); at the
    bottom **Remove** (danger text, asks first) and **Done** (back to the steps).
- Publish sits at the end of the page rather than pinned: the screen scrolls in Paseo's own view.
