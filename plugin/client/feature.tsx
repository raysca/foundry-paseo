// One feature: Clarify answers, the spec, plan and task list with SHA-bound approvals, a spec change and
// its change set, the feature's tasks, then Verify and Ship.
import type { PluginScreenProps } from "@getpaseo/plugin/client";
import { openExternalUrl, useRpc } from "@getpaseo/plugin/client";
import { Icon, Loading, Markdown, useToast } from "@getpaseo/plugin/client/ui";
import { useQuery } from "@tanstack/react-query";
import { useState, type ReactNode } from "react";
import { actionRpc } from "../shared/rpc";
import { PmTarget, Screen } from "./pm";
import { ActivityIndicator, Pressable, Text, View } from "react-native";
import { type Answer, AnswerInput, answerText, phaseText, queryError, Badge, Btn, ConfirmBtn, Failed, Card, Choice, DiffLines, Empty, Field, go, LoopPick, Page, parseJson, Progress, Row, SCREEN, Section, short, STATUS_TONE, T, useAct, when, plural, useColors, useFoundry, usable, type State, SupervisionBadges, StatusMark, KindTile, tint } from "./kit";
import { FeatureMilestone } from "./roadmap";

export function FeatureScreen(props: PluginScreenProps) {
  return (
    <Screen theme={props.theme}>
      <Feature id={Number(props.params.id)} openAgent={props.navigation ? (agentId) => props.navigation!.openAgent({ agentId }) : undefined} />
    </Screen>
  );
}

type DocKind = "spec" | "plan" | "tasks";
const STAGES = ["clarify", "spec", "plan", "tasks", "build", "verify", "ship", "done"];
const DOC_OF: Record<string, DocKind | undefined> = { spec: "spec", plan: "plan", tasks: "tasks" };
const STAGE_NAME: Record<string, string> = { clarify: "Clarify", spec: "Spec", plan: "Plan", tasks: "Task list", build: "Build", verify: "Verify", ship: "Ship", done: "Done" };

function Feature({ id, openAgent }: { id: number; openAgent?: (agentId: string) => void }) {
  const { s, blocked } = usable(useFoundry());
  // The stage tab you opened, kept only while the feature stays at the stage it was opened at: when a
  // stage completes, the page moves on to the next one.
  const [picked, setPicked] = useState<{ view: string; at: string } | null>(null);
  const c = useColors();
  if (!s) return blocked ?? <Loading />;
  const f = s.features.find((x) => x.id === id);
  if (!f) return <Page><T>No feature {id}.</T></Page>;
  const p = s.projects.find((x) => x.id === f.project_id)!;
  const row = (s.overview.rows as any[]).find((r) => r.id === id);
  const view = picked && picked.at === f.stage ? picked.view : f.stage;
  const current = view === f.stage;
  const building = ["build", "verify", "ship", "done"].includes(view);
  const doc = DOC_OF[view];
  const accent = c.accent;
  return (
    <Page crumbs={[{ label: "Foundry", onPress: () => go(SCREEN.home) }, { label: p.name, onPress: () => go(SCREEN.home, { project: p.key }) }, { label: f.title }]}>
      <PmTarget project={p.key} feature={String(f.id)} />
      <Header s={s} f={f} row={row} projectKey={p.key} />
      <Stages stage={f.stage} gaps={delivery(s, f).gaps} view={view} onPick={(v) => setPicked(v === f.stage ? null : { view: v, at: f.stage })} />
      {current ? <Working f={f} phase={row?.phase} asking={s.questions.some((x) => x.feature_id === f.id && !x.issue_key)} openAgent={openAgent} /> : null}
      <SpecChange s={s} f={f} />
      {current ? null : (
        <Row wrap>
          <T muted size={13}>An earlier stage, done.</T>
          <Pressable accessibilityRole="link" onPress={() => setPicked(null)} hitSlop={8}>
            <T size={13} style={{ color: accent }}>Back to {STAGE_NAME[f.stage]}</T>
          </Pressable>
        </Row>
      )}
      {/* Only the open stage's work: its main column and what it rests on beside it (stacked on a phone). */}
      <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 24, alignItems: "flex-start" }}>
        <View style={{ flexGrow: 3, flexShrink: 1, flexBasis: 460, minWidth: 0, gap: 20 }}>
          {current ? <NextForYou s={s} f={f} /> : null}
          {view === "clarify" && current ? <Questions s={s} f={f} /> : null}
          {doc ? <StageDoc s={s} f={f} kind={doc} phase={current ? row?.phase : null} /> : null}
          {view === "tasks" && !s.docs.some((d) => d.feature_id === f.id && d.kind === "tasks" && d.head_sha) ? <Proposal s={s} f={f} /> : null}
          {view === "build" ? <BuildSummary row={row} /> : null}
          {view === "build" ? <Tasks s={s} f={f} /> : null}
          {/* In Ship and Done the ship step leads: on a narrow window the side column falls below Verify's long list. */}
          {view === "ship" || view === "done" ? <ShipCard s={s} f={f} /> : null}
          {building && view !== "build" ? <VerifyCard s={s} f={f} /> : null}
        </View>
        <View style={{ flexGrow: 1, flexShrink: 1, flexBasis: 280, minWidth: 0, gap: 20 }}>
          {view === "clarify" || view === "spec" ? <YourRequest f={f} view={view} /> : null}
          {view === "plan" || view === "tasks" || view === "build" ? <Requirements s={s} f={f} /> : null}
          {view === "build" || view === "verify" ? <ShipCard s={s} f={f} /> : null}
          {building ? <MergeOrder s={s} f={f} /> : null}
        </View>
      </View>
    </Page>
  );
}

/** The first of the feature's tasks that waits on you, one tap away. */
function NextForYou({ s, f }: { s: State; f: any }) {
  const c = useColors();
  const mine = s.issues.filter((i) => i.feature_id === f.id && ["In_Review", "Awaiting_Human"].includes(i.status));
  const i = mine[0];
  if (!i) return null;
  const review = i.status === "In_Review";
  return (
    <Card style={{ borderColor: c.accent }}>
      <Row wrap>
        <KindTile icon={review ? "Eye" : "MessageCircleQuestion"} color={review ? c.accent : c.statusWarning} size={32} />
        <View style={{ flexGrow: 1, flexShrink: 1, flexBasis: 200 }}>
          <T bold>{i.title}</T>
          <T mono muted size={12}>{i.key}{mine.length > 1 ? ` · ${mine.length - 1} more below` : ""}</T>
        </View>
        <Btn label={review ? "Review" : "Answer"} icon={review ? "Eye" : "MessageCircleQuestion"} a11yLabel={review ? `Review ${i.key}` : `Answer ${i.key}`} kind="primary" onPress={() => go(SCREEN.issue, { key: i.key })} />
      </Row>
    </Card>
  );
}

const GRILL_NAME: Record<string, string> = { none: "None", light: "One round", normal: "Up to two rounds" };

/** What you asked for and how, while there is no spec to read it in yet. */
function YourRequest({ f, view }: { f: any; view: string }) {
  const c = useColors();
  if (!f.idea) return null;
  const facts: [string, string, string][] = [
    ["Flow", "Workflow", f.flow === "quick" ? "Quick" : "Standard"],
    ["Questions", "MessageCircleQuestion", GRILL_NAME[f.grill ?? "light"] ?? "One round"],
    ...(view === "clarify" && f.stage === "clarify" ? [["Next", "ArrowRight", "The project manager writes spec.md"] as [string, string, string]] : []),
  ];
  return (
    <Section title="Your request">
      <Card style={{ gap: 10 }}>
        <T size={13}>{f.idea}</T>
        <View style={{ gap: 6, borderTopWidth: 1, borderColor: c.border, paddingTop: 10 }}>
          {facts.map(([k, icon, v]) => (
            <View key={k} accessibilityLabel={`${k}: ${v}`} style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
              <Icon name={icon} size={14} color={c.foregroundMuted} />
              <T size={13} style={{ flex: 1 }}>{v}</T>
            </View>
          ))}
        </View>
      </Card>
    </Section>
  );
}

/** While a planning turn runs: what it is doing, since when, and a way to watch it. */
function Working({ f, phase, asking, openAgent }: { f: any; phase: any; asking: boolean; openAgent?: (agentId: string) => void }) {
  const c = useColors();
  // Its questions waiting on you say more than a spinner.
  if (phase?.state !== "drafting" || asking) return null;
  const what = `The project manager is writing ${phase.doc ? `${phase.doc}.md` : "the docs"}`;
  const then = f.stage === "clarify" && f.grill !== "none" ? "it may ask you Clarify questions first" : "approval opens when its turn ends";
  return (
    <View accessibilityRole="summary" accessibilityLiveRegion="polite" style={{ flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: 12, padding: 14, borderRadius: 8, borderWidth: 1, borderColor: c.accent, backgroundColor: c.surface1 }}>
      <ActivityIndicator size="small" color={c.accent} />
      <View style={{ flexGrow: 1, flexShrink: 1, flexBasis: 220, gap: 2 }}>
        <T bold>{what}</T>
        <T muted size={12}>Since {when(phase.since, "time")} · {then} · this view updates by itself</T>
      </View>
      {openAgent && f.planner_agent_id ? <Btn label="Watch it in Paseo" icon="Eye" onPress={() => openAgent(f.planner_agent_id)} /> : null}
    </View>
  );
}

