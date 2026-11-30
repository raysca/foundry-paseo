// The project manager's chat: threads (Main, Updates and any you start), messages, and the cards it
// proposes. A card that touches active work waits with its warnings for your yes.
import type { PluginScreenProps } from "@getpaseo/plugin/client";
import { Icon, Loading, Markdown, ScrollView } from "@getpaseo/plugin/client/ui";
import { useEffect, useRef, useState } from "react";
import { useRpc } from "@getpaseo/plugin/client";
import { useQueryClient } from "@tanstack/react-query";
import { actionRpc } from "../shared/rpc";
import { Pressable, Text, TextInput, View, useWindowDimensions, type ScrollView as NativeScrollView } from "react-native";
import { epoch, when, Btn, Card, Crumbs, Field, go, KindTile, Page, parseJson, Row, SCREEN, T, Themed, useAct, useColors, useFoundry, usable, type State } from "./kit";

export function ChatScreen(props: PluginScreenProps) {
  return (
    <Themed theme={props.theme}>
      <View style={{ flex: 1 }}>
        <Chat projectKey={props.params.project} feature={props.params.feature} issue={props.params.issue} initialThread={props.params.thread} />
      </View>
    </Themed>
  );
}

const UPDATES = "updates";

/**
 * The chat, as a screen or embedded in the floating project manager popup (`embedded`: no crumbs or
 * title). It fills its parent: the messages scroll, the composer stays at the bottom.
 */
