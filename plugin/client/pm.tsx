// The project manager, one tap away on every Foundry screen: a floating button that opens the chat in a
// popup (a panel in the corner on a wide screen, the whole screen on a phone). A screen says which
// project, feature or task it is about with usePm; the chat starts with that as its context.
import type { PluginTheme } from "@getpaseo/plugin";
import { ScrollView } from "@getpaseo/plugin/client/ui";
import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { Pressable, Text, View, useWindowDimensions, type ScrollView as NativeScrollView } from "react-native";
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
  const scroller = useRef<NativeScrollView>(null);
  const p = s?.projects?.find((x: any) => x.key === target.project);
  const cards = p ? (s!.cards ?? []).filter((x: any) => x.project_id === p.id && x.status === "proposed").length : 0;
  if (!open)
    return (
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Ask the project manager"
        onPress={() => setOpen(true)}
        style={{ position: "absolute", right: 20, bottom: 20, flexDirection: "row", alignItems: "center", gap: 8, minHeight: 48, paddingHorizontal: phone ? 16 : 18, borderRadius: 24, backgroundColor: c.accent, shadowColor: "#000", shadowOpacity: 0.2, shadowRadius: 8, shadowOffset: { width: 0, height: 2 }, elevation: 4 }}
      >
        <Text style={{ color: c.accentForeground, fontSize: 16 }}>💬</Text>
        {phone ? null : <Text style={{ color: c.accentForeground, fontWeight: "600" }}>Project manager</Text>}
        {cards ? (
          <View style={{ minWidth: 20, height: 20, borderRadius: 10, paddingHorizontal: 6, alignItems: "center", justifyContent: "center", backgroundColor: c.statusWarning }}>
            <Text accessibilityLabel={`${cards} waiting for you`} style={{ color: c.accentForeground, fontSize: 12, fontWeight: "700" }}>{cards}</Text>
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
        <Text style={{ color: c.foreground, fontWeight: "600", fontSize: 15, flex: 1 }}>Project manager</Text>
        <Pressable accessibilityRole="link" onPress={() => (setOpen(false), go(SCREEN.chat, { project: target.project, ...(target.feature ? { feature: target.feature } : {}), ...(target.issue ? { issue: target.issue } : {}) }))} hitSlop={8} style={{ minHeight: 32, justifyContent: "center" }}>
          <Text style={{ color: c.accent, fontSize: 13 }}>Full screen</Text>
        </Pressable>
        <Pressable accessibilityRole="button" accessibilityLabel="Close the project manager" onPress={() => setOpen(false)} hitSlop={8} style={{ minWidth: 32, minHeight: 32, alignItems: "center", justifyContent: "center" }}>
          <Text style={{ color: c.foregroundMuted, fontSize: 20 }}>×</Text>
        </Pressable>
      </View>
      <ScrollView ref={scroller} keyboardShouldPersistTaps="handled" style={{ flex: 1 }}>
        <Chat embedded projectKey={target.project} feature={target.feature} issue={target.issue} toNewest={(animated) => scroller.current?.scrollToEnd({ animated })} />
      </ScrollView>
    </View>
  );
}
