// The project manager's chat: threads (Main, Updates and any you start), messages, and the cards it
// proposes. A card that touches active work waits with its warnings for your yes.
import type { PluginScreenProps } from "@getpaseo/plugin/client";
import { Loading, Markdown, ScrollView } from "@getpaseo/plugin/client/ui";
import { useEffect, useRef, useState } from "react";
import { useRpc } from "@getpaseo/plugin/client";
import { useQueryClient } from "@tanstack/react-query";
import { actionRpc } from "../shared/rpc";
import { Pressable, Text, View, useWindowDimensions, type ScrollView as NativeScrollView } from "react-native";
import { epoch, when, Badge, Btn, Card, Field, go, Page, parseJson, Row, SCREEN, T, Themed, useAct, useColors, useFoundry, usable, type State } from "./kit";

export function ChatScreen(props: PluginScreenProps) {
  const scroller = useRef<NativeScrollView>(null);
  return (
    <Themed theme={props.theme}>
      {/* A tap on Send with the keyboard up sends at once, not only closing it (BUGS UI12). */}
      <ScrollView ref={scroller} keyboardShouldPersistTaps="handled">
        <Chat
          projectKey={props.params.project}
          feature={props.params.feature}
          issue={props.params.issue}
          initialThread={props.params.thread}
          toNewest={(animated) => scroller.current?.scrollToEnd({ animated })}
        />
      </ScrollView>
    </Themed>
  );
}

const UPDATES = "updates";

