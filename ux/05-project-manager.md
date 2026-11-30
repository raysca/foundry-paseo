# 5. Project manager chat

**Screen id:** `foundry-chat` with `project=<KEY>` and optional `thread`, `feature`, `issue` · **Title:**
"Project manager" · **Code:** `plugin/client/chat.tsx`

**Screenshot:** `screenshots/11-pm.png`

## Purpose

A chat with the project's project manager agent. Ask about progress, or ask it to reprioritise, retry
or cancel a task. It answers in markdown and proposes **cards**: changes that wait for your yes. Foundry
also posts failed and flagged tasks to an **Updates** thread, where the PM proposes what to do.

## Entry points

- A **floating button** (💬, "Project manager" beside it on wide screens, a warning count when cards
  wait; label "Ask the project manager") bottom-right on every project screen: home, feature, task and
  loops. It opens the chat as a **popup**: 440 px wide on a desktop, full screen on a phone, with
  **Full screen** (opens this screen) and **×** ("Close the project manager"). The popup takes the page
  as context: the feature on a feature page, the task on a task page.
- **Ask the project manager** on a failed [task](04-task-review.md) opens the same popup.
- Notification "The project manager needs your yes" (opens the card's thread).

## Layout

The chat fills the screen: the messages scroll, and the composer stays at the bottom.

1. Breadcrumb `Foundry › Project › Project manager`.
2. On a desktop the heading **Project manager** with, when cards wait, a warning badge with a clock, "2 cards wait for
   you", at its right. On a phone and in the popup there is no heading (the popup's own bar says
   "Project manager" over the project's name), only the badge.
3. **Threads:** on a desktop a 200 px column on the left ("THREADS", one row per thread, each with its icon: Main
   (message), Updates (bell), then any you started in mono (hash); the open one highlighted; an accent count of cards waiting in it),
   then **New thread** (plus icon). On a phone and in the popup the threads are a scrolling row of round pills
   (the open one filled) with a round plus button ("New thread") at its end. Either opens a "new thread"
   field with **Start thread** and **Cancel**, and an inline error with a warning icon for a bad name ("Use lower case
   letters, digits and dashes…", or "updates" is reserved).
4. The open thread, to the right of a dividing line (below on a phone):
   - In Updates, above a line: "Foundry posts failed and flagged tasks here, and the project manager
     proposes what to do. You can't write in this thread; ask in Main."
   - When the list is capped: "Showing the newest N messages of this thread."
   - **Messages**, oldest first, sitting at the bottom when there are few: yours right-aligned (max 78%
     wide on a desktop), others left-aligned (max 85%); a small header "You · 28 Nov, 14:05",
     "Project manager · 14:06" or "Foundry · …" (the date only when the day changes), once per run of
     messages from the same sender within five minutes; a bubble with one square corner on the
     sender's side (yours plain text on surface 2; theirs rendered markdown on surface 1). Task keys of
     your projects (`SHT-3`) show as mono chips. A proposal shows as its **action card** alone (its
     reason is on the card). Foundry's "Card 3 applied." and "Card 3 declined; nothing changed." are not
     shown, since the card says it; a failure or a partial start ("could not start SHT-4") is.
   - **Updates posts:** one per task. A badge with its icon (**Done** success, **Failed** danger, **Flagged**
     warning), the task key as a chip that opens the task, its title, and one line on what happened
     ("Check unittest failed after 1 fix round.", or the reviewer's reason). A failed post has a red
     border and a red tint. The full report under it goes to the project manager, not to you.
   - **Busy line:** a spinner icon and "The project manager is replying… since 14:05", or a warning
     card with a lock, "The project manager is waiting for a permission" ("Open its agent in Paseo to allow or deny it").
   - **Retry** (primary, refresh icon) when the PM didn't answer the last message; Foundry's note that it
     didn't answer has a red warning icon.
   - **Composer** (not in Updates): an "About <feature>, SHT-3" chip with an × icon to drop the context when
     opened with one, then a borderless multiline field and the send button. Desktop: a card, the field
     "Ask about progress, or ask it to reprioritise, retry or cancel a task" with **Send** (primary, send icon)
     beside it. Phone and popup: a bar along the bottom, the field "Ask about progress or a task" and a
     square send-icon button ("Send").

It opens at the newest message and follows new messages.

## Action card

- While proposed: "Proposed change" (or "Proposed changes") with a warning badge (clock) "waiting for you"
  ("waiting" on a phone).
- One row per action, numbered when there are several, with a tinted kind tile (priority: up arrow,
  retry: refresh, cancel: ×, start a feature: sparkles, milestone: flag, move: arrows): "Set SHT-3 to priority 1", "Retry SHT-4",
  "Cancel SHT-5" (the key a chip that opens the task), with its reason under it. Planning proposals
  (M3.6) read "Start a feature: CSV export (in Beta)", "New milestone Beta, due 2027-01-15", "Change
  Beta: target date 2027-01-10", "Move csv-export to Launch" or "Take csv-export out of its milestone";
  a feature draft shows its idea, and a milestone its goal, as markdown under a thin rule. They always
  wait for your yes, even with no warnings.
- The card's reason, then warnings as warning-triangle rows in the warning colour (e.g. what else is affected).
- A footer on a darker band: **No** (× icon) and the yes button (check, or refresh for a retry), right-aligned on a desktop, side by side 1 : 1.6
  on a phone. The yes reads "Yes, retry", "Yes, cancel it", "Yes, apply", "Yes, start it", "Yes, create it", "Yes,
  change it" or "Yes, move it" for one action, "Yes, apply
  both" for two, "Yes, apply all N" for more. In Updates, a card about one task also offers **Open
  SHT-4** (external-link icon).
- Once decided it shrinks to one dimmed line: the kind tile and change (or "N changes") and a badge (check, ×, or warning) "applied · by
  you", "applied · by the project manager", "declined · by you" or "couldn't be applied". A card
  that created a feature also offers **Open <slug>**.

## States

| State | Shows |
|-------|-------|
| Loading / blocked | See [README](README.md#states-every-screen-shares) |
| No project | Folder icon, "Add a project first." |
| Empty thread | Message icon, "No messages in this thread yet." |
| PM replying | Busy line |
| PM waiting on permission | Warning card |
| PM didn't answer | Last message is a Foundry note; **Retry** |

Opening a thread marks it read (this clears its share of the sidebar badge).

## Flows to other screens

- Crumbs → [Project home](02-project-home.md)
- A task chip on an action card or an Updates post → [Task](04-task-review.md). Chips inside a message
  body aren't links (Paseo's markdown opens links outside the app).

## Desktop and phone

- Desktop: threads in a column on the left, the conversation beside it.
- Phone and popup: threads as a row of pills above the conversation; the composer is pinned at the
  bottom.
