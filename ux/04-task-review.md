# 4. Task review

**Screen id:** `foundry-issue` with `key=<task key>` · **Title:** the task key (e.g. "SHT-3") · **Code:**
`plugin/client/review.tsx`, `plugin/client/canvas.tsx`

**Screenshots:** `screenshots/07-review-SHT-2.png` (desktop), `screenshots/m35-phone-review.png` (phone),
`screenshots/loops-replay.png` (loop canvas and replay)

## Purpose

One task: where it is in its loop, what supervision did, questions waiting on you, a human sign-off, and
**your review** of the change (accept or send back), with the runs, verdicts, replay and diff to judge it
by. This is where users spend most of their review time, often on a phone.

## Entry points

- A task card on the [feature](03-feature.md) or a quick task card on the [project home](02-project-home.md).
- Notifications: "Ready for your review", "Needs your sign-off", "Asks: <question>", "Blocked",
  "Discovered: <title>", PR events on a quick task.
- **Open it** on the "No checks run" card.

## Layout (top to bottom)

1. **Breadcrumb:** `Foundry › Project › Feature › Slice 2: title › SHT-3` (feature and slice only when they apply).
2. **Header card**
   - Key (18 px bold), title (16 px), status badge, flag badge (e.g. `SPEC_CHANGED`, `REPRO_FAILED`,
     `PAGE_CHECK_FAILED`), supervision badges ("waiting on permission in Paseo", "waiting on your
     sign-off", "retry 2 at 14:10").
   - Reason line for failed or blocked tasks.
   - Up to four supervision lines: "Stopped a turn: silent for 15 min. 28 Nov, 14:05", "The agent didn't
     stop when interrupted, so Foundry stopped it.", "Automatic retry 1 of 2 after timeout."
   - Description, "Exit criteria: …", "Covers R1, R2".
   - **Loop row:** "Loop: backend v2 (next attempt: careful v1) · v3 is the latest", the **loop canvas**
     showing progress (done steps ✓ in success colour, current step highlighted "· running", the step
     it stopped at ✕ "· stopped here", later steps at 60% opacity, "rejected 2×" on a gate), and a loop
     picker when the task isn't running.
   - Attempt line (mono): `attempt 2 · <branch> · step review · head 84cae6d`, with **Open the builder**
     and **Open the reviewer** (open the agent in Paseo).
3. **Sign-off card** (when the loop waits at a human gate): badge "waiting on your sign-off", step name,
   `at <sha>`, the step's prompt (or "Look over the change, then sign off to continue the loop."), the
   diff (up to 300 lines), a note field, **Sign off** (primary) and **Reject** (danger, needs a note).
4. **Waiting on your answer:** one card per question the builder asked, with choices and/or text and
   **Answer**.
5. **Your review card** (when In Review):
   - If flagged `SPEC_CHANGED`: a warning and **Draft the rework for the new requirements** (fills the
     feedback) and **Cancel this task** (danger).
   - Quick task with an open PR: "PR #4 open", "Accepted at <sha>. Foundry moves it to Done when the
     PR merges.", **Open the PR**, **Check the PR now**.
   - Explanation of what Accept does (merge into the feature branch, or ship a quick task on its own),
     and that a moved head is refused.
   - Base checked out: the message and **Merge there**.
   - A refusal line when Accept was refused.
   - **Feedback** field (needed for rework, optional for accept) and a hint when it's empty.
   - **Accept 84cae6d** (primary; "Accept 84cae6d as is" when flagged; "Accepting…") and **Send back
     for rework** (disabled until there is feedback; "Sending back…").
6. **Message the builder:** queued messages (badge "waiting for its next turn", **Take back**), a field
   ("It's working: your message waits for its next turn" or "A follow-up starts a new turn in the same
   session") and **Queue for its next turn** / **Send**. Hidden once Done or Cancelled.
7. Done and flagged: a note that the covered requirements stay uncovered.
8. **Failed or Blocked:** card "This task stopped. Ask the project manager to retry or cancel it…" and
   **Ask the project manager**.
9. **Verdicts:** one card per verdict, badge "reviewer: pass" (success) / "rework" (danger) / "human"
   (warning), sha and time, the reason.
10. **Replay: attempt 2:** a numbered timeline of runs and gate events, each a badge (passed, failed,
    running, waiting on sign-off, signed off, rejected, attempt ended), a description ("check test (fix
    round 1)", "agent build (rework 1 from sign-off)"), sha and time.
11. **Runs:** each run with a status badge, kind and name, sha; a page check shows its screenshots
    (320×200 thumbnails, file name under each).
12. **Changes against <feature branch>:** `<fork sha> (where it forked from main) → <head sha>`, the diff
    stat, then the coloured diff (added lines success, removed danger, hunk headers accent). Long diffs
    are cut at 4,000 lines with "… N more lines not shown. Open the branch in Paseo for the whole diff."
    Done tasks show "Merged into the feature branch." / "Shipped into base." instead.

## States

| State | Shows |
|-------|-------|
| Loading / blocked | See [README](README.md#states-every-screen-shares) |
| Unknown key | "No task SHT-9." |
| Review data loading | Spinner where the diff goes |
| Review failed to load | "Could not load the review" with Retry |
| No changes yet | "No changes against <branch> yet." |
| Running | Runs, events and replay refresh every 4 s; the diff you're reading stays while a new one loads |

## Statuses and what the page offers

| Status | Main things on the page |
|--------|------------------------|
| Backlog / Ready | Header, loop picker, Message the builder |
| In Progress | Live loop canvas, runs, supervision badges, Message the builder (queued) |
| Awaiting Human | Questions and/or Sign-off card |
| In Review | Your review card |
| Failed / Blocked | Reason, Ask the project manager, loop picker for the next attempt |
| Done | "Merged…" / "Shipped…", verdicts, replay, runs |

## Flows to other screens

- Crumbs → [Project home](02-project-home.md), [Feature](03-feature.md)
- Open the builder / reviewer → the agent's own view in Paseo
- Ask the project manager → [PM chat](05-project-manager.md) about this task
- Open the PR → GitHub

## Desktop and phone

- Desktop: the canvas fits several steps; the diff is easy to read at full width.
- Phone: the canvas scrolls sideways (each step 168 px); you see one or two steps at a time (see
  `m35-phone-review.png`). The review card comes **after** the long header card, so on a phone the
  Accept button is below the fold. Diffs are mono 12 px and long lines wrap.
