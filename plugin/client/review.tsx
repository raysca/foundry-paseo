// The review panel for one task: the diff against the feature head at the SHAs you accept, the check
// and review runs, the agents' verdicts, questions waiting on you, then Accept or Rework.
import type { PluginScreenProps } from "@getpaseo/plugin/client";
import { openExternalUrl, useRpc } from "@getpaseo/plugin/client";
import { Loading, ScrollView } from "@getpaseo/plugin/client/ui";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { AppState, Image, Text, View } from "react-native";
import { actionRpc } from "../shared/rpc";
import { LoopCanvas } from "./canvas";
import { useColors, epoch, when, type Answer, AnswerInput, answerText, Failed, queryError, Badge, Btn, Card, Choice, Field, go, LoopPick, SupervisionBadges, Page, parseJson, Row, SCREEN, Section, short, STATUS_TONE, T, Themed, useAct, useFoundry, usable, DiffLines } from "./kit";

export function IssueScreen(props: PluginScreenProps) {
  return (
    <Themed theme={props.theme}>
      {/* A tap on a button with the keyboard up acts at once, not only closing it (BUGS UI12). */}
      <ScrollView keyboardShouldPersistTaps="handled">
        <Issue issueKey={props.params.key ?? ""} openAgent={props.navigation ? (agentId) => props.navigation!.openAgent({ agentId }) : undefined} />
      </ScrollView>
    </Themed>
  );
}

function Issue({ issueKey, openAgent }: { issueKey: string; openAgent?: (agentId: string) => void }) {
  const q = useFoundry();
  const { s: ready, blocked } = usable(q);
  const action = useRpc(actionRpc);
  const i = ready?.issues.find((x) => x.key === issueKey);
  const a = ready?.attempts?.find((x) => x.issue_key === issueKey);
  // Re-read the review whenever the status or the attempt's head moves.
  const review = useQuery({
    queryKey: ["foundry-review", issueKey, i?.status, a?.head_sha, a?.step],
    queryFn: () => action({ action: "issue.review", args: { key: issueKey } }) as Promise<any>,
    enabled: !!i,
    // Runs and events change inside a step (a check finishing, a fix round): read them again while the
    // attempt runs and the app is in front (BUGS U3).
    refetchInterval: () => (a && !a.ended_at && AppState.currentState === "active" ? 4000 : false),
    // A decision moves the step and re-keys the query: keep showing the diff you read meanwhile (BUGS U1).
    placeholderData: keepPreviousData,
  });
  if (!ready) return blocked ?? <Loading />;
  if (!i) return <Page><T>No task {issueKey}.</T></Page>;
  const s = ready;
  const p = s.projects.find((x) => x.id === i.project_id)!;
  const f = i.feature_id ? s.features.find((x) => x.id === i.feature_id) : null;
  const r = review.data && !review.data.error ? review.data : null;
  const sl = i.slice_id ? (s.slices ?? []).find((x: any) => x.id === i.slice_id) : null;
  const sliceCount = f ? (s.slices ?? []).filter((x: any) => x.feature_id === f.id).length : 0;
  const crumbs = [
    { label: "Foundry", onPress: () => go(SCREEN.home, { project: p.key }) },
    { label: p.name, onPress: () => go(SCREEN.home, { project: p.key }) },
    ...(f ? [{ label: f.title, onPress: () => go(SCREEN.feature, { id: String(f.id) }) }] : []),
    ...(sl && sliceCount > 1 ? [{ label: `Slice ${sl.n}: ${sl.title}`, onPress: () => go(SCREEN.feature, { id: String(f!.id) }) }] : []),
    { label: i.key },
  ];
  const refs = parseJson<string[]>(i.requirement_refs, []);
  const waiting = (r?.questions ?? []).filter((x: any) => x.status === "live" || x.status === "waiting");
  const gate = a && !a.ended_at && a.step === "gate";
  const running = ["In_Progress", "Awaiting_Human"].includes(i.status) && !gate && !waiting.length;
  return (
    <Page crumbs={crumbs}>
      <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 12, alignItems: "flex-start" }}>
        <View style={{ flexGrow: 1, flexShrink: 1, flexBasis: 260, gap: 6 }}>
          <Row wrap>
            <T muted mono size={14}>{i.key}</T>
            <T bold size={24}>{i.title}</T>
            <Badge label={i.status.replace("_", " ")} tone={STATUS_TONE[i.status]} />
            {i.flag ? <Badge label={i.flag} tone="warning" /> : null}
            <SupervisionBadges issue={i} attempt={a} />
          </Row>
          {i.description ? <T size={13}>{i.description}</T> : null}
          {i.acceptance ? <T size={13}><T bold size={13}>Done when</T> {i.acceptance}</T> : null}
          {refs.length ? <T muted size={12}>Covers {refs.join(", ")}</T> : null}
          {i.reason ? <T muted size={13}>{i.reason}</T> : null}
          <Supervision events={r?.events ?? []} />
        </View>
        <Btn label="Ask the project manager" onPress={() => go(SCREEN.chat, { project: p.key, issue: i.key })} />
      </View>
      {/* The work in the main column; what waits on you beside it (stacked on a phone). */}
      <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 24, alignItems: "flex-start" }}>
        <View style={{ flexGrow: 3, flexShrink: 1, flexBasis: 460, minWidth: 0, gap: 16 }}>
          <LoopRow issue={i} attempt={a} versions={s.loop_versions ?? []} events={r?.events ?? []} openAgent={openAgent} />
          {gate ? <SignOff issueKey={i.key} attempt={a} review={r} /> : null}
          {r ? <Verdicts events={r.events} runs={r.runs} attempt={a} head={r.head_sha} /> : null}
          {i.status === "Done" ? <T muted>{i.feature_id ? "Merged into the feature branch." : "Shipped into base."}</T> : r ? <Diff stat={r.stat} diff={r.diff} fork={r.fork} head={r.head_sha} /> : queryError(review) ? <Failed error={queryError(review)} what="the review" onRetry={() => void review.refetch()} /> : review.isLoading ? <Loading /> : null}
        </View>
        <View style={{ flexGrow: 1, flexShrink: 1, flexBasis: 280, minWidth: 0, gap: 16 }}>
          <Questions questions={waiting} />
          {i.status === "In_Review" && r ? (
            <Decide issueKey={i.key} head={r.head_sha} tree={r.tree_sha} flagged={i.flag === "SPEC_CHANGED"} quick={!i.feature_id} ship={parseJson<any>((s.ships ?? []).find((x: any) => x.key === `ship:issue:${i.key}`)?.value, null)} />
          ) : null}
          {running ? (
            <Card>
              <T bold>Nothing for you yet</T>
              <T muted size={13}>{a ? `The builder is on attempt ${a.n}. ` : ""}Foundry tells you if it fails, asks a question, or needs a sign-off.</T>
            </Card>
          ) : null}
          {i.status === "Done" && i.flag === "SPEC_CHANGED" ? <T muted size={13}>Accepted as is after the spec changed: the requirements it covers stay not covered until another task covers them, and Verify reports them.</T> : null}
          {i.status === "Failed" || i.status === "Blocked" ? <Retry issueKey={i.key} projectKey={p.key} /> : null}
          {r ? <FollowUps issueKey={i.key} queued={r.followups ?? []} status={i.status} /> : null}
        </View>
      </View>
    </Page>
  );
}

