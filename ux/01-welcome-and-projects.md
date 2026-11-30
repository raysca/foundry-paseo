# 1. Welcome guide and projects list

**Screen id:** `foundry` with no `project` param · **Title:** "Foundry" · **Code:** `plugin/client/home.tsx`
(`Projects`, `Welcome`, `AgentProfiles`, `ProfilesCreated`, `ProjectCard`, `Orphans`)

**Screenshots:** `screenshots/00-projects.png`, `screenshots/20-welcome-agents.png`,
`screenshots/21-welcome-project-notice.png`

## Purpose

Foundry's first screen. It shows one of two things:

- **Welcome**, a single screen that creates Foundry's agent profiles, while any is missing; or
- the **projects list**, the user's Paseo git projects as cards, to pick one to work in.

## Entry points

- Tapping **Foundry** in Paseo's sidebar.
- The "Foundry" breadcrumb on any project-less page.
- **Open Foundry's home** on a blocked-state card (see [10](10-sidebar-notifications-and-feedback.md)).
- **Set up Foundry's agents** on the "Setup needs attention" card of a project home.
- A notification with no project (for example "Foundry paused auto-start").

## Which view shows

Welcome shows while any agent profile is missing. Nothing can run without them, so it can't be skipped.
Otherwise the projects list shows. Right after the profiles are created, a confirmation shows first.

## Welcome

Layout, top to bottom:

1. Breadcrumb "Foundry" (not a link).
2. Heading **Welcome to Foundry** and a muted line: four profiles, one per role; nothing runs until they exist.
3. If an update added a change you must acknowledge, a card with the gate text and **Got it**.
4. **Agent profiles** card (badge "required"), one row per role: **Builder**, **Reviewer**, **Planner**,
   **Project manager**, each with a short description and its profile id in mono.
   - A missing role has two dropdowns: **harness** (what Paseo reports as ready) and **model** (the
     harness's default is pre-selected and marked "(default)").
   - A role already set up says "Already set up as foundry-pm. Change it in Paseo's settings."
   - With two or more missing roles: "Want one setup everywhere? **Copy Builder's choice to all roles**"
     (the first missing role's choice).
   - Footer: what Create writes, and **Create agent profiles** (primary).
5. Any other setup findings, as plain lines.

States:

| State | Shows |
|-------|-------|
| Loading harnesses | "Asking Paseo which agents are available…" |
| Couldn't read harnesses | Danger card "Couldn't read Paseo's agents: <error>" with **Try again** |
| No ready harness | Warning card, explanation and **Refresh** |
| A harness has no models | In the role's row: "Paseo lists no models for <harness>. Pick another harness, or add a model…"; the footer says "Pick a model for <roles> to continue." and Create is disabled |
| Creating | Button reads "Creating profiles…" and is disabled |
| Created | "✓ Foundry's agent profiles are set up", each role with harness · model and its id, "Foundry is ready…", **Go to projects** |

## Projects list

Layout:

1. Breadcrumb "Foundry" and heading **Projects**.
2. **What's new** card after an update (release notes as bullets, gates with **Got it**, **Dismiss**).
3. **Setup needs attention** card if the setup check finds problems (see [02](02-project-home.md#setup-needs-attention)).
4. **Waiting on you (n)** across projects (M3.6), hidden when nothing waits: "Most unblocking first:
   answering the top one lets the most work move.", then one card of rows, each tappable (opens the task,
   the feature, or the project manager thread with the card): project key (mono, when more than one
   project has items), task key (mono), title (bold), a kind badge (review, question, sign-off,
   discovered, doc, clarify, planning failed in danger, verify / ship, card), a muted line with what it
   needs and "waiting 3 h", and at the right a warning badge "unblocks 3 tasks" when it unblocks any.
5. **Using Foundry**: cards for projects Foundry already works in.
6. The other Paseo git projects: folded under **▸ Other Paseo projects (n)** once any project uses
   Foundry, or shown open as **Not used yet** before that.
7. **Other Foundry projects**: Foundry projects whose repo is no longer a Paseo project, so they stay
   reachable. Each card shows the name, key badge and "Not a Paseo project any more".

Cards are at least 300 px wide and wrap into a grid (one column on a phone).

### Project card

| Variant | Content | Tap |
|---------|---------|-----|
| Using Foundry | Name, key badge (e.g. `WEB`), "N waiting on you" badge when relevant, "2 in progress · 1 pending · 4 done" | Opens [Project home](02-project-home.md) |
| Not used yet | Name, **Start using Foundry here** | Opens the adopt confirmation in the card |
| Adopt confirmation | Two short paragraphs: agents work in their own workspaces and branches, your checkout is untouched; nothing is pushed until you ship (PR or local merge). **Yes, start here** (primary) and **Cancel** | Yes → creates the project and opens its home |

Empty: if Paseo has no git projects, a card "Paseo has no git projects yet. Add one with "Add project"
in Paseo's sidebar, then come back here."

## Other states

Loading, unreachable, data deleted and safe mode: see [README](README.md#states-every-screen-shares).
This screen draws its own versions of "data deleted" and "safe mode" (full explanatory cards).

## Flows to other screens

- Project card / Other Foundry projects / Open <project> → [Project home](02-project-home.md)
- Create agent profiles → confirmation → **Go to projects** → projects list

## Desktop and phone

- Desktop: each role is one row (name, harness, model); project cards sit side by side in a wrapping grid.
- Phone: a role's name sits above its two dropdowns; one project card per row.
