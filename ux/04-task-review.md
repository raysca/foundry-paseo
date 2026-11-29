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

## Layout

A header, then two columns: the work in a wide main column, what waits on you in a narrower aside.
On a phone they stack, aside below.

1. **Breadcrumb:** `Foundry › Project › Feature › Slice 2: title › SHT-3` (feature and slice only when they apply).
2. **Header** (no card)
   - Key (mono, muted), title (24 px bold), status badge, flag badge (e.g. `SPEC_CHANGED`,
     `REPRO_FAILED`, `PAGE_CHECK_FAILED`), supervision badges ("waiting on permission in Paseo",
     "waiting on your sign-off", "retry 2 at 14:10").
   - Description, "**Done when** …" (the exit criteria), "Covers R1, R2".
   - Reason line for failed or blocked tasks.
   - Up to four supervision lines: "Stopped a turn: silent for 15 min. 28 Nov, 14:05", "The agent didn't
     stop when interrupted, so Foundry stopped it.", "Automatic retry 1 of 2 after timeout."
   - **Ask the project manager**, right of the title.

### Main column

3. **Loop card:** the loop's name and version as a label ("BACKEND · V2"), "Attempt 2", **Open the
   builder** and **Open the reviewer** (open the agent in Paseo); "Next attempt: careful v1. v3 is the
   latest." when they differ; the attempt line (mono) `<branch> · step review · head 84cae6d`; the
   **loop canvas** showing progress (done steps ✓ in success colour, current step highlighted "·
   running", the step it stopped at ✕ "· stopped here", later steps at 60% opacity, "rejected 2×" on a
   gate); and a loop picker when the task isn't running.
4. **Sign-off card** (warning border, when the loop waits at a human gate): badge "waiting on your
   sign-off", step name, `at <sha>`, the step's prompt (or "Look over the change, then sign off to
   continue the loop."), the diff (up to 300 lines), a note field, **Sign off** (primary) and **Reject**
   (danger, needs a note).
5. **Verdicts at 84cae6d:** one card of rows. A row per run (status badge, kind and name in mono, fix
   round or rework, sha; a page check shows its screenshots as 320×200 thumbnails) and per agent
   verdict (badge "approve" success / "rework" danger / "human" warning, the role in mono, the reason,
   sha and time). **Replay** opens the attempt's numbered timeline at the top of the card: runs and gate
   events, each a badge (passed, failed, running, waiting on sign-off, signed off, rejected, attempt
   ended), a description ("check test (fix round 1)", "agent build (rework 1 from sign-off)"), sha and
   time. **Hide the replay** closes it.
6. **Changes against <feature branch>** (card): `<fork sha> (where it forked from main) → <head sha>`, the
   diff stat, then the coloured diff (added lines success, removed danger, hunk headers accent). Long
   diffs are cut at 4,000 lines with "… N more lines not shown. Open the branch in Paseo for the whole
   diff." Done tasks show "Merged into the feature branch." / "Shipped into base." instead.

### Aside

7. **The builder has a question** (or "questions"): one card per question, with choices and/or text
   and **Answer**.
8. **Your review** (accent border, when In Review):
   - If flagged `SPEC_CHANGED`: a warning and **Draft the rework for the new requirements** (fills the
     feedback) and **Cancel this task** (danger).
   - Quick task with an open PR: "PR #4 open", "Accepted at <sha>. Foundry moves it to Done when the
     PR merges.", **Open the PR**, **Check the PR now**.
   - Explanation of what Accept does (merge into the feature branch, or ship a quick task on its own),
     and that a moved head is refused.
   - Base checked out: the message and **Merge there**.
   - A refusal line when Accept was refused.
   - "Feedback for the builder" field ("Needed to send it back. Optional when accepting.").
   - **Accept 84cae6d** (primary, full width; "Accept 84cae6d as is" when flagged; "Accepting…"), then
     **Send back for rework** (disabled until there is feedback; "Sending back…") and, while the field
     is empty, "Write feedback first so the builder knows what to change…".
9. **Nothing for you yet** (while it runs, with no question or sign-off): "The builder is on attempt 2.
   Foundry tells you if it fails, asks a question, or needs a sign-off."
10. Done and flagged: a note that the covered requirements stay uncovered.
11. **Failed or Blocked:** card "This task stopped. Ask the project manager to retry or cancel it…" and
    **Ask the project manager**.
12. **Message the builder** (card): queued messages (badge "waiting for its next turn", **Take back**),
    a field ("It's working: your message waits for its next turn" or "A follow-up starts a new turn in
    the same session") and **Queue for its next turn** / **Send**. Hidden once Done or Cancelled.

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

- Desktop: main column and aside side by side, so Your review sits beside the diff. The canvas fits
  several steps.
- Phone: the columns stack, so Your review comes after the diff, at the end of the page (as in the
  phone design). The canvas scrolls sideways (each step 168 px). Diffs are mono 12 px and long lines
  wrap.
