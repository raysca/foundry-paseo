# 9. Settings → Foundry

**Where:** Paseo's Settings, page "Foundry" · **Code:** `plugin/client/settings.tsx`, `plugin/client/uninstall.tsx`

## Purpose

Foundry's few settings, the setup check, and the cleanup steps to take before uninstalling. Unlike the
other screens, this page is built from **Paseo's own settings components** (`SettingsSection`,
`SettingsAction`, `SettingsInput`), so it looks like the rest of Paseo's settings and its styling
mostly belongs to Paseo.

## Entry points

- Paseo → Settings → Foundry.
- Referred to from the "Setup needs attention" card ("Settings → Foundry runs the check again") and the
  "Stopped" banner on the [project home](02-project-home.md).

## Layout

All rows are Paseo's settings rows (label, a hint under it, an action on the right), so they follow
the app's theme. The action buttons are the kit's buttons (Paseo's `SettingsAction` takes no icon), most
with an icon before the label; Save is the accent button, deleting and Really reset are red.

### Setup check

The section's ⓘ says: "Plugin settings. Agents, providers and notifications stay in Paseo's own
settings." Healthy, it is one line: a green circled check, "Ready to run work" with **Check again**
(refresh icon). Otherwise one row per finding that isn't OK, led by its icon ("Note · …" info,
"Check · …" amber eye, "Fix · …" red warning triangle), with the fix as its hint; a missing
profile's hint: "To add the missing profiles, open Foundry in the sidebar and finish creating agent
profiles…"), then "2 things to fix" ("Checking…" while it runs) with **Check again**.

### Task loop

The two settings people change, then the rest folded:

| Label | Hint |
|-------|------|
| Stop a silent agent turn after | Minutes with no output. 0 = never. |
| Automatic retries before a task is Blocked | |
| **Advanced** (**Show** / **Hide**, chevron down / up) | Fix rounds, the live question window, the longest turn and the first retry delay. |

Advanced, when shown:

| Label | Hint |
|-------|------|
| Fix rounds per check step | Default when a loop doesn't set max_fix_rounds. |
| Live question window | Seconds an agent waits for your answer before it carries on. |
| Stop an agent turn running longer than | Minutes. 0 = never. |
| First retry after | Seconds; doubles each time. |

Then "Applies to new attempts. Running ones keep their settings." (or the save error) with **Save**
("Saving").

### Daily digest

Info: "What waits on you across projects, most unblocking first, as a note in each project manager chat
and one push."

| Row | Hint |
| --- | --- |
| Send it at | Local time, HH:MM (24-hour). Empty = no digest. |
| Nudge when something has waited | Hours, once per item. 0 = never. |

Then "Save applies from the next check, within a minute." with **Save**, and "Send today's digest now,
whatever the time." with **Send now** (send icon; the row then says "Sent: 3 things waiting on you." or "Sent:
nothing waits on you.").

### Development (developers only)

Under Task loop. **Reset Foundry** (rotate icon): first press reads what a reset would remove ("Reading what a reset
would remove…"), then asks "Press again to reset. This archives 3 workspaces and removes …", led by a red warning triangle, with
**Really reset** (red); then "Resetting…" and the result.

### Before you uninstall

The section's ⓘ says uninstalling deletes nothing by itself and to do these in order, or skip any.
Numbered rows:

1. **Stop all Foundry work:** "3 Paseo workspaces made by Foundry are open…" with **Stop all work**
   (stop square). Asks first ("Archive 3 Foundry workspaces…?" → **Yes, stop everything**, accent with
   the stop square / **Don't stop**), then
   shows the result.
2. **Remove Foundry's profiles:** profiles Foundry added and nobody changed, with **Remove N
   profiles** (trash icon) ("Nothing to remove", disabled, when there are none); edited ones are kept and listed.
3. **Providers:** a plugin can't remove providers; remove any added for Foundry in Paseo → Settings →
   Providers.
4. **Branches are yours:** Foundry never deletes branches. Then a row per project with its
   `git -C <repo> branch -D …` command as the hint and **Copy** (copy icon; "Copied: …").
5. **Delete Foundry's data:** whether a final copy of the database is kept, with **Don't keep a copy**
   / **Keep a final copy**; then type the data folder's name to confirm, and **Delete Foundry's data**
   (red, trash icon; disabled until it matches), showing where the data is, how many files and how big, and that other
   files there stay.

Each action replaces its row's hint with "Working…" and then the outcome.

## States

| State | Shows |
|-------|-------|
| Leftovers loading | "Looking at what Foundry left behind…" |
| Leftovers failed | A red warning triangle and the error text |
| Nothing to clean | "No Foundry workspaces.", "No profiles added by Foundry." |

## Flows to other screens

None directly; it points to Foundry in the sidebar (missing profiles) and to Paseo's plugin settings.

## Desktop and phone

Paseo lays out its settings pages; Foundry adds no layout of its own here.