/** From Build on: how far the feature is, by task status and requirement coverage. */
function BuildSummary({ row }: { row: any }) {
  const c = useColors();
  if (!row?.progress.total) return null;
  const sp = row.progress.split;
  // Each count after the mark its tasks wear in the list below.
  const legend: [string, number, string][] = [
    ["Done", sp.done, "Done"],
    ["In review", sp.in_review, "In_Review"],
    ["In progress", sp.in_progress, "In_Progress"],
    ["Waiting on you", sp.waiting, "Awaiting_Human"],
    ["Failed or blocked", sp.failed_or_blocked, "Failed"],
    ["Not started", sp.not_started, "Backlog"],
  ];
  return (
    <Card style={{ gap: 8 }}>
      <Row wrap>
        <T bold size={22}>{row.progress.percent ?? 0}%</T>
        <T muted size={13} style={{ flexGrow: 1 }}>{row.progress.done}/{row.progress.total} tasks</T>
        {row.coverage.total ? (
          <View accessibilityLabel={`${row.coverage.covered} of ${row.coverage.total} requirements covered`} style={{ flexDirection: "row", alignItems: "center", gap: 5 }}>
            <Icon name="ShieldCheck" size={14} color={c.foregroundMuted} />
            <T muted size={13}>{row.coverage.covered}/{row.coverage.total}</T>
          </View>
        ) : null}
      </Row>
      <Progress split={sp} total={row.progress.total} />
      <Row wrap gap={14}>
        {legend.filter(([, n]) => n).map(([label, n, status]) => (
          <View key={label} accessibilityLabel={`${label} ${n}`} style={{ flexDirection: "row", alignItems: "center", gap: 5 }}>
            <StatusMark status={status} />
            <T muted size={12}>{n}</T>
          </View>
        ))}
      </Row>
    </Card>
  );
}

/** The stages as a line of steps: done, the current one, and what's ahead. */
/**
 * The stage track, as tabs: a bar over each stage's name (done, current, ahead). The current stage is
 * open; a done one opens to look back at it; one ahead can't be opened yet.
 */
function Stages({ stage, gaps, view, onPick }: { stage: string; gaps: number; view: string; onPick: (stage: string) => void }) {
  const c = useColors();
  const idx = STAGES.indexOf(stage);
  return (
    <View accessibilityRole="tablist" accessibilityLabel="Stages" style={{ flexDirection: "row", gap: 6 }}>
      {STAGES.map((st, i) => {
        const done = i < idx || stage === "done";
        const now = i === idx;
        const open = st === view;
        // Verify that failed says so on its tab, as the design does.
        const failing = now && st === "verify" && gaps > 0;
        return (
          <Pressable
            key={st}
            accessibilityRole="tab"
            accessibilityLabel={STAGE_NAME[st]}
            accessibilityState={{ selected: open, disabled: i > idx }}
            disabled={i > idx}
            onPress={() => onPick(st)}
            hitSlop={{ top: 8, bottom: 8 }}
            style={{ flex: 1, minWidth: 0, gap: 6 }}
          >
            <View style={{ height: 4, borderRadius: 2, backgroundColor: failing ? c.statusDanger : now && stage !== "done" ? c.accent : done ? c.statusSuccess : c.border, opacity: done && !now ? 0.45 : 1 }} />
            <View style={{ flexDirection: "row", alignItems: "center", gap: 4, minWidth: 0 }}>
              {failing ? <Icon name="TriangleAlert" size={12} color={c.statusDanger} /> : done && !now ? <Icon name="Check" size={12} color={c.statusSuccess} /> : null}
              <Text numberOfLines={1} style={{ flexShrink: 1, fontSize: 12, color: open ? c.foreground : c.foregroundMuted, fontWeight: open ? "600" : "400", textDecorationLine: open && !now ? "underline" : "none" }}>
                {failing ? `${STAGE_NAME[st]} · ${plural(gaps, "gap")}` : STAGE_NAME[st]}
              </Text>
            </View>
          </Pressable>
        );
      })}
    </View>
  );
}

/**
 * A feature or slice whose branch moved outside Foundry: its tasks don't auto-start until you take the
 * branch as it is now, or put it back (BUGS S4).
 */
function HeldBranch({ hold, featureId, slice, branch }: { hold?: { key: string; value: string; head?: string | null }; featureId: number; slice?: number; branch?: string | null }) {
  const act = useAct();
  const c = useColors();
  if (!hold || hold.value !== "INTEGRATION_MOVED") return null;
  return (
    <Card tone="warning">
      <Row>
        <KindTile icon="GitBranch" color={c.statusWarning} size={30} />
        <T bold style={{ flex: 1 }}>Tasks are paused: {branch ?? "the branch"} changed outside Foundry</T>
      </Row>
      <T size={13}>
        Someone committed to it, reset it or left uncommitted changes{hold.head ? ` (it is at ${short(hold.head)} now)` : ""}. Foundry won't merge tasks into a branch it
        doesn't know. If the change is meant to stay, commit or discard any uncommitted changes, then adopt the current head. If not, put the branch back and Foundry carries on by itself.
      </T>
      {hold.head ? (
        <Row>
          <Btn
            label="Adopt current head"
            icon="Check"
            kind="primary"
            disabled={act.pending}
            onPress={() => void act.run("feature.adopt_head", { id: featureId, ...(slice ? { slice } : {}), head_sha: hold.head }, "Foundry took the branch as it is now")}
          />
        </Row>
      ) : null}
    </Card>
  );
}

function Header({ s, f, row, projectKey }: { s: State; f: any; row: any; projectKey: string }) {
  const act = useAct();
  const [cancelling, setCancelling] = useState(false);
  const [more, setMore] = useState(false);
  const c = useColors();
  const running = s.issues.filter((i) => i.feature_id === f.id && i.status === "In_Progress");
  const canCancel = f.status !== "cancelled" && f.stage !== "done";
  return (
    <View style={{ gap: 12 }}>
      <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 12, alignItems: "flex-start" }}>
        <View style={{ flexGrow: 1, flexShrink: 1, flexBasis: 260, gap: 4 }}>
          <Row wrap>
            <T bold size={24}>{f.title}</T>
            {f.flow === "quick" ? <Badge label="quick flow" tone="muted" /> : null}
            {f.stage === "done" ? <Badge label="done" tone="success" /> : null}
            {f.round > 1 ? <Badge label={`reopened · round ${f.round}`} tone="muted" /> : null}
            {f.spec_change_open ? <Badge label="spec changed" tone="warning" /> : null}
            {f.status !== "active" ? <Badge label={f.status} tone="warning" /> : null}
          </Row>
          {f.branch ? (
            <View style={{ flexDirection: "row", flexWrap: "wrap", columnGap: 14, rowGap: 2 }}>
              <Meta icon="GitBranch" label="Branch">{f.branch}</Meta>
              {f.head_sha ? <Meta icon="GitCommitHorizontal" label="Head">{short(f.head_sha)}</Meta> : null}
            </View>
          ) : null}
        </View>
        <Row wrap gap={6}>
          {f.status === "paused" ? <Btn label="Resume" icon="Play" kind="primary" onPress={() => void act.run("feature.resume", { id: f.id })} /> : null}
          {f.status === "active" && canCancel ? <Btn label="" icon="Pause" a11yLabel="Pause new tasks" onPress={() => void act.run("feature.pause", { id: f.id })} /> : null}
          {canCancel ? <Btn label="" icon={more ? "X" : "Ellipsis"} kind="text" a11yLabel={more ? "Close feature actions" : "More feature actions"} onPress={() => setMore(!more)} /> : null}
        </Row>
      </View>
      {more && canCancel ? (
        <Row wrap>
          <Btn label="Cancel feature" icon="Ban" kind="danger" onPress={() => setCancelling(true)} />
        </Row>
      ) : null}
      <FeatureMilestone s={s} f={f} />
      {f.planning_error ? (
        <Card tone="danger">
          <Row>
            <KindTile icon="CircleAlert" color={c.statusDanger} size={30} />
            <T style={{ flex: 1 }}>{f.planning_error}</T>
          </Row>
          <Row><Btn label="Retry the planning turn" icon="RefreshCw" kind="primary" onPress={() => void act.run("feature.retry", { id: f.id })} /></Row>
        </Card>
      ) : null}
      <HeldBranch hold={s.holds?.find((x) => x.key === `feature_hold:${f.id}`)} featureId={f.id} branch={f.branch} />
      {f.status === "paused" ? (
        // Pausing stops new tasks only: say so, and list what is still running (BUGS UX5).
        <Row>
        <Icon name="Pause" size={14} color={c.statusWarning} />
        <T muted size={13} style={{ flex: 1 }}>
          Paused: no new task starts and the feature doesn't move on to Verify or Ship.{" "}
          {running.length ? `Still running until they finish: ${running.map((i) => `${i.key} ${i.title}`).join(", ")}. Stop one from its task page.` : "Nothing of it is running."}
        </T>
        </Row>
      ) : null}
      {cancelling && f.status !== "cancelled" ? (
        // Cancelling can't be undone: say what it does and ask once more (BUGS UX6).
        <Card tone="danger">
          <T size={13}>Cancel {f.title}? No new task of it starts, and a planning turn in progress is stopped. Its branch, docs and tasks stay, but the feature can't be resumed.</T>
          <Row>
            <Btn label="Yes, cancel the feature" icon="X" kind="danger" disabled={act.pending} onPress={async () => (await act.run("feature.cancel", { id: f.id }, "Feature cancelled")) && setCancelling(false)} />
            <Btn label="Keep it" onPress={() => setCancelling(false)} />
          </Row>
        </Card>
      ) : null}
    </View>
  );
}

