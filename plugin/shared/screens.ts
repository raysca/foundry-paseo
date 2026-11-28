// Foundry's screens as Paseo registers them, and what each needs to open on the right thing. Shared by the
// client (navigation) and the server (a notification opens one of them when tapped).
export const SCREEN = { home: "foundry", feature: "foundry-feature", issue: "foundry-issue", chat: "foundry-chat", loops: "foundry-loops" } as const;
export type ScreenName = keyof typeof SCREEN;

/** Where a notification takes you: the task's review page, the feature, the PM chat, or the project. */
export type NotifyOpen =
  | { screen: "issue"; key: string }
  | { screen: "feature"; id: number }
  | { screen: "chat"; project: string; thread?: string }
  | { screen: "home"; project?: string };

/** The Paseo open target for a notification. */
export function openTarget(o: NotifyOpen): { type: "screen"; screenId: string; params: Record<string, string> } {
  const params: Record<string, string> = {};
  if (o.screen === "issue") params.key = o.key;
  else if (o.screen === "feature") params.id = String(o.id);
  else if (o.screen === "chat") {
    params.project = o.project;
    if (o.thread) params.thread = o.thread;
  } else if (o.project) params.project = o.project;
  return { type: "screen", screenId: SCREEN[o.screen], params };
}
