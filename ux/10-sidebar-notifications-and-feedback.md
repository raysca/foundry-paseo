# 10. Sidebar, notifications and feedback

These aren't screens of their own, but they shape how people move through Foundry, especially on a phone.

**Code:** `plugin/index.client.tsx` (sidebar row), `plugin/shared/screens.ts` (notification targets),
`plugin/server/core/*.ts` (`host.notify` calls), `plugin/client/kit.tsx` (toasts, blocked states)

## Sidebar entry

A row in Paseo's sidebar header: Factory icon, label **Foundry**, highlighted while any Foundry screen is
open. Tapping it opens [Foundry home](01-welcome-and-projects.md).

**Badge:** a round accent pill on the right with a count (shows "99+" above 99), accessibility label
"N waiting on you". The count is the sum of:

- features' items waiting on you (tasks in review or awaiting you, open Clarify questions, docs in review,
  a failed planning turn, a feature ready to ship);
- quick tasks and discovered work in review or awaiting you;
- cards the project manager proposed;
- unread project manager messages;
- 1 if auto-start is paused.

It refreshes every 3 s while a Foundry screen is open, every 10 s otherwise, and not at all in the
background. No badge when the count is 0.

**Tapping the badge** opens a breakdown (a popover beside the row, a bottom sheet on a phone): "N waiting
on you" and one row per non-zero part (Tasks to review, Sign-offs and questions, Features waiting on
you, Cards from the project manager, Unread project manager messages, Auto-start is paused) with its
count. A row opens its screen: home, or the project manager chat for cards and messages.

## Push notifications

Foundry asks Paseo to notify; Paseo delivers them (desktop and the Paseo phone app). Tapping one opens
the right Foundry screen.

| When | Title / body | Opens |
|------|--------------|-------|
| Task passed its loop | "<KEY> <title>" / "Ready for your review: checks and review passed." (or flagged) | [Task review](04-task-review.md) |
| Task blocked | "<KEY> <title>" / "Blocked. <detail>" | Task review |
| Human gate waiting | "<KEY> <title>" / "Needs your sign-off. <prompt>" | Task review |
| Builder asks a question | "<KEY> <title>" / "Asks: <question>" | Task review |
| Discovered work | "Discovered: <title>" / "The builder of SHT-2 found work outside its task…" | Task review |
| Quick task PR closed / merged with unreviewed commits / new commits pushed | per event | Task review |
| Clarify questions | "<feature>: the project manager has a question" (or "has N questions") / first question | [Feature](03-feature.md) |
| Slice needs a hand, feature PR closed | per event | Feature |
| Card needs your yes | "The project manager needs your yes" / the warnings | [PM chat](05-project-manager.md), card's thread |
| Auto-start paused | "Foundry paused auto-start" / why and what to check | [Foundry home](01-welcome-and-projects.md) |

## Toasts

Paseo's toast component. Foundry uses it for:

- **Refusals** of any action: `message · CODE` (e.g. `It changed since you read it · STALE_APPROVAL`).
  Some refusals also carry a place to fix them, and Foundry navigates there (e.g. a pending gate takes
  you to Foundry's home).
- **Confirmations** of a few actions: "Quick task created", "Feature cancelled", "Comment saved, not
  sent yet", "Signed off", "Sent back", "Foundry took the branch as it is now".

## Inline feedback (instead of a toast)

Where a refusal needs a decision, it's shown next to the action:

| Refusal | Where | Shows |
|---------|-------|-------|
| Doc moved before approve (`STALE_*`, `PROPOSAL_CHANGED`) | Feature doc | Warning card; doc re-read |
| Edit saved over a newer revision (`STALE_EDIT`) | Feature doc edit | Warning card |
| Base checked out in your checkout (`BASE_CHECKED_OUT`) | Accept, local ship, loop writes | Message and a confirm button |
| Loop in use (`LOOP_IN_USE`) | Loops library delete | In-use view with move/archive |
| Loop changed on base (`LOOP_STALE`) | Publish panel | Diff and rebase |

## Confirm in place

Actions that can't be undone ask in place rather than in a dialog: the button turns into a danger card
with the question, a danger confirm button and **Keep it** (see [components](components.md#confirmbtn)).
Used for cancelling a feature, dropping discovered work, shipping with gaps, discarding a draft,
removing a step and stopping all work.

## Blocked states

Every screen except Foundry home first checks that Foundry is usable. If not, it shows a single warning
card instead of its content:

- "Foundry isn't reachable: <error>" → **Retry**, **Open Foundry's home**
- "Foundry's data was deleted (<path>)." → **Open Foundry's home**
- "Foundry is in safe mode: <message>" → **Open Foundry's home**
- "Foundry sent a state this screen can't read." → **Retry**, **Open Foundry's home**
