// The project manager, one tap away on every Foundry screen: a floating button that opens the chat in a
// popup (a panel in the corner on a wide screen, the whole screen on a phone). A screen says which
// project, feature or task it is about with usePm; the chat starts with that as its context.
import type { PluginTheme } from "@getpaseo/plugin";
import { Icon, ScrollView } from "@getpaseo/plugin/client/ui";
import { createContext, useContext, useEffect, useState, type ReactNode } from "react";
import { Pressable, Text, View, useWindowDimensions } from "react-native";
import { Chat } from "./chat";
import { go, SCREEN, Themed, useColors, useFoundry } from "./kit";

type Target = { project: string; feature?: string; issue?: string };
const PmCtx = createContext<{ set: (t: Target | null) => void; open: () => void }>({ set: () => {}, open: () => {} });

/** Tell the floating button what this screen is about (null: no project, so no button). */
export function usePm(t: Target | null) {
  const { set } = useContext(PmCtx);
  const key = t ? `${t.project}|${t.feature ?? ""}|${t.issue ?? ""}` : "";
  useEffect(() => {
    set(t);
    return () => set(null);
  }, [key]);
}

/** The same as a component, for screens that only know their project once their data has loaded. */
export function PmTarget(t: Target) {
  usePm(t);
  return null;
}

/** Open the popup from a button on the page (e.g. a stopped task's "Ask the project manager"). */
export const useOpenPm = () => useContext(PmCtx).open;

/** A Foundry screen: the theme, the scrolling page, and the floating project manager over it. */
export function Screen({ theme, children }: { theme: PluginTheme; children: ReactNode }) {
  const [target, setTarget] = useState<Target | null>(null);
  const [open, setOpen] = useState(false);
  return (
    <Themed theme={theme}>
      <PmCtx.Provider value={{ set: setTarget, open: () => setOpen(true) }}>
        <View style={{ flex: 1 }}>
          {/* A tap on a button with the keyboard up acts at once, not only closing it (BUGS UI12). */}
          <ScrollView keyboardShouldPersistTaps="handled">
            {children}
            {/* Room under the last row, so the button never covers it. */}
            {target ? <View style={{ height: 72 }} /> : null}
          </ScrollView>
          {target ? <Pm target={target} open={open} setOpen={setOpen} /> : null}
        </View>
      </PmCtx.Provider>
    </Themed>
  );
}

function Pm({ target, open, setOpen }: { target: Target; open: boolean; setOpen: (v: boolean) => void }) {
  const c = useColors();
  const { width, height } = useWindowDimensions();
  const phone = width < 600;
  const s = useFoundry().data;
  const p = s?.projects?.find((x: any) => x.key === target.project);
  const cards = p ? (s!.cards ?? []).filter((x: any) => x.project_id === p.id && x.status === "proposed").length : 0;
  // A round button with a bubble, like an app icon with something new: the bubble counts the cards the
  // project manager has proposed and you haven't answered.
  if (!open)
    return (
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Ask the project manager"
        accessibilityHint={cards ? `${cards} waiting for you` : undefined}
        onPress={() => setOpen(true)}
        style={{ position: "absolute", right: 20, bottom: 20, width: 56, height: 56, borderRadius: 28, alignItems: "center", justifyContent: "center", backgroundColor: c.accent, shadowColor: "#000", shadowOpacity: 0.35, shadowRadius: 12, shadowOffset: { width: 0, height: 4 }, elevation: 6 }}
      >
        <Icon name="message-square" size={24} color={c.accentForeground} />
        {cards ? (
          <View style={{ position: "absolute", top: -2, right: -2, minWidth: 20, height: 20, borderRadius: 10, paddingHorizontal: 5, alignItems: "center", justifyContent: "center", backgroundColor: c.statusDanger, borderWidth: 2, borderColor: c.surface0 }}>
            <Text style={{ color: "#fff", fontSize: 11, fontWeight: "700" }}>{cards}</Text>
          </View>
        ) : null}
      </Pressable>
    );
  const panel = phone
    ? { position: "absolute" as const, left: 0, right: 0, top: 0, bottom: 0, borderRadius: 0 }
    : { position: "absolute" as const, right: 20, bottom: 20, width: 440, height: Math.min(680, height - 100), borderRadius: 12 };
  return (
    <View accessibilityRole="none" style={{ ...panel, backgroundColor: c.surface0, borderWidth: phone ? 0 : 1, borderColor: c.border, overflow: "hidden", shadowColor: "#000", shadowOpacity: 0.25, shadowRadius: 16, shadowOffset: { width: 0, height: 4 }, elevation: 8 }}>
      <View style={{ flexDirection: "row", alignItems: "center", gap: 8, paddingHorizontal: 14, paddingVertical: 10, borderBottomWidth: 1, borderColor: c.border }}>
        <View style={{ flex: 1 }}>
          <Text style={{ color: c.foreground, fontWeight: "600", fontSize: 15 }}>Project manager</Text>
          {p ? <Text style={{ color: c.foregroundMuted, fontSize: 12 }}>{p.name}</Text> : null}
        </View>
        <Pressable accessibilityRole="link" onPress={() => (setOpen(false), go(SCREEN.chat, { project: target.project, ...(target.feature ? { feature: target.feature } : {}), ...(target.issue ? { issue: target.issue } : {}) }))} hitSlop={8} style={{ minHeight: 32, justifyContent: "center" }}>
          <Text style={{ color: c.accent, fontSize: 13 }}>Full screen</Text>
        </Pressable>
        <Pressable accessibilityRole="button" accessibilityLabel="Close the project manager" onPress={() => setOpen(false)} hitSlop={8} style={{ minWidth: 32, minHeight: 32, alignItems: "center", justifyContent: "center" }}>
          <Text style={{ color: c.foregroundMuted, fontSize: 20 }}>×</Text>
        </Pressable>
      </View>
      <View style={{ flex: 1 }}>
        <Chat embedded projectKey={target.project} feature={target.feature} issue={target.issue} />
      </View>
    </View>
  );
}