/** A mono value after a small icon: the branch, a commit. */
function Meta({ icon, label, children }: { icon: string; label: string; children: ReactNode }) {
  const c = useColors();
  return (
    <View accessibilityLabel={`${label} ${String(children)}`} style={{ flexDirection: "row", alignItems: "center", gap: 5 }}>
      <Icon name={icon} size={12} color={c.foregroundMuted} />
      <T mono muted size={12}>{children}</T>
    </View>
  );
}

function SpecChange({ s, f }: { s: State; f: any }) {
  const act = useAct();
  const c = useColors();
  if (!f.spec_change_open) return null;
  const spec = s.docs.find((d) => d.feature_id === f.id && d.kind === "spec");
  const change = s.proposals.find((p) => p.feature_id === f.id && p.kind === "change" && p.status === "proposed");
  const step = change ? "The project manager proposed one change set below. Approve it all or nothing." : spec?.status === "in_review" ? "Approve the changed spec below, then the project manager proposes a change set for the tasks." : "The project manager is restating the requirements.";
  return (
    <Card>
      <Row><KindTile icon="Pencil" color={c.statusWarning} /><Badge label="spec changed" tone="warning" /><T bold>A spec change is open</T></Row>
      <T size={13}>The plan and task list are stale and new tasks don't start until the change is settled. {step}</T>
      <Row><Btn label="Discard the change" icon="Undo2" onPress={() => void act.run("feature.discard_change", { id: f.id })} /></Row>
    </Card>
  );
}

function Questions({ s, f }: { s: State; f: any }) {
  const act = useAct();
  const c = useColors();
  const open = s.questions.filter((x) => x.feature_id === f.id && !x.issue_key);
  const [answers, setAnswers] = useState<Record<string, Answer>>({});
  if (!open.length) return null;
  const keyOf = (x: any) => x.qkey ?? String(x.id);
  const answered = open.filter((x) => answerText(answers[keyOf(x)] ?? {})).length;
  const defaulted = open.filter((x) => !answerText(answers[keyOf(x)] ?? {}) && x.recommended).length;
  const tally = [`${answered} answered`, ...(defaulted ? [`${defaulted} take${defaulted === 1 ? "s" : ""} the recommendation`] : [])].join(" · ");
  return (
    <View style={{ gap: 12 }}>
      <View style={{ flexDirection: "row", flexWrap: "wrap", alignItems: "center", columnGap: 10, rowGap: 2 }}>
        <KindTile icon="MessageCircleQuestion" color={c.statusWarning} />
        <T bold size={17}>The project manager has {plural(open.length, "question")}</T>
        <T muted size={13}>Blank takes the recommendation</T>
      </View>
      {open.map((x, n) => {
        const k = keyOf(x);
        const choices = parseJson<string[]>(x.choices, []);
        return (
          <Card key={x.id} style={{ gap: 10, padding: 16 }}>
            <View style={{ flexDirection: "row", gap: 10 }}>
              <View style={{ width: 20, height: 20, borderRadius: 6, alignItems: "center", justifyContent: "center", backgroundColor: c.surface2 }}>
                <T muted mono size={11}>{n + 1}</T>
              </View>
              <View style={{ flex: 1 }}><Markdown>{x.text}</Markdown></View>
            </View>
            <AnswerInput choices={choices} value={answers[k]} onChange={(v) => setAnswers((a) => ({ ...a, [k]: v }))} placeholder={x.recommended ? `Leave blank for the recommendation: ${x.recommended}` : "Your answer"} />
          </Card>
        );
      })}
      <View style={{ flexDirection: "row", alignItems: "center", gap: 12 }}>
        <T muted size={12} style={{ flex: 1 }}>{tally}</T>
        <Btn
          label="Send answers"
          icon="Send"
          kind="primary"
          disabled={act.pending}
          onPress={async () => {
            if (await act.run("feature.answer", { id: f.id, answers: Object.fromEntries(Object.entries(answers).map(([k, v]) => [k, answerText(v)]).filter(([, v]) => v)) })) setAnswers({});
          }}
        />
      </View>
    </View>
  );
}

/** The open stage's document, or what is happening to it while there is none yet. */
function StageDoc({ s, f, kind, phase }: { s: State; f: any; kind: DocKind; phase: any }) {
  const c = useColors();
  const d = s.docs.find((x) => x.feature_id === f.id && x.kind === kind && x.head_sha);
  if (d)
    return (
      <View style={{ gap: 10 }}>
        <Row>
          <Icon name="FileText" size={17} color={c.foregroundMuted} />
          <T bold size={17}>{kind === "tasks" && hasProposal(s, f) ? "Proposed tasks" : `${kind}.md`}</T>
          <Badge label={d.status.replace("_", " ")} tone={d.status === "approved" ? "success" : d.status === "in_review" ? "warning" : "muted"} />
        </Row>
        <DocView key={kind} s={s} f={f} kind={kind} body={kind === "tasks" && hasProposal(s, f) ? <Proposal s={s} f={f} embedded /> : undefined} />
      </View>
    );
  // The working card above says it is being written.
  if (phase?.state === "drafting") return null;
  return <Empty text={f.planning_error ? `The planning turn failed before writing ${kind}.md: retry it above.` : `No ${kind}.md yet.`} />;
}