function Questions({ questions }: { questions: any[] }) {
  const act = useAct();
  const [text, setText] = useState<Record<number, Answer>>({});
  if (!questions.length) return null;
  return (
    <Section title={questions.length > 1 ? "The builder has questions" : "The builder has a question"}>
      {questions.map((x) => {
        const choices = parseJson<string[]>(x.choices, []);
        return (
          <Card key={x.id}>
            <T bold>{x.text}</T>
            <AnswerInput choices={choices} value={text[x.id]} onChange={(v) => setText((t) => ({ ...t, [x.id]: v }))} />
            <Row>
              <Btn label="Answer" kind="primary" disabled={!answerText(text[x.id]) || act.pending} onPress={() => void act.run("question.answer", { id: x.id, text: answerText(text[x.id]) })} />
            </Row>
          </Card>
        );
      })}
    </Section>
  );
}

function Decide({ issueKey, head, tree, flagged, quick, ship }: { issueKey: string; head: string | null; tree: string | null; flagged: boolean; quick?: boolean; ship?: any }) {
  const act = useAct();
  const action = useRpc(actionRpc);
  const [feedback, setFeedback] = useState("");
  const [confirm, setConfirm] = useState<string | null>(null);
  const [refused, setRefused] = useState<string | null>(null);
  const c = useColors();
  if (!head || !tree) return null;
  const draft = async () => {
    const r = (await action({ action: "issue.flag_draft", args: { key: issueKey } })) as any;
    if (r?.feedback) setFeedback(r.feedback);
  };
  const accept = async (yes = false) => {
    const r = await act.attempt("issue.accept", { key: issueKey, head_sha: head, tree_sha: tree, feedback, confirm: yes });
    if (r.error?.code === "BASE_CHECKED_OUT") return setConfirm(r.error.message);
    setConfirm(null);
    setRefused(r.error ? `${r.error.code}: ${r.error.message}` : null);
  };
  return (
    <Card style={{ borderColor: c.accent, padding: 16, gap: 10 }}>
      <T bold size={16}>Your review</T>
      {flagged ? (
        <>
          <T size={13}>⚠ The spec changed while this task ran. Accept it as is (the requirements it covers stay not covered, and Verify reports them), rework it against the new requirements, or cancel it.</T>
          <Row wrap>
            <Btn label="Draft the rework for the new requirements" onPress={() => void draft()} />
            <Btn label="Cancel this task" kind="danger" disabled={act.pending} onPress={() => void act.run("issue.cancel_flagged", { key: issueKey, head_sha: head, tree_sha: tree })} />
          </Row>
        </>
      ) : null}
      {ship?.pr ? (
        <Row wrap>
          <Badge label={`PR #${ship.pr.number} open`} tone="info" />
          <T size={13}>Accepted at {short(ship.sha)}. Foundry moves it to Done when the PR merges.</T>
          <Btn label="Open the PR" onPress={() => void openExternalUrl(ship.pr.url)} />
          <Btn label="Check the PR now" disabled={act.pending} onPress={() => void act.run("issue.refresh_pr", { key: issueKey })} />
        </Row>
      ) : null}
      <T muted size={13}>
        {quick
          ? `Accept ships this quick task at ${short(head)} on its own: a PR into base when the project ships by PR, else a merge into base.`
          : `Accept merges this task into the feature branch at ${short(head)}.`}{" "}
        If it moved since this page loaded, Foundry refuses and shows the new head.
      </T>
      {confirm ? (
        <Row wrap>
          <T size={13}>{confirm}</T>
          <Btn label="Merge there" kind="primary" disabled={act.pending} onPress={() => void accept(true)} />
        </Row>
      ) : null}
      {refused ? <T size={13}>{refused}</T> : null}
      <T muted size={12}>Feedback for the builder</T>
      <Field value={feedback} onChange={setFeedback} placeholder="Needed to send it back. Optional when accepting." multiline />
      <Btn label={act.busy("issue.accept") ? "Accepting…" : flagged ? `Accept ${short(head)} as is` : `Accept ${short(head)}`} kind="primary" disabled={act.pending || ship?.sha === head} onPress={() => void accept()} />
      <Btn label={act.busy("issue.rework") ? "Sending back…" : "Send back for rework"} disabled={!feedback.trim() || act.pending} onPress={async () => (await act.run("issue.rework", { key: issueKey, head_sha: head, tree_sha: tree, feedback })) && setFeedback("")} />
      {/* Why "Send back" is greyed out, and what the note is for (BUGS UX7). */}
      {!feedback.trim() ? <T muted size={12}>Write feedback first so the builder knows what to change: it gets your note in the same session. Accept keeps the note with its review.</T> : null}
    </Card>
  );
}