export function Chat({ projectKey, feature, issue, initialThread, embedded }: { projectKey?: string; feature?: string; issue?: string; initialThread?: string; embedded?: boolean }) {
  const scroller = useRef<NativeScrollView>(null);
  const toNewest = (animated: boolean) => scroller.current?.scrollToEnd({ animated });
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
    const t = setTimeout(() => toNewest(!first), 0);
    return () => clearTimeout(t);
  }, [thread, lastId]);
  useEffect(() => {
    if (!seenProject) return;
    void (action({ action: "chat.mark_read", args: { project: seenProject.key, thread } }) as Promise<unknown>).then(() => qc.invalidateQueries({ queryKey: ["foundry-attention"] }));
  }, [seenProject?.key, thread, lastId]);
  if (!ready) return blocked ?? <Loading />;
  const s = ready;
  const p = s.projects.find((x) => x.key === projectKey) ?? s.projects[0];
  if (!p) return <Page><Row><Icon name="Folder" size={16} color={c.foregroundMuted} /><T>Add a project first.</T></Row></Page>;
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
  const custom = (t: string) => t !== "main" && t !== UPDATES;
  const threadIcon = (t: string) => (t === "main" ? "MessageSquarePlus" : t === UPDATES ? "Bell" : "Hash");
  // Wide: a column of rows. Narrow (a phone, the popup): a scrolling row of pills, + at the end.
  const threadList = (
    <View style={{ gap: 2 }}>
      {wide ? <T muted bold size={11} style={{ textTransform: "uppercase", letterSpacing: 0.6, paddingHorizontal: 10, paddingBottom: 6 }}>Threads</T> : null}
      <ScrollView horizontal={!wide} showsHorizontalScrollIndicator={false} contentContainerStyle={{ flexDirection: wide ? "column" : "row", gap: wide ? 2 : 8, alignItems: wide ? "stretch" : "center" }}>
        {threads.map((t) => {
          const n = waitingIn(t);
          const on = t === thread;
          const fg = wide ? (on ? c.foreground : c.foregroundMuted) : on ? c.surface0 : c.foregroundMuted;
          return (
            <Pressable
              key={t}
              accessibilityRole="button"
              accessibilityState={{ selected: on }}
              accessibilityLabel={`${label(t)}${n ? `, ${n} card${n > 1 ? "s" : ""} waiting` : ""}`}
              onPress={() => setThread(t)}
              style={
                wide
                  ? { flexDirection: "row", alignItems: "center", gap: 8, minHeight: 36, paddingHorizontal: 10, borderRadius: 8, backgroundColor: on ? c.surface2 : "transparent" }
                  : { flexDirection: "row", alignItems: "center", gap: 6, minHeight: 36, paddingHorizontal: 12, borderRadius: 18, borderWidth: 1, borderColor: on ? c.foreground : c.border, backgroundColor: on ? c.foreground : "transparent" }
              }
            >
              <Icon name={threadIcon(t)} size={14} color={fg} />
              <Text style={{ color: fg, fontWeight: on ? "600" : wide ? "400" : "500", fontSize: custom(t) ? 12 : 13, fontFamily: custom(t) ? "monospace" : undefined, flexGrow: wide ? 1 : 0 }}>{label(t)}</Text>
              {n ? <Count n={n} /> : null}
            </Pressable>
          );
        })}
        {!wide && !adding ? (
          <Pressable accessibilityRole="button" accessibilityLabel="New thread" onPress={() => setAdding(true)} style={{ width: 36, height: 36, borderRadius: 18, borderWidth: 1, borderColor: c.border, alignItems: "center", justifyContent: "center" }}>
            <Icon name="Plus" size={16} color={c.foreground} />
          </Pressable>
        ) : null}
      </ScrollView>
      {adding ? (
        <View style={{ gap: 6, paddingTop: 8 }}>
          <Field value={newThread} onChange={(t) => { setNewThread(t); setThreadError(null); }} placeholder="new thread" />
          {threadError ? (
            <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
              <Icon name="TriangleAlert" size={14} color={c.statusDanger} />
              <T size={12} style={{ color: c.statusDanger, flexShrink: 1 }}>{threadError}</T>
            </View>
          ) : null}
          <Row>
            <Btn label="Start thread" icon="Plus" kind="primary" disabled={!newThread.trim()} onPress={startThread} />
            <Btn label="Cancel" onPress={() => { setAdding(false); setNewThread(""); setThreadError(null); }} />
          </Row>
        </View>
      ) : wide ? (
        <View style={{ paddingTop: 8, alignItems: "flex-start" }}>
          <Btn label="New thread" icon="Plus" onPress={() => setAdding(true)} />
        </View>
      ) : null}
    </View>
  );
  const waitingBadge = waitingAll ? <IconBadge icon="Clock" label={`${waitingAll} card${waitingAll > 1 ? "s" : ""} wait${waitingAll > 1 ? "" : "s"} for you`} tone="warning" /> : null;
  const composer =
    thread === UPDATES ? null : (
      <View style={wide ? { borderWidth: 1, borderColor: c.border, borderRadius: 12, backgroundColor: c.surface1, paddingVertical: 10, paddingHorizontal: 12, gap: 8, marginBottom: 20 } : { borderTopWidth: 1, borderColor: c.border, backgroundColor: c.surface1, paddingTop: 8, paddingBottom: 12, paddingHorizontal: 16, gap: 4 }}>
        {about && (f || issue) ? (
          <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
            <T muted size={12}>About</T>
            <View style={{ flexDirection: "row", alignItems: "center", gap: 2, borderRadius: 6, backgroundColor: c.surface2, paddingLeft: 8 }}>
              <T size={12}>{f ? f.title : ""}{f && issue ? ", " : ""}{issue ?? ""}</T>
              <Pressable accessibilityRole="button" accessibilityLabel="Remove the context" onPress={() => setAbout(false)} hitSlop={8} style={{ width: 22, height: 22, alignItems: "center", justifyContent: "center" }}>
                <Icon name="X" size={12} color={c.foregroundMuted} />
              </Pressable>
            </View>
          </View>
        ) : null}
        <View style={{ flexDirection: "row", alignItems: "flex-end", gap: wide ? 10 : 8 }}>
          <TextInput
            accessibilityLabel="Message"
            value={text}
            onChangeText={setText}
            multiline
            placeholder={wide ? "Ask about progress, or ask it to reprioritise, retry or cancel a task" : "Ask about progress or a task"}
            placeholderTextColor={c.foregroundMuted}
            style={{ flex: 1, color: c.foreground, fontSize: wide ? 13 : 15, minHeight: wide ? 44 : 36, maxHeight: 160, paddingVertical: wide ? 4 : 8, textAlignVertical: "top" }}
          />
          {wide ? (
            <Btn label="Send" icon="Send" kind="primary" disabled={!text.trim() || act.pending} onPress={() => void send()} />
          ) : (
            <Pressable accessibilityRole="button" accessibilityLabel="Send" disabled={!text.trim() || act.pending} onPress={() => void send()} style={{ width: 44, height: 44, borderRadius: 10, backgroundColor: c.accent, opacity: !text.trim() || act.pending ? 0.5 : 1, alignItems: "center", justifyContent: "center" }}>
              <Icon name="Send" size={18} color={c.accentForeground} />
            </Pressable>
          )}
        </View>
      </View>
    );
  const pane = (
    <View style={{ flex: 1, minWidth: 0, minHeight: 0, ...(wide ? { borderLeftWidth: 1, borderColor: c.border, paddingLeft: 24 } : {}) }}>
      {thread === UPDATES ? (
        <View style={{ borderBottomWidth: 1, borderColor: c.border, paddingBottom: 12, paddingTop: 2, ...(wide ? {} : { paddingHorizontal: 16, paddingTop: 10 }) }}>
          <T muted size={13}>Foundry posts failed and flagged tasks here, and the project manager proposes what to do. You can't write in this thread; ask in Main.</T>
        </View>
      ) : null}
      <ScrollView ref={scroller} keyboardShouldPersistTaps="handled" style={{ flex: 1 }} contentContainerStyle={{ flexGrow: 1, justifyContent: "flex-end", gap: wide ? 18 : 14, paddingVertical: 16, ...(wide ? {} : { paddingHorizontal: 16 }) }}>
        {capped ? <T muted size={12}>Showing the newest {msgs.length} messages of this thread.</T> : null}
        {msgs.length ? msgs.map((m, n) => <Message key={m.id} m={m} s={s} prev={msgs[n - 1]} narrow={!wide} updates={thread === UPDATES} />) : <Row><Icon name="MessageSquare" size={16} color={c.foregroundMuted} /><T muted style={{ flexShrink: 1 }}>No messages in this thread yet.</T></Row>}
        {busy ? (
          pt?.waiting_permission ? (
            <Card tone="warning">
              <Row><Icon name="Lock" size={16} color={c.statusWarning} /><T bold style={{ flexShrink: 1 }}>The project manager is waiting for a permission</T></Row>
              <T size={13}>It wants to run a command. Open its agent in Paseo to allow or deny it, and it carries on.</T>
            </Card>
          ) : (
            <Row><Icon name="LoaderCircle" size={14} color={c.accent} /><T muted style={{ flexShrink: 1 }}>The project manager is replying… since {when(pt?.last_turn_at, "time")}</T></Row>
          )
        ) : null}
        {canRetry ? (
          <Row>
            <Btn label={act.busy("pm.retry") ? "Sending again…" : "Retry"} icon="RefreshCw" kind="primary" disabled={act.pending} onPress={() => void act.run("pm.retry", { project: p.key, thread })} />
          </Row>
        ) : null}
      </ScrollView>
      {composer}
    </View>
  );
  if (wide)
    return (
      <View style={{ flex: 1, paddingTop: 24, paddingHorizontal: 32, gap: 14, maxWidth: 1100, width: "100%", alignSelf: "center" }}>
        <Crumbs items={[{ label: "Foundry", onPress: () => go(SCREEN.home, { project: p.key }) }, { label: p.name, onPress: () => go(SCREEN.home, { project: p.key }) }, { label: "Project manager" }]} />
        <View style={{ flexDirection: "row", alignItems: "center", gap: 12 }}>
          <T bold size={24} style={{ flex: 1, letterSpacing: -0.5 }}>Project manager</T>
          {waitingBadge}
        </View>
        <View style={{ flex: 1, minHeight: 0, flexDirection: "row", gap: 24 }}>
          <View style={{ width: 200 }}>{threadList}</View>
          {pane}
        </View>
      </View>
    );
  return (
    <View style={{ flex: 1 }}>
      <View style={{ borderBottomWidth: 1, borderColor: c.border, paddingVertical: 10, paddingHorizontal: 16, gap: 8 }}>
        {!embedded ? <Crumbs items={[{ label: "Foundry", onPress: () => go(SCREEN.home, { project: p.key }) }, { label: p.name, onPress: () => go(SCREEN.home, { project: p.key }) }, { label: "Project manager" }]} /> : null}
        {waitingBadge ? <Row>{waitingBadge}</Row> : null}
        {threadList}
      </View>
      {pane}
    </View>
  );
}