function DocView({ s, f, kind, body }: { s: State; f: any; kind: DocKind; body?: ReactNode }) {
  const action = useRpc(actionRpc);
  const act = useAct();
  const toast = useToast();
  const d = s.docs.find((x) => x.feature_id === f.id && x.kind === kind)!;
  const doc = useQuery({ queryKey: ["foundry-doc", f.id, kind, d.head_sha], queryFn: () => action({ action: "feature.doc", args: { id: f.id, kind } }) as Promise<any> });
  const [mode, setMode] = useState<"read" | "revise" | "edit" | "comment" | "history">("read");
  const [note, setNote] = useState("");
  const comments = (s.comments ?? []).filter((c: any) => c.feature_id === f.id && c.doc === kind);
  const saved = comments.filter((c: any) => c.author === "you" && c.status === "saved");
  const pmOpen = comments.filter((c: any) => c.author === "pm" && c.status === "sent");
  const [picked, setPicked] = useState<number[] | null>(null);
  const chosen = picked ?? saved.map((c: any) => c.id);
  const [text, setText] = useState("");
  // The revision the edit started from, taken when you press Edit: the doc query re-keys when the
  // project manager writes a new one, and saving against that would replace it unseen (BUGS UI1).
  const [editBase, setEditBase] = useState("");
  const proposal = s.proposals.find((p) => p.feature_id === f.id && p.status === "proposed");
  const data = doc.data && !doc.data.error ? doc.data : null;
  // A refusal because the doc moved since you read it is shown here, with the doc read again (BUGS UX8).
  const [stale, setStale] = useState<string | null>(null);
  const approve = async () => {
    if (!data) return;
    const r =
      kind === "spec"
        ? await act.attempt("feature.approve_spec", { id: f.id, sha: data.sha })
        : kind === "plan"
          ? await act.attempt("feature.approve_plan", { id: f.id, sha: data.sha })
          : proposal
            ? await act.attempt("feature.approve_tasks", { id: f.id, proposal: proposal.id, sha: data.sha, ...(quick ? { spec_sha: docOf("spec")?.head_sha, plan_sha: docOf("plan")?.head_sha } : {}) })
            : {};
    if (r.error && /^STALE_|^PROPOSAL_CHANGED$/.test(r.error.code)) {
      setStale(r.error.message);
      void doc.refetch();
    } else if (r.error) toast.error(`${r.error.message} · ${r.error.code}`);
    else setStale(null);
  };
  // The Quick flow is approved once, at the task list, naming the spec and plan SHAs shown here too.
  const quick = f.flow === "quick" && !["build", "verify", "ship", "done"].includes(f.stage);
  const docOf = (k: DocKind) => s.docs.find((x) => x.feature_id === f.id && x.kind === k);
  const phase = (s.overview.rows as any[]).find((r) => r.id === f.id)?.phase;
  // A planning turn is running for this feature (the server has no planning_busy flag).
  const busy = phase?.state === "drafting";
  const canApprove = d.status === "in_review" && !busy && (kind !== "tasks" || (proposal && proposal.tasks_sha)) && (!quick || kind === "tasks");
  // No SHA on the button: the approval still names the revision shown and is refused if it moved.
  const approveLabel = quick ? "Approve spec, plan and tasks" : `Approve ${kind === "tasks" ? "the task list" : `the ${kind}`}`;
  const [more, setMore] = useState(false);
  const c = useColors();
  // While the project manager rewrites this doc, say so over it: what you read is about to change (BUGS UX12).
  const revising = phase?.state === "drafting" && (phase.doc === kind || phase.doc == null);
  return (
    <Card>
      {revising ? (
        <Card tone="warning">
          <T size={13}>Revising… {phaseText(phase)}. This view updates when the turn ends; approving waits until then.</T>
        </Card>
      ) : null}
      {mode === "edit" ? (
        <>
          <Field value={text} onChange={setText} multiline mono />
          <Row>
            <Btn
              label="Save edit"
              icon="Check"
              kind="primary"
              disabled={act.pending}
              onPress={async () => {
                const r = await act.attempt("feature.edit_doc", { id: f.id, kind, text, base_sha: editBase });
                if (r.error?.code === "STALE_EDIT") setStale(r.error.message);
                else if (r.error) toast.error(`${r.error.message} · ${r.error.code}`);
                else {
                  setStale(null);
                  setMode("read");
                }
              }}
            />
            <Btn
              label="Cancel"
              onPress={() => {
                setStale(null);
                setMode("read");
              }}
            />
          </Row>
          {stale ? (
            <Card tone="warning">
              <T size={13}>Not saved: {stale} The project manager wrote a newer revision while you edited. Copy your changes, cancel, and edit the new revision.</T>
            </Card>
          ) : null}
          <T muted size={12}>{EDIT_NOTE[f.stage] ?? "Editing an approved spec opens a spec change: the plan and tasks go stale until you approve a change set."}</T>
        </>
      ) : !data ? (
        queryError(doc) ? <Failed error={queryError(doc)} what={`${kind}.md`} onRetry={() => void doc.refetch()} /> : <Loading />
      ) : mode === "comment" ? (
        <DocLines f={f} kind={kind} sha={data.sha} text={data.text} comments={comments} />
      ) : mode === "history" ? (
        <History f={f} kind={kind} headSha={d.head_sha} />
      ) : body ? (
        // The task list reads as the proposed tasks you act on, not the markdown Foundry writes from them.
        body
      ) : (
        <Markdown>{data.text || "_Empty._"}</Markdown>
      )}
      {comments.length && mode !== "comment" ? <CommentList comments={comments} headSha={d.head_sha} /> : null}
      {mode === "revise" ? (
        <>
          {saved.length ? (
            <>
              <T muted size={13}>Comments to send with it:</T>
              {saved.map((c: any) => {
                const on = chosen.includes(c.id);
                return (
                  <Row key={c.id} wrap>
                    <Btn label={on ? "Send" : "Don't send"} icon={on ? "Check" : undefined} onPress={() => setPicked(on ? chosen.filter((x: number) => x !== c.id) : [...chosen, c.id])} />
                    <T size={13}>line {c.line}: {c.body}</T>
                  </Row>
                );
              })}
            </>
          ) : null}
          <Field value={note} onChange={setNote} placeholder={`What should change in ${kind}.md?`} multiline />
          <Row>
            <Btn
              icon="Send"
              label={chosen.length ? `Send revision request with ${chosen.length} comment${chosen.length === 1 ? "" : "s"}` : "Send revision request"}
              kind="primary"
              disabled={(!note.trim() && !chosen.length) || act.pending}
              onPress={async () => {
                if (await act.run("feature.revise", { id: f.id, kind, note, comments: chosen })) {
                  setNote("");
                  setPicked(null);
                  setMode("read");
                }
              }}
            />
            <Btn label="Cancel" onPress={() => setMode("read")} />
          </Row>
        </>
      ) : null}
      {mode === "read" && stale ? (
        <Card tone="warning">
          <T size={13}>Not approved: {stale} It has been read again above; check it, then approve.</T>
        </Card>
      ) : null}
      {mode === "read" ? (
        <Row wrap>
          {d.status === "in_review" && (!quick || kind === "tasks") ? <Btn label={approveLabel} icon="Check" kind="primary" disabled={!canApprove || !data || act.pending} onPress={() => void approve()} /> : null}
          {d.status === "in_review" && canApprove && (saved.length || pmOpen.length) ? (
            <Row gap={6}>
              <Icon name="MessageSquareWarning" size={14} color={c.statusWarning} />
              <T muted size={12}>
                {[saved.length ? `${saved.length} comment${saved.length === 1 ? "" : "s"} not sent yet` : "", pmOpen.length ? `${pmOpen.length} from the project manager not resolved` : ""].filter(Boolean).join(", ")}. Approving leaves them open.
              </T>
            </Row>
          ) : null}
          {d.status === "in_review" && quick && kind !== "tasks" ? <T muted size={12}>Quick flow: you approve the spec, plan and tasks together on tasks.md.</T> : null}
          {d.status === "in_review" ? <Btn label="Revise" icon="RotateCcw" a11yLabel="Request a revision" onPress={() => setMode("revise")} /> : null}
          {data && saved.length ? <Btn label={`${saved.length} not sent yet`} icon="MessageSquarePlus" a11yLabel={`Comment on lines (${saved.length} not sent yet)`} onPress={() => setMode("comment")} /> : null}
          <Btn label="" icon={more ? "X" : "Ellipsis"} kind="text" a11yLabel={more ? "Fewer document actions" : "More document actions"} onPress={() => setMore(!more)} />
        </Row>
      ) : null}
      {mode === "read" && more ? (
        <Row wrap>
          {data && !saved.length ? <Btn label="Comment on lines" icon="MessageSquarePlus" onPress={() => setMode("comment")} /> : null}
          <Btn label="Revisions" icon="History" onPress={() => setMode("history")} />
          {data && f.status !== "cancelled" && (kind === "spec" || (kind === "plan" && ["plan", "tasks"].includes(f.stage))) ? (
            <Btn
              label="Edit"
              icon="Pencil"
              // Not while the project manager is writing this feature's docs: wait for its revision.
              disabled={busy}
              onPress={() => {
                setText(data.text);
                setEditBase(data.sha);
                setStale(null);
                setMode("edit");
              }}
            />
          ) : null}
        </Row>
      ) : null}
      {mode === "comment" || mode === "history" ? (
        <Row>
          {mode === "comment" && saved.length && d.status === "in_review" ? <Btn label="Send them as a revision request" icon="Send" kind="primary" onPress={() => setMode("revise")} /> : null}
          <Btn label="Back to the doc" icon="ArrowLeft" onPress={() => setMode("read")} />
        </Row>
      ) : null}
      {busy && d.status === "in_review" ? <T muted size={12}>The project manager is still working; approval opens when its turn ends.</T> : null}
    </Card>
  );
}

/** The doc as numbered lines: tap a line to comment on it. Comments are saved, not sent, until a revision request takes them. */
/** What saving an edit does, by stage. */
const EDIT_NOTE: Record<string, string> = {
  verify: "Saving opens a spec change. Verify waits until you approve its change set; then the feature goes back to Build if tasks changed, else straight to Verify.",
  ship: "Saving opens a spec change. Prepare and Accept wait until you approve its change set; an open PR stays open and gets the new commits.",
  done: "This feature has shipped. Saving reopens it: a new branch is cut from base, the feature goes back to Spec, and only what changed becomes new tasks. Discarding the change puts it back to Done.",
};

