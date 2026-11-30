// What changed in each Foundry version, newest first. Foundry shows the entries newer than what you last
// saw in a one-time What's new card after an update. An entry with a `gate` changes how actions that
// touch your code behave: those actions are refused (ACK_REQUIRED) until you press Got it.
export interface Change {
  version: string;
  notes: string[];
  gate?: { id: string; text: string; actions: string[] };
}

export const CHANGES: Change[] = [
  {
    version: "0.7.0",
    notes: [
      "Milestones: group a project's features into milestones with a goal and a target date, on the project page. Pick one when you create a feature, or change it on the feature's page.",
      "Ask the project manager to start a feature, add a milestone, change a date or move a feature to another milestone: it drafts the change on a Yes/No card, and nothing changes until you say yes. Yes on a feature draft creates it and starts Clarify. When it sees a date at risk on its own, it says so and changes nothing.",
      "Waiting on you across projects, on Foundry's home: everything that needs you, the item that unblocks the most work first. Each project's list uses the same order and says what each item unblocks.",
      "Daily digest: at 08:30 local time (change it, or turn it off, in Settings → Foundry) the project manager chat gets the list of what waits on you, the last day's done tasks and each milestone's forecast, with one push. Something that has waited 24 hours gets one nudge.",
      "Roadmap forecast: each milestone shows the tasks left and when they're forecast to finish, from how many tasks reached Done in the last 14 days, with the arithmetic in words and how many days late it is when it's past its date. The project manager reads the same roadmap.",
    ],
  },
  {
    version: "0.6.1",
    notes: [
      "Phone pushes name the task (its key and title) and say what it needs from you, and tapping one opens that task, feature or project manager thread in Foundry. A task that comes back to a sign-off or a review gets a new push instead of one Paseo drops as a repeat.",
      "Foundry moves much less data to the Paseo app: the board fetches only what its screens use, gets a few bytes back while nothing changes, and stops polling while the app is in the background (it catches up when you open it).",
      "Choices on the project page wrap on a phone instead of running off the screen.",
    ],
  },
  {
    version: "0.6.0",
    notes: [
      "Loops are versioned: Foundry keeps every version of each loop (built-in or in .foundry/loops), and a task keeps the version it was planned with. Editing or deleting a loop file no longer changes what an upcoming task runs; changing a task's loop moves it to that loop's latest version. Tasks you already have keep the version on base when you update.",
      "The Loops library (Loops on the project page): every loop with its steps, version, the tasks on it and any draft. Open one to see it on a canvas with its history and the changes between versions. Duplicate a loop to make your own; archive one to take it out of every picker while the tasks on it finish. Deleting a loop that tasks still use is refused until you move them or archive it.",
      "Edit a loop: open a project loop and press Edit. Add steps from the palette, reorder or remove them, and set each step's properties beside the canvas, or edit the YAML; problems show on the step they're about. Your draft saves as you go. Publish writes it to .foundry/loops on base (as a PR when the project ships by PR) with a note, and you tick which waiting tasks move to the new version; if the loop changed on base meanwhile, Foundry shows what changed and lets you rebase your draft.",
      "Human gate: a loop step (kind: human) where the task waits for your sign-off at its commit, with what to check. Sign off and the loop carries on; reject with a note and it goes back to the builder as a rework. The board shows \"waiting on your sign-off\", and supervision doesn't time it.",
      "Profiles per step: a loop's first agent step and its review steps can name the Paseo profile their agent runs on (the executor and model), picked from your profiles in the editor. A task's own profile still wins.",
      "Replay: a task's review page draws its attempt on the loop's canvas (the steps it finished, the one it's on or stopped at, gate rejections) above a timeline of its runs and sign-offs in order.",
    ],
  },
  {
    version: "0.5.0",
    notes: [
      "Task loops for each kind of work: backend, frontend, bugfix (reproduce the bug with a test first) and docs (no project checks, only the task's own). The project manager picks one for each task; change it on the proposed task list, or on a task that isn't running. Set the project's default loop on the project page.",
      "Your own loops: a .foundry/loops/<name>.yaml file on base adds a loop with the same steps and rules as the built-ins. A file that doesn't validate is listed on the project page with what's wrong.",
      "Bug fixes are reproduced: on the bugfix loop Foundry runs the new test with the fix reverted (it must fail) and with it (it must pass), and shows both runs at review. A fix without a test, or with a test that passes anyway, goes back to the builder, then comes to you flagged REPRO_FAILED.",
      "Page checks: on the frontend loop Foundry starts your paseo.json service, runs your \"page-check\" script against it (it gets FOUNDRY_PAGE_URL, FOUNDRY_PAGES and FOUNDRY_SCREENSHOTS) and shows the screenshots it saves at review. Your script owns the browser. A project without a service or a page-check script skips the step; a failing page check goes back to the builder, then comes to you flagged PAGE_CHECK_FAILED.",
      "Supervision: a builder or reviewer turn that goes silent for 15 minutes, or runs for an hour, is interrupted (and stopped if it doesn't end). Time spent waiting on your answer or on a Paseo permission card doesn't count, and the board shows \"waiting on permission in Paseo\". A timeout, an infrastructure error or a failed turn is retried automatically, twice by default with a growing wait, then the task is Blocked. Change the limits in Foundry's settings.",
      "After repeated infrastructure failures Foundry pauses auto-start and says so on the project page; resume it there once Paseo is fixed. You can still start tasks yourself.",
      "Quick tasks: one task with no spec, from the project page or the project manager. It builds on its own branch from base, you review it, and accepting ships it on its own: its own PR into base when the project ships by PR, else a merge into base.",
      "Discovered work: when a builder or reviewer finds something outside its task, it lands in Backlog with where it was found. Start it or drop it from the project page; it never starts on its own.",
      "Message a running task's builder from its review panel: the message waits for its next turn, and you can take it back until then. A task that finishes while messages wait goes straight back to its builder with them.",
    ],
  },
  {
    version: "0.4.0",
    notes: [
      "Ship by GitHub pull request: Prepare pushes the feature branch and opens a PR with gh when the repo has a remote. Foundry checks the PR every 5 minutes, moves the feature to Done when it merges, and verifies again when new commits arrive. Projects you already had keep merging locally; change it on the project page.",
      "Edit the spec of a feature in Verify, Ship or Done. In Verify or Ship, approving the change set sends the feature back to Build when tasks changed, or straight to Verify. A Done feature reopens on a new branch from base (shout-mode-r2), and only what changed becomes new tasks.",
      "A task the spec changed under is flagged at review: accept it as is, rework it with a drafted message naming the new requirements, or cancel it.",
      "Filter the features list by bucket, status and spec changed.",
      "Slices: the project manager can group a bigger feature's tasks into slices that ship in order. The task list shows them, and you can move tasks between slices, reorder them or merge them before you approve. A slice or feature over the size budget gets a warning. Features you already have become one-slice features.",
      "Each slice builds, verifies and ships on its own: when a slice reaches Ship the next one starts building on top of it, its PR is stacked on the one before and retargeted at base when that merges, and the Merge order panel on the feature shows where every slice stands. A spec change puts new work in an open slice, or a new one at the end.",
    ],
  },
  {
    version: "0.3.0",
    notes: [
      "Quick flow: pick it when you create a feature, and the project manager writes the spec, plan and task list in one turn. You approve all three at once.",
      "Comment on lines of a spec, plan or task list, then send your comments with a revision request. The project manager can comment back, you resolve comments when they are dealt with, and a comment follows its line to the next revision when that line is unchanged. Approve warns you while comments are still open.",
      "Each doc lists its revisions and shows the diff between any two.",
      "Paseo now names the branches of Foundry's workspaces (for example shout-mode or sht-1) instead of Foundry's own foundry/... names.",
    ],
  },
  {
    version: "0.2.0",
    notes: [
      "A welcome wizard sets Foundry up: pick the harness and model for each of Foundry's agent profiles, then a project.",
      "Foundry shows what it will do in a repo the first time you use it there.",
      "Updates now show this card once, and Foundry starts in safe mode instead of failing if its database can't be upgraded.",
    ],
  },
  {
    version: "0.1.0",
    notes: ["Milestone 1: features, specs, plans, the task loop, verify and ship, and the project manager."],
  },
];

/** The running Foundry version: the newest entry above. Paseo's bundler can't read package.json, so a test
 *  keeps the two in step. */
export const VERSION = CHANGES[0]!.version;