/** Messages for the task's builder. While it runs they wait for its next turn; you can take one back until then. */
function FollowUps({ issueKey, queued, status }: { issueKey: string; queued: any[]; status: string }) {
  const act = useAct();
  const [text, setText] = useState("");
  if (["Done", "Cancelled"].includes(status)) return null;
  const running = ["In_Progress", "Awaiting_Human"].includes(status);
  return (
    <Card style={{ padding: 16, gap: 10 }}>
      <T bold>Message the builder</T>
      {queued.map((q) => (
        <Row key={q.id} wrap>
          <Badge label="waiting for its next turn" tone="info" />
          <T size={13}>{q.text}</T>
          <Btn label="Take back" disabled={act.pending} onPress={() => void act.run("issue.followup_cancel", { id: q.id })} />
        </Row>
      ))}
      <Field value={text} onChange={setText} placeholder={running ? "It's working: your message waits for its next turn" : "A follow-up starts a new turn in the same session"} multiline />
      <Row>
        <Btn label={running ? "Queue for its next turn" : "Send"} disabled={!text.trim() || act.pending} onPress={async () => (await act.run("issue.followup", { key: issueKey, text })) && setText("")} />
      </Row>
    </Card>
  );
}

function Retry({ issueKey, projectKey }: { issueKey: string; projectKey: string }) {
  return (
    <Card>
      <T size={13}>This task stopped. Ask the project manager to retry or cancel it; it proposes a card and warns first if other work is affected.</T>
      <Row><Btn label="Ask the project manager" onPress={() => go(SCREEN.chat, { project: projectKey, issue: issueKey })} /></Row>
    </Card>
  );
}