function DocLines({ f, kind, sha, text, comments }: { f: any; kind: DocKind; sha: string; text: string; comments: any[] }) {
  const c = useColors();
  const act = useAct();
  const [line, setLine] = useState<number | null>(null);
  const [body, setBody] = useState("");
  const onLine = (n: number) => comments.filter((x) => x.line === n && x.sha === sha);
  return (
    <View style={{ borderColor: c.border, borderWidth: 1, borderRadius: 6, padding: 6 }}>
      {text.split("\n").map((l, i) => {
        const n = i + 1;
        const here = onLine(n);
        return (
          <View key={n}>
            <Pressable onPress={() => setLine(line === n ? null : n)} style={{ flexDirection: "row", gap: 8, backgroundColor: line === n ? c.surface2 : here.length ? c.surface0 : "transparent" }}>
              <Text style={{ color: c.foregroundMuted, fontFamily: "monospace", fontSize: 12, width: 32, textAlign: "right" }}>{n}</Text>
              <Text selectable style={{ color: c.foreground, fontFamily: "monospace", fontSize: 12, flex: 1 }}>{l || " "}</Text>
              {here.length ? <View accessibilityLabel={plural(here.length, "comment")} style={{ paddingRight: 4, justifyContent: "center" }}><Icon name="MessageSquare" size={12} color={c.accent} /></View> : null}
            </Pressable>
            {here.map((x) => (
              <CommentRow key={x.id} c={x} />
            ))}
            {line === n ? (
              <View style={{ paddingLeft: 40, paddingVertical: 4, gap: 4 }}>
                <Field value={body} onChange={setBody} placeholder={`Comment on line ${n}`} multiline />
                <Row>
                  <Btn
                    label="Save comment"
                    icon="Check"
                    kind="primary"
                    disabled={!body.trim() || act.pending}
                    onPress={async () => {
                      if (await act.run("feature.comment", { id: f.id, kind, sha, line: n, body }, "Comment saved, not sent yet")) {
                        setBody("");
                        setLine(null);
                      }
                    }}
                  />
                  <Btn label="Cancel" onPress={() => setLine(null)} />
                </Row>
              </View>
            ) : null}
          </View>
        );
      })}
    </View>
  );
}

function CommentRow({ c }: { c: any }) {
  const act = useAct();
  const who = c.author === "pm" ? "Project manager" : "You";
  const state = c.status === "resolved" ? " · resolved" : c.author === "pm" ? "" : c.status === "saved" ? " · not sent yet" : " · sent";
  return (
    <View style={{ paddingLeft: 40, paddingVertical: 2 }}>
      <Row wrap>
        <Badge label={`${who}${state}`} tone={c.status === "resolved" ? "muted" : c.author === "pm" ? "info" : c.status === "saved" ? "warning" : "muted"} />
        <View style={{ flexShrink: 1, flexGrow: 1, flexBasis: 200, opacity: c.status === "resolved" ? 0.6 : 1 }}><Markdown>{c.body}</Markdown></View>
        {c.author === "you" && c.status === "saved" ? <Btn label="" icon="Trash2" kind="text" a11yLabel="Delete" onPress={() => void act.run("feature.delete_comment", { comment: c.id })} /> : null}
        {c.status === "sent" ? <Btn label="" icon="Check" kind="text" a11yLabel="Resolve" onPress={() => void act.run("feature.resolve_comment", { comment: c.id })} /> : null}
      </Row>
    </View>
  );
}

function CommentList({ comments, headSha }: { comments: any[]; headSha: string }) {
  const open = comments.filter((c) => c.status !== "resolved");
  const [all, setAll] = useState(false);
  const shown = all ? comments : open;
  return (
    <>
      <Row wrap>
        <T bold size={13}>Comments ({open.length} open)</T>
        {comments.length > open.length ? <Btn label={all ? "Hide resolved" : `Show ${comments.length - open.length} resolved`} onPress={() => setAll(!all)} /> : null}
      </Row>
      {shown.map((c) => (
        <View key={c.id}>
          <T muted size={12} mono>
            line {c.line}{c.sha === headSha ? "" : ` of an earlier revision (${short(c.sha)}), since changed`}: {c.quote.trim() || "(blank line)"}
          </T>
          <CommentRow c={c} />
        </View>
      ))}
    </>
  );
}

/** Every revision of the doc, with the diff between any two (older first). */
function History({ f, kind, headSha }: { f: any; kind: DocKind; headSha: string }) {
  const c = useColors();
  const action = useRpc(actionRpc);
  const revs = useQuery({ queryKey: ["foundry-revisions", f.id, kind, headSha], queryFn: () => action({ action: "feature.revisions", args: { id: f.id, kind } }) as Promise<any> });
  const list: any[] = revs.data?.revisions ?? [];
  const [from, setFrom] = useState<string | null>(null);
  const [to, setTo] = useState<string | null>(null);
  const a = from ?? list[1]?.sha ?? null;
  const b = to ?? list[0]?.sha ?? null;
  const diff = useQuery({
    queryKey: ["foundry-doc-diff", f.id, kind, a, b],
    enabled: !!a && !!b && a !== b,
    queryFn: () => action({ action: "feature.doc_diff", args: { id: f.id, kind, from: a, to: b } }) as Promise<any>,
  });
  if (queryError(revs)) return <Failed error={queryError(revs)} what="the revisions" onRetry={() => void revs.refetch()} />;
  if (!revs.data) return <Loading />;
  if (list.length < 2) return <T muted>Only one revision so far.</T>;
  return (
    <>
      <T muted size={12}>Showing what changed from ● from to ● to. A revision can't be both ends.</T>
      {list.map((r) => (
        <Row key={r.sha} wrap>
          <Btn label={r.sha === a ? "● from" : "from"} disabled={r.sha === b} onPress={() => setFrom(r.sha)} />
          <Btn label={r.sha === b ? "● to" : "to"} disabled={r.sha === a} onPress={() => setTo(r.sha)} />
          <Icon name="GitCommitHorizontal" size={12} color={c.foregroundMuted} />
          <T mono size={12}>{short(r.sha)}</T>
          <T size={13}>{r.author}</T>
          <T muted size={12}>{r.subject}</T>
          {r.approved ? <Badge label="approved" tone="success" /> : null}
          {r.head ? <Badge label="current" tone="info" /> : null}
        </Row>
      ))}
      {a === b ? <T muted>Pick two different revisions.</T> : queryError(diff) ? <Failed error={queryError(diff)} what="the diff" onRetry={() => void diff.refetch()} /> : diff.data?.diff !== undefined ? <DiffLines diff={diff.data.diff || "(no change)"} /> : <Loading />}
    </>
  );
}

/** Each requirement with the tasks that cover it: coverage while tasks are proposed, their status after. */
function Requirements({ s, f }: { s: State; f: any }) {
  const c = useColors();
  const reqs = s.requirements.filter((r) => r.feature_id === f.id);
  // During Clarify and Spec the spec beside it lists them already.
  if (!reqs.length || ["clarify", "spec"].includes(f.stage)) return null;
  const issues = s.issues.filter((i) => i.feature_id === f.id && i.status !== "Cancelled");
  const proposed = parseJson<any[]>(s.proposals.find((x) => x.feature_id === f.id && x.status === "proposed")?.tasks, []);
  return (
    <Section title={proposed.length && !issues.length ? "Requirement coverage" : "Requirements"}>
      <Card style={{ padding: 0, gap: 0 }}>
        {reqs.map((r) => {
          const covering = issues.filter((i) => parseJson<string[]>(i.requirement_refs, []).includes(r.ref));
          const planned = proposed.filter((t) => (t.requirement_refs ?? []).includes(r.ref)).length;
          return (
            <View key={r.ref} style={{ padding: 10, gap: 4, borderTopWidth: 1, borderColor: c.border, marginTop: -1 }}>
              <Row wrap>
                <T mono muted size={12}>{r.ref}</T>
                <T size={13}>{r.title}</T>
              </Row>
              <Row wrap gap={6}>
                {covering.length
                  ? covering.map((i) => (
                      <View key={i.key} accessibilityLabel={`${i.key} ${i.status.replace("_", " ")}`} style={{ flexDirection: "row", alignItems: "center", gap: 5 }}>
                        <StatusMark status={i.status} />
                        <T mono muted size={12}>{i.key}</T>
                      </View>
                    ))
                  : proposed.length
                    ? <T muted size={12}>{planned ? `${planned} proposed task${planned === 1 ? "" : "s"}` : "No task covers it"}</T>
                    : null}
              </Row>
            </View>
          );
        })}
      </Card>
    </Section>
  );
}

const TAG_TONE: Record<string, "muted" | "success" | "warning" | "danger" | "info"> = { keep: "muted", update: "info", new: "success", cancel: "danger", flag: "warning", followup: "info", removal: "warning" };

const hasProposal = (s: State, f: any) => s.proposals.some((x) => x.feature_id === f.id && x.status === "proposed");