/** The orange count on a thread: cards waiting there. */
function Count({ n }: { n: number }) {
  const c = useColors();
  return (
    <View style={{ minWidth: 18, height: 18, paddingHorizontal: 5, borderRadius: 9, backgroundColor: c.accent, alignItems: "center", justifyContent: "center" }}>
      <Text style={{ color: c.accentForeground, fontSize: 11, fontWeight: "700" }}>{n}</Text>
    </View>
  );
}

const TONE_COLOR = (c: ReturnType<typeof useColors>) => ({ muted: c.foregroundMuted, success: c.statusSuccess, warning: c.statusWarning, danger: c.statusDanger });

/** kit's Badge with an icon before the label. */
function IconBadge({ icon, label, tone }: { icon: string; label: string; tone: "muted" | "success" | "warning" | "danger" }) {
  const c = useColors();
  const color = TONE_COLOR(c)[tone];
  return (
    <View style={{ flexDirection: "row", alignItems: "center", gap: 4, borderColor: color, borderWidth: 1, borderRadius: 10, paddingHorizontal: 8, paddingVertical: 1 }}>
      <Icon name={icon} size={11} color={color} />
      <Text style={{ color, fontSize: 12 }}>{label}</Text>
    </View>
  );
}

const who = (m: any) => (m.role === "you" ? "You" : m.role === "pm" || m.role === "card" ? "Project manager" : "Foundry");

