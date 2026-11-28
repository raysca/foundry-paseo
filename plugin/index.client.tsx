import type { PluginClientContext, PluginSidebarItemProps } from "@getpaseo/plugin/client";
import { useRpc } from "@getpaseo/plugin/client";
import { SidebarRow } from "@getpaseo/plugin/client/ui";
import { useQuery } from "@tanstack/react-query";
import { AppState, Text, View } from "react-native";
import { actionRpc } from "./shared/rpc";
import { ChatScreen } from "./client/chat";
import { FeatureScreen } from "./client/feature";
import { HomeScreen } from "./client/home";
import { SCREEN, setOpener } from "./client/kit";
import { LoopsScreen } from "./client/loops";
import { IssueScreen } from "./client/review";
import { FoundrySettingsScreen } from "./client/settings";

function FoundrySidebarItem({ currentScreen, openScreen, theme }: PluginSidebarItemProps) {
  const ours = !!currentScreen && (Object.values(SCREEN) as string[]).includes(currentScreen.screenId);
  const action = useRpc(actionRpc);
  // What waits on you, on the row itself, so you see it without opening Foundry (BUGS UX13).
  const count = useQuery({
    queryKey: ["foundry-attention"],
    queryFn: async () => {
      const r = (await action({ action: "attention", args: {} })) as { total?: number; error?: unknown };
      return typeof r?.total === "number" ? r : { total: 0 };
    },
    refetchInterval: () => (AppState.currentState === "active" ? (ours ? 3000 : 10000) : false),
  }).data?.total ?? 0;
  const badge = count ? (
    <View accessibilityLabel={`${count} waiting on you`} style={{ minWidth: 18, height: 18, borderRadius: 9, paddingHorizontal: 5, alignItems: "center", justifyContent: "center", backgroundColor: theme.colors.accent }}>
      <Text style={{ color: theme.colors.accentForeground ?? "#fff", fontSize: 11, fontWeight: "700" }}>{count > 99 ? "99+" : count}</Text>
    </View>
  ) : undefined;
  return <SidebarRow icon="Factory" label="Foundry" active={ours} onPress={() => openScreen({ screenId: SCREEN.home })} trailing={badge} />;
}

export default function contribute(client: PluginClientContext) {
  setOpener((input) => client.openScreen(input));
  const cleanups = [
    client.addSettingsScreen({ id: "foundry", title: "Foundry", icon: "Settings", Component: FoundrySettingsScreen }),
    client.addScreen({ id: SCREEN.home, title: "Foundry", Component: HomeScreen }),
    client.addScreen({ id: SCREEN.feature, title: "Feature", Component: FeatureScreen }),
    client.addScreen({ id: SCREEN.issue, title: (p) => p.key ?? "Task", Component: IssueScreen }),
    client.addScreen({ id: SCREEN.chat, title: "Project manager", Component: ChatScreen }),
    client.addScreen({ id: SCREEN.loops, title: (p) => (p.loop ? `Loop ${p.loop}` : "Loops"), Component: LoopsScreen }),
    client.addSidebarHeaderItem({ id: "foundry", title: "Foundry", Component: FoundrySidebarItem }),
  ];
  return () => cleanups.forEach((c) => c());
}
