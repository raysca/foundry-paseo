# 3. Feature

**Screen id:** `foundry-feature` with `id=<feature id>` · **Title:** "Feature" · **Code:** `plugin/client/feature.tsx`

**Screenshots:** `screenshots/03-spec.png` (spec in review), `screenshots/08-verify.png` (Verify and Ship)

## Purpose

Everything about one feature, through its whole life: answer the planner's questions, review and
approve the spec, plan and task list, watch the tasks build, then Verify and Ship. It is the busiest
screen in Foundry: most sections appear only at certain stages.

## Entry points

- A feature card on the [project home](02-project-home.md), or **Create** in the new feature form.
- The feature crumb on a [task review](04-task-review.md).
- Notifications: "the project manager has N question(s)", "slice N needs a hand", "the PR was closed
  without merging".

## Stages

`Clarify → Spec → Plan → Task list → Build → Verify → Ship → Done`

The feature's status is separate: **active**, **paused** (no new task starts, doesn't move on to Verify
or Ship) or **cancelled** (can't be resumed).

## Layout (top to bottom)

The stage track works as tabs: only the open stage's content is on screen. The current stage is open;
when it completes the page moves on to the next one and the previous stage's content leaves the
screen. A done stage can be opened to look back at it ("An earlier stage, done. **Back to Build**");
stages ahead can't be opened. Sections render only when they have something to show. A header, then
two columns: a wide main column and a narrower aside (they stack on a phone, aside below).

1. Breadcrumb `Foundry › Project › Feature title`.
2. **Header**
3. **Spec change** card
4. Main column, by open tab: **Next for you** (current stage only) · Clarify: the **questions** · Spec,
   Plan: that stage's **document** · Task list: the **Proposed tasks** (or **Change set**) under one title
   with the task list's Approve / Request a revision / ⋯ bar, instead of the tasks.md markdown ·
   Build: **Build summary**, **Tasks** · Verify, Ship, Done: the **Verify card**.
5. Aside, by open tab: Clarify and Spec: **Your request** · Plan to Build: **Requirements** · Build to
   Done: the **Ship card**, then **Merge order** (only with two or more slices).

### 1. Header

No card: the page's own header.

- Title (24 px bold) with badges: "quick flow", "reopened · round 2", "spec
  changed" (warning), status when not active (warning). Under it, mono and muted: a branch icon and
  the feature branch, a commit icon and the head.
- **Working card**, only while a planning turn runs and no Clarify question waits on you: a spinner,
  "The project manager is writing spec.md" and "Since 14:05 · approval opens when its turn ends · this
  view updates by itself" (in Clarify: "it may ask you Clarify questions first"), and **Watch it in
  Paseo** (opens the planner's agent). Approve and Edit stay disabled while it runs.
- **Stage track** (tabs): eight equal columns, each a 4 px bar over the stage name: done (green,
  dimmed, a green check before the name), current (accent), ahead (grey); a failed Verify has a red
  warning icon. The open tab's name is bold (underlined when it is a done
  stage you opened). It is the only place the stage shows.
- **Planning failed** (danger card): a red alert icon square, the error and **Retry the planning turn** (a refresh icon).
- **Held branch** (warning card): an amber branch icon square, "Tasks are paused: <branch> changed outside Foundry", why, and
  **Adopt current head** (a check icon).
- Actions, right of the title: **▶ Resume** (primary, when paused) · a pause icon ("Pause new tasks",
  while active) · a quiet **⋯** icon ("More feature actions"), which reveals **Cancel feature** (danger).
  The project manager is the floating button with its count bubble, as on every Foundry screen.
- When paused: what pausing means and which tasks are still running.
- **Cancel confirmation** (danger card, in place): what cancelling does, **Yes, cancel the feature** /
  **Keep it**.

### 2. Spec change card

Shown while a spec change is open (after editing an approved spec). Badge "spec changed", "A spec
change is open", what is stale and the next step (approve the changed spec, or approve the change set
below). **↶ Discard the change**.

### 3. Clarify

Heading: a question-bubble tile (warning), "The project manager has 3 questions" and "Blank takes the
recommendation". One card per question: its number in a small square tile and the question (bold),
then an answer input:

- if the planner offered choices: "Pick one" toggles, then "Or say more" and a text field (text wins
  over the pick);
- the placeholder offers the recommendation: "Leave blank for the recommendation: <x>".

One **Send answers** (primary, a send icon) button for all of them, with a tally beside it: "2 answered · 1 takes
the recommendation".

