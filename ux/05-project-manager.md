# 5. Project manager chat

**Screen id:** `foundry-chat` with `project=<KEY>` and optional `thread`, `feature`, `issue` · **Title:**
"Project manager" · **Code:** `plugin/client/chat.tsx`

**Screenshot:** `screenshots/11-pm.png`

## Purpose

A chat with the project's project manager agent. Ask about progress, or ask it to reprioritise, retry
or cancel a task. It answers in markdown and proposes **cards**: changes that wait for your yes. Foundry
also posts failed and flagged tasks to an **Updates** thread, where the PM proposes what to do.

## Entry points

- **Project manager** button on the [project home](02-project-home.md) (shows "(N cards)" when cards wait).
- **Ask the project manager** on a [feature](03-feature.md) (feature as context) or a failed
  [task](04-task-review.md) (task as context).
- Notification "The project manager needs your yes" (opens the card's thread).

## Layout

1. Breadcrumb `Foundry › Project › Project manager`.
2. **Thread bar** (wrapping row): toggles for each thread (Main, Updates, then any you started), a small
   "new thread" field and **Start thread**. An inline error under it for a bad name ("Use lower case
   letters, digits and dashes…", or "updates" is reserved).
3. In Updates: "Foundry posts failed and flagged tasks here, and the project manager proposes what to do."
4. When the list is capped: "Showing the newest N messages of this thread."
5. **Messages**, oldest first:
   - yours right-aligned, others left-aligned, max 85% wide;
   - a small header "You · 28 Nov, 14:05", "Project manager · …" or "Foundry · …";
   - a bubble (yours plain text on surface 2; theirs rendered markdown on surface 1);
   - an **action card** under a message that proposed one.
6. **Busy line:** "The project manager is replying… since 14:05", or a warning card when it waits for a
   permission in Paseo ("Open its agent in Paseo to allow or deny it").
7. **Retry** (primary) when the PM didn't answer the last message.
8. **Composer card** (not in Updates): "About <feature>, SHT-3" when opened with context, a multiline
   field ("Ask about progress, or ask it to reprioritise, retry or cancel a task") and **Send** (primary).

The page scrolls to the newest message when it opens and follows new messages.

## Action card

- "Card" with a status badge: proposed (warning), applied/accepted (success), rejected (muted), and
  "by you" / "by pm" once decided.
- One bullet per action: "Set SHT-3 to priority 1", "Retry SHT-4", "Cancel SHT-5", with a reason.
- The card's reason (muted), then warnings as "⚠" lines (e.g. what else is affected).
- While proposed: **Yes, apply** (primary) and **No**.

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

- Desktop: bubbles are at most 85% of the 1100 px column, so long PM answers are wide.
- Phone: the thread bar wraps (toggles, field and button over two or three lines). The composer is at
  the bottom of the scroll, not pinned above the keyboard.
