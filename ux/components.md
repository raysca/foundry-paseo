# Shared components

Every Foundry screen is built from a small kit in `plugin/client/kit.tsx` plus the loop canvas in
`plugin/client/canvas.tsx`. Polishing these polishes every screen at once. All colours are Paseo theme
tokens; font sizes are in px.

## Theme tokens used

`surface0` (inputs, diffs, canvas background), `surface1` (cards), `surface2` (secondary buttons,
selected toggles, my chat bubbles), `border`, `foreground`, `foregroundMuted`, `accent`,
`accentForeground`, `statusSuccess`, `statusWarning`, `statusDanger`.

## Page

Single column, padding 16, gap 16, max width 1100, centred. Optional **breadcrumb** row on top: crumbs
separated by a muted "›"; links in accent, the current page in muted. Crumb links have a 44 px tap area.

## Section

A title (15, semibold) with an optional element on its right (e.g. **New quick task**), then its
content with gap 8.

## Card

`surface1` background, 1 px border, radius 8, padding 12, gap 6. **Tones:** default (border colour),
`warning` (warning border), `danger` (danger border). A card can be tappable (the whole card is the
target; no chevron or hover state today).

## Text (`T`)

Default 14 regular in foreground. Options: `muted` (muted foreground), `bold` (600), `size`, `mono`
(monospace). All text is selectable. Sizes in use: 18 (page titles), 16, 15 (section titles), 14
(body), 13 (secondary body), 12 (meta, mono lines), 11 (timestamps, captions).

## Btn

Three kinds:

| Kind | Background | Text |
|------|------------|------|
| primary | accent | accentForeground |
| secondary | surface2 | foreground |
| danger | statusDanger | accentForeground |

Radius 6, padding 12×8, min height 36 (44 with hit slop), text 13 medium. Disabled is 50% opacity. No
icons. While its action runs, a button may change its label ("Creating…", "Accepting…").

## ConfirmBtn

A button for something you can't take back. First tap replaces it with a danger card holding the
question, a danger confirm button (e.g. "Yes, drop it") and **Keep it**.

## Badge

Pill with a 1 px coloured border and coloured text (no fill), radius 10, padding 8×1, text 12. Tones:
muted, success, warning, danger, info (accent). Used for statuses, flags, counts, versions and error codes.

Task status → tone: Done success; In Review and In Progress info; Awaiting Human warning; Failed and
Blocked danger; Cancelled, Ready, Backlog muted.

## Choice (toggle group)

A wrapping row of options. Selected: accent border, accent text, `surface2` fill. Unselected: border
colour, transparent. Radius 6, min height 36. Used for filters, ship mode, flow, harness/model pickers,
doc pickers, thread picker, loop picker and tabs (Step/YAML, Canvas/YAML).

## Field

Paseo text input: `surface0` background, 1 px border, radius 6, padding 8; multiline fields are at least
80 tall; optional mono.

## AnswerInput

For questions with suggested answers: "Pick one" + a Choice, "Or say more" + a multiline Field. Typed
text is sent instead of the pick.

## Progress

A 6 px rounded bar split by task status: done (success), in review + in progress (accent), waiting
(warning), failed/blocked (danger), not started (surface2). Hidden when there are no tasks.

## DiffLines

A unified diff in a `surface0` box, mono 12. Added lines success, removed lines danger, hunk headers
accent, file headers foreground semibold, context muted. Cut after a maximum number of lines with an
italic warning line.

## Empty, Failed, Loading

- **Empty:** one muted line.
- **Failed:** danger card, "Could not load <what>" (bold), the error (muted 12), **Retry**.
- **Loading:** Paseo's spinner, or a muted "Loading…" line.

## SupervisionBadges

Up to three badges on a task: "waiting on permission in Paseo" (warning), "waiting on your sign-off"
(warning), "retry 2 at 14:10" (info).

## Loop canvas

A horizontally scrolling diagram of a loop on `surface0` with a border and radius 8.

- **Nodes:** 168×70, radius 8, `surface1`, in a row 44 px apart with a chevron between them. Each shows
  a kind icon in the kind's colour, the same wherever a step is shown (Sparkles Agent in accent,
  SquareTerminal Checks in blue, RotateCcw Repro in amber, Eye Page check in blue, Check Review in green,
  UserRound Human gate in amber), "1. build" (13 semibold), the kind label (11, plus "· running", "· stopped here", "· rejected
  2×"), and a one-line mono summary (what it runs or its prompt).
- **Back edges** under the nodes, in lanes: a review's rework or a gate's reject back to an agent step
  (danger), a check/repro/page step's fix rounds back to the agent before it (warning), labelled "on
  rework · up to 2", "on reject", "on failure · 2 fix rounds".
- **States:** selected (accent 2 px border), has problems (danger border, warning triangle), done (success border,
  check), current (accent 2 px border, `surface2` fill), stopped (danger 2 px border, cross), pending (60% opacity).
- Used on the [task review](04-task-review.md) (progress), [loop page](07-loop-page.md) (select a step)
  and [loop editor](08-loop-editor.md) (select, problems).

## Time and SHAs

- Times use one helper: "14:05", "28 Nov" or "28 Nov, 14:05" in local time (with the year if not this year).
- SHAs show as 7 characters in mono, e.g. `84cae6d`.