function Proposal({ s, f, embedded }: { s: State; f: any; embedded?: boolean }) {
  const act = useAct();
  const c = useColors();
  const p = s.proposals.find((x) => x.feature_id === f.id && x.status === "proposed");
  if (!p) return null;
  const tasks = parseJson<any[]>(p.tasks, []);
  const result = parseJson<any>(p.result, {});
  const cut = parseJson<string[]>(p.cut, []);
  const change = p.kind === "change";
  const editable = !change && f.stage === "tasks";
  // The task list grouped by slice, in merge order (a change set is one list).
  const declared = parseJson<any[]>(p.slices, []);
  const slices: any[] = change ? [] : declared.length ? [...declared].sort((a, b) => a.n - b.n) : [{ n: 1, title: f.title }];
  const groups = change ? [{ sl: null as any, list: tasks }] : slices.map((sl) => ({ sl, list: tasks.filter((t) => (t.slice ?? 1) === sl.n) }));
  return (
    <Section title={embedded ? "" : change ? "Change set (approve it on the task list)" : "Proposed tasks (approve them on the task list)"}>
      {(result.warnings ?? []).map((w: string, i: number) => (
        <Row key={i}>
          <Icon name="TriangleAlert" size={14} color={c.statusWarning} />
          <T size={13} style={{ flex: 1 }}>{w}</T>
        </Row>
      ))}
      {groups.map(({ sl, list }) => (
        <View key={sl?.n ?? 0} style={{ gap: 8 }}>
          {sl && slices.length > 1 ? (
            <Card>
              <Row wrap>
                <Icon name="Layers" size={15} color={c.foregroundMuted} />
                <T bold style={{ flexGrow: 1 }}>{sl.title}</T>
                <View accessibilityLabel={sl.n === 1 ? "Merges first" : `Merges after slice ${sl.n - 1}`} style={{ flexDirection: "row", alignItems: "center", gap: 4 }}>
                  <Icon name="GitPullRequest" size={13} color={c.foregroundMuted} />
                  <T muted size={12}>{sl.n} of {slices.length}</T>
                </View>
              </Row>
              {sl.goal ? <T muted size={13}>{sl.goal}</T> : null}
              {editable ? (
                <Row wrap>
                  {sl.n > 1 ? <Btn label="" icon="ArrowUp" kind="text" a11yLabel="Move earlier" onPress={() => void act.run("feature.edit_slices", { id: f.id, op: { kind: "move_slice", from: sl.n, to: sl.n - 1 } })} /> : null}
                  {sl.n > 1 ? <Btn label="" icon="GitMerge" kind="text" a11yLabel={`Merge into slice ${sl.n - 1}`} onPress={() => void act.run("feature.edit_slices", { id: f.id, op: { kind: "merge", from: sl.n, into: sl.n - 1 } })} /> : null}
                </Row>
              ) : null}
            </Card>
          ) : null}
      {list.map((t, i) => {
        const id = t.issue ?? t.ref;
        const isCut = cut.includes(t.ref);
        const issue = t.issue ? s.issues.find((x) => x.key === t.issue) : undefined;
        // The version approving pins it to: the loop's latest.
        const loopV = (name: string) => {
          const v = ((s as any).loop_versions ?? []).find((x: any) => x.project_id === f.project_id && x.name === name);
          return v ? ` v${v.n}` : "";
        };
        return (
          <Card key={i} style={{ opacity: isCut ? 0.5 : 1, marginLeft: slices.length > 1 ? 16 : 0 }}>
            <Row wrap>
              {t.tag ? <Badge label={t.tag} tone={TAG_TONE[t.tag]} /> : null}
              {issue ? <StatusMark status={issue.status} /> : null}
              <T bold>{id}</T>
              <T>{t.title || issue?.title || ""}</T>
              {t.size ? <Badge label={t.size} /> : null}
              {t.loop ? <Badge label={`${t.loop} loop${loopV(t.loop)}`} tone="muted" /> : null}
              {isCut ? <Badge label="cut" tone="warning" /> : null}
            </Row>
            {t.description ? <Markdown>{t.description}</Markdown> : null}
            <View style={{ flexDirection: "row", flexWrap: "wrap", columnGap: 12 }}>
              {(t.requirement_refs ?? []).length ? <Meta icon="ShieldCheck" label="Covers">{(t.requirement_refs ?? []).join(", ")}</Meta> : null}
              {(t.depends_on ?? []).length ? <Meta icon="ArrowRight" label="After">{(t.depends_on ?? []).map((d: any) => d.ref).join(", ")}</Meta> : null}
            </View>
            {editable ? (
              <Row wrap>
                <Btn label="" icon={isCut ? "Undo2" : "Scissors"} kind="text" a11yLabel={isCut ? "Put back" : "Cut"} onPress={() => void act.run("feature.cut_task", { id: f.id, ref: t.ref, cut: !isCut })} />
                <LoopPick projectId={f.project_id} value={t.loop} onChange={(loop) => void act.run("feature.edit_slices", { id: f.id, op: { kind: "set_loop", ref: t.ref, loop } })} />
                {[...slices.map((x) => x.n), slices.length + 1]
                  .filter((n) => n !== (t.slice ?? 1))
                  .map((n) => (
                    <Btn key={n} label={n > slices.length ? "Move to a new slice" : `Move to slice ${n}`} onPress={() => void act.run("feature.edit_slices", { id: f.id, op: { kind: "move_task", ref: t.ref, slice: n } })} />
                  ))}
              </Row>
            ) : null}
          </Card>
        );
      })}
        </View>
      ))}
    </Section>
  );
}

const SLICE_STATUS: Record<string, string> = { planned: "Planned", building: "Building", verify: "Verify", ship: "Ship", shipped: "Shipped", cancelled: "Cancelled" };

function Tasks({ s, f }: { s: State; f: any }) {
  const c = useColors();
  const issues = s.issues.filter((i) => i.feature_id === f.id);
  if (!issues.length) return null;
  const slices = (s.slices ?? []).filter((x: any) => x.feature_id === f.id);
  // One group per slice, in merge order; tasks with no slice (from before slices) form one group.
  const groups = slices.length > 1 ? slices.map((sl: any) => ({ sl, list: issues.filter((i) => i.slice_id === sl.id) })) : [{ sl: null as any, list: issues }];
  const line = { padding: 12, gap: 4, borderTopWidth: 1, borderColor: c.border, marginTop: -1 } as const;
  return (
    <Section title={`Tasks (${issues.length})`}>
      <Card style={{ padding: 0, gap: 0 }}>
        {groups.map(({ sl, list }) => (
          <View key={sl?.id ?? 0}>
            {sl ? (
              <View style={{ ...line, backgroundColor: c.surface2 }}>
                <Row wrap>
                  <View accessibilityLabel={`Slice ${sl.n}, ${SLICE_STATUS[sl.status] ?? sl.status}`}>
                    <Icon name={sl.status === "shipped" ? "GitMerge" : "Layers"} size={14} color={sl.status === "shipped" ? c.statusSuccess : sl.status === "planned" ? c.foregroundMuted : c.accent} />
                  </View>
                  <T bold size={13} style={{ flexGrow: 1, flexShrink: 1 }}>{sl.title}</T>
                  <T muted size={12}>{list.filter((i) => i.status === "Done").length}/{list.length}</T>
                </Row>
              </View>
            ) : null}
            {list.map((i) => (
              <Pressable key={i.key} accessibilityRole="link" onPress={() => go(SCREEN.issue, { key: i.key })} style={line}>
                <Row wrap>
                  <StatusMark status={i.status} />
                  <T mono muted size={12} style={{ width: 52 }}>{i.key}</T>
                  <T size={13} style={{ flexGrow: 1, flexShrink: 1, flexBasis: 160 }}>{i.title}</T>
                  {i.flag ? <Badge label={i.flag} tone="warning" /> : null}
                  <SupervisionBadges issue={i} attempt={s.attempts.find((a: any) => a.issue_key === i.key)} />
                  {i.status === "In_Review" ? <Icon name="Eye" size={16} color={c.accent} /> : null}
                </Row>
                {i.reason ? (
                  <View style={{ flexDirection: "row", gap: 6, paddingLeft: 24 }}>
                    <Icon name="TriangleAlert" size={12} color={i.status === "Failed" ? c.statusDanger : c.foregroundMuted} />
                    <T muted size={12} style={{ flex: 1 }}>{i.reason}</T>
                  </View>
                ) : null}
              </Pressable>
            ))}
          </View>
        ))}
      </Card>
    </Section>
  );
}

/**
 * The merge order: every slice of the feature in the order it merges, where it stands, its Verify and
 * its PR. The front's Ship actions are in Verify and Ship below; a slice behind it has its own here.
 */