// A task key in agent text, as inline code so it reads as a chip (Markdown links leave Paseo). Code
// blocks are left alone.
// Only this host's project keys, so UTF-8 or ISO-8601 stay text.
export const chipKeys = (text: string, keys: string[]) => {
  if (!keys.length) return text;
  const key = new RegExp(`(^|[^\`\\w-])((?:${keys.join("|")})-\\d+)(?![\`\\w-])`, "g");
  return text
    .split("```")
    .map((part, i) => (i % 2 ? part : part.replace(key, "$1`$2`")))
    .join("```");
};

/** A task key as a chip that opens the task. */
function Ref({ k }: { k: string }) {
  const c = useColors();
  return (
    <Text accessibilityRole="link" onPress={() => go(SCREEN.issue, { key: k })} style={{ fontFamily: "monospace", fontSize: 12, color: c.accent, backgroundColor: tint(c.accent), paddingHorizontal: 5, borderRadius: 4 }}>
      {k}
    </Text>
  );
}

/** A colour at low opacity, for tinted backgrounds; theme colours are #rrggbb. */
const tint = (color: string, alpha = "1f") => (/^#[0-9a-f]{6}$/i.test(color) ? color + alpha : "transparent");

function Message({ m, s, prev, narrow, updates }: { m: any; s: State; prev?: any; narrow: boolean; updates: boolean }) {
  const c = useColors();
  const mine = m.role === "you";
  const card = m.card_id ? s.cards.find((x) => x.id === m.card_id) : null;
  const update = m.role === "system" ? parseJson<{ issue?: string; update?: { status: string; title: string; summary?: string } }>(m.context, {}) : {};
  // One name and time per run of messages from the same sender within five minutes; the date only
  // when the day changes.
  const head = !prev || who(prev) !== who(m) || epoch(m.created_at) - epoch(prev.created_at) > 5 * 60_000;
  const sameDay = prev && new Date(epoch(prev.created_at)).toDateString() === new Date(epoch(m.created_at)).toDateString();
  // A card's message is its reason, which the card shows: just the card.
  const bubble = !(card && (!m.text || m.text === card.reason));
  const radius = { borderRadius: 12, ...(mine ? { borderBottomRightRadius: 4 } : { borderBottomLeftRadius: 4 }) };
  const failed = update.update?.status === "Failed";
  // Foundry's note that the PM didn't answer.
  const retryNote = m.role === "system" && parseJson<{ retry?: boolean }>(m.context, {}).retry === true;
  const keys = s.projects.map((x) => x.key);
  return (
    <View style={{ alignSelf: mine ? "flex-end" : "flex-start", alignItems: mine ? "flex-end" : "stretch", maxWidth: mine && !narrow ? "78%" : "85%", gap: 6, marginTop: head ? 0 : narrow ? -6 : -10 }}>
      {head ? <T muted size={12}>{who(m)} · {when(m.created_at, sameDay ? "time" : "full")}</T> : null}
      {update.update && update.issue ? (
        <View style={{ ...radius, borderWidth: 1, borderColor: failed ? c.statusDanger : c.border, backgroundColor: failed ? tint(c.statusDanger, "14") : c.surface1, paddingVertical: 12, paddingHorizontal: 16, gap: 8 }}>
          <View style={{ flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: 8 }}>
            <IconBadge icon={update.update.status === "Done" ? "CircleCheck" : failed ? "CircleX" : "Flag"} label={update.update.status} tone={update.update.status === "Done" ? "success" : failed ? "danger" : "warning"} />
            <Text style={{ color: c.foreground, flexShrink: 1 }}>
              <Ref k={update.issue} />
              <Text style={{ fontWeight: update.update.status === "Done" ? "400" : "600" }}> {update.update.title}</Text>
            </Text>
          </View>
          {update.update.summary ? <Markdown>{chipKeys(update.update.summary, keys)}</Markdown> : null}
        </View>
      ) : bubble ? (
        <View style={{ ...radius, backgroundColor: mine ? c.surface2 : c.surface1, borderColor: c.border, borderWidth: 1, paddingVertical: mine ? 10 : 12, paddingHorizontal: mine ? 14 : 16 }}>
          {mine ? (
            <T>{m.text}</T>
          ) : retryNote ? (
            <View style={{ flexDirection: "row", gap: 8 }}>
              <Icon name="TriangleAlert" size={14} color={c.statusDanger} />
              <View style={{ flex: 1 }}><Markdown>{chipKeys(m.text, keys)}</Markdown></View>
            </View>
          ) : (
            <Markdown>{chipKeys(m.text, keys)}</Markdown>
          )}
        </View>
      ) : null}
      {card ? <ActionCard card={card} narrow={narrow} updates={updates} keys={keys} /> : null}
    </View>
  );
}

const CARD_STATUS: Record<string, string> = { accepted: "applied · by you", applied: "applied · by the project manager", rejected: "declined · by you", failed: "couldn't be applied" };

/** An action as words around its task key: [before, key, after]. */
const ACTION_TEXT: Record<string, (a: any) => [string, string, string]> = {
  set_priority: (a) => ["Set ", a.issue, ` to priority ${a.priority}`],
  retry: (a) => ["Retry ", a.issue, ""],
  cancel: (a) => ["Cancel ", a.issue, ""],
  // Planning proposals (M3.6) name a feature or a milestone, not a task: no key chip.
  create_feature: (a) => [`Start a feature: ${a.title}${a.milestone ? ` (in ${a.milestone})` : ""}${a.flow === "quick" ? ", quick flow" : ""}`, "", ""],
  create_milestone: (a) => [`New milestone ${a.name}${a.target_date ? `, due ${a.target_date}` : ""}`, "", ""],
  update_milestone: (a) =>
    [
      [
        `Change ${a.milestone}:`,
        a.name ? ` rename to ${a.name}` : "",
        a.target_date !== undefined ? (a.target_date ? ` target date ${a.target_date}` : " no target date") : "",
        a.goal ? " new goal" : "",
      ].join(""),
      "",
      "",
    ],
  move_feature: (a) => [a.milestone ? `Move ${a.feature} to ${a.milestone}` : `Take ${a.feature} out of its milestone`, "", ""],
};

function ActionText({ a }: { a: any }) {
  const c = useColors();
  const parts = ACTION_TEXT[a.action]?.(a);
  if (!parts) return <T size={13}>{JSON.stringify(a)}</T>;
  return (
    <Text style={{ color: c.foreground, fontSize: 13 }}>
      {parts[0]}
      {parts[1] ? <Ref k={parts[1]} /> : null}
      {parts[2]}
    </Text>
  );
}

/** What a planning proposal says beyond its one line: the feature draft's idea, the milestone's goal. */
function ActionDraft({ a }: { a: any }) {
  const c = useColors();
  const body = a.action === "create_feature" ? a.idea : a.action === "create_milestone" || a.action === "update_milestone" ? a.goal : null;
  if (!body) return null;
  return (
    <View style={{ borderLeftWidth: 2, borderLeftColor: c.border, paddingLeft: 8, marginTop: 2 }}>
      <Markdown>{body}</Markdown>
    </View>
  );
}

/** What kind of change an action is: its icon and colour. */
const KIND: Record<string, [string, keyof ReturnType<typeof TONE_COLOR> | "accent"]> = {
  set_priority: ["ArrowUp", "warning"],
  retry: ["RefreshCw", "accent"],
  cancel: ["X", "danger"],
  create_feature: ["Sparkles", "accent"],
  create_milestone: ["Flag", "success"],
  update_milestone: ["Flag", "muted"],
  move_feature: ["ArrowRightLeft", "muted"],
};

function Kind({ a }: { a: any }) {
  const c = useColors();
  const [icon, tone] = KIND[a.action] ?? ["Circle", "muted"];
  return <KindTile icon={icon} color={tone === "accent" ? c.accent : TONE_COLOR(c)[tone]} />;
}

const YES: Record<string, string> = {
  retry: "Yes, retry",
  cancel: "Yes, cancel it",
  set_priority: "Yes, apply",
  create_feature: "Yes, start it",
  create_milestone: "Yes, create it",
  update_milestone: "Yes, change it",
  move_feature: "Yes, move it",
};

function ActionCard({ card, narrow, updates, keys }: { card: any; narrow: boolean; updates: boolean; keys: string[] }) {
  const act = useAct();
  const c = useColors();
  const actions = parseJson<any[]>(card.actions, []);
  const warnings = parseJson<string[]>(card.warnings, []);
  const proposed = card.status === "proposed";
  const line = { borderTopWidth: 1, borderTopColor: c.border, paddingVertical: 10, paddingHorizontal: 14 };
  // Decided: one dimmed line, the change and who decided.
  if (!proposed)
    return (
      <View style={{ borderWidth: 1, borderColor: c.border, borderRadius: 12, backgroundColor: c.surface1, opacity: 0.75, flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: 8, paddingVertical: 10, paddingHorizontal: 14 }}>
        {actions.length === 1 ? <Kind a={actions[0]} /> : null}
        <View style={{ flexGrow: 1, flexShrink: 1 }}>{actions.length === 1 ? <ActionText a={actions[0]} /> : <T size={13} bold>{actions.length} changes</T>}</View>
        <IconBadge icon={card.status === "failed" ? "TriangleAlert" : card.status === "rejected" ? "X" : "Check"} label={CARD_STATUS[card.status] ?? card.status} tone={card.status === "failed" ? "danger" : card.status === "rejected" ? "muted" : "success"} />
        {parseJson<{ features?: { id: number; slug: string }[] }>(card.result, {}).features?.map((f) => <Btn key={f.id} label={`Open ${f.slug}`} icon="ExternalLink" onPress={() => go(SCREEN.feature, { id: String(f.id) })} />)}
      </View>
    );
  const yes = actions.length === 2 ? "Yes, apply both" : actions.length > 2 ? `Yes, apply all ${actions.length}` : (YES[actions[0]?.action] ?? "Yes, apply");
  // In Updates, a card about one task offers to open it.
  const one = updates && new Set(actions.map((a) => a.issue)).size === 1 ? actions[0]?.issue : null;
  return (
    <View style={{ borderWidth: 1, borderColor: c.border, borderRadius: 12, backgroundColor: c.surface1, overflow: "hidden" }}>
      <View style={{ flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: 8, paddingVertical: 10, paddingHorizontal: 14 }}>
        <T bold style={{ flexGrow: 1 }}>{actions.length > 1 ? "Proposed changes" : "Proposed change"}</T>
        <IconBadge icon="Clock" label={narrow ? "waiting" : "waiting for you"} tone="warning" />
      </View>
      {actions.map((a, i) => (
        <View key={i} style={[line, { flexDirection: "row", gap: 10 }]}>
          {actions.length > 1 ? <T muted mono size={13} style={{ width: 16, lineHeight: 28 }}>{i + 1}</T> : null}
          <Kind a={a} />
          <View style={{ flexShrink: 1, gap: 2 }}>
            <ActionText a={a} />
            <ActionDraft a={a} />
            {a.reason ? <Markdown>{chipKeys(a.reason, keys)}</Markdown> : null}
          </View>
        </View>
      ))}
      {card.reason ? <View style={line}><Markdown>{chipKeys(card.reason, keys)}</Markdown></View> : null}
      {warnings.map((w, i) => (
        <View key={i} style={[line, { paddingVertical: 8, flexDirection: "row", gap: 6 }]}>
          <Icon name="TriangleAlert" size={14} color={c.statusWarning} />
          <T size={12} style={{ color: c.statusWarning, flexShrink: 1 }}>{w}</T>
        </View>
      ))}
      <View style={[line, { flexDirection: "row", justifyContent: "flex-end", gap: 8, backgroundColor: c.surface0 }]}>
        {one ? <Btn label={`Open ${one}`} icon="ExternalLink" onPress={() => go(SCREEN.issue, { key: one })} /> : null}
        <View style={narrow && !one ? { flex: 1 } : undefined}>
          <Btn label="No" icon="X" disabled={act.pending} onPress={() => void act.run("card.reject", { id: card.id })} />
        </View>
        <View style={narrow && !one ? { flex: 1.6 } : undefined}>
          <Btn label={yes} icon={actions.length === 1 && actions[0]?.action === "retry" ? "RefreshCw" : "Check"} kind="primary" disabled={act.pending} onPress={() => void act.run("card.accept", { id: card.id })} />
        </View>
      </View>
    </View>
  );
}
