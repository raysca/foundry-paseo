// Foundry's agent profiles as the onboarding screen shows them.
export const PROFILE_ROLES = [
  { role: "builder", id: "foundry-builder", name: "Builder", does: "Writes the code for each task" },
  { role: "reviewer", id: "foundry-reviewer", name: "Reviewer", does: "Reads each change, passes or reworks it" },
  { role: "planner", id: "foundry-planner", name: "Planner", does: "Asks questions, writes spec, plan, tasks" },
  { role: "pm", id: "foundry-pm", name: "Project manager", does: "Watches progress, proposes fixes" },
] as const;
export type ProfileRole = (typeof PROFILE_ROLES)[number]["role"];