function MergeOrder({ s, f }: { s: State; f: any }) {
  const act = useAct();
  const c = useColors();
  const slices = (s.slices ?? []).filter((x: any) => x.feature_id === f.id);
  if (slices.length < 2) return null;
  const front = slices.find((x: any) => x.status !== "shipped" && x.status !== "cancelled");
  const issues = s.issues.filter((i) => i.feature_id === f.id);
  return (
    <Section title="Merge order">
      <T muted size={12}>Each slice ships as its own PR, in this order. The next slice builds on top of the front while the front is in Ship.</T>
      {slices.map((sl: any, idx: number) => {
        const isFront = sl.id === front?.id;
        const key = isFront ? `ship:${f.id}` : `ship:slice:${sl.id}`;
        const ship = parseJson<any>(s.ships.find((x) => x.key === key)?.value, null);
        const v = s.verifications.find((x) => x.feature_id === f.id && x.slice_id === sl.id);
        const hold = s.holds?.find((x) => x.key === `slice_hold:${sl.id}`);
        const list = issues.filter((i) => (i.slice_id ?? front?.id) === sl.id);
        const before = slices[idx - 1];
        const active = ["building", "verify", "ship"].includes(sl.status);
        const args = { id: f.id, slice: sl.id };
        return (
          <Card key={sl.id}>
            <Row wrap>
              <Icon name={sl.status === "shipped" ? "GitMerge" : "Layers"} size={15} color={sl.status === "shipped" ? c.statusSuccess : c.foregroundMuted} />
              <T bold>{sl.n}. {sl.title}</T>
              <Badge label={SLICE_STATUS[sl.status] ?? sl.status} tone={sl.status === "shipped" ? "success" : sl.status === "planned" ? "muted" : "info"} />
              {isFront ? <Badge label="front" tone="info" /> : null}
              {hold && hold.value !== "INTEGRATION_MOVED" ? <Badge label={hold.value === "MERGE_CONFLICT" ? "held: conflicts with the slice before" : `held: ${hold.value}`} tone="warning" /> : null}
              {v ? <Badge label={v.status === "running" ? "Verify running" : v.status === "passed" ? "verified" : `Verify: ${v.failure}`} tone={v.status === "passed" ? "success" : v.status === "failed" ? "warning" : "info"} /> : null}
              {ship?.pr ? <Btn label={`#${ship.pr.number}`} icon="GitPullRequest" a11yLabel={`PR #${ship.pr.number}`} onPress={() => void openExternalUrl(ship.pr.url)} /> : ship ? <Badge label={`local merge prepared at ${short(ship.sha)}`} tone="muted" /> : null}
            </Row>
            <T muted size={12}>
              {list.filter((i) => i.status === "Done").length} of {list.length} tasks done
              {sl.branch ? ` · on ${sl.branch}` : ""}
              {sl.status === "shipped" ? ` · shipped${sl.shipped_sha ? ` at ${short(sl.shipped_sha)}` : ""}` : !before || before.status === "shipped" ? " · merges next" : ` · merges after slice ${before.n}${ship?.pr ? ` (its PR targets slice ${before.n}'s branch until then)` : ""}`}
              {sl.status === "planned" ? ` · starts when slice ${sl.n - 1} reaches Ship` : ""}
            </T>
            {!isFront ? <HeldBranch hold={hold} featureId={f.id} slice={sl.id} branch={sl.branch} /> : null}
            {active && !isFront && !f.spec_change_open ? (
              <Row wrap>
                {sl.status === "verify" && v?.status === "failed" ? <ConfirmBtn label="Ship with the gaps" kind="secondary" question={`Move slice ${sl.n} on to Ship although Verify failed? The gaps are recorded with it.`} confirmLabel="Yes, ship with the gaps" disabled={act.pending} onConfirm={() => act.run("feature.ship_with_gaps", args)} /> : null}
                {(sl.status === "verify" || (sl.status === "ship" && !ship?.pr)) && v?.status !== "running" ? <Btn label="" icon="RotateCcw" a11yLabel="Run Verify again" onPress={() => void act.run("feature.verify", { ...args, force: true })} /> : null}
                {sl.status === "ship" && !ship ? <Btn label="Prepare its ship" icon="Rocket" kind="primary" disabled={act.pending} onPress={() => void act.run("feature.prepare_ship", args)} /> : null}
                {sl.status === "ship" && ship ? <T muted size={12}>Ships once slice {front?.n} has merged.</T> : null}
              </Row>
            ) : null}
          </Card>
        );
      })}
    </Section>
  );
}

/** What Verify and Ship read: the front slice (the feature's own branch), its Verify, the prepared ship. */
function delivery(s: State, f: any) {
  // This follows the front slice; slices behind it show in the merge order.
  const front = (s.slices ?? []).filter((x: any) => x.feature_id === f.id && x.status !== "shipped" && x.status !== "cancelled").sort((a: any, b: any) => a.n - b.n)[0];
  const slice = front ? { slice: front.id } : {};
  const v = s.verifications.find((x) => x.feature_id === f.id && (!front || x.slice_id == null || x.slice_id === front.id));
  const ship = parseJson<any>(s.ships.find((x) => x.key === `ship:${f.id}`)?.value, null);
  const project = s.projects.find((x) => x.id === f.project_id);
  const checks = parseJson<any[]>(v?.checks, []);
  const reqs = parseJson<any[]>(v?.requirements, []);
  const gaps = v?.status === "failed" ? checks.filter((c) => c.status !== "passed").length + reqs.filter((r) => !r.passed).length : 0;
  return { slice, v, ship, project, checks, reqs, gaps };
}

/** Verify's result as the design draws it: checks and requirements ticked or crossed, then what to do. */
function VerifyCard({ s, f }: { s: State; f: any }) {
  const act = useAct();
  const c = useColors();
  const { slice, v, ship, checks, reqs, gaps } = delivery(s, f);
  const [form, setForm] = useState<{ title: string; description: string; refs: string } | null>(null);
  const failed = v?.status === "failed";
  const title = !v ? "Verify hasn't run yet" : v.status === "running" ? "Verify is running" : failed ? (gaps ? `Verify found ${plural(gaps, "gap")}` : "Verify failed") : "Verify passed";
  const label = (text: string) => <Text style={{ color: c.foregroundMuted, fontSize: 11, fontWeight: "600", letterSpacing: 0.6, textTransform: "uppercase", paddingHorizontal: 16, paddingVertical: 8, borderTopWidth: 1, borderColor: c.border }}>{text}</Text>;
  const mark = (ok: boolean) => <View accessibilityLabel={ok ? "passed" : "not met"} style={{ paddingTop: 2 }}><StatusMark status={ok ? "Done" : "Failed"} /></View>;
  const line = (bad: boolean) => ({ flexDirection: "row" as const, gap: 10, paddingHorizontal: 16, paddingVertical: 10, borderTopWidth: 1, borderColor: c.border, backgroundColor: bad ? c.surface2 : "transparent" });
  const canAct = !f.spec_change_open;
  return (
    <View style={{ gap: 12 }}>
      <View style={{ borderWidth: 1, borderRadius: 12, borderColor: failed ? c.statusDanger : c.border, backgroundColor: c.surface1, overflow: "hidden" }}>
        <View style={{ flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: 10, padding: 14, paddingHorizontal: 16 }}>
          <KindTile icon="ShieldCheck" color={failed ? c.statusDanger : v?.status === "passed" ? c.statusSuccess : c.foregroundMuted} />
          <T bold size={16} style={{ flexGrow: 1 }}>{title}</T>
          {v?.head_sha ? <Meta icon="GitCommitHorizontal" label="On">{short(v.head_sha)}</Meta> : null}
          {v ? <Badge label={v.status} tone={v.status === "passed" ? "success" : v.status === "running" ? "info" : "danger"} /> : null}
          {v?.failure ? <Badge label={v.failure} tone="danger" /> : null}
        </View>
        {!v ? <T muted size={13} style={{ paddingHorizontal: 16, paddingBottom: 14 }}>Verify runs when every task is Done.</T> : null}
        {checks.length ? label("Checks") : null}
        {checks.map((x, i) => (
          <View key={`c${i}`} style={line(x.status !== "passed")}>
            {mark(x.status === "passed")}
            <View style={{ flex: 1, gap: 2 }}>
              <T mono size={12}>{x.name}</T>
              {x.status !== "passed" && x.tail ? <T mono muted size={11}>{String(x.tail).slice(-300)}</T> : null}
            </View>
          </View>
        ))}
        {reqs.length ? label("Requirements") : null}
        {reqs.map((r, i) => (
          <View key={`r${i}`} style={line(!r.passed)}>
            {mark(r.passed)}
            <View style={{ flex: 1 }}><Markdown>{`**${r.requirement_ref}** ${r.evidence ?? ""}`}</Markdown></View>
          </View>
        ))}
        {canAct && v && v.status !== "running" && (f.stage === "verify" || (f.stage === "ship" && !ship?.pr)) ? (
          <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8, padding: 14, paddingHorizontal: 16, borderTopWidth: 1, borderColor: c.border }}>
            {f.stage === "verify" && failed ? <Btn label={gaps === 1 ? "Task for the gap" : "Task for a gap"} icon="Plus" a11yLabel={gaps === 1 ? "Turn the gap into a task" : "Turn a gap into a task"} kind="primary" onPress={() => setForm({ title: "", description: "", refs: reqs.filter((r) => !r.passed).map((r) => r.requirement_ref).join(", ") })} /> : null}
            <Btn label="" icon="RotateCcw" a11yLabel="Run Verify again" onPress={() => void act.run("feature.verify", { id: f.id, ...slice, force: true })} />
            <View style={{ flexGrow: 1 }} />
            {f.stage === "verify" && failed ? <ConfirmBtn label={gaps === 1 ? "Ship with the gap" : "Ship with the gaps"} icon="Rocket" kind="secondary" question={`Move ${f.title} on to Ship although Verify failed? The gaps are recorded with it.`} confirmLabel="Yes, ship with the gaps" disabled={act.pending} onConfirm={() => act.run("feature.ship_with_gaps", { id: f.id, ...slice })} /> : null}
          </View>
        ) : null}
      </View>
      {f.spec_change_open ? <T muted size={13}>The spec changed: Verify and Ship wait for its change set.</T> : null}
      {form ? (
        <Card>
          <T bold>New task from the gap</T>
          <Field value={form.title} onChange={(t) => setForm({ ...form, title: t })} placeholder="Title" />
          <Field value={form.description} onChange={(t) => setForm({ ...form, description: t })} placeholder="What to fix" multiline />
          <Field value={form.refs} onChange={(t) => setForm({ ...form, refs: t })} placeholder="Requirements, e.g. R2, R3" />
          <Row>
            <Btn
              label="Create task"
              kind="primary"
              disabled={!form.title.trim() || act.pending}
              onPress={async () => {
                const refs = form.refs.split(/[\s,]+/).filter(Boolean);
                if (await act.run("feature.task_from_failure", { id: f.id, ...slice, title: form.title, description: form.description, requirement_refs: refs })) setForm(null);
              }}
            />
            <Btn label="Cancel" onPress={() => setForm(null)} />
          </Row>
        </Card>
      ) : null}
    </View>
  );
}