/** The latest things supervision did to this task: a turn it stopped, an agent it had to stop, a retry. */
function Supervision({ events }: { events: any[] }) {
  const rows = events.filter((e) => ["turn_timeout", "agent_killed", "retry_scheduled"].includes(e.kind)).slice(0, 4);
  if (!rows.length) return null;
  return (
    <View style={{ gap: 2 }}>
      {rows.map((e) => (
        <T key={e.id} muted size={12}>
          {e.kind === "turn_timeout" ? `Stopped a turn: ${e.detail.why}.` : e.kind === "agent_killed" ? "The agent didn't stop when interrupted, so Foundry stopped it." : `Automatic retry ${e.detail.retry} of ${e.detail.of} after ${e.detail.reason}.`} {when(e.at)}
        </T>
      ))}
    </View>
  );
}

/** The checks' and agents' verdicts as one card of rows, with the replay of the attempt behind a toggle. */
function Verdicts({ events, runs, attempt, head }: { events: any[]; runs: any[]; attempt: any; head: string | null }) {
  const [replay, setReplay] = useState(false);
  const c = useColors();
  const v = events.filter((e) => e.kind === "verdict");
  if (!v.length && !runs.length) return null;
  const line = { flexDirection: "row" as const, flexWrap: "wrap" as const, gap: 10, alignItems: "flex-start" as const, paddingVertical: 10, borderTopWidth: 1, borderTopColor: c.border };
  return (
    <Card style={{ padding: 0, gap: 0 }}>
      <View style={{ flexDirection: "row", alignItems: "center", gap: 8, padding: 12, paddingHorizontal: 16 }}>
        <T bold size={15} style={{ flex: 1 }}>{head ? `Verdicts at ${short(head)}` : "Verdicts"}</T>
        {attempt ? <Btn label={replay ? "Hide the replay" : "Replay"} onPress={() => setReplay(!replay)} /> : null}
      </View>
      {replay && attempt ? <View style={{ paddingHorizontal: 16, paddingBottom: 12 }}><Replay attempt={attempt} runs={runs} events={events} /></View> : null}
      <View style={{ paddingHorizontal: 16 }}>
        {runs.map((x) => (
          <View key={`r${x.id}`} style={[line, { flexDirection: "column", alignItems: "stretch", gap: 6 }]}>
            <Row wrap gap={10}>
              <Badge label={x.status} tone={x.status === "passed" || x.status === "completed" ? "success" : x.status === "running" ? "info" : x.status === "failed" ? "danger" : "muted"} />
              <T mono size={12}>{x.kind}{x.detail?.name ? ` ${x.detail.name}` : ""}</T>
              <T muted size={12}>{[x.detail?.round ? `fix round ${x.detail.round}` : "", x.detail?.rework ? `rework ${x.detail.rework}` : "", short(x.sha)].filter(Boolean).join(" · ")}</T>
            </Row>
            {(x.detail?.screenshots ?? []).length ? <Shots runId={x.id} files={x.detail.screenshots} /> : null}
          </View>
        ))}
        {v.map((e) => (
          <View key={e.id} style={line}>
            <Badge label={e.detail.decision === "pass" ? "approve" : e.detail.decision} tone={e.detail.decision === "pass" ? "success" : e.detail.decision === "human" ? "warning" : "danger"} />
            <T mono size={12}>{e.detail.role}</T>
            <View style={{ flexGrow: 1, flexShrink: 1, flexBasis: 200, gap: 2 }}>
              {e.detail.reason ? <T size={13}>{e.detail.reason}</T> : null}
              <T muted size={11} mono>{short(e.detail.head)} · {when(e.at)}</T>
            </View>
          </View>
        ))}
      </View>
    </Card>
  );
}

/** A page check's screenshots, fetched one by one from the run. */
function Shots({ runId, files }: { runId: number; files: string[] }) {
  return (
    <Row wrap>
      {files.map((f) => (
        <Shot key={f} runId={runId} file={f} />
      ))}
    </Row>
  );
}

