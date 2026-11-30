// The review panel for one task: the diff against the feature head at the SHAs you accept, the check
// and review runs, the agents' verdicts, questions waiting on you, then Accept or Rework.
import type { PluginScreenProps } from "@getpaseo/plugin/client";
import { openExternalUrl, useRpc } from "@getpaseo/plugin/client";
import { Icon, Loading, Markdown } from "@getpaseo/plugin/client/ui";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { AppState, Image, Pressable, Text, View } from "react-native";
import { actionRpc } from "../shared/rpc";
import { LoopCanvas } from "./canvas";
import { PmTarget, Screen } from "./pm";
import { useColors, epoch, when, type Answer, AnswerInput, answerText, Failed, queryError, Badge, Btn, Card, Choice, Field, go, LoopPick, SupervisionBadges, Page, parseJson, Row, SCREEN, Section, short, STATUS_TONE, T, plural, useAct, useFoundry, usable, DiffLines, KindTile, StatusMark } from "./kit";

export function IssueScreen(props: PluginScreenProps) {
  return (
    <Screen theme={props.theme}>
      <Issue issueKey={props.params.key ?? ""} openAgent={props.navigation ? (agentId) => props.navigation!.openAgent({ agentId }) : undefined} />
    </Screen>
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
            <StatusLine status={i.status} />
            {i.flag ? <Badge label={i.flag} tone="warning" /> : null}
            <SupervisionBadges issue={i} attempt={a} />
          </Row>
          {/* The planner writes these in markdown (code spans, lists): render them, not their syntax. */}
          {i.description ? <Markdown>{i.description}</Markdown> : null}
          {i.acceptance ? <Markdown>{`**Done when** ${i.acceptance}`}</Markdown> : null}
          {refs.length ? <T muted size={12}>Covers {refs.join(", ")}</T> : null}
          {i.reason ? <Markdown>{i.reason}</Markdown> : null}
          <Supervision events={r?.events ?? []} />
        </View>
        <PmTarget project={p.key} issue={i.key} />
      </View>
      {/* How the loop runs, open: its steps, where the attempt is, the builder and reviewer one tap away. */}
      <LoopRow issue={i} attempt={a} versions={s.loop_versions ?? []} events={r?.events ?? []} runs={r?.runs ?? []} openAgent={openAgent} />
      {/* What waits on you first, then the change. */}
      <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 24, alignItems: "flex-start" }}>
        <View style={{ flexGrow: 3, flexShrink: 1, flexBasis: 460, minWidth: 0, gap: 16 }}>
          <Questions questions={waiting} />
          {gate ? <SignOff issueKey={i.key} attempt={a} review={r} /> : null}
          {i.status === "In_Review" && r ? (
            <Decide issueKey={i.key} head={r.head_sha} tree={r.tree_sha} flagged={i.flag === "SPEC_CHANGED"} quick={!i.feature_id} verdicts={(r.events ?? []).filter((e: any) => e.kind === "verdict" && e.detail?.head === r.head_sha)} ship={parseJson<any>((s.ships ?? []).find((x: any) => x.key === `ship:issue:${i.key}`)?.value, null)} />
          ) : null}
          {i.status === "Failed" || i.status === "Blocked" ? <Retry /> : null}
          {i.status === "Done" ? (
            <T muted>{i.feature_id ? "Merged into the feature branch." : "Shipped into base."}{i.flag === "SPEC_CHANGED" ? " Accepted as is after the spec changed: the requirements it covers stay not covered until another task covers them, and Verify reports them." : ""}</T>
          ) : r ? (
            r.diff || a ? <Diff stat={r.stat} diff={r.diff} fork={r.fork} head={r.head_sha} /> : null
          ) : queryError(review) ? (
            <Failed error={queryError(review)} what="the review" onRetry={() => void review.refetch()} />
          ) : review.isLoading ? (
            <Loading />
          ) : null}
        </View>
        <View style={{ flexGrow: 1, flexShrink: 1, flexBasis: 280, minWidth: 0, gap: 16 }}>
          <Next issue={i} attempt={a} running={running} />
          {r && i.status !== "In_Review" && a ? <FollowUps issueKey={i.key} queued={r.followups ?? []} status={i.status} /> : null}
        </View>
      </View>
    </Page>
  );
}

