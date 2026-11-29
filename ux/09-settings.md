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

### Setup check

One row per finding: "OK: …", "Note: …", "Check: …", "Fix: …", with the fix under it at 70% opacity.
If a profile is missing: "To add the missing profiles, open Foundry in the sidebar…". An action row
explains where roles come from, with **Check again**.

### Development (developers only)

**Reset Foundry**: first press reads what a reset would remove ("Reading what a reset would
remove…"), then asks "Press again to reset. This archives 3 workspaces and removes …" with **Really
reset**; then "Resetting…" and the result.

### Task loop

Six number inputs, each with a label:

- Fix rounds per check step (default)
- Live question window (seconds)
- Stop a silent agent turn after (minutes, 0 = never)
- Stop an agent turn running longer than (minutes, 0 = never)
- Automatic retries before a task is Blocked
- First retry after (seconds, doubles each time)

Then a row "Applies to new attempts" (or the save error) with **Save** ("Saving").

### Before you uninstall

Explains that uninstalling deletes nothing by itself, and lists the cleanup steps in order:

1. **Stop all Foundry work:** "3 Paseo workspaces made by Foundry…". Asks first ("Archive 3 Foundry
   workspaces…?" → **Yes, stop everything** / **Don't stop**), then shows the result.
2. **Remove N profiles:** profiles Foundry added and nobody changed; edited ones are kept and listed.
3. Providers Foundry added (can't be removed by a plugin; remove them in Paseo).
4. Branches are yours: one mono `git branch -D …` line per project to copy.
5. **Keep a final copy** / **Don't keep a copy** toggle.
6. Type the data folder's name to confirm, then **Delete Foundry's data** (disabled until it matches).
   Shows where the data is, how many files and how big, and that other files there stay.

Each action replaces its row's text with "Working…" and then the outcome.

## States

| State | Shows |
|-------|-------|
| Leftovers loading | "Looking at what Foundry left behind…" |
| Leftovers failed | The error text |
| Nothing to clean | "No Foundry workspaces.", "No profiles added by Foundry." |

## Flows to other screens

None directly; it points to Foundry in the sidebar (missing profiles) and to Paseo's plugin settings.

## Desktop and phone

Paseo lays out its settings pages; Foundry adds no layout of its own here.
