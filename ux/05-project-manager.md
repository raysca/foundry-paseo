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

1. Breadcrumb `Foundry › Project › Project manager`.
2. No heading (the title bar and the crumb say "Project manager"); when cards wait, a warning badge "2
   cards wait for you".
3. **Threads:** on a desktop a 200 px column on the left ("THREADS", one row per thread: Main, Updates,
   then any you started in mono; the open one highlighted; a warning count of cards waiting in it),
   then **+ New thread**. On a phone the threads are a wrapping row of chips with **+ New thread** at
   its end. **+ New thread** opens a "new thread" field with **Start thread** and **Cancel**, and an
   inline error for a bad name ("Use lower case letters, digits and dashes…", or "updates" is reserved).
4. The open thread, to the right (below on a phone):
   - In Updates: "Foundry posts failed and flagged tasks here, and the project manager proposes what to
     do. You can't write in this thread; ask in Main."
   - When the list is capped: "Showing the newest N messages of this thread."
   - **Messages**, oldest first: yours right-aligned, others left-aligned, max 85% wide; a small header
     "You · 28 Nov, 14:05", "Project manager · …" or "Foundry · …", once per run of messages from the
     same sender within five minutes; a bubble (yours plain text on surface 2; theirs rendered markdown
     on surface 1). A proposal shows as its **action card** alone (its reason is on the card).
     Foundry's "Card 3 applied." and "Card 3 declined; nothing changed." are not shown, since the
     card's badge says it; a failure or a partial start ("could not start SHT-4") is.
   - **Busy line:** "The project manager is replying… since 14:05", or a warning card "The project
     manager is waiting for a permission" ("Open its agent in Paseo to allow or deny it").
   - **Retry** (primary) when the PM didn't answer the last message.
   - **Composer card** (not in Updates): an "About <feature>, SHT-3" chip with × to drop the context
     when opened with one, a multiline field ("Ask about progress, or ask it to reprioritise, retry or
     cancel a task") and **Send** (primary, right).

The page scrolls to the newest message when it opens and follows new messages.

## Action card

- Title "Proposed change" (or "Proposed changes"; "Change" / "Changes" once decided) with a badge:
  "waiting for you" (warning, and the card gets a warning border), "you said yes" or "applied by the
  project manager" (success), "declined" (muted), "couldn't be applied".
- One row per action, numbered when there are several: "Set SHT-3 to priority 1", "Retry SHT-4",
  "Cancel SHT-5", with its reason under it.
- The card's reason (muted), then warnings as "⚠" rows in the warning colour (e.g. what else is affected).
- While proposed, right-aligned: **No** and **Yes, apply** (primary; "Yes, apply both" for two actions,
  "Yes, apply all N" for more).

## States

| State | Shows |
|-------|-------|
| Loading / blocked | See [README](README.md#states-every-screen-shares) |
| No project | "Add a project first." |
| Empty thread | "No messages in this thread yet." |
| PM replying | Busy line |
| PM waiting on permission | Warning card |
| PM didn't answer | Last message is a Foundry note; **Retry** |

Opening a thread marks it read (this clears its share of the sidebar badge).

## Flows to other screens

- Crumbs → [Project home](02-project-home.md)
- Message bodies can mention tasks and features but aren't links today.

## Desktop and phone

- Desktop: threads in a column on the left, the conversation beside it.
- Phone: threads as a row of chips above the conversation. The composer is at the bottom of the
  scroll, not pinned above the keyboard.
