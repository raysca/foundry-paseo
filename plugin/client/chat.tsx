// The project manager's chat: threads (Main, Updates and any you start), messages, and the cards it
// proposes. A card that touches active work waits with its warnings for your yes.
import type { PluginScreenProps } from "@getpaseo/plugin/client";
import { Loading, Markdown, ScrollView } from "@getpaseo/plugin/client/ui";
import { useEffect, useRef, useState } from "react";
import { useRpc } from "@getpaseo/plugin/client";
import { useQueryClient } from "@tanstack/react-query";
import { actionRpc } from "../shared/rpc";
import { View, type ScrollView as NativeScrollView } from "react-native";
import { when, Badge, Btn, Card, Choice, Field, go, Page, parseJson, Row, SCREEN, T, Themed, useAct, useColors, useFoundry, usable, type State } from "./kit";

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

function Chat({ projectKey, feature, issue, initialThread, toNewest }: { projectKey?: string; feature?: string; issue?: string; initialThread?: string; toNewest?: (animated: boolean) => void }) {
  const q = useFoundry();
  const act = useAct();
  const [thread, setThread] = useState(initialThread || "main");
  const [text, setText] = useState("");
  const [newThread, setNewThread] = useState("");
  const [threadError, setThreadError] = useState<string | null>(null);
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
  const msgs = s.chat.filter((m) => m.project_id === p.id && m.thread === thread);
  const capped = msgs.length >= ((s as any).chat_per_thread ?? Infinity);
  const pt = (s as any).pm_threads?.find((t: any) => t.project_id === p.id && t.thread === thread);
  const busy = !!pt?.busy;
  // The last message is Foundry's note that the PM didn't answer: offer to send the question again.
  const last = msgs[msgs.length - 1];
  const canRetry = !busy && !!last && last.role === "system" && parseJson<{ retry?: boolean }>(last.context, {}).retry === true;
  const f = feature ? s.features.find((x) => x.id === Number(feature)) : null;
  const context = { ...(f ? { feature: f.id } : {}), ...(issue ? { issue } : {}) };
  const send = async () => {
    if (await act.run("pm.send", { project: p.key, text, thread, ...context })) setText("");
  };
  return (
    <Page crumbs={[{ label: "Foundry", onPress: () => go(SCREEN.home, { project: p.key }) }, { label: p.name, onPress: () => go(SCREEN.home, { project: p.key }) }, { label: "Project manager" }]}>
      <Row wrap>
        <Choice value={thread} onChange={setThread} options={threads.map((t) => ({ value: t, label: t === "main" ? "Main" : t === UPDATES ? "Updates" : t }))} />
        <Field value={newThread} onChange={(t) => { setNewThread(t); setThreadError(null); }} placeholder="new thread" />
        <Btn
          label="Start thread"
          disabled={!newThread.trim()}
          onPress={() => {
            const name = newThread.trim().toLowerCase();
            if (!/^[a-z0-9][a-z0-9-]*$/.test(name)) return setThreadError("Use lower case letters, digits and dashes, starting with a letter or digit.");
            if (name === UPDATES) return setThreadError(`"${UPDATES}" is reserved for Foundry's own posts.`);
            setThread(name);
            setNewThread("");
          }}
        />
      </Row>
      {threadError ? <T size={12} style={{ color: c.statusDanger }}>{threadError}</T> : null}
      {thread === UPDATES ? <T muted size={13}>Foundry posts failed and flagged tasks here, and the project manager proposes what to do.</T> : null}
      {capped ? <T muted size={12}>Showing the newest {msgs.length} messages of this thread.</T> : null}
      {msgs.length ? msgs.map((m) => <Message key={m.id} m={m} s={s} />) : <T muted>No messages in this thread yet.</T>}
      {busy ? (
        pt?.waiting_permission ? (
          <Card tone="warning">
            <T size={13}>The project manager is waiting for your permission in Paseo (it wants to run a command). Open its agent in Paseo to allow or deny it, and it carries on.</T>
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
        <Card>
          {f || issue ? <T muted size={12}>About {f ? f.title : ""}{f && issue ? ", " : ""}{issue ?? ""}</T> : null}
          <Field value={text} onChange={setText} placeholder="Ask about progress, or ask it to reprioritise, retry or cancel a task" multiline />
          <Row>
            <Btn label="Send" kind="primary" disabled={!text.trim() || act.pending} onPress={() => void send()} />
          </Row>
        </Card>
      ) : null}
    </Page>
  );
}

function Message({ m, s }: { m: any; s: State }) {
  const c = useColors();
  const mine = m.role === "you";
  const card = m.card_id ? s.cards.find((x) => x.id === m.card_id) : null;
  return (
    <View style={{ alignSelf: mine ? "flex-end" : "flex-start", maxWidth: "85%", gap: 6 }}>
      <T muted size={11}>{mine ? "You" : m.role === "pm" ? "Project manager" : "Foundry"} · {when(m.created_at)}</T>
      <View style={{ backgroundColor: mine ? c.surface2 : c.surface1, borderColor: c.border, borderWidth: 1, borderRadius: 8, padding: 10 }}>
        {mine ? <T>{m.text}</T> : <Markdown>{m.text}</Markdown>}
      </View>
      {card ? <ActionCard card={card} /> : null}
    </View>
  );
}

const ACTION_TEXT: Record<string, (a: any) => string> = {
  set_priority: (a) => `Set ${a.issue} to priority ${a.priority}`,
  retry: (a) => `Retry ${a.issue}`,
  cancel: (a) => `Cancel ${a.issue}`,
};

function ActionCard({ card }: { card: any }) {
  const act = useAct();
  const actions = parseJson<any[]>(card.actions, []);
  const warnings = parseJson<string[]>(card.warnings, []);
  const tone = card.status === "applied" || card.status === "accepted" ? "success" : card.status === "rejected" ? "muted" : card.status === "proposed" ? "warning" : "info";
  return (
    <Card>
      <Row wrap>
        <T bold>Card</T>
        <Badge label={card.status} tone={tone} />
        {card.decided_by ? <T muted size={12}>by {card.decided_by}</T> : null}
      </Row>
      {actions.map((a, i) => (
        <T key={i}>• {(ACTION_TEXT[a.action] ?? ((x: any) => JSON.stringify(x)))(a)}{a.reason ? `: ${a.reason}` : ""}</T>
      ))}
      {card.reason ? <T muted size={13}>{card.reason}</T> : null}
      {warnings.map((w, i) => (
        <T key={i} size={13}>⚠ {w}</T>
      ))}
      {card.status === "proposed" ? (
        <Row>
          <Btn label="Yes, apply" kind="primary" disabled={act.pending} onPress={() => void act.run("card.accept", { id: card.id })} />
          <Btn label="No" disabled={act.pending} onPress={() => void act.run("card.reject", { id: card.id })} />
        </Row>
      ) : null}
    </Card>
  );
}
