# 4. Task review

**Screen id:** `foundry-issue` with `key=<task key>` · **Title:** the task key (e.g. "SHT-3") · **Code:**
`plugin/client/review.tsx`, `plugin/client/canvas.tsx`

**Screenshots:** `screenshots/07-review-SHT-2.png` (desktop), `screenshots/m35-phone-review.png` (phone),
`screenshots/loops-replay.png` (loop canvas and replay)

## Purpose

One task: where it is in its loop, what supervision did, questions waiting on you, a human sign-off, and
**your review** of the change (accept or send back), with the diff and the agents' verdicts to judge it
by. The loop card at the top shows how it runs, open. This is where users spend most of their review time, often on a phone.

## Entry points

- A task card on the [feature](03-feature.md) or a quick task card on the [project home](02-project-home.md).
- Notifications: "Ready for your review", "Needs your sign-off", "Asks: <question>", "Blocked",
  "Discovered: <title>", PR events on a quick task.
- **Open it** on the "No checks run" card.

## Layout

A header, then the **loop card** across the page, then two columns: what waits on you and the change in a
wide main column, Next and Message the builder in a narrower aside. On a phone they stack.

1. **Breadcrumb:** `Foundry › Project › Feature › Slice 2: title › SHT-3` (feature and slice only when they apply).
2. **Header** (no card)
   - Key (mono, muted), title (24 px bold), status mark and name in the status colour, flag badge (e.g. `SPEC_CHANGED`,
     `REPRO_FAILED`, `PAGE_CHECK_FAILED`), supervision badges ("waiting on permission in Paseo",
     "waiting on your sign-off", "retry 2 at 14:10").
   - Description, "**Done when** …" (the exit criteria), "Covers R1, R2".
   - Reason line for failed or blocked tasks.
   - Up to four supervision lines: "Stopped a turn: silent for 15 min. 28 Nov, 14:05", "The agent didn't
     stop when interrupted, so Foundry stopped it.", "Automatic retry 1 of 2 after timeout."

### Main column

3. **The builder has a question** (or "questions"): one card per question, with choices and/or text
   and **Answer**.
4. **Sign-off card** (warning border, when the loop waits at a human gate): badge "waiting on your
   sign-off", step name, `at <sha>`, the step's prompt (or "Look over the change, then sign off to
   continue the loop."), the diff (up to 300 lines), a note field, **Sign off** (primary) and **Reject**
   (danger, needs a note).
5. **Your review** (accent border, when In Review):
   - If flagged `SPEC_CHANGED`: a warning and **Draft the rework for the new requirements** (fills the
     feedback) and **Cancel this task** (danger).
   - Quick task with an open PR: "PR #4 open", "Accepted at <sha>. Foundry moves it to Done when the
     PR merges.", **Open the PR**, **Check the PR now**.
   - The agents' verdicts at this head: an icon and word ("approve" check, "rework" cross, "human" warning) and "The reviewer: <reason>".
   - "Accept merges it into the feature branch." (a quick task: "Accept ships this quick task on its own.").
   - Base checked out: the message and **Merge there**. A refusal line when Accept was refused.
   - The feedback field ("Feedback for the builder (needed to send it back)").
   - **Accept** (primary, check icon, full width; "Accept as is" when flagged; "Accepting…"), then **Send back for
     rework** (undo icon; disabled until there is feedback; "Sending back…"). No commit hash on the buttons: Accept
     still names the head it was read at and is refused if it moved.
6. **Failed or Blocked:** a warning tile and "This task stopped. Ask the project manager to retry or
   cancel it…"; the round project manager button in the corner (**Ask the project manager**) does it.
7. **Changes against <feature branch>** (card, collapsible): a header with a chevron, "Changes against shout-mode ·
   3 files · +48 −6" that folds the whole card, then `<fork sha> (where it forked from main) → <head sha>`
   with **Collapse all** / **Expand all**, then one collapsible row per file (path in mono, +/− counts)
   over its coloured hunks (added lines success, removed danger, hunk headers accent). Files start open,
   or folded when there are more than five. A file is cut at 1,500 lines with "… N more lines not shown.
   Open the branch in Paseo for the whole diff." Done tasks show "Merged into the feature branch." / "Shipped into base." instead (plus a note
   when it was accepted as is after a spec change). Hidden before the task has run.

### Aside

8. **Nothing for you yet** while it runs with no question or sign-off ("The builder is on attempt 2.
   Foundry tells you if it fails, asks a question, or needs a sign-off."), or **Not started** for a
   Ready task ("Starts when a builder is free.") or one in Backlog ("Starts once SHT-2 is done.").
9. **Loop card**, across the page under the header and always open: "BACKEND LOOP · v2" (the version
   only from v2) and, on the right, "Attempt 2 · on review" (or "all steps passed", "sent back for
   rework", "flagged for you", "failed"; "Not run yet" before a run) with text links **Open the builder**
   and **Open the reviewer** (the agent in Paseo) and **Replay**. Then:
   - the **loop canvas** with progress (done steps ✓, current step highlighted, the step it stopped at
     ✕, "rejected 2×" on a gate);
   - the numbered **replay** of the attempt, behind **Replay** (history icon): runs and gate events with an outcome icon and word, a
     description ("check test (fix round 1)"), sha and time;
   - page check screenshots (320×200);
   - the branch and head (mono, muted, after a branch and a commit icon).
   "Next attempt: careful v1. v3 is the latest." when they differ. While the task isn't running,
   **Change loop** opens the loop picker.
10. **Message the builder** (card), once the task has run and isn't In Review, Done or Cancelled: queued
    messages (a clock and "waiting for its next turn", **Take back**), a field and **Queue for its next turn**
    / **Send**. In Review, the feedback field in Your review covers it.

## States

| State | Shows |
|-------|-------|
| Loading / blocked | See [README](README.md#states-every-screen-shares) |
| Unknown key | "No task SHT-9." |
| Review data loading | Spinner where the diff goes |
| Review failed to load | "Could not load the review" with Retry |
| No changes yet | "No changes against <branch> yet." (hidden before the first attempt) |
| Running | Runs, events and replay refresh every 4 s; the diff you're reading stays while a new one loads |

## Statuses and what the page offers

| Status | Main things on the page |
|--------|------------------------|
| Backlog / Ready | Header, Not started, the loop card with Change loop |
| In Progress | Nothing for you yet, the loop card ("on build"), supervision badges, Message the builder (queued) |
| Awaiting Human | Questions and/or Sign-off card |
| In Review | Your review card |
| Failed / Blocked | Reason, the stopped card (ask the project manager from the corner button), the loop card, Change loop |
| Done | "Merged…" / "Shipped…", the loop card (Replay) |

## Flows to other screens

- Crumbs → [Project home](02-project-home.md), [Feature](03-feature.md)
- Open the builder / reviewer → the agent's own view in Paseo
- Ask the project manager (the floating button) → [PM chat](05-project-manager.md) popup about this task
- Open the PR → GitHub

## Desktop and phone

- Desktop: the loop card across the top, then Your review above the diff in the main column.
- Phone: one column. The loop card, then questions, sign-off and Your review, then the diff.
  The canvas scrolls sideways (each step 168 px). Diffs are mono 12 px and long lines wrap.
