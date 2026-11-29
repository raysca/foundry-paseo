import type { PluginClientContext, PluginPopoverProps, PluginSidebarItemProps } from "@getpaseo/plugin/client";
import { useRpc } from "@getpaseo/plugin/client";
import { SidebarRow } from "@getpaseo/plugin/client/ui";
import { useQuery } from "@tanstack/react-query";
import { AppState, Pressable, Text, View } from "react-native";
import { actionRpc } from "./shared/rpc";
import { ChatScreen } from "./client/chat";
import { FeatureScreen } from "./client/feature";
import { HomeScreen } from "./client/home";
import { SCREEN, setOpener } from "./client/kit";
import { LoopsScreen } from "./client/loops";
import { IssueScreen } from "./client/review";
import { FoundrySettingsScreen } from "./client/settings";

type Attention = { total: number; reviews?: number; signoffs?: number; features?: number; cards?: number; unread?: number; paused?: number };

/** The sidebar badge's count, shared by the row and its breakdown. */
function useAttention(fast: boolean) {
  const action = useRpc(actionRpc);
  return useQuery({
    queryKey: ["foundry-attention"],
    queryFn: async () => {
      const r = (await action({ action: "attention", args: {} })) as Attention & { error?: unknown };
      return typeof r?.total === "number" ? r : ({ total: 0 } as Attention);
    },
    refetchInterval: () => (AppState.currentState === "active" ? (fast ? 3000 : 10000) : false),
  }).data ?? { total: 0 };
}

function FoundrySidebarItem({ currentScreen, openScreen, openPopover, theme }: PluginSidebarItemProps) {
  const ours = !!currentScreen && (Object.values(SCREEN) as string[]).includes(currentScreen.screenId);
  // What waits on you, on the row itself, so you see it without opening Foundry (BUGS UX13). The badge
  // opens what makes up the count; the row opens Foundry's home.
  const count = useAttention(ours).total;
  const badge = count ? (
    <Pressable accessibilityRole="button" accessibilityLabel={`${count} waiting on you`} onPress={() => openPopover(Waiting)} hitSlop={8} style={{ minWidth: 18, height: 18, borderRadius: 9, paddingHorizontal: 5, alignItems: "center", justifyContent: "center", backgroundColor: theme.colors.accent }}>
      <Text style={{ color: theme.colors.accentForeground ?? "#fff", fontSize: 11, fontWeight: "700" }}>{count > 99 ? "99+" : count}</Text>
    </Pressable>
  ) : undefined;
  return <SidebarRow icon="Factory" label="Foundry" active={ours} onPress={() => openScreen({ screenId: SCREEN.home })} trailing={badge} />;
}

/** The badge's breakdown: one line per kind of thing waiting, each opening where you act on it. */
function Waiting({ theme, close, openScreen }: PluginPopoverProps) {
  const a = useAttention(true);
  const c = theme.colors;
  const go = (screenId: string) => (close(), openScreen({ screenId }));
  const rows: [string, number | undefined, string][] = [
    ["Tasks to review", a.reviews, SCREEN.home],
    ["Sign-offs and questions", a.signoffs, SCREEN.home],
    ["Features waiting on you", a.features, SCREEN.home],
    ["Cards from the project manager", a.cards, SCREEN.chat],
    ["Unread project manager messages", a.unread, SCREEN.chat],
    ["Auto-start is paused", a.paused, SCREEN.home],
  ];
  const shown = rows.filter(([, n]) => n);
  return (
    <View style={{ padding: 12, gap: 4, minWidth: 260 }}>
      <Text style={{ color: c.foreground, fontWeight: "600", fontSize: 14, paddingBottom: 6 }}>{a.total ? `${a.total} waiting on you` : "Nothing waiting on you"}</Text>
      {shown.map(([label, n, screen]) => (
        <Pressable key={label} accessibilityRole="button" onPress={() => go(screen)} style={{ flexDirection: "row", alignItems: "center", gap: 8, minHeight: 36, paddingHorizontal: 8, borderRadius: 6, backgroundColor: c.surface1 }}>
          <Text style={{ color: c.foreground, fontSize: 13, flex: 1 }}>{label}</Text>
          <Text style={{ color: c.foregroundMuted, fontSize: 13, fontVariant: ["tabular-nums"] }}>{n}</Text>
        </Pressable>
      ))}
    </View>
  );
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