/** What happens next while nothing waits on you: one line, so a quiet page still says where it stands. */
function Next({ issue, attempt, running }: { issue: any; attempt: any; running: boolean }) {
  const c = useColors();
  const text = running
    ? `The builder is on attempt ${attempt?.n ?? 1}. Foundry tells you if it fails, asks a question, or needs a sign-off.`
    : issue.status === "Ready"
      ? "Starts when a builder is free."
      : issue.status === "Backlog"
        ? issue.waits_on?.length
          ? `Starts once ${issue.waits_on.join(", ")} ${issue.waits_on.length === 1 ? "is" : "are"} done.`
          : "Not started. Start it from the project page."
        : null;
  if (!text) return null;
  return (
    <Card>
      <Row gap={8}>
        <Icon name={running ? "Check" : "Hourglass"} size={14} color={c.foregroundMuted} />
        <T bold>{running ? "Nothing for you yet" : "Not started"}</T>
      </Row>
      <T muted size={13}>{text}</T>
    </Card>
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
            <Markdown>{x.text}</Markdown>
            <AnswerInput choices={choices} value={text[x.id]} onChange={(v) => setText((t) => ({ ...t, [x.id]: v }))} />
            <Row>
              <Btn label="Answer" icon="Send" kind="primary" disabled={!answerText(text[x.id]) || act.pending} onPress={() => void act.run("question.answer", { id: x.id, text: answerText(text[x.id]) })} />
            </Row>
          </Card>
        );
      })}
    </Section>
  );
}

function Decide({ issueKey, head, tree, flagged, quick, ship, verdicts }: { issueKey: string; head: string | null; tree: string | null; flagged: boolean; quick?: boolean; ship?: any; verdicts: any[] }) {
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
          <Row gap={8}>
            <KindTile icon="TriangleAlert" color={c.statusWarning} />
            <T size={13} style={{ flex: 1 }}>The spec changed while this task ran. Accept it as is (the requirements it covers stay not covered, and Verify reports them), rework it against the new requirements, or cancel it.</T>
          </Row>
          <Row wrap>
            <Btn label="Draft the rework for the new requirements" icon="Sparkles" onPress={() => void draft()} />
            <Btn label="Cancel this task" icon="Ban" kind="danger" disabled={act.pending} onPress={() => void act.run("issue.cancel_flagged", { key: issueKey, head_sha: head, tree_sha: tree })} />
          </Row>
        </>
      ) : null}
      {ship?.pr ? (
        <Row wrap>
          <Badge label={`PR #${ship.pr.number} open`} tone="info" />
          <T size={13}>Accepted at {short(ship.sha)}. Foundry moves it to Done when the PR merges.</T>
          <Btn label="Open the PR" icon="GitPullRequest" onPress={() => void openExternalUrl(ship.pr.url)} />
          <Btn label="Check the PR now" icon="RefreshCw" disabled={act.pending} onPress={() => void act.run("issue.refresh_pr", { key: issueKey })} />
        </Row>
      ) : null}
      {verdicts.map((e) => (
        <Row key={e.id} wrap>
          <Outcome label={e.detail.decision === "pass" ? "approve" : e.detail.decision} tone={e.detail.decision === "pass" ? "success" : e.detail.decision === "human" ? "warning" : "danger"} />
          <View style={{ flex: 1, minWidth: 200 }}><Markdown>{`**The ${e.detail.role}**${e.detail.reason ? `: ${e.detail.reason}` : ""}`}</Markdown></View>
        </Row>
      ))}
      <T muted size={13}>{quick ? "Accept ships this quick task on its own." : "Accept merges it into the feature branch."}</T>
      {confirm ? (
        <Row wrap>
          <T size={13}>{confirm}</T>
          <Btn label="Merge there" icon="GitMerge" kind="primary" disabled={act.pending} onPress={() => void accept(true)} />
        </Row>
      ) : null}
      {refused ? <T size={13}>{refused}</T> : null}
      <Field value={feedback} onChange={setFeedback} placeholder="Feedback for the builder (needed to send it back)" multiline />
      <Btn label={act.busy("issue.accept") ? "Accepting…" : flagged ? "Accept as is" : "Accept"} icon="Check" kind="primary" disabled={act.pending || ship?.sha === head} onPress={() => void accept()} />
      <Btn label={act.busy("issue.rework") ? "Sending back…" : "Send back for rework"} icon="Undo2" disabled={!feedback.trim() || act.pending} onPress={async () => (await act.run("issue.rework", { key: issueKey, head_sha: head, tree_sha: tree, feedback })) && setFeedback("")} />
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
          <Outcome label="waiting for its next turn" tone="info" icon="Clock" />
          <T size={13}>{q.text}</T>
          <Btn label="Take back" icon="Undo2" disabled={act.pending} onPress={() => void act.run("issue.followup_cancel", { id: q.id })} />
        </Row>
      ))}
      <Field value={text} onChange={setText} placeholder={running ? "It's working: your message waits for its next turn" : "A follow-up starts a new turn in the same session"} multiline />
      <Row>
        <Btn label={running ? "Queue for its next turn" : "Send"} icon={running ? "Clock" : "Send"} disabled={!text.trim() || act.pending} onPress={async () => (await act.run("issue.followup", { key: issueKey, text })) && setText("")} />
      </Row>
    </Card>
  );
}

