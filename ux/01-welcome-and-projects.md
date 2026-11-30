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

1. Breadcrumb "Foundry" (not a link; none on a phone).
2. Heading **Welcome to Foundry** (26 px) and a muted line: four profiles, one per role; nothing runs
   until they exist.
3. If an update added a change you must acknowledge, a warning card with the gate text and **Got it**.
4. **Agent profiles** card (rounded, a "Required" warning badge at the right of its title), with column
   labels ROLE · HARNESS · MODEL, then one row per role: **Builder**, **Reviewer**, **Planner**, **Project
   manager**, each with a tinted icon tile (Builder: code, accent; Reviewer: eye, blue; Planner: document,
   amber; Project manager: chat bubble, green), a short description and its profile id in mono.
   - A missing role has two dropdowns: **harness** (what Paseo reports as ready) and **model** (the
     harness's default is pre-selected and marked "(default)").
   - A role already set up: a green check, "Already set up as `foundry-pm`" and, at the right, "Change it in Paseo's
     settings".
   - With two or more missing roles, a last row over a line: a copy icon, "Want one setup everywhere?" and **Copy
     Builder's choice to all roles** (the first missing role's choice).
5. Under the card: what Create writes (the profiles, plus a foundry-&lt;harness&gt; provider that hides
   Paseo's own agent tools from them; existing profiles are never changed) and **Create agent profiles**
   (primary, with a + icon) at the right.
6. Any other setup findings, as plain lines.

States:

| State | Shows |
|-------|-------|
| Loading harnesses | In the card: a spinner line "Asking Paseo which agents are available…", the column labels and each role with grey placeholder boxes |
| Couldn't read harnesses | In the card: a red box with an alert icon, "Couldn't read Paseo's agents", the error in a mono box, "Foundry asks Paseo which agent harnesses are installed. Check that Paseo is running, then try again. Nothing was created." and **Try again** (primary, refresh icon); the role tiles and names dimmed below |
| No ready harness | In the card: a dashed amber box with a terminal icon, "No agent harness is ready in Paseo", how to install one and **Refresh** (primary, refresh icon) |
| A harness has no models | In the role's model column, in red with a warning icon: "Paseo lists no models for <harness>. Pick another harness, or add a model…"; the line under the card says "Pick a model for <roles> to continue." in red with a warning icon, and Create is disabled |
| Creating | Button reads "Creating profiles…" and is disabled |
| Created | A card with a green round check, "Foundry's agent profiles are set up", "Change their models any time in Paseo's settings.", a tile per role (its icon tile, name, harness · model, id in mono; two across), then over a line "Foundry is ready. Open any Paseo project to plan and build features in it." and **Go to projects** (arrow icon) |

## Projects list

Layout:

1. Breadcrumb "Foundry", heading **Projects** (26 px) and "Your Paseo projects. Pick one to plan and
   build features in it."
2. After an update, one line: a blue sparkles tile, "Foundry was updated. **See what's new**" and an ✕
   icon ("Dismiss") at the right. See what's new opens the notes in a card ("What's new in Foundry 0.7.0", bullets, **Hide**,
   **Dismiss**). A change you must acknowledge is its own warning card with **Got it**.
3. **Setup needs attention** card if the setup check finds problems (see [02](02-project-home.md#setup-needs-attention)).
4. **Waiting on you (n)** across projects (M3.6), hidden when nothing waits: "Most unblocking first:
   answering the top one lets the most work move.", then one card of rows, each tappable (opens the task,
   the feature, or the project manager thread with the card): project key (mono, when more than one
   project has items), a tinted icon tile for its kind (as on the project home), task key (mono), title (bold), a kind badge (review, question, sign-off,
   discovered, doc, clarify, planning failed in danger, verify / ship, card), a muted line with what it
   needs and "waiting 3 h", and at the right a warning badge "unblocks 3 tasks" when it unblocks any.
5. **USING FOUNDRY** (a small caps label): cards for projects Foundry already works in.
6. **NOT USED YET**: the other Paseo git projects.
7. **OTHER FOUNDRY PROJECTS**: Foundry projects whose repo is no longer a Paseo project, so they stay
   reachable: dimmed cards with the name, key and "Not a Paseo project".

Cards sit three across on a desktop and one per row on a phone.

### Project card

| Variant | Content | Tap |
|---------|---------|-----|
| Using Foundry | Name, key in a mono pill (e.g. `WEB`), "N waiting on you" warning badge at the right (and an accent border) when something waits, a bar of done (green), in progress (accent) and pending (grey), then an icon and count per stage (half-filled accent circle: in progress; dashed grey circle: pending; green check: done). A stage with none is left out, and a project with no features shows no counts. No repo path | Opens [Project home](02-project-home.md) |
| Not used yet | A dashed card: name and "Start using Foundry here" in the accent colour | Opens the adopt confirmation in the card |
| Adopt confirmation | Two short paragraphs: agents work in their own workspaces and branches, your checkout is untouched; nothing is pushed until you ship (PR or local merge). **Yes, start here** (primary) and **Cancel** | Yes → creates the project and opens its home |

Empty: if Paseo has no git projects, a card "Paseo has no git projects yet. Add one with "Add project"
in Paseo's sidebar, then come back here."

## Other states

Loading, unreachable, data deleted and safe mode: see [README](README.md#states-every-screen-shares).
This screen draws its own versions of "unreachable", "data deleted" and "safe mode" (full explanatory
cards with an amber warning tile).

## Flows to other screens

- Project card / Other Foundry projects / Open <project> → [Project home](02-project-home.md)
- Create agent profiles → confirmation → **Go to projects** → projects list

## Desktop and phone

- Desktop: each role is one row (role, harness, model); project cards three across.
- Phone (narrower than 600 px):
  - Welcome: "Choose the harness and model for each of Foundry's four agent profiles."; the card's title
    is a small label with **Copy Builder to all** at its right; each role is "Builder writes the code"
    over its two dropdowns (labelled HARNESS and MODEL on the first row); the note centred and **Create
    agent profiles** full width under the card. Each role's icon tile sits before its name.
  - Created: the check large and centred over "Agent profiles are set up", one tile per row, **Go to
    projects** full width.
  - Projects: "Pick one to plan and build features in."; the update line is "Foundry was updated. What's
    new" with ✕ ("Dismiss"); used cards say "3 waiting"; a not-used card is one row
    with **Start** at the right; other Foundry projects say "Not a Paseo project" with a › icon.