### Your request

In Clarify and Spec, in the aside: the idea as you wrote it, then one row each after an icon (the
name is the row's accessible label): flow (Standard/Quick), questions (None/One round/Up to two rounds)
and, in Clarify, next "The project manager writes spec.md".

### Next for you

When a task of the feature is In Review or has a question: an accent-bordered card with an eye tile (or
a question-bubble tile), the task's title over "SHT-2" (mono, plus "· 2 more below") and **Review** /
**Answer** (primary, with the same icon; "Review SHT-2" / "Answer SHT-2" to a screen reader).

### Build summary

In Build, at the top of the main column: percent done (large), "2/5 tasks", a shield icon with "3/4"
(requirements covered), a progress bar, and a legend of the status marks the task rows wear, each with
its count (green check: done; half-filled ring: in review or in progress; red cross: failed or blocked;
dashed ring: not started).

### 4. Documents

The Spec, Plan and Task list tabs each show their own doc under a title (`spec.md` and a status badge:
approved, in review). With no doc yet: "No plan.md yet." (or the working card while it is written).
The doc card has **modes**:

| Mode | Content |
|------|---------|
| Read (default) | The rendered markdown and open comments (the doc's status is in its toggle) |
| Comment on lines | The doc as numbered mono lines. Tap a line to open a comment field under it → **Save comment** (saved, not sent). Existing comments show under their line |
| Request a revision | Pick which saved comments to send (toggle "Send" with a check icon / "Don't send"), a note field, **Send revision request with N comments** |
| Edit | The raw markdown in a mono multiline field, **Save edit**, **Cancel**, and a note on what saving does at this stage |
| Revisions | Every revision (sha, author, subject, "approved", "current") with **from** / **to** pickers and the diff between them |

The title is a document icon and `spec.md` with its status badge. Read-mode actions: **✓ Approve the
spec** / **the plan** / **the task list** (primary) · **↺ Revise** ("Request a revision") · a comment
icon with "2 not sent yet" when comments wait to be sent ("Comment on lines") · a quiet **⋯** icon
("More document actions"), which reveals **Comment on lines**, **Revisions** and **Edit** (spec any
time; plan in Plan or Task list stages), each with its icon. **← Back to the doc** leaves Comment and
Revisions. No SHA on the button: the approval still names the revision shown and is refused if
it moved.

Quick flow: spec and plan show "Quick flow: you approve the spec, plan and tasks together on
tasks.md." and tasks.md's button reads **Approve spec, plan and tasks**.

Doc states:

| State | Shows |
|-------|-------|
| No docs yet | "No documents yet." or the phase line ("The project manager is writing spec.md…") |
| Planner rewriting this doc | Warning card on top: "Revising… This view updates when the turn ends; approving waits until then." Approve and Edit are disabled |
| Approve refused (doc moved) | Warning card "Not approved: <reason> It has been read again above; check it, then approve." |
| Edit refused (stale) | Warning card "Not saved: … Copy your changes, cancel, and edit the new revision." |
| Unsent comments when approving | A message-warning icon, then "2 comments not sent yet, 1 from the project manager not resolved. Approving leaves them open." |
| Doc failed to load | "Could not load spec.md" with Retry |

Comments: each shows who ("You · not sent yet", "You · sent", "Project manager", "· resolved"), the
body, and a trash icon (Delete, your unsent ones) or a check icon (Resolve, sent ones). A comment on an older revision says
"line 12 of an earlier revision (1a2b3c4), since changed". The list hides resolved comments behind
**Show N resolved**.

### 5. Requirements

In the aside, "Requirements" (or "Requirement coverage" while tasks are only proposed). One compact
row per requirement: ref (muted, e.g. `R1`), title, and per task covering it its status mark and key
(`SHT-3`), or "2 proposed tasks" before the task list is approved.

### 6. Proposed tasks / Change set

Shown while a task list (or, after a spec change, a change set) is proposed. Title: "Proposed tasks
(approve them on the task list)".

- Warnings from the planner as lines after a warning icon.
- Grouped by **slice** when there are several: a slice card (a layers icon, the title, a pull-request
  icon with "2 of 3" for its merge order, the goal) with an up-arrow icon (Move earlier) and a merge icon
  (Merge into slice 1).
- Task cards (indented under slices): change tag (keep, update, new, cancel, flag… in a change set),
  ref, title, size badge, loop badge ("backend loop v2"), "cut" badge. Description, a shield icon with "R1, R2" (covers) and an arrow with "T1" (after).
- In the Task list stage each task can be edited: a scissors icon (Cut) / an undo icon (Put back), a loop picker, **Move to slice
  N** / **Move to a new slice**. A cut task is drawn at 50% opacity.

### 7. Merge order

Only for features with two or more slices. "Each slice ships as its own PR, in this order…". One card
per slice: a layers icon (a green merge icon once shipped), number, title, status (Planned, Building, Verify, Ship, Shipped, Cancelled), "front" badge,
hold badges, Verify badge, a pull-request button "#12". A line like "2 of 4 tasks done · on <branch> · merges after slice
1". Slices behind the front have their own **Ship with the gaps**, a retry icon (Run Verify again),
**Prepare its ship** here.

### 8. Tasks

Section "Tasks (6)": one card of rows, with a header row per slice when sliced (a layers icon in its
status colour, or a green merge icon once shipped; the title; "3/4"). Each task row (tappable → [task
review](04-task-review.md)): its status mark, key, title, flag badge (e.g. `SPEC_CHANGED`), supervision
badges, an eye icon when In Review, and for a failed or blocked one a reason line after a warning icon.

### 9. Verify and Ship

The **Verify card** fills the main column of the Verify, Ship and Done tabs; the **Ship card** sits in
the aside from Build on, above the merge order. A failed Verify shows on its tab too: "Verify · 1 gap"
over a red bar.

- **Verify card** (red border when failed): a shield tile (red failed, green passed), "Verify found 1 gap" / "Verify failed" / "Verify passed" /
  "Verify is running" / "Verify hasn't run yet", a commit icon and the sha, a status badge and the failure badge. Then
  **CHECKS**, one row each (a green check or red cross mark and the name in mono; a failed one adds the
  tail of its output), and **REQUIREMENTS**, one row each (the mark, **R2** and the evidence as markdown;
  failed rows tinted).
  Before Verify: "Verify runs when every task is Done." Footer, as they apply: **+ Task for the gap**
  ("Turn the gap into a task"; primary; a small form: title, what to fix, requirement refs → **Create
  task**) · a retry icon ("Run Verify again") · and on the right **🚀 Ship with the gap(s)** (confirms in
  place).
- **Ship card**, headed "SHIP":
  - not prepared: a pull-request (or merge) icon and "As a GitHub pull request into main" or "By a local
    merge into main", a line on what
    Prepare the ship does, and **Prepare the ship** (primary, a rocket icon, enabled at Ship). A PR closed without
    merging: a warning icon and "The PR was closed without merging. Prepare the ship again to open a new one."
  - by pull request: "Pull request #12 is open", from <branch> at <sha>, **Open PR #12** (primary, a pull-request icon),
    **Check the PR now** (a refresh icon).
  - by local merge: "Ready to merge into main", a mono box (branch icon) `<branch> @ <sha> → main`, "Foundry merges
    in its own workspace. Nothing is pushed; push main yourself when you're ready." and **Ship <sha>**.
  - Done: a green check mark and "This feature is done", "Shipped into main." or "Shipped: the PR was merged on GitHub."
- **Base checked out** (amber alert under the Ship card, after Ship is refused): "main is checked out in
  <path>", "Merging moves main under you. Uncommitted changes there stay, but your files change on
  disk. Switch that folder to another branch first, or merge anyway.", `BASE_CHECKED_OUT`, then **I've
  switched branches, try again** and **Merge there anyway** (danger).
- With an open spec change: "The spec changed: Verify and Ship wait for its change set."

## States

| State | Shows |
|-------|-------|
| Loading / blocked | See [README](README.md#states-every-screen-shares) |
| Unknown id | "No feature 12." |
| Planner working | Header badge, phase line, "Revising…" card on the doc, approve disabled, "The project manager is still working; approval opens when its turn ends." |

## Flows to other screens

- Crumbs → [Project home](02-project-home.md)
- The floating project manager button → [PM chat](05-project-manager.md) popup with the feature as context
- Task card → [Task review](04-task-review.md)
- PR buttons → GitHub in the browser

## Desktop and phone

- Desktop: main column and aside side by side; the stage track fits one line.
- Phone: the columns stack (aside below main). The stage track wraps over two lines. Header action
  buttons wrap under the title.
  Numbered-line comment mode is mono 12 px with a 32 px line-number gutter, so long lines wrap a lot.
  The approve button's SHA-heavy label (Quick flow) is very long on a phone.