/** A stopped task: the project manager (the round button in the corner) retries or cancels it. */
function Retry() {
  const c = useColors();
  return (
    <Card>
      <Row gap={10}>
        <KindTile icon="TriangleAlert" color={c.statusDanger} />
        <T size={13} style={{ flex: 1 }}>This task stopped. Ask the project manager to retry or cancel it; it proposes a card and warns first if other work is affected.</T>
      </Row>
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

/** Page check runs with their screenshots (the replay above lists every run). */
function Runs({ runs }: { runs: any[] }) {
  if (!runs.length) return null;
  return (
    <View style={{ gap: 8 }}>
      {runs.map((x) => (
        <View key={x.id} style={{ gap: 6 }}>
          <Row wrap gap={10}>
            <Outcome label={x.status} tone={x.status === "passed" || x.status === "completed" ? "success" : x.status === "running" ? "info" : x.status === "failed" ? "danger" : "muted"} />
            <T mono size={12}>{x.kind}{x.detail?.name ? ` ${x.detail.name}` : ""}</T>
            <T muted size={12}>{[x.detail?.round ? `fix round ${x.detail.round}` : "", x.detail?.rework ? `rework ${x.detail.rework}` : ""].filter(Boolean).join(" · ")}</T>
          </Row>
          {(x.detail?.screenshots ?? []).length ? <Shots runId={x.id} files={x.detail.screenshots} /> : null}
        </View>
      ))}
    </View>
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

/** One file of a unified diff: its path, lines added and removed, and its text. */
function splitDiff(diff: string) {
  return diff
    .split(/^(?=diff --git )/m)
    .filter((x) => x.startsWith("diff --git "))
    .map((text) => {
      const lines = text.split("\n");
      const path = lines[0]!.match(/ b\/(.+)$/)?.[1] ?? lines[0]!.slice(11);
      const added = lines.filter((l) => l.startsWith("+") && !l.startsWith("+++")).length;
      const removed = lines.filter((l) => l.startsWith("-") && !l.startsWith("---")).length;
      // The hunks only: the path is in the header and the index and ---/+++ lines repeat it.
      const body = lines.slice(lines.findIndex((l) => l.startsWith("@@")) >= 0 ? lines.findIndex((l) => l.startsWith("@@")) : 1).join("\n").trimEnd();
      return { path, added, removed, body };
    });
}

/**
 * The change against the feature branch (or base), one collapsible file at a time, as the design
 * draws it; the whole card folds too. Files start open unless there are many.
 */
function Diff({ diff, fork, head }: { stat: string; diff: string; fork?: { sha: string; against: string } | null; head?: string | null }) {
  const c = useColors();
  const files = splitDiff(diff);
  const [open, setOpen] = useState(true);
  const [closed, setClosed] = useState<Record<string, boolean>>({});
  const many = files.length > 5;
  if (!diff) return <Card><T bold size={15}>Changes</T><T muted>No changes against {fork?.against ?? "the feature branch"} yet.</T></Card>;
  const added = files.reduce((n, x) => n + x.added, 0);
  const removed = files.reduce((n, x) => n + x.removed, 0);
  const isClosed = (path: string) => closed[path] ?? many;
  const allClosed = files.every((x) => isClosed(x.path));
  return (
    <Card style={{ padding: 0, gap: 0, overflow: "hidden" }}>
      <Pressable accessibilityRole="button" accessibilityState={{ expanded: open }} onPress={() => setOpen(!open)} style={{ flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: 10, padding: 12, paddingHorizontal: 16 }}>
        <Icon name={open ? "ChevronDown" : "ChevronRight"} size={16} color={c.foregroundMuted} />
        <T bold size={15} style={{ flexGrow: 1, flexShrink: 1 }}>Changes against {fork?.against ?? "the feature branch"}</T>
        <T mono muted size={12}>{plural(files.length, "file")}</T>
        <T mono size={12} style={{ color: c.statusSuccess }}>+{added}</T>
        <T mono size={12} style={{ color: c.statusDanger }}>−{removed}</T>
      </Pressable>
      {open ? (
        <View>
          {/* Which commits the diff is between, so you know what you're accepting (BUGS UX10). */}
          <View style={{ flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: 10, paddingHorizontal: 16, paddingBottom: 10 }}>
            {fork ? <T mono size={12} muted style={{ flexGrow: 1 }}>{short(fork.sha)} (where it forked from {fork.against}) → {short(head ?? "")}</T> : null}
            {files.length > 1 ? (
              <Pressable accessibilityRole="button" hitSlop={8} onPress={() => setClosed(Object.fromEntries(files.map((x) => [x.path, !allClosed])))} style={{ flexDirection: "row", alignItems: "center", gap: 4 }}>
                <Icon name={allClosed ? "ChevronsUpDown" : "ChevronsDownUp"} size={12} color={c.accent} />
                <T size={12} style={{ color: c.accent }}>{allClosed ? "Expand all" : "Collapse all"}</T>
              </Pressable>
            ) : null}
          </View>
          {files.map((x) => {
            const shut = isClosed(x.path);
            return (
              <View key={x.path} style={{ borderTopWidth: 1, borderColor: c.border }}>
                <Pressable accessibilityRole="button" accessibilityLabel={`${x.path}, ${shut ? "show" : "hide"} changes`} accessibilityState={{ expanded: !shut }} onPress={() => setClosed({ ...closed, [x.path]: !shut })} style={{ flexDirection: "row", alignItems: "center", gap: 8, paddingVertical: 8, paddingHorizontal: 16, backgroundColor: c.surface2 }}>
                  <Icon name={shut ? "ChevronRight" : "ChevronDown"} size={12} color={c.foregroundMuted} />
                  <Icon name="FileText" size={12} color={c.foregroundMuted} />
                  <T mono size={12} style={{ flex: 1 }}>{x.path}</T>
                  {x.added ? <T mono size={12} style={{ color: c.statusSuccess }}>+{x.added}</T> : null}
                  {x.removed ? <T mono size={12} style={{ color: c.statusDanger }}>−{x.removed}</T> : null}
                </Pressable>
                {shut ? null : <View style={{ padding: 8 }}><DiffLines diff={x.body} max={1500} /></View>}
              </View>
            );
          })}
        </View>
      ) : null}
    </Card>
  );
}

const ENDED: Record<string, string> = { passed: "all steps passed", completed: "all steps passed", rework: "sent back for rework", needs_human: "flagged for you", failed: "failed" };

/**
 * The task's loop folded to one line: its name, the attempt and how it stands. Open it for the steps (frozen
 * when the attempt started), the runs and the replay. It opens itself when the attempt failed. While the
 * task isn't running, the loop the next attempt runs can be changed here.
 */
function LoopRow({ issue, attempt, versions, events, runs, openAgent }: { issue: any; attempt: any; versions: any[]; events: any[]; runs: any[]; openAgent?: (agentId: string) => void }) {
  const frozen = attempt ? parseJson<any>(attempt.loop, null) : null;
  const idle = ["Backlog", "Ready", "Failed", "Blocked"].includes(issue.status);
  const c = useColors();
  const [replay, setReplay] = useState(false);
  const [picking, setPicking] = useState(false);
  const act = useAct();
  const v = (id: number | null) => versions.find((x) => x.id === id);
  const ran = v(attempt?.loop_version_id ?? null);
  const pinned = v(issue.loop_version_id);
  const latest = pinned ? versions.find((x) => x.project_id === pinned.project_id && x.name === pinned.name) : null;
  const steps: any[] = frozen?.steps ?? [];
  const mine = events.filter((e) => attempt && e.attempt_id === attempt.id);
  const counts: Record<number, string> = {};
  steps.forEach((st, n) => {
    const rejected = mine.filter((e) => e.kind === "gate_rejected" && e.detail?.step === st.name).length;
    if (st.kind === "human" && rejected) counts[n] = `rejected ${rejected}×`;
  });
  const name = frozen?.name ?? pinned?.name ?? issue.loop ?? "project default";
  const where = !attempt ? "not run yet" : attempt.ended_at ? (ENDED[attempt.outcome] ?? "ended") : `on ${attempt.step}`;
  return (
    <Card style={{ padding: 14, gap: 10 }}>
      <View style={{ flexDirection: "row", flexWrap: "wrap", alignItems: "center", columnGap: 12, rowGap: 4 }}>
        <Text accessibilityRole="header" style={{ flexGrow: 1, color: c.foregroundMuted, fontSize: 11, fontWeight: "600", letterSpacing: 0.6, textTransform: "uppercase" }}>
          {name} loop{ran && ran.n > 1 ? ` · v${ran.n}` : ""}
        </Text>
        <Row wrap gap={10}>
          <T muted size={12}>{attempt ? `Attempt ${attempt.n} · ${where}` : "Not run yet"}</T>
          {openAgent && attempt?.builder_agent_id ? <Link label="Open the builder" onPress={() => openAgent(attempt.builder_agent_id)} /> : null}
          {openAgent && attempt?.reviewer_agent_id ? <Link label="Open the reviewer" onPress={() => openAgent(attempt.reviewer_agent_id)} /> : null}
          {attempt ? <Link label={replay ? "Hide replay" : "Replay"} icon="History" onPress={() => setReplay(!replay)} /> : null}
        </Row>
      </View>
      {(attempt && pinned && pinned.id !== ran?.id) || (latest && pinned && latest.id !== pinned.id) ? (
        <T muted size={12}>
          {attempt && pinned && pinned.id !== ran?.id ? `Next attempt: ${pinned.name} v${pinned.n}. ` : ""}
          {latest && pinned && latest.id !== pinned.id ? `v${latest.n} is the latest.` : ""}
        </T>
      ) : null}
      {idle ? (
        picking ? (
          <LoopPick projectId={issue.project_id} value={issue.loop} onChange={(loop) => { setPicking(false); void act.run("issue.set_loop", { key: issue.key, loop }); }} />
        ) : (
          <Row>
            <Btn label="Change loop" icon="Workflow" onPress={() => setPicking(true)} />
          </Row>
        )
      ) : null}
      {attempt ? (
        <View style={{ gap: 10 }}>
          {steps.length ? <LoopCanvas steps={steps} progress={{ index: attempt.step_index, ended: !!attempt.ended_at, outcome: attempt.outcome }} counts={counts} /> : null}
          {replay ? <Replay attempt={attempt} runs={runs} events={events} /> : null}
          <Runs runs={runs.filter((x) => x.detail?.screenshots?.length)} />
          <View style={{ flexDirection: "row", flexWrap: "wrap", alignItems: "center", columnGap: 12, rowGap: 2 }}>
            <Ref icon="GitBranch" label="Branch">{attempt.branch}</Ref>
            {attempt.head_sha ? <Ref icon="GitCommitHorizontal" label="Head">{short(attempt.head_sha)}</Ref> : null}
          </View>
        </View>
      ) : null}
    </Card>
  );
}

/** A text button in the accent colour, for the loop card's header. */
function Link({ label, icon, onPress }: { label: string; icon?: string; onPress: () => void }) {
  const c = useColors();
  return (
    <Pressable accessibilityRole="button" onPress={onPress} hitSlop={8} style={{ flexDirection: "row", alignItems: "center", gap: 4 }}>
      {icon ? <Icon name={icon} size={12} color={c.accent} /> : null}
      <Text style={{ color: c.accent, fontSize: 12 }}>{label}</Text>
    </Pressable>
  );
}

/** A mono value after a small icon: the branch, a commit. */
function Ref({ icon, label, children }: { icon: string; label: string; children: string }) {
  const c = useColors();
  return (
    <View accessibilityLabel={`${label} ${children}`} style={{ flexDirection: "row", alignItems: "center", gap: 4 }}>
      <Icon name={icon} size={11} color={c.foregroundMuted} />
      <T muted size={11} mono>{children}</T>
    </View>
  );
}

/** The task's status as its mark and its name, in the status colour. */
function StatusLine({ status }: { status: string }) {
  const c = useColors();
  const color = { success: c.statusSuccess, warning: c.statusWarning, danger: c.statusDanger, info: c.accent, muted: c.foregroundMuted }[STATUS_TONE[status] ?? "muted"];
  return (
    <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
      <StatusMark status={status} />
      <T size={13} style={{ color, fontWeight: "500" }}>{status.replace("_", " ")}</T>
    </View>
  );
}

type Tone = "success" | "warning" | "danger" | "info" | "muted";
const OUTCOME_ICON: Record<Tone, string> = { success: "CircleCheck", warning: "TriangleAlert", danger: "CircleX", info: "LoaderCircle", muted: "Circle" };

/** A verdict, run or gate result: an icon and its word in the tone's colour (what a badge said before). */
function Outcome({ label, tone, icon }: { label: string; tone: Tone; icon?: string }) {
  const c = useColors();
  const color = { success: c.statusSuccess, warning: c.statusWarning, danger: c.statusDanger, info: c.accent, muted: c.foregroundMuted }[tone];
  return (
    <View style={{ flexDirection: "row", alignItems: "center", gap: 5 }}>
      <Icon name={icon ?? OUTCOME_ICON[tone]} size={14} color={color} />
      <Text style={{ color, fontSize: 12, fontWeight: "500" }}>{label}</Text>
    </View>
  );
}

/**
 * The replay of the latest attempt: its runs and gate verdicts in order, so you can follow how it went
 * through the loop drawn above (reworks and fix rounds included).
 */
function Replay({ attempt, runs, events }: { attempt: any; runs: any[]; events: any[] }) {
  const c = useColors();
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
      <Row gap={6}>
        <Icon name="History" size={12} color={c.foregroundMuted} />
        <T muted size={12}>Replay of attempt {attempt.n}</T>
      </Row>
      {rows.map((x, n) => (
        <Row key={x.key} wrap>
          <T muted size={12} mono>{String(n + 1).padStart(2, " ")}.</T>
          <Outcome label={x.label} tone={x.tone as Tone} />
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
        <Row gap={4}>
          <T muted size={12}>at</T>
          <Ref icon="GitCommitHorizontal" label="Commit">{short(attempt.head_sha)}</Ref>
        </Row>
      </Row>
      {step?.prompt ? <Markdown>{step.prompt}</Markdown> : <T size={13}>Look over the change, then sign off to continue the loop.</T>}
      {/* The change itself, in the card you decide in, so it can't scroll away or vanish on the tap (BUGS U1). */}
      {review?.head_sha === attempt.head_sha && review.diff ? (
        <>
          <T mono size={12} muted>{review.stat}</T>
          <DiffLines diff={review.diff} max={300} />
        </>
      ) : null}
      <Field value={note} onChange={setNote} placeholder="What needs to change (needed to reject)" multiline />
      <Row>
        <Btn label={act.busy("issue.signoff") ? "Sending…" : "Sign off"} icon="Check" kind="primary" disabled={act.pending} onPress={() => void act.run("issue.signoff", { key: issueKey, decision: "approve", sha: attempt.head_sha, note }, "Signed off")} />
        <Btn label="Reject" icon="X" kind="danger" disabled={act.pending || !note.trim()} onPress={() => void act.run("issue.signoff", { key: issueKey, decision: "reject", sha: attempt.head_sha, note }, "Sent back")} />
      </Row>
    </Card>
  );
}