function Shot({ runId, file }: { runId: number; file: string }) {
  const action = useRpc(actionRpc);
  const q = useQuery({ queryKey: ["foundry-shot", runId, file], staleTime: Infinity, queryFn: () => action({ action: "run.screenshot", args: { id: runId, file } }) as Promise<{ uri: string }> });
  return (
    <View style={{ gap: 2 }}>
      {q.data ? <Image source={{ uri: q.data.uri }} style={{ width: 320, height: 200, borderRadius: 6 }} resizeMode="contain" accessibilityLabel={`Screenshot ${file}`} /> : <T muted size={12}>Loading {file}</T>}
      <T muted size={11} mono>{file}</T>
    </View>
  );
}

function Diff({ stat, diff, fork, head }: { stat: string; diff: string; fork?: { sha: string; against: string } | null; head?: string | null }) {
  if (!diff) return <Card><T bold size={15}>Changes</T><T muted>No changes against {fork?.against ?? "the feature branch"} yet.</T></Card>;
  return (
    <Card style={{ gap: 8 }}>
      <T bold size={15}>Changes against {fork?.against ?? "the feature branch"}</T>
      {/* Which commits the diff is between, so you know what you're accepting (BUGS UX10). */}
      {fork ? <T mono size={12} muted>{short(fork.sha)} (where it forked from {fork.against}) → {short(head ?? "")}</T> : null}
      <T mono size={12} muted>{stat}</T>
      <DiffLines diff={diff} />
    </Card>
  );
}

/**
 * The task's loop: the steps its latest attempt runs (frozen when it started), the step it is on, and
 * a picker while the task isn't running (the next attempt runs the new loop).
 */
function LoopRow({ issue, attempt, versions, events, openAgent }: { issue: any; attempt: any; versions: any[]; events: any[]; openAgent?: (agentId: string) => void }) {
  const frozen = attempt ? parseJson<any>(attempt.loop, null) : null;
  const idle = ["Backlog", "Ready", "Failed", "Blocked"].includes(issue.status);
  const act = useAct();
  const v = (id: number | null) => versions.find((x) => x.id === id);
  const ran = v(attempt?.loop_version_id ?? null);
  const pinned = v(issue.loop_version_id);
  const latest = pinned ? versions.find((x) => x.project_id === pinned.project_id && x.name === pinned.name) : null;
  const steps: any[] = frozen?.steps ?? [];
  // Per step, what happened in this attempt: gate verdicts and fix rounds.
  const mine = events.filter((e) => attempt && e.attempt_id === attempt.id);
  const counts: Record<number, string> = {};
  steps.forEach((st, n) => {
    const rejected = mine.filter((e) => e.kind === "gate_rejected" && e.detail?.step === st.name).length;
    if (st.kind === "human" && rejected) counts[n] = `rejected ${rejected}×`;
  });
  return (
    <Card style={{ padding: 16, gap: 10 }}>
      <Row wrap>
        <T muted bold size={12} style={{ textTransform: "uppercase", letterSpacing: 0.6, flexGrow: 1 }}>
          {frozen?.name ?? pinned?.name ?? issue.loop ?? "project default"}
          {ran ? ` · v${ran.n}` : ""}
        </T>
        {attempt ? <T muted size={12}>Attempt {attempt.n}</T> : null}
        {openAgent && attempt?.builder_agent_id ? <Btn label="Open the builder" onPress={() => openAgent(attempt.builder_agent_id)} /> : null}
        {openAgent && attempt?.reviewer_agent_id ? <Btn label="Open the reviewer" onPress={() => openAgent(attempt.reviewer_agent_id)} /> : null}
      </Row>
      {(pinned && pinned.id !== ran?.id) || (latest && pinned && latest.id !== pinned.id) ? (
        <T muted size={12}>
          {pinned && pinned.id !== ran?.id ? `Next attempt: ${pinned.name} v${pinned.n}. ` : ""}
          {latest && pinned && latest.id !== pinned.id ? `v${latest.n} is the latest.` : ""}
        </T>
      ) : null}
      {attempt ? <T muted size={12} mono>{attempt.branch} · step {attempt.step}{attempt.head_sha ? ` · head ${short(attempt.head_sha)}` : ""}</T> : null}
      {steps.length ? <LoopCanvas steps={steps} progress={{ index: attempt.step_index, ended: !!attempt.ended_at, outcome: attempt.outcome }} counts={counts} /> : null}
      {idle ? <LoopPick projectId={issue.project_id} value={issue.loop} onChange={(loop) => void act.run("issue.set_loop", { key: issue.key, loop })} /> : null}
    </Card>
  );
}

/**
 * The replay of the latest attempt: its runs and gate verdicts in order, so you can follow how it went
 * through the loop drawn above (reworks and fix rounds included).
 */