/** The chat, as a screen or embedded in the floating project manager popup (`embedded`: no crumbs, threads as chips). */
export function Chat({ projectKey, feature, issue, initialThread, toNewest, embedded }: { projectKey?: string; feature?: string; issue?: string; initialThread?: string; toNewest?: (animated: boolean) => void; embedded?: boolean }) {
  const q = useFoundry();
  const act = useAct();
  const [thread, setThread] = useState(initialThread || "main");
  const [text, setText] = useState("");
  const [newThread, setNewThread] = useState("");
  const [threadError, setThreadError] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  // The context the screen was opened with; × drops it from the next messages.
  const [about, setAbout] = useState(true);
  const width = useWindowDimensions().width;
  const wide = !embedded && width >= 760;
  const c = useColors();
  // Reading a thread marks it read, again whenever a message arrives while it is open (BUGS UX13).
  const action = useRpc(actionRpc);
  const qc = useQueryClient();
  const { s: ready, blocked } = usable(q);
  const seenProject = ready ? (ready.projects.find((x) => x.key === projectKey) ?? ready.projects[0]) : undefined;
  const lastId = seenProject ? Math.max(0, ...(ready!.chat ?? []).filter((m) => m.project_id === seenProject.id && m.thread === thread).map((m) => m.id)) : 0;
  // The newest reply and the composer are at the bottom: open there, and follow new messages (BUGS UI4).
  const shownThread = useRef<string | null>(null);
  useEffect(() => {
    if (!lastId) return;
    const first = shownThread.current !== thread;
    shownThread.current = thread;
    // After this render has laid the messages out.
    const t = setTimeout(() => toNewest?.(!first), 0);
    return () => clearTimeout(t);
  }, [thread, lastId]);
  useEffect(() => {
    if (!seenProject) return;
    void (action({ action: "chat.mark_read", args: { project: seenProject.key, thread } }) as Promise<unknown>).then(() => qc.invalidateQueries({ queryKey: ["foundry-attention"] }));
  }, [seenProject?.key, thread, lastId]);
  if (!ready) return blocked ?? <Loading />;
  const s = ready;
  const p = s.projects.find((x) => x.key === projectKey) ?? s.projects[0];
  if (!p) return <Page><T>Add a project first.</T></Page>;
  // Threads from pm_threads too: a thread is listed even when none of its messages are in the state (BUGS UI3).
  const threads = Array.from(new Set(["main", UPDATES, ...((s as any).pm_threads ?? []).filter((t: any) => t.project_id === p.id).map((t: any) => t.thread), ...s.chat.filter((m) => m.project_id === p.id).map((m) => m.thread), thread]));
  const all = s.chat.filter((m) => m.project_id === p.id && m.thread === thread);
  // "Card 3 applied." and "declined" repeat the card's own badge; a failure or a partial start says more, so it stays.
  const msgs = all.filter((m) => !(m.role === "system" && /^Card \d+ (applied|declined; nothing changed)\.$/.test(m.text)));
  const capped = all.length >= ((s as any).chat_per_thread ?? Infinity);
  const pt = (s as any).pm_threads?.find((t: any) => t.project_id === p.id && t.thread === thread);
  const busy = !!pt?.busy;
  // The last message is Foundry's note that the PM didn't answer: offer to send the question again.
  const last = msgs[msgs.length - 1];
  const canRetry = !busy && !!last && last.role === "system" && parseJson<{ retry?: boolean }>(last.context, {}).retry === true;
  const f = feature ? s.features.find((x) => x.id === Number(feature)) : null;
  const context = about ? { ...(f ? { feature: f.id } : {}), ...(issue ? { issue } : {}) } : {};
  const send = async () => {
    if (await act.run("pm.send", { project: p.key, text, thread, ...context })) setText("");
  };
  // Cards waiting for your yes, per thread and in all.
  const waitingIn = (t: string) => s.chat.filter((m) => m.project_id === p.id && m.thread === t && m.card_id && s.cards.find((x) => x.id === m.card_id)?.status === "proposed").length;
  const waitingAll = threads.reduce((n, t) => n + waitingIn(t), 0);
  const label = (t: string) => (t === "main" ? "Main" : t === UPDATES ? "Updates" : t);
  const startThread = () => {
    const name = newThread.trim().toLowerCase();
    if (!/^[a-z0-9][a-z0-9-]*$/.test(name)) return setThreadError("Use lower case letters, digits and dashes, starting with a letter or digit.");
    if (name === UPDATES) return setThreadError(`"${UPDATES}" is reserved for Foundry's own posts.`);
    setThread(name);
    setNewThread("");
    setAdding(false);
  };
  const threadList = (
    <View style={{ gap: 2 }}>
      {wide ? <T muted bold size={11} style={{ textTransform: "uppercase", letterSpacing: 0.6, paddingHorizontal: 10, paddingBottom: 6 }}>Threads</T> : null}
      <View style={{ flexDirection: wide ? "column" : "row", flexWrap: "wrap", gap: wide ? 2 : 6 }}>
        {threads.map((t) => {
          const n = waitingIn(t);
          const on = t === thread;
          return (
            <Pressable
              key={t}
              accessibilityRole="button"
              accessibilityState={{ selected: on }}
              accessibilityLabel={`${label(t)}${n ? `, ${n} card${n > 1 ? "s" : ""} waiting` : ""}`}
              onPress={() => setThread(t)}
              style={{ flexDirection: "row", alignItems: "center", gap: 8, minHeight: 36, paddingHorizontal: 10, borderRadius: 8, backgroundColor: on ? c.surface2 : "transparent", borderWidth: wide ? 0 : 1, borderColor: c.border }}
            >
              <Text style={{ color: on ? c.foreground : c.foregroundMuted, fontWeight: on ? "600" : "400", fontFamily: t === "main" || t === UPDATES ? undefined : "monospace", flexGrow: wide ? 1 : 0 }}>{label(t)}</Text>
              {n ? <Badge label={String(n)} tone="warning" /> : null}
            </Pressable>
          );
        })}
        {!wide && !adding ? <Btn label="+ New thread" onPress={() => setAdding(true)} /> : null}
      </View>
      {adding ? (
        <View style={{ gap: 6, paddingTop: 8 }}>
          <Field value={newThread} onChange={(t) => { setNewThread(t); setThreadError(null); }} placeholder="new thread" />
          {threadError ? <T size={12} style={{ color: c.statusDanger }}>{threadError}</T> : null}
          <Row>
            <Btn label="Start thread" kind="primary" disabled={!newThread.trim()} onPress={startThread} />
            <Btn label="Cancel" onPress={() => { setAdding(false); setNewThread(""); setThreadError(null); }} />
          </Row>
        </View>
      ) : wide ? (
        <View style={{ paddingTop: 8, alignItems: "flex-start" }}>
          <Btn label="+ New thread" onPress={() => setAdding(true)} />
        </View>
      ) : null}
    </View>
  );
  return (
    <Shell embedded={embedded} crumbs={[{ label: "Foundry", onPress: () => go(SCREEN.home, { project: p.key }) }, { label: p.name, onPress: () => go(SCREEN.home, { project: p.key }) }, { label: "Project manager" }]}>
      {/* The title bar and the crumb already say "Project manager". */}
      {waitingAll ? (
        <Row>
          <Badge label={`${waitingAll} card${waitingAll > 1 ? "s" : ""} wait${waitingAll > 1 ? "" : "s"} for you`} tone="warning" />
        </Row>
      ) : null}
      <View style={{ flexDirection: wide ? "row" : "column", gap: wide ? 24 : 12, alignItems: wide ? "flex-start" : "stretch" }}>
        <View style={wide ? { width: 200 } : undefined}>{threadList}</View>
        <View style={{ flexGrow: 1, flexShrink: 1, flexBasis: 0, minWidth: 0, gap: 14 }}>
          {thread === UPDATES ? <T muted size={13}>Foundry posts failed and flagged tasks here, and the project manager proposes what to do. You can't write in this thread; ask in Main.</T> : null}
          {capped ? <T muted size={12}>Showing the newest {msgs.length} messages of this thread.</T> : null}
          {msgs.length ? msgs.map((m, n) => <Message key={m.id} m={m} s={s} prev={msgs[n - 1]} />) : <T muted>No messages in this thread yet.</T>}
          {busy ? (
            pt?.waiting_permission ? (
              <Card tone="warning">
                <T bold>The project manager is waiting for a permission</T>
                <T size={13}>It wants to run a command. Open its agent in Paseo to allow or deny it, and it carries on.</T>
              </Card>
            ) : (
              <T muted>The project manager is replying… since {when(pt?.last_turn_at, "time")}</T>
            )
          ) : null}
          {canRetry ? (
            <Row>
              <Btn label={act.busy("pm.retry") ? "Sending again…" : "Retry"} kind="primary" disabled={act.pending} onPress={() => void act.run("pm.retry", { project: p.key, thread })} />
            </Row>
          ) : null}
          {thread !== UPDATES ? (
            <Card style={{ padding: 12, gap: 8 }}>
              {about && (f || issue) ? (
                <Row>
                  <T muted size={12}>About</T>
                  <View style={{ flexDirection: "row", alignItems: "center", gap: 4, borderWidth: 1, borderColor: c.border, borderRadius: 10, paddingLeft: 8 }}>
                    <T size={12}>{f ? f.title : ""}{f && issue ? ", " : ""}{issue ?? ""}</T>
                    <Pressable accessibilityRole="button" accessibilityLabel="Remove the context" onPress={() => setAbout(false)} hitSlop={8} style={{ paddingHorizontal: 6 }}>
                      <Text style={{ color: c.foregroundMuted }}>×</Text>
                    </Pressable>
                  </View>
                </Row>
              ) : null}
              <Field value={text} onChange={setText} placeholder="Ask about progress, or ask it to reprioritise, retry or cancel a task" multiline />
              <View style={{ alignItems: "flex-end" }}>
                <Btn label="Send" kind="primary" disabled={!text.trim() || act.pending} onPress={() => void send()} />
              </View>
            </Card>
          ) : null}
        </View>
      </View>
    </Shell>
  );
}

const who = (m: any) => (m.role === "you" ? "You" : m.role === "pm" || m.role === "card" ? "Project manager" : "Foundry");

function Shell({ embedded, crumbs, children }: { embedded?: boolean; crumbs: { label: string; onPress?: () => void }[]; children: React.ReactNode }) {
  return embedded ? <View style={{ padding: 12, gap: 12 }}>{children}</View> : <Page crumbs={crumbs}>{children}</Page>;
}

function Message({ m, s, prev }: { m: any; s: State; prev?: any }) {
  const c = useColors();
  const mine = m.role === "you";
  const card = m.card_id ? s.cards.find((x) => x.id === m.card_id) : null;
  // One name and time per run of messages from the same sender within five minutes.
  const head = !prev || who(prev) !== who(m) || epoch(m.created_at) - epoch(prev.created_at) > 5 * 60_000;
  // A card's message is its reason, which the card shows: just the card.
  const bubble = !(card && (!m.text || m.text === card.reason));
  return (
    <View style={{ alignSelf: mine ? "flex-end" : "flex-start", maxWidth: "85%", gap: 6, marginTop: head ? 0 : -8 }}>
      {head ? <T muted size={11}>{who(m)} · {when(m.created_at)}</T> : null}
      {bubble ? (
        <View style={{ backgroundColor: mine ? c.surface2 : c.surface1, borderColor: c.border, borderWidth: 1, borderRadius: 8, padding: 10 }}>
          {mine ? <T>{m.text}</T> : <Markdown>{m.text}</Markdown>}
        </View>
      ) : null}
      {card ? <ActionCard card={card} /> : null}
    </View>
  );
}

const CARD_STATUS: Record<string, string> = { accepted: "you said yes", applied: "applied by the project manager", rejected: "declined", failed: "couldn't be applied" };

const ACTION_TEXT: Record<string, (a: any) => string> = {
  set_priority: (a) => `Set ${a.issue} to priority ${a.priority}`,
  retry: (a) => `Retry ${a.issue}`,
  cancel: (a) => `Cancel ${a.issue}`,
};

function ActionCard({ card }: { card: any }) {
  const act = useAct();
  const c = useColors();
  const actions = parseJson<any[]>(card.actions, []);
  const warnings = parseJson<string[]>(card.warnings, []);
  const proposed = card.status === "proposed";
  const tone = card.status === "applied" || card.status === "accepted" ? "success" : card.status === "rejected" ? "muted" : proposed ? "warning" : "info";
  const line = { borderTopWidth: 1, borderTopColor: c.border, paddingVertical: 8, paddingHorizontal: 14 };
  const yes = actions.length === 2 ? "Yes, apply both" : actions.length > 2 ? `Yes, apply all ${actions.length}` : "Yes, apply";
  return (
    <Card style={{ padding: 0, gap: 0, borderColor: proposed ? c.statusWarning : c.border }}>
      <View style={{ flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: 8, paddingVertical: 10, paddingHorizontal: 14 }}>
        <T bold style={{ flexGrow: 1 }}>{proposed ? "Proposed " : ""}{actions.length > 1 ? (proposed ? "changes" : "Changes") : proposed ? "change" : "Change"}</T>
        <Badge label={proposed ? "waiting for you" : (CARD_STATUS[card.status] ?? card.status)} tone={tone} />
      </View>
      {actions.map((a, i) => (
        <View key={i} style={[line, { flexDirection: "row", gap: 10 }]}>
          {actions.length > 1 ? <T muted mono size={13}>{i + 1}</T> : null}
          <View style={{ flexShrink: 1, gap: 2 }}>
            <T size={13}>{(ACTION_TEXT[a.action] ?? ((x: any) => JSON.stringify(x)))(a)}</T>
            {a.reason ? <T muted size={13}>{a.reason}</T> : null}
          </View>
        </View>
      ))}
      {card.reason ? <View style={line}><T muted size={13}>{card.reason}</T></View> : null}
      {warnings.map((w, i) => (
        <View key={i} style={line}><T size={12} style={{ color: c.statusWarning }}>⚠ {w}</T></View>
      ))}
      {proposed ? (
        <View style={[line, { flexDirection: "row", justifyContent: "flex-end", gap: 8 }]}>
          <Btn label="No" disabled={act.pending} onPress={() => void act.run("card.reject", { id: card.id })} />
          <Btn label={yes} kind="primary" disabled={act.pending} onPress={() => void act.run("card.accept", { id: card.id })} />
        </View>
      ) : null}
    </Card>
  );
}