/** How the feature ships and the step to do it: Prepare the ship, the PR, or the local merge. */
function ShipCard({ s, f }: { s: State; f: any }) {
  const act = useAct();
  const toast = useToast();
  const c = useColors();
  const { slice, ship, project } = delivery(s, f);
  const prEvent = [...s.events].reverse().find((e) => e.feature_id === f.id && ["pr_closed", "pr_merged", "pr_new_commits"].includes(e.kind));
  const [checkedOut, setCheckedOut] = useState<string | null>(null);
  const base = project?.base_ref ?? "main";
  const pr = project?.ship_mode === "pr";
  const accept = async (confirm: boolean) => {
    const r = await act.attempt("feature.accept_ship", { id: f.id, ...slice, head_sha: ship.sha, tree_sha: ship.tree, confirm });
    if (r.error?.code === "BASE_CHECKED_OUT") setCheckedOut((r.error as any).details?.path ?? r.error.message);
    else {
      setCheckedOut(null);
      if (r.error) toast.error(`${r.error.message} · ${r.error.code}`);
    }
  };
  const heading = (text: string) => <Text style={{ color: c.foregroundMuted, fontSize: 11, fontWeight: "600", letterSpacing: 0.6, textTransform: "uppercase" }}>{text}</Text>;
  if (f.stage === "done")
    return (
      <Card style={{ padding: 16, gap: 8 }}>
        {heading("Ship")}
        <Row>
          <StatusMark status="Done" />
          <T bold size={16}>This feature is done</T>
        </Row>
        <T muted size={13}>{prEvent?.kind === "pr_merged" ? "Shipped: the PR was merged on GitHub." : `Shipped into ${base}.`} Editing the spec reopens it on a new branch.</T>
      </Card>
    );
  return (
    <View style={{ gap: 12 }}>
      <Card style={{ padding: 16, gap: 12 }}>
        {heading("Ship")}
        {ship && !ship.pr ? (
          <>
            <T bold size={16}>Ready to merge into {base}</T>
            <View style={{ flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: 8, padding: 12, borderRadius: 10, borderWidth: 1, borderColor: c.border, backgroundColor: c.surface0 }}>
              <Icon name="GitBranch" size={13} color={c.foregroundMuted} />
              <T mono size={12}>{f.branch}</T>
              <Icon name="GitCommitHorizontal" size={13} color={c.foregroundMuted} />
              <T mono muted size={12}>@ {short(ship.sha)}</T>
              <View accessibilityLabel="into"><Icon name="ArrowRight" size={14} color={c.foregroundMuted} /></View>
              <Icon name="GitBranch" size={13} color={c.foregroundMuted} />
              <T mono size={12}>{base}</T>
            </View>
            <T muted size={13}>Foundry merges in its own workspace. Nothing is pushed; push {base} yourself when you're ready.</T>
            {checkedOut ? null : <Btn label={`Ship ${short(ship.sha)}`} icon="Rocket" kind="primary" disabled={act.pending} onPress={() => void accept(false)} />}
          </>
        ) : ship?.pr ? (
          <>
            <Row>
              <Icon name="GitPullRequest" size={16} color={c.accent} />
              <T bold size={16}>Pull request #{ship.pr.number} is open</T>
            </Row>
            <T muted size={13}>From {f.branch} at {short(ship.sha)}. Merge it on GitHub; Foundry checks every 5 minutes and moves the feature to Done when it merges. New commits on the branch send it back to Verify.</T>
            <Btn label={`Open PR #${ship.pr.number}`} icon="GitPullRequest" kind="primary" onPress={() => void openExternalUrl(ship.pr.url)} />
            <Btn label="Check the PR now" icon="RefreshCw" disabled={act.pending} onPress={() => void act.run("feature.refresh_pr", { id: f.id })} />
          </>
        ) : (
          <>
            <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
              <Icon name={pr ? "GitPullRequest" : "GitMerge"} size={16} color={c.foregroundMuted} />
              <T size={13}>{pr ? `As a GitHub pull request into ${base}` : `By a local merge into ${base}`}</T>
            </View>
            {f.stage === "ship" && prEvent?.kind === "pr_closed" ? (
              <Row>
                <Icon name="TriangleAlert" size={14} color={c.statusWarning} />
                <T size={13} style={{ flex: 1, color: c.statusWarning }}>The PR was closed without merging. Prepare the ship again to open a new one.</T>
              </Row>
            ) : null}
            <T muted size={13}>
              {f.stage === "ship"
                ? pr
                  ? "Prepare the ship opens the PR (when the repo has a remote). You merge it on GitHub; Foundry notices within 5 minutes."
                  : "Prepare the ship readies the merge. Foundry merges in its own workspace; nothing is pushed."
                : pr
                  ? "When Verify passes, Prepare the ship opens the PR. You merge it on GitHub; Foundry notices within 5 minutes."
                  : "When Verify passes, Prepare the ship readies a merge into the base branch. Nothing is pushed."}
            </T>
            <Btn label="Prepare the ship" icon="Rocket" kind="primary" disabled={f.stage !== "ship" || !!f.spec_change_open || act.pending} onPress={() => void act.run("feature.prepare_ship", { id: f.id, ...slice })} />
          </>
        )}
      </Card>
      {checkedOut && ship && !ship.pr ? (
        <View accessibilityRole="alert" style={{ gap: 10, padding: 16, borderRadius: 10, borderWidth: 1, borderColor: c.statusWarning, backgroundColor: c.surface1 }}>
          <View style={{ flexDirection: "row", gap: 10 }}>
            <Icon name="TriangleAlert" size={16} color={c.statusWarning} />
            <View style={{ flex: 1, gap: 4 }}>
              <T bold>{base} is checked out in <T mono size={12}>{checkedOut}</T></T>
              <T size={13}>Merging moves {base} under you. Uncommitted changes there stay, but your files change on disk. Switch that folder to another branch first, or merge anyway.</T>
              <T mono muted size={11}>BASE_CHECKED_OUT</T>
            </View>
          </View>
          <View style={{ flexDirection: "row", flexWrap: "wrap", justifyContent: "flex-end", gap: 8 }}>
            <Btn label="I've switched branches, try again" icon="RefreshCw" disabled={act.pending} onPress={() => void accept(false)} />
            <Btn label="Merge there anyway" icon="GitMerge" kind="danger" disabled={act.pending} onPress={() => void accept(true)} />
          </View>
        </View>
      ) : null}
    </View>
  );
}
