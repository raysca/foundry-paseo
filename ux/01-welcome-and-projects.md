# 1. Welcome guide and projects list

**Screen id:** `foundry` with no `project` param · **Title:** "Foundry" · **Code:** `plugin/client/home.tsx`
(`Projects`, `Welcome`, `AgentsStep`, `ProjectCard`, `Orphans`)

**Screenshots:** `screenshots/00-projects.png`, `screenshots/20-welcome-agents.png`,
`screenshots/21-welcome-project-notice.png`

## Purpose

Foundry's first screen. It shows one of two things:

- the **Welcome guide**, a three-step setup, while Foundry isn't ready to use; or
- the **projects list**, the user's Paseo git projects as cards, to pick one to work in.

## Entry points

- Tapping **Foundry** in Paseo's sidebar.
- The "Foundry" breadcrumb on any project-less page.
- **Open Foundry's home** on a blocked-state card (see [10](10-sidebar-notifications-and-feedback.md)).
- **Set up Foundry's agents** on the "Setup needs attention" card of a project home.
- A notification with no project (for example "Foundry paused auto-start").

## Which view shows

The Welcome guide shows when **any** of these is true:

- an agent profile is missing (nothing can run without them; this can't be skipped), or
- the guide hasn't been dismissed **and** there is no Foundry project or no feature yet.

Otherwise the projects list shows.

## Welcome guide

Layout, top to bottom:

1. Breadcrumb "Foundry" (not a link).
2. Heading **Welcome to Foundry** (18 px bold).
3. If an update added a change you must acknowledge, a card with the gate text and **Got it**.
4. Muted intro: "Three steps: choose the agents Foundry works with, pick a project, and start a first feature."
5. Three step cards. Each has a title with its number, or a green ✓ once done. A locked step is drawn
   at 60% opacity.
6. **Skip the guide** (secondary), shown only once agents are set up.

### Step 1: Set up your agents (badge "required" until done)

Foundry runs four roles, each a Paseo agent profile: **Builder**, **Reviewer**, **Planner** and **Project
manager**, each with a one-line description. For each missing role:

- a row of toggles to pick the **harness** (Claude Code, Codex, OpenCode… whatever Paseo reports as ready);
- a row of toggles to pick the **model** (pre-selected to the harness's default).

Roles already set up show "<Role> ✓ Already set up as foundry-builder; change it in Paseo's settings."
A muted note explains what Continue writes. **Continue** (primary) saves and the step turns ✓.

States:

| State | Shows |
|-------|-------|
| Loading harnesses | "Asking Paseo which agents are available…" |
| Couldn't read harnesses | "Couldn't read Paseo's agents: <error>" |
| No ready harness | Explanation and **Refresh** |
| A harness has no models | "Paseo lists no models for <harness>." |
| Saving | Button reads "Saving…" and is disabled |
| Done | "Foundry's agent profiles are set up. Change their models any time in Paseo's settings." |

Any other setup findings (warnings, errors) are listed under the step as plain lines.

Design note: with many models the model toggles wrap into several lines per role, four times over
(see `20-welcome-agents.png`). On a phone this is a long scroll.

### Step 2: Pick a project

Locked ("Finish step 1 first.") until agents are set up. Then shows the project cards (below).

### Step 3: Start a first feature

Locked until a project exists. Then a short explanation of what happens next, and one primary
button **Open <project name>** per Foundry project.

## Projects list

Layout:

1. Breadcrumb "Foundry".
2. **What's new** card after an update (release notes as bullets, gates with **Got it**, **Dismiss**).
3. **Setup needs attention** card if the setup check finds problems (see [02](02-project-home.md#setup-needs-attention)).
4. Muted line "Your Paseo projects. Pick one to plan and build features in it."
5. Project cards, 300 px wide, wrapping into a grid (one column on a phone).
6. **Other Foundry projects** section: Foundry projects whose repo is no longer a Paseo project, so they
   stay reachable. Each card shows the name, key badge and "<path> (not a Paseo project)".

### Project card

| Variant | Content | Tap |
|---------|---------|-----|
| Used with Foundry | Name, key badge (e.g. `SHT`), repo path (mono, muted), "2 in progress · 1 pending · 4 done", "N waiting on you" badge when relevant | Opens [Project home](02-project-home.md) |
| Not used yet | Name, path, "Not used with Foundry yet. Tap to start." | Expands the card in place into the adopt confirmation |
| Adopt confirmation | Two short paragraphs: agents work in their own workspaces and branches, your checkout is untouched; nothing is pushed until you ship (PR or local merge). **Start using Foundry here** (primary) and **Cancel** | Start → creates the project and opens its home |

Empty: if Paseo has no git projects, a card "Paseo has no git projects yet. Add one with "Add project"
in Paseo's sidebar, then come back here."

## Other states

Loading, unreachable, data deleted and safe mode: see [README](README.md#states-every-screen-shares).
This screen draws its own versions of "data deleted" and "safe mode" (full explanatory cards).

## Flows to other screens

- Project card / Other Foundry projects / Open <project> → [Project home](02-project-home.md)
- Continue in step 1 → stays here, step 2 unlocks

## Desktop and phone

- Desktop: project cards sit side by side in a wrapping grid; welcome steps are full-width cards.
- Phone: one card per row; the harness and model toggles wrap heavily.