function Replay({ attempt, runs, events }: { attempt: any; runs: any[]; events: any[] }) {
  const GATE: Record<string, [string, "warning" | "success" | "danger" | "muted"]> = {
    gate_waiting: ["waiting on sign-off", "warning"],
    gate_signed_off: ["signed off", "success"],
    gate_rejected: ["rejected", "danger"],
    attempt_ended: ["attempt ended", "muted"],
  };
  // Times are to the second: within one, a verdict comes before the run it starts, and a wait (or the
  // end) after the run that led to it.
  const rank = (x: { key: string; label: string }) => (x.key[0] === "r" ? 1 : x.label === "rejected" || x.label === "signed off" ? 0 : 2);
  const rows = [
    ...runs.map((x) => ({ at: x.started_at as string, key: `r${x.id}`, label: x.status, tone: x.status === "passed" || x.status === "completed" ? "success" : x.status === "running" ? "info" : x.status === "failed" ? "danger" : "muted", text: `${x.kind}${x.detail?.name ? ` ${x.detail.name}` : ""}${x.detail?.round ? ` (fix round ${x.detail.round})` : ""}${x.detail?.rework ? ` (rework ${x.detail.rework}${x.detail.gate ? ` from ${x.detail.gate}` : ""})` : ""}`, sha: x.sha as string | null })),
    ...events
      .filter((e) => GATE[e.kind] && e.attempt_id === attempt.id)
      .map((e) => ({ at: e.at as string, key: `e${e.id}`, label: GATE[e.kind]![0], tone: GATE[e.kind]![1], text: [e.detail?.step, e.detail?.outcome, e.detail?.note ?? e.detail?.reason].filter(Boolean).join(" · "), sha: (e.detail?.head ?? null) as string | null })),
  ].sort((p, q) => epoch(p.at) - epoch(q.at) || rank(p) - rank(q) || (p.key < q.key ? -1 : 1));
  if (!rows.length) return null;
  return (
    <View style={{ gap: 6 }}>
      <T muted size={12}>Replay of attempt {attempt.n}</T>
      {rows.map((x, n) => (
        <Row key={x.key} wrap>
          <T muted size={12} mono>{String(n + 1).padStart(2, " ")}.</T>
          <Badge label={x.label} tone={x.tone as any} />
          <T size={13}>{x.text}</T>
          {x.sha ? <T muted size={12} mono>{short(x.sha)}</T> : null}
          <T muted size={11}>{when(x.at, "time")}</T>
        </Row>
      ))}
    </View>
  );
}

/**
 * A human gate in the task's loop: it waits for you at its current commit. Sign off to continue the loop,
 * or reject with a note to send it back for a rework. The diff below is what you're signing off.
 */
function SignOff({ issueKey, attempt, review }: { issueKey: string; attempt: any; review: any }) {
  const act = useAct();
  const [note, setNote] = useState("");
  const loop = parseJson<any>(attempt.loop, null);
  const step = loop?.steps?.[attempt.step_index];
  return (
    <Card tone="warning" style={{ padding: 16, gap: 10 }}>
      <Row wrap>
        <Badge label="waiting on your sign-off" tone="warning" />
        <T bold>{step?.name ?? "sign-off"}</T>
        <T muted size={12} mono>at {short(attempt.head_sha)}</T>
      </Row>
      {step?.prompt ? <T size={13}>{step.prompt}</T> : <T size={13}>Look over the change, then sign off to continue the loop.</T>}
      {/* The change itself, in the card you decide in, so it can't scroll away or vanish on the tap (BUGS U1). */}
      {review?.head_sha === attempt.head_sha && review.diff ? (
        <>
          <T mono size={12} muted>{review.stat}</T>
          <DiffLines diff={review.diff} max={300} />
        </>
      ) : null}
      <Field value={note} onChange={setNote} placeholder="What needs to change (needed to reject)" multiline />
      <Row>
        <Btn label={act.busy("issue.signoff") ? "Sending…" : "Sign off"} kind="primary" disabled={act.pending} onPress={() => void act.run("issue.signoff", { key: issueKey, decision: "approve", sha: attempt.head_sha, note }, "Signed off")} />
        <Btn label="Reject" kind="danger" disabled={act.pending || !note.trim()} onPress={() => void act.run("issue.signoff", { key: issueKey, decision: "reject", sha: attempt.head_sha, note }, "Sent back")} />
      </Row>
    </Card>
  );
}
