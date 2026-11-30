// The project home: what waits on you, features by stage with progress from their tasks, quick tasks and
// the project settings, plus Foundry home (projects list and the agent-profiles welcome).
import type { PluginScreenProps, ProjectRef } from "@getpaseo/plugin/client";
import { useProject, useProjects, useRpc } from "@getpaseo/plugin/client";
import { Loading, useToast } from "@getpaseo/plugin/client/ui";
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { ActivityIndicator, Modal, Pressable, ScrollView, Text, useWindowDimensions, View } from "react-native";
import { phaseText, Badge, Btn, Card, Choice, ConfirmBtn, Empty, Field, go, LoopPick, Page, Pick, plural, Progress, Row, SCREEN, Section, STATUS_TONE, SupervisionBadges, T, tint, useAct, useColors, useFoundry, useLoops, type State } from "./kit";
import { actionRpc } from "../shared/rpc";
import { PROFILE_ROLES } from "../shared/roles";
import { PmTarget, Screen, useOpenPm } from "./pm";
import { dayLabel, Roadmap } from "./roadmap";
import { WaitingEverywhere } from "./waiting";

export function HomeScreen(props: PluginScreenProps) {
  return (
    <Screen theme={props.theme}>
      {props.params.project ? <Home projectKey={props.params.project} /> : <Projects hostId={props.host.id} />}
    </Screen>
  );
}

const BUCKETS = [
  ["pending", "Pending"],
  ["in_progress", "In progress"],
  ["completed", "Completed"],
] as const;

type Bucket = (typeof BUCKETS)[number][0];
type Form = "feature" | "quick" | null;
type StatusFilter = "active" | "paused" | "cancelled" | "any";
const STATUSES: { value: StatusFilter; label: string }[] = [
  { value: "active", label: "Active" },
  { value: "paused", label: "Paused" },
  { value: "cancelled", label: "Cancelled" },
  { value: "any", label: "Any status" },
];

function Home({ projectKey }: { projectKey?: string }) {
  const q = useFoundry();
  const c = useColors();
  const phone = useWindowDimensions().width < 600;
  const openPm = useOpenPm();
  const [bucket, setBucket] = useState<Bucket | null>(null);
  const [form, setForm] = useState<Form>(null);
  const [status, setStatus] = useState<StatusFilter>("active");
  const [specOnly, setSpecOnly] = useState(false);
  const [showOther, setShowOther] = useState(false);
  // Project settings sit in the right column on a desktop; on a phone or an empty project they open on demand.
  const [settings, setSettings] = useState(false);
  const [menu, setMenu] = useState(false);
  if (!q.data) return q.error ? <Page><T>Foundry isn't reachable: {String(q.error)}</T></Page> : <Loading />;
  const s = q.data;
  if (s.deleted) return <DataDeleted home={s.deleted} />;
  if (s.safe_mode) return <SafeMode info={s.safe_mode} />;
  const project = s.projects.find((p) => p.key === projectKey);
  if (!project) return <Page crumbs={[{ label: "Foundry", onPress: () => go(SCREEN.home) }]}><T>No Foundry project {projectKey}.</T></Page>;
  const rows = (s.overview.rows as any[]).filter((r) => r.project_id === project.id);
  const empty = !rows.length && !(s.issues as any[]).some((i) => i.project_id === project.id);
  const shown = rows.filter((r) => (status === "any" || r.status === status) && (!specOnly || r.spec_changed));
  const count = (b: Bucket) => shown.filter((r) => r.bucket === b).length;
  // The stage you asked for, else the first one with something in it.
  const tab: Bucket = bucket ?? (["in_progress", "pending", "completed"] as const).find((b) => count(b)) ?? "in_progress";
  const list = shown.filter((r) => r.bucket === tab);
  // With Active picked, the rest fold under one row at the bottom of the card.
  const other = status === "active" ? rows.filter((r) => r.status !== "active" && (!specOnly || r.spec_changed)) : [];
  const cards = s.cards.filter((x: any) => x.project_id === project.id && x.status === "proposed").length;
  const ships = project.ship_mode === "pr" ? "ships as PR" : `merges into ${project.base_ref}`;
  const close = () => setForm(null);
  const settingsCard = <SettingsCard project={project} />;
  return (
    <Page crumbs={[{ label: "Foundry", onPress: () => go(SCREEN.home) }, { label: project.name }]}>
      <PmTarget project={project.key} />
      {form === "feature" ? <NewFeature projectKey={project.key} onClose={close} /> : null}
      {form === "quick" ? <NewQuickTask project={project} onClose={close} /> : null}
      {phone ? (
        <>
          <View style={{ flexDirection: "row", alignItems: "center", gap: 4 }}>
            <View style={{ flex: 1, minWidth: 0 }}>
              <T bold size={24}>{project.name}</T>
              <T mono muted size={12}>{project.key} · base {project.base_ref} · {ships}</T>
            </View>
            <IconBtn label="💬" a11y={cards ? `Project manager, ${plural(cards, "card")} waiting` : "Project manager"} onPress={openPm} badge={cards || undefined} />
            <IconBtn label="⋯" a11y="More: loops and project settings" onPress={() => setMenu(!menu)} />
          </View>
          {menu ? (
            <Card style={{ padding: 0, gap: 0, borderRadius: 12 }}>
              <MenuItem label="Loops" onPress={() => go(SCREEN.loops, { project: project.key })} />
              <MenuItem label={settings ? "Hide project settings" : "Project settings"} onPress={() => (setSettings(!settings), setMenu(false))} />
            </Card>
          ) : null}
          {settings ? settingsCard : null}
          {/* Paseo owns the scroll, so the two create buttons sit under the title rather than pinned to the bottom. */}
          {!empty ? (
            <View style={{ flexDirection: "row", gap: 8 }}>
              <View style={{ flex: 1 }}><Btn label="Quick task" a11yLabel="New quick task" onPress={() => setForm("quick")} /></View>
              <View style={{ flex: 1 }}><Btn label="New feature" kind="primary" onPress={() => setForm("feature")} /></View>
            </View>
          ) : null}
        </>
      ) : (
        <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 16, alignItems: "flex-end" }}>
          <View style={{ flexGrow: 1, flexShrink: 1, flexBasis: 280, minWidth: 0 }}>
            <T bold size={26} style={{ letterSpacing: -0.5 }}>{project.name}</T>
            <T mono muted size={12}>{project.key} · {project.repo} · base {project.base_ref}</T>
          </View>
          <Row wrap>
            <Pressable accessibilityRole="button" accessibilityLabel={cards ? `Project manager, ${plural(cards, "card")} waiting` : "Project manager"} onPress={openPm} hitSlop={{ top: 4, bottom: 4 }} style={{ flexDirection: "row", alignItems: "center", gap: 8, minHeight: 36, paddingHorizontal: 12, borderRadius: 6, backgroundColor: c.surface2 }}>
              <Text style={{ color: c.foreground, fontSize: 13, fontWeight: "500" }}>Project manager</Text>
              {cards ? <Text style={{ fontSize: 11, paddingHorizontal: 7, borderRadius: 99, overflow: "hidden", backgroundColor: tint(c.accent, "33"), color: c.accent }}>{plural(cards, "card")}</Text> : null}
            </Pressable>
            <Btn label="Loops" onPress={() => go(SCREEN.loops, { project: project.key })} />
            {!empty ? <Btn label="New quick task" onPress={() => setForm("quick")} /> : null}
            {!empty ? <Btn label="New feature" kind="primary" onPress={() => setForm("feature")} /> : null}
          </Row>
        </View>
      )}
      {/* Most urgent first; only the ones that apply show. */}
      <Halted halted={!!s.halted} />
      <Setup setup={s.setup} />
      <AutostartPaused paused={s.autostart_paused} />
      <BadLoops project={project} />
      <NoChecks project={project} />
      <WhatsNew ob={s.onboarding} />
      {empty ? (
        <>
          <StartHere project={project} onNew={setForm} onSettings={() => setSettings(!settings)} />
          {settings && !phone ? <View style={{ maxWidth: 360 }}>{settingsCard}</View> : null}
        </>
      ) : (
        <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 24, alignItems: "flex-start" }}>
          <View style={{ flexGrow: 1, flexShrink: 1, flexBasis: 460, minWidth: 0, gap: 22 }}>
            <Waiting s={s} project={project} rows={rows} phone={phone} />
            <Roadmap s={s} project={project} />
            {phone ? (
              <View style={{ gap: 10 }}>
                <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
                  <T bold size={15} style={{ flex: 1 }}>Features</T>
                  <View style={{ width: 160, flexDirection: "row" }}>
                    <Pick label="Status" value={status} onChange={setStatus} options={STATUSES} />
                  </View>
                </View>
                <Choice value={tab} onChange={setBucket} options={BUCKETS.map(([b, name]) => ({ value: b, label: `${b === "completed" ? "Done" : name} ${count(b)}` }))} />
                {list.length ? list.map((r) => <FeatureRow key={r.id} r={r} phone />) : <Empty text={tab === "completed" ? "Nothing shipped yet." : "None."} />}
                {other.length ? <Fold open={showOther} n={other.length} onPress={() => setShowOther(!showOther)} /> : null}
                {showOther ? other.map((r) => <FeatureRow key={r.id} r={r} phone />) : null}
              </View>
            ) : (
              <View accessibilityRole="summary" style={{ backgroundColor: c.surface1, borderColor: c.border, borderWidth: 1, borderRadius: 12, overflow: "hidden" }}>
                <View style={{ flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: 8, paddingTop: 6, paddingLeft: 16, paddingRight: 12 }}>
                  <Text accessibilityRole="header" style={{ color: c.foreground, fontSize: 15, fontWeight: "600", marginRight: 12 }}>Features</Text>
                  <View accessibilityRole="tablist" style={{ flexDirection: "row", flexGrow: 1 }}>
                    {BUCKETS.map(([b, name]) => (
                      <Pressable key={b} accessibilityRole="tab" accessibilityState={{ selected: b === tab }} onPress={() => setBucket(b)} style={{ minHeight: 36, paddingHorizontal: 12, justifyContent: "center", borderBottomWidth: 2, borderColor: b === tab ? c.accent : "transparent" }}>
                        <Text style={{ fontSize: 13, fontWeight: "500", color: b === tab ? c.foreground : c.foregroundMuted }}>{name} {count(b)}</Text>
                      </Pressable>
                    ))}
                  </View>
                  <Check label="Spec changed only" on={specOnly} onPress={() => setSpecOnly(!specOnly)} />
                  <Pick label="Status" value={status} onChange={setStatus} options={STATUSES} width={130} />
                </View>
                <View style={{ marginTop: 6 }}>
                  {list.length ? list.map((r) => <FeatureRow key={r.id} r={r} />) : <View style={{ padding: 16, borderTopWidth: 1, borderColor: c.border }}><T muted size={13}>{tab === "completed" ? "Nothing shipped yet." : "None."}</T></View>}
                  {other.length ? <Fold open={showOther} n={other.length} onPress={() => setShowOther(!showOther)} row /> : null}
                  {showOther ? other.map((r) => <FeatureRow key={r.id} r={r} />) : null}
                </View>
              </View>
            )}
          </View>
          <View style={{ width: phone ? "100%" : 300, gap: 22 }}>
            <QuickTasks s={s} project={project} onNew={() => setForm("quick")} />
            {phone ? null : settingsCard}
          </View>
        </View>
      )}
    </Page>
  );
}

function IconBtn({ label, a11y, onPress, badge }: { label: string; a11y: string; onPress: () => void; badge?: number }) {
  const c = useColors();
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={a11y} onPress={onPress} style={{ width: 44, height: 44, alignItems: "center", justifyContent: "center" }}>
      <Text style={{ color: c.foreground, fontSize: 18 }}>{label}</Text>
      {badge ? (
        <View style={{ position: "absolute", top: 5, right: 4, minWidth: 16, height: 16, borderRadius: 8, paddingHorizontal: 4, alignItems: "center", justifyContent: "center", backgroundColor: c.accent }}>
          <Text style={{ color: c.accentForeground, fontSize: 10, fontWeight: "700" }}>{badge}</Text>
        </View>
      ) : null}
    </Pressable>
  );
}

function MenuItem({ label, onPress }: { label: string; onPress: () => void }) {
  const c = useColors();
  return (
    <Pressable accessibilityRole="button" onPress={onPress} style={{ minHeight: 44, paddingHorizontal: 14, justifyContent: "center", borderTopWidth: 1, borderColor: c.border, marginTop: -1 }}>
      <Text style={{ color: c.foreground, fontSize: 15 }}>{label}</Text>
    </Pressable>
  );
}

function Check({ label, on, onPress }: { label: string; on: boolean; onPress: () => void }) {
  const c = useColors();
  return (
    <Pressable accessibilityRole="checkbox" accessibilityState={{ checked: on }} onPress={onPress} hitSlop={6} style={{ flexDirection: "row", alignItems: "center", gap: 6, minHeight: 32 }}>
      <View style={{ width: 14, height: 14, borderRadius: 3, borderWidth: 1.4, borderColor: on ? c.accent : c.foregroundMuted, backgroundColor: on ? c.accent : undefined, alignItems: "center", justifyContent: "center" }}>
        {on ? <Text style={{ color: c.accentForeground, fontSize: 10, fontWeight: "700", lineHeight: 12 }}>✓</Text> : null}
      </View>
      <Text style={{ color: c.foregroundMuted, fontSize: 12 }}>{label}</Text>
    </Pressable>
  );
}

/** The paused or cancelled features, folded to one row. */
function Fold({ open, n, onPress, row }: { open: boolean; n: number; onPress: () => void; row?: boolean }) {
  const c = useColors();
  return (
    <Pressable accessibilityRole="button" accessibilityState={{ expanded: open }} onPress={onPress} style={{ minHeight: 44, paddingHorizontal: row ? 16 : 0, justifyContent: "center", ...(row ? { borderTopWidth: 1, borderColor: c.border } : {}) }}>
      <Text style={{ color: c.foregroundMuted, fontSize: 13, fontWeight: "500" }}>{open ? "⌄" : "›"}  Paused or cancelled ({n})</Text>
    </Pressable>
  );
}

/** A project with nothing in it yet: what a feature and a quick task are, and how its work ships. */
function StartHere({ project, onNew, onSettings }: { project: any; onNew: (f: Form) => void; onSettings: () => void }) {
  const c = useColors();
  return (
    <View style={{ alignItems: "center", gap: 14, paddingVertical: 56, paddingHorizontal: 24, borderWidth: 1, borderStyle: "dashed", borderColor: c.border, borderRadius: 14 }}>
      <T bold size={20} style={{ textAlign: "center" }}>Nothing is being built here yet</T>
      <T muted style={{ textAlign: "center", maxWidth: 480 }}>
        Describe a feature and the planner writes its spec, plan and tasks for you to approve. For a small fix, a quick task skips the spec.
      </T>
      <Row wrap>
        <Btn label="New quick task" onPress={() => onNew("quick")} />
        <Btn label="New feature" kind="primary" onPress={() => onNew("feature")} />
      </Row>
      <Text style={{ color: c.foregroundMuted, fontSize: 12, textAlign: "center", marginTop: 4 }}>
        {project.ship_mode === "pr" ? "Ships as a GitHub pull request" : `Merges into ${project.base_ref} locally`} · default loop{" "}
        <Text style={{ fontFamily: "monospace" }}>{project.default_loop ?? "backend"}</Text> ·{" "}
        <Text accessibilityRole="link" onPress={onSettings} style={{ color: c.accent }}>Change</Text>
      </Text>
    </View>
  );
}

/** Everything in this project that waits on you, with the action for each. */
function Waiting({ s, project, rows, phone }: { s: any; project: any; rows: any[]; phone: boolean }) {
  const act = useAct();
  const c = useColors();
  const issues = (s.issues as any[]).filter((i) => i.project_id === project.id);
  const featureTitle = (id: number | null) => rows.find((r) => r.id === id)?.title;
  // Most unblocking first, as the server orders them (M3.6); each row says what answering it unblocks.
  const server = (((s as any).waiting as any[] | undefined) ?? []).filter((w) => w.project_id === project.id);
  const rank = (key: string | null, featureId: number | null) => {
    const n = server.findIndex((w) => (key ? w.key === key : w.feature_id === featureId && !w.key && !w.card_id));
    return n < 0 ? server.length : n;
  };
  const unblocks = (key: string | null, featureId: number | null) => {
    const w = server.find((x) => (key ? x.key === key : x.feature_id === featureId && !x.key && !x.card_id));
    return w?.unblocks ? ` · unblocks ${plural(w.unblocks, "task")}` : "";
  };
  const items: { order: number; node: React.ReactNode }[] = [];
  const open = (key: string) => () => go(SCREEN.issue, { key });
  for (const i of issues) {
    const detail = (what: string) => [what, featureTitle(i.feature_id)].filter(Boolean).join(" · ") + unblocks(i.key, null);
    const order = rank(i.key, null);
    if (i.status === "In_Review") {
      items.push({ order, node: (
        <WaitRow key={i.key} phone={phone} dot={c.accent} k={i.key} title={i.title} detail={detail("Ready for your review")} onOpen={open(i.key)}>
          <Btn label="Review" kind="primary" onPress={open(i.key)} />
        </WaitRow>
      ) });
    } else if (i.status === "Awaiting_Human") {
      items.push({ order, node: (
        <WaitRow key={i.key} phone={phone} dot={c.statusWarning} k={i.key} title={i.title} detail={detail("Has a question for you")} onOpen={open(i.key)}>
          <Btn label="Answer" kind="primary" onPress={open(i.key)} />
        </WaitRow>
      ) });
    } else if (i.origin === "discovered" && i.status === "Backlog") {
      const waits = i.waits_on?.length ? ` It can start once ${i.waits_on.join(", ")} ${i.waits_on.length === 1 ? "is" : "are"} done.` : " Start it or drop it.";
      items.push({ order, node: (
        <WaitRow key={i.key} phone={phone} dot={c.foregroundMuted} k={i.key} title={i.title} badge="discovered" onOpen={open(i.key)} detail={phone ? `discovered · ${i.waits_on?.length ? `waits on ${i.waits_on.join(", ")}` : "start or drop"}` : `${i.found_in ? `Found in ${i.found_in}.` : "Found by an agent."}${waits}`}>
          {!i.waits_on?.length ? <Btn label="Start it" disabled={act.pending} onPress={() => void act.run("issue.start", { key: i.key })} /> : null}
          <ConfirmBtn label="Drop" kind="text" question={`Drop ${i.key}? It is cancelled and can't be started again.`} confirmLabel="Yes, drop it" disabled={act.pending} onConfirm={() => act.run("issue.cancel", { key: i.key })} />
        </WaitRow>
      ) });
    }
  }
  // What a feature waits on beyond its tasks (counted above): a doc to review, questions, verify or ship.
  for (const r of rows) {
    if (r.status !== "active" || r.waiting_on_you <= r.progress.split.in_review + r.progress.split.waiting) continue;
    const doc = r.phase?.state === "awaiting_you" ? r.phase.doc : null;
    const what = r.planning_error ? "Planning failed" : doc ? `${doc}.md is in review` : r.stage === "clarify" ? "Clarify questions for you" : (r.delivery_label ?? "Waiting on you");
    const openF = () => go(SCREEN.feature, { id: String(r.id) });
    items.push({ order: rank(null, r.id), node: (
      <WaitRow key={`f${r.id}`} phone={phone} dot={r.planning_error ? c.statusDanger : c.statusWarning} title={r.title} detail={what + unblocks(null, r.id)} onOpen={openF}>
        <Btn label={doc ? `Read the ${doc === "tasks" ? "task list" : doc}` : "Open"} onPress={openF} />
      </WaitRow>
    ) });
  }
  if (!items.length) return null;
  return (
    <View accessibilityRole="summary" style={{ backgroundColor: c.surface1, borderWidth: 1, borderColor: tint(c.statusWarning, "59"), borderRadius: 12, overflow: "hidden" }}>
      <View style={{ flexDirection: "row", alignItems: "center", gap: 10, paddingVertical: phone ? 10 : 14, paddingHorizontal: phone ? 14 : 16 }}>
        <Text accessibilityRole="header" style={{ flex: 1, color: c.foreground, fontSize: 15, fontWeight: "600" }}>Waiting on you</Text>
        <Badge label={String(items.length)} tone="warning" />
      </View>
      {items.sort((a, b) => a.order - b.order).map((x) => x.node)}
    </View>
  );
}

/** One thing waiting on you: a dot for its kind, what it is, and its action (on a phone the row opens it). */
function WaitRow({ k, title, detail, badge, dot, onOpen, phone, children }: { k?: string; title: string; detail: string; badge?: string; dot: string; onOpen: () => void; phone: boolean; children: React.ReactNode }) {
  const c = useColors();
  const mark = <View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: dot }} />;
  if (phone)
    return (
      <Pressable accessibilityRole="button" onPress={onOpen} style={{ flexDirection: "row", alignItems: "center", gap: 12, minHeight: 56, paddingVertical: 10, paddingHorizontal: 14, borderTopWidth: 1, borderColor: c.border }}>
        {mark}
        <View style={{ flex: 1, minWidth: 0 }}>
          <T size={14}>{title}</T>
          <T muted size={12}>
            {k ? <T mono muted size={12}>{k} · </T> : null}
            {detail}
          </T>
        </View>
        <Text style={{ color: c.foregroundMuted, fontSize: 18 }}>›</Text>
      </Pressable>
    );
  return (
    <View style={{ flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: 14, paddingVertical: 14, paddingHorizontal: 16, borderTopWidth: 1, borderColor: c.border }}>
      {mark}
      <Pressable accessibilityRole="link" onPress={onOpen} style={{ flexGrow: 1, flexShrink: 1, flexBasis: 220, minWidth: 0 }}>
        <Row wrap gap={6}>
          {k ? <T mono muted size={12}>{k}</T> : null}
          <T>{title}</T>
          {badge ? <Badge label={badge} /> : null}
        </Row>
        <T muted size={12}>{detail}</T>
      </Pressable>
      <Row wrap gap={6}>{children}</Row>
    </View>
  );
}

/** How this project ships a finished feature, and the loop its tasks run on by default. */
function SettingsCard({ project }: { project: any }) {
  const act = useAct();
  const c = useColors();
  const loops = useLoops(project.id).data;
  const set = (mode: string) => void act.run("project.set_ship_mode", { id: project.id, mode });
  return (
    <View accessibilityRole="summary" style={{ backgroundColor: c.surface1, borderColor: c.border, borderWidth: 1, borderRadius: 12, padding: 14, gap: 12 }}>
      <Text accessibilityRole="header" style={{ color: c.foreground, fontSize: 15, fontWeight: "600" }}>Project settings</Text>
      <View accessibilityRole="radiogroup" style={{ gap: 6 }}>
        <Legend text="Ship features by" />
        <OptionCard on={project.ship_mode === "pr"} title="GitHub pull request" note="Uses gh, when the repo has a remote" onPress={() => set("pr")} />
        <OptionCard on={project.ship_mode === "local_merge"} title={`Local merge into ${project.base_ref}`} onPress={() => set("local_merge")} />
      </View>
      <View style={{ gap: 6 }}>
        <Legend text="Default loop" />
        <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
          <Text style={{ fontFamily: "monospace", fontSize: 13, color: c.foreground, paddingHorizontal: 8, paddingVertical: 2, borderRadius: 6, borderWidth: 1, borderColor: c.border, backgroundColor: c.surface2 }}>{loops?.default ?? project.default_loop ?? "backend"}</Text>
          <T muted size={13} style={{ flex: 1 }}>{loops?.loops ? `of ${plural(loops.loops.length, "loop")}` : ""}</T>
          <Pressable accessibilityRole="link" onPress={() => go(SCREEN.loops, { project: project.key })} hitSlop={8}>
            <Text style={{ color: c.accent, fontSize: 13 }}>Manage</Text>
          </Pressable>
        </View>
      </View>
    </View>
  );
}

/** A feature: a row in the Features card on a desktop, a card of its own on a phone. */
function FeatureRow({ r, phone }: { r: any; phone?: boolean }) {
  const c = useColors();
  const base = r.delivery_label ?? r.planning_label ?? (r.progress.percent != null ? `${r.progress.percent}% · ${r.progress.done} of ${r.progress.total} tasks done` : r.stage);
  const label = r.slices?.total > 1 && r.slices.front ? `Slice ${r.slices.front} of ${r.slices.total} · ${base}` : base;
  const box = phone
    ? { backgroundColor: c.surface1, borderWidth: 1, borderColor: c.border, borderRadius: 12, paddingVertical: 12, paddingHorizontal: 14, gap: 6 }
    : { padding: 16, gap: 8, borderTopWidth: 1, borderColor: c.border };
  return (
    <Pressable accessibilityRole="link" onPress={() => go(SCREEN.feature, { id: String(r.id) })} style={box}>
      <Row wrap>
        <T bold size={15}>{r.title}</T>
        {phone ? <View style={{ flex: 1 }} /> : null}
        {r.spec_changed ? <Badge label="spec changed" tone="warning" /> : null}
        {r.waiting_on_you ? <Badge label={phone ? `${r.waiting_on_you} waiting` : `${r.waiting_on_you} waiting on you`} tone="info" /> : null}
        {r.planning_error ? <Badge label="planning failed" tone="danger" /> : null}
        {r.status !== "active" ? <Badge label={r.status} /> : null}
      </Row>
      <T muted size={13}>
        {label}
        {r.coverage.total && !phone ? ` · ${r.coverage.covered} of ${r.coverage.total} requirements covered` : ""}
      </T>
      {r.phase?.state === "drafting" ? <T size={12}>{phaseText(r.phase)}</T> : null}
      <Progress split={r.progress.split} total={r.progress.total} />
    </Pressable>
  );
}

/** What the setup check found to fix, other than missing profiles (the welcome guide sets those up). */
function SetupFindings({ setup }: { setup: any }) {
  const bad = (setup?.findings ?? []).filter((f: any) => (f.level === "error" || f.level === "warn") && f.code !== "PROFILE_MISSING");
  return (
    <>
      {bad.map((f: any) => (
        <Text key={f.code} style={{ fontSize: 13 }}>
          {f.message}
          {f.fix ? ` ${f.fix}` : ""}
        </Text>
      ))}
    </>
  );
}

/** The one setup card, on every screen that needs it (BUGS UX11). Missing profiles open the agents step. */
function Setup({ setup }: { setup: any }) {
  const bad = (setup?.findings ?? []).filter((f: any) => f.level === "error" || f.level === "warn");
  if (!bad.length) return null;
  const missing = bad.some((f: any) => f.code === "PROFILE_MISSING");
  return (
    // Foundry's home shows the welcome guide's agents step while a profile is missing (BUGS UX3).
    <Banner tone="danger" title="Setup needs attention" action={missing ? <Btn label="Set up Foundry's agents" onPress={() => go(SCREEN.home)} /> : undefined}>
      {missing ? <BannerText>Foundry's agent profiles aren't all set up, so no agent can start.</BannerText> : null}
      <SetupFindings setup={setup} />
      <T muted size={12}>Settings → Foundry runs the check again.</T>
    </Banner>
  );
}

/**
 * A notice across the top of the project home: a title, what it means, and its one action on the right.
 * Its colour says how urgent it is: danger stops work, warning degrades it, info is in hand.
 */
function Banner({ tone, title, action, children }: { tone: "danger" | "warning" | "info"; title: string; action?: React.ReactNode; children?: React.ReactNode }) {
  const c = useColors();
  const color = { danger: c.statusDanger, warning: c.statusWarning, info: c.accent }[tone];
  return (
    <View accessibilityRole={tone === "danger" ? "alert" : "summary"} style={{ flexDirection: "row", flexWrap: "wrap", alignItems: "flex-start", gap: 14, paddingVertical: 14, paddingHorizontal: 16, borderRadius: 10, borderWidth: 1, borderColor: tint(color, "80"), backgroundColor: tint(color, "12") }}>
      <View style={{ flexGrow: 1, flexShrink: 1, flexBasis: 260, minWidth: 0, gap: 4 }}>
        <T bold>{title}</T>
        {children}
      </View>
      {action}
    </View>
  );
}

const BannerText = ({ children }: { children: React.ReactNode }) => {
  const c = useColors();
  return <Text style={{ fontSize: 13, color: tint(c.foreground, "cc") }}>{children}</Text>;
};

const Legend = ({ text, note }: { text: string; note?: string }) => {
  const c = useColors();
  return (
    <Text style={{ color: c.foregroundMuted, fontSize: 11, fontWeight: "600", letterSpacing: 0.6, textTransform: "uppercase" }}>
      {text}
      {note ? <Text style={{ textTransform: "none", letterSpacing: 0, fontWeight: "400" }}> {note}</Text> : null}
    </Text>
  );
};

/** A radio card: a title and, when it needs one, a line on what it means. */
function OptionCard({ on, title, note, onPress, inRow }: { on: boolean; title: string; note?: string; onPress: () => void; inRow?: boolean }) {
  const c = useColors();
  return (
    <Pressable accessibilityRole="radio" accessibilityState={{ checked: on }} onPress={onPress} style={{ ...(inRow ? { flexGrow: 1, flexBasis: 200 } : {}), flexDirection: "row", gap: 10, paddingVertical: 10, paddingHorizontal: 12, borderRadius: 8, borderWidth: 1, borderColor: on ? c.accent : c.border, backgroundColor: on ? c.surface2 : "transparent" }}>
      <View style={{ width: 16, height: 16, marginTop: 2, borderRadius: 8, borderWidth: on ? 5 : 1.5, borderColor: on ? c.accent : c.foregroundMuted }} />
      <View style={{ flex: 1 }}>
        <T size={13} style={{ fontWeight: "500" }}>{title}</T>
        {note ? <T muted size={12}>{note}</T> : null}
      </View>
    </Pressable>
  );
}

/** A form over the project home: a dialog on a desktop, a full-screen sheet on a phone. */
function Dialog({ title, intro, onClose, action, children }: { title: string; intro: React.ReactNode; onClose: () => void; action: React.ReactNode; children: React.ReactNode }) {
  const c = useColors();
  const phone = useWindowDimensions().width < 700;
  return (
    <Modal transparent visible animationType="fade" onRequestClose={onClose}>
      {phone ? (
        <View style={{ flex: 1, backgroundColor: c.surface0 }}>
          <View style={{ height: 52, flexDirection: "row", alignItems: "center", paddingHorizontal: 4, borderBottomWidth: 1, borderColor: c.border }}>
            <Pressable accessibilityRole="button" onPress={onClose} style={{ minHeight: 44, minWidth: 72, paddingHorizontal: 12, justifyContent: "center" }}>
              <Text style={{ color: c.accent, fontSize: 15 }}>Cancel</Text>
            </Pressable>
            <Text accessibilityRole="header" style={{ flex: 1, textAlign: "center", color: c.foreground, fontSize: 16, fontWeight: "600" }}>{title}</Text>
            <View style={{ width: 72 }} />
          </View>
          <ScrollView style={{ flex: 1 }} contentContainerStyle={{ padding: 16, gap: 18 }} keyboardShouldPersistTaps="handled">{children}</ScrollView>
          <View style={{ padding: 16, paddingBottom: 24, borderTopWidth: 1, borderColor: c.border }}>{action}</View>
        </View>
      ) : (
        <View style={{ flex: 1, backgroundColor: "rgba(0,0,0,0.55)", alignItems: "center", justifyContent: "center", padding: 32 }}>
          <Pressable accessibilityLabel="Close" onPress={onClose} style={{ position: "absolute", top: 0, left: 0, right: 0, bottom: 0 }} />
          <ScrollView style={{ width: 620, maxWidth: "100%", flexGrow: 0 }} contentContainerStyle={{ backgroundColor: c.surface1, borderColor: c.border, borderWidth: 1, borderRadius: 14, padding: 24, gap: 16 }} keyboardShouldPersistTaps="handled">
            <View style={{ flexDirection: "row", alignItems: "flex-start", gap: 12 }}>
              <View style={{ flex: 1, gap: 2 }}>
                <Text accessibilityRole="header" style={{ color: c.foreground, fontSize: 18, fontWeight: "600" }}>{title}</Text>
                <T muted size={13}>{intro}</T>
              </View>
              <Pressable accessibilityRole="button" accessibilityLabel="Close" onPress={onClose} style={{ width: 36, height: 36, alignItems: "center", justifyContent: "center" }}>
                <Text style={{ color: c.foregroundMuted, fontSize: 18 }}>×</Text>
              </Pressable>
            </View>
            {children}
            <View style={{ flexDirection: "row", justifyContent: "flex-end", gap: 8, paddingTop: 4 }}>
              <Btn label="Cancel" onPress={onClose} />
              {action}
            </View>
          </ScrollView>
        </View>
      )}
    </Modal>
  );
}

function NewFeature({ projectKey, onClose }: { projectKey: string; onClose: () => void }) {
  const act = useAct();
  const phone = useWindowDimensions().width < 700;
  const [idea, setIdea] = useState("");
  const [grill, setGrill] = useState<"none" | "light" | "normal">("light");
  const [flow, setFlow] = useState<"standard" | "quick">("standard");
  const [milestone, setMilestone] = useState("");
  const st = useFoundry().data as any;
  const pid = st?.projects?.find((p: any) => p.key === projectKey)?.id;
  const milestones = ((st?.roadmaps ?? []) as any[]).find((r) => r.project_id === pid)?.milestones ?? [];
  const create = async () => {
    const r = await act.run("feature.create", { project: projectKey, idea, grill, flow, ...(milestone ? { milestone: Number(milestone) } : {}) });
    if (r?.id) {
      onClose();
      go(SCREEN.feature, { id: String(r.id) });
    }
  };
  return (
    <Dialog
      title="New feature"
      intro="The first line is the title. The project manager can ask you Clarify questions before it writes the spec."
      onClose={onClose}
      action={<Btn label={act.pending ? "Creating…" : "Create feature"} kind="primary" disabled={!idea.trim() || act.pending} onPress={create} />}
    >
      <View style={{ gap: 6 }}>
        <Legend text="Describe it" />
        <Field value={idea} onChange={setIdea} placeholder={"Shout mode\nLet the CLI print its input in upper case."} multiline />
        {phone ? <T muted size={12}>The first line is the title.</T> : null}
      </View>
      <View accessibilityRole="radiogroup" style={{ gap: 8 }}>
        <Legend text="Flow" />
        <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
          <OptionCard on={flow === "standard"} title="Standard" note="Approve the spec, plan and task list one by one" onPress={() => setFlow("standard")} inRow />
          <OptionCard on={flow === "quick"} title="Quick" note="One approval for all three" onPress={() => setFlow("quick")} inRow />
        </View>
      </View>
      <View style={{ gap: 8 }}>
        <Legend text="Clarify questions" />
        <Choice value={grill} onChange={setGrill} options={[{ value: "none", label: "None" }, { value: "light", label: "One round" }, { value: "normal", label: phone ? "Two rounds" : "Up to two rounds" }]} />
      </View>
      {milestones.length ? (
        <View style={{ gap: 8 }}>
          <Legend text="Milestone" />
          <Pick
            label="Milestone"
            value={milestone}
            onChange={setMilestone}
            options={[{ value: "", label: "No milestone" }, ...milestones.map((m: any) => ({ value: String(m.id), label: m.target_date ? `${m.name} · due ${dayLabel(m.target_date)}` : m.name }))]}
          />
        </View>
      ) : null}
    </Dialog>
  );
}

function NewQuickTask({ project, onClose }: { project: any; onClose: () => void }) {
  const act = useAct();
  const loops = useLoops(project.id).data;
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [loop, setLoop] = useState("");
  const create = async () => {
    const r = await act.run("issue.create_quick", { project: project.key, title, description, loop: loop || null });
    if (r?.key) onClose();
  };
  return (
    <Dialog
      title="New quick task"
      intro={
        <>
          One task, no spec. It gets its own branch from <T mono muted size={12}>{project.base_ref}</T> and ships on its own,{" "}
          {project.ship_mode === "pr" ? "as a pull request." : `merged into ${project.base_ref}.`}
        </>
      }
      onClose={onClose}
      action={<Btn label={act.pending ? "Starting…" : "Create and start"} kind="primary" disabled={!title.trim() || act.pending} onPress={create} />}
    >
      <View style={{ gap: 6 }}>
        <Legend text="Title" />
        <Field value={title} onChange={setTitle} placeholder="Fix the typo in --help" />
      </View>
      <View style={{ gap: 6 }}>
        <Legend text="Description" note="(optional)" />
        <Field value={description} onChange={setDescription} placeholder="What done looks like, files to look at, anything to avoid" multiline />
      </View>
      {loops?.loops ? (
        <View style={{ gap: 6 }}>
          <Legend text="Loop" />
          <Pick label="Loop" value={loop} onChange={setLoop} options={[{ value: "", label: `Project default (${loops.default})` }, ...loops.loops.map((l) => ({ value: l.name, label: l.source === "project" ? `${l.name} (project)` : l.name }))]} />
          <T muted size={12}>The steps the task runs through: build, checks, review.</T>
        </View>
      ) : null}
    </Dialog>
  );
}

/** Foundry's first screen. Until every agent profile exists it asks for them, since nothing runs without
 * them; then it lists the git projects registered in Paseo, those used with Foundry first. */
function Projects({ hostId }: { hostId: string }) {
  const q = useFoundry();
  const groups = useProjects({ hosts: [hostId], where: (p) => p.kind === "git", orderBy: "displayName", groupBy: (p) => p.rootPath });
  const match = useRootMatch(groups.map((g) => g.key), q.data);
  const [created, setCreated] = useState<Created[] | null>(null);
  const phone = useWindowDimensions().width < 600;
  if (!q.data) return q.error ? <Page><T>Foundry isn't reachable: {String(q.error)}</T></Page> : <Loading />;
  const s = q.data;
  if (s.deleted) return <DataDeleted home={s.deleted} />;
  if (s.safe_mode) return <SafeMode info={s.safe_mode} />;
  const profilesMissing = (s.setup?.findings ?? []).some((f: any) => f.code === "PROFILE_MISSING");
  // Nothing runs without the agents, so this can't be skipped (BUGS UX1, UX2).
  if (profilesMissing) return <Welcome s={s} onCreated={setCreated} phone={phone} />;
  if (created) return <ProfilesCreated created={created} onDone={() => setCreated(null)} phone={phone} />;
  // Until the server has compared real paths, fall back to the spelling (BUGS U8).
  const foundryFor = (root: string) => s.projects.find((x: any) => (match && root in match ? x.id === match[root] : x.repo === root));
  const cards = (used: boolean) =>
    groups
      .filter((g) => !!foundryFor(g.key) === used)
      .flatMap((g) => g.items.map((ref) => <ProjectCard key={ref.id} projectRef={ref} f={foundryFor(g.key)} s={s} phone={phone} />));
  const used = cards(true);
  const fresh = cards(false);
  return (
    <Page crumbs={[{ label: "Foundry" }]}>
      <View style={{ gap: 6 }}>
        <T bold size={phone ? 24 : 26}>Projects</T>
        <T muted size={14}>{phone ? "Pick one to plan and build features in." : "Your Paseo projects. Pick one to plan and build features in it."}</T>
      </View>
      <WhatsNew ob={s.onboarding} />
      <Setup setup={s.setup} />
      <WaitingEverywhere s={s} />
      {groups.length ? null : (
        <Card>
          <T>Paseo has no git projects yet.</T>
          <T muted size={13}>Add one with "Add project" in Paseo's sidebar, then come back here.</T>
        </Card>
      )}
      {used.length ? <Group title="Using Foundry">{used}</Group> : null}
      {fresh.length ? <Group title="Not used yet">{fresh}</Group> : null}
      <Orphans s={s} hostId={hostId} phone={phone} />
    </Page>
  );
}

/** A labelled group of project cards: three across on a desktop, one per row on a phone. */
function Group({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <View style={{ gap: 12 }}>
      <Caps>{title}</Caps>
      <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 16 }}>{children}</View>
    </View>
  );
}

function Caps({ children }: { children: React.ReactNode }) {
  return <T muted bold size={11} style={{ textTransform: "uppercase", letterSpacing: 0.7 }}>{children}</T>;
}

/** A project key as a small mono pill. */
function KeyPill({ k }: { k: string }) {
  const c = useColors();
  return (
    <View style={{ borderWidth: 1, borderColor: c.foregroundMuted, borderRadius: 10, paddingHorizontal: 8, paddingVertical: 1 }}>
      <Text style={{ color: c.foregroundMuted, fontSize: 11, fontFamily: "monospace" }}>{k}</Text>
    </View>
  );
}

/** First open: create the agent profiles. One screen, one card, one row per role. */
function Welcome({ s, onCreated, phone }: { s: State; onCreated: (c: Created[]) => void; phone: boolean }) {
  return (
    <Page crumbs={phone ? undefined : [{ label: "Foundry" }]}>
      <View style={{ gap: 6 }}>
        <T bold size={phone ? 24 : 26}>Welcome to Foundry</T>
        <T muted size={14} style={{ maxWidth: 640 }}>
          {phone ? "Choose the harness and model for each of Foundry's four agent profiles." : "Foundry works through four Paseo agent profiles, one per role. Choose the harness and model for each. Nothing can run until they exist."}
        </T>
      </View>
      {/* A pending gate refuses actions this screen leads to, so it shows here too (BUGS S13). */}
      {s.onboarding?.gates?.length ? (
        <Card tone="warning">
          <GateList ob={s.onboarding} />
        </Card>
      ) : null}
      <AgentProfiles setup={s.setup} onCreated={onCreated} phone={phone} />
      <SetupFindings setup={s.setup} />
    </Page>
  );
}

type Harness = { id: string; label: string; status: string; models: { id: string; label: string; isDefault?: boolean }[] };
/** What the confirmation lists: a role and, when it was just created, what it runs on. */
type Created = { name: string; id: string; runs?: string };

/** The agent profiles card: header, then the body the state calls for. */
function ProfilesCard({ phone, badge = true, children, action }: { phone: boolean; badge?: boolean; children: React.ReactNode; action?: React.ReactNode }) {
  return (
    <Card style={{ borderRadius: 12, padding: phone ? 0 : 20, paddingHorizontal: phone ? 0 : 24, gap: 4 }}>
      <View style={{ flexDirection: "row", alignItems: "center", gap: 12, paddingBottom: phone ? 0 : 8, paddingHorizontal: phone ? 14 : 0, paddingTop: phone ? 10 : 0, minHeight: phone ? 36 : undefined }}>
        {phone ? (
          <View style={{ flex: 1 }}>
            <Caps>Agent profiles</Caps>
          </View>
        ) : (
          <T bold size={17} style={{ flex: 1 }}>Agent profiles</T>
        )}
        {action}
        {badge && !phone ? <Badge label="Required" tone="warning" /> : null}
      </View>
      {children}
    </Card>
  );
}

/** Each missing profile gets a harness and a model from what Paseo has here. Nothing is written until Create. */
function AgentProfiles({ setup, onCreated, phone }: { setup: any; onCreated: (c: Created[]) => void; phone: boolean }) {
  const c = useColors();
  const action = useRpc(actionRpc);
  const act = useAct();
  const h = useQuery({
    queryKey: ["foundry-harnesses"],
    queryFn: async () => {
      const r = (await action({ action: "setup.harnesses", args: {} })) as any;
      if (r?.error) throw new Error(r.error.message);
      return r as Harness[];
    },
  });
  const missing = new Set(
    (setup?.findings ?? [])
      .filter((f: any) => f.code === "PROFILE_MISSING")
      .map((f: any) => /"(foundry-[a-z]+)"/.exec(f.message)?.[1])
      .filter(Boolean),
  );
  const [picked, setPicked] = useState<Record<string, { harness?: string; model?: string }>>({});
  const columns = phone ? null : (
    <View style={{ flexDirection: "row", gap: 16, paddingTop: 4, paddingBottom: 8 }}>
      <View style={{ width: 250 }}><Caps>Role</Caps></View>
      <View style={{ flex: 1 }}><Caps>Harness</Caps></View>
      <View style={{ flex: 1 }}><Caps>Model</Caps></View>
    </View>
  );
  if (h.isLoading)
    return (
      <ProfilesCard phone={phone}>
        <View accessibilityRole="progressbar" style={{ flexDirection: "row", alignItems: "center", gap: 10, padding: 10, marginHorizontal: phone ? 14 : 0, borderRadius: 8, backgroundColor: c.surface2 }}>
          <ActivityIndicator size="small" color={c.accent} />
          <T size={13}>Asking Paseo which agents are available…</T>
        </View>
        {columns}
        {PROFILE_ROLES.map((r) => (
          <RoleRow key={r.id} phone={phone}>
            <RoleHead r={r} phone={phone} />
            <View style={{ flex: 1, flexBasis: 140, height: 36, borderRadius: 8, backgroundColor: c.surface2 }} />
            <View style={{ flex: 1, flexBasis: 140, height: 36, borderRadius: 8, backgroundColor: c.surface2 }} />
          </RoleRow>
        ))}
      </ProfilesCard>
    );
  if (h.error)
    return (
      <ProfilesCard phone={phone}>
        <View accessibilityRole="alert" style={{ flexDirection: "row", gap: 14, padding: 18, margin: phone ? 14 : 0, marginVertical: 8, borderRadius: 10, borderWidth: 1, borderColor: c.statusDanger, backgroundColor: tint(c.statusDanger, "14") }}>
          <Text style={{ color: c.statusDanger, fontSize: 18 }}>ⓘ</Text>
          <View style={{ flex: 1, gap: 10 }}>
            <T bold>Couldn't read Paseo's agents</T>
            <View style={{ padding: 8, borderRadius: 6, borderWidth: 1, borderColor: c.border, backgroundColor: c.surface0 }}>
              <T mono size={12}>{h.error instanceof Error ? h.error.message : String(h.error)}</T>
            </View>
            <T size={13}>Foundry asks Paseo which agent harnesses are installed. Check that Paseo is running, then try again. Nothing was created.</T>
            <Row>
              <Btn label="Try again" kind="primary" onPress={() => void h.refetch()} />
            </Row>
          </View>
        </View>
        <View style={{ opacity: 0.45 }} importantForAccessibility="no-hide-descendants">
          {PROFILE_ROLES.map((r) => (
            <RoleRow key={r.id} phone={phone}>
              <T bold>{r.name}</T>
            </RoleRow>
          ))}
        </View>
      </ProfilesCard>
    );
  const ready = (h.data ?? []).filter((x) => x.status === "ready");
  if (!ready.length)
    return (
      <ProfilesCard phone={phone}>
        <View style={{ alignItems: "center", gap: 12, paddingVertical: 36, paddingHorizontal: 24, margin: phone ? 14 : 0, marginTop: 8, borderRadius: 10, borderWidth: 1, borderStyle: "dashed", borderColor: c.statusWarning, backgroundColor: tint(c.statusWarning, "10") }}>
          <Text style={{ color: c.statusWarning, fontSize: 28, fontFamily: "monospace" }}>{">_"}</Text>
          <T bold size={16} style={{ textAlign: "center" }}>No agent harness is ready in Paseo</T>
          <T size={13} style={{ textAlign: "center", maxWidth: 520 }}>Foundry's agents run through a harness that Paseo manages, such as Claude Code, Codex or OpenCode. Install one and sign in to it in Paseo, then refresh here.</T>
          <Btn label="Refresh" kind="primary" onPress={() => void h.refetch()} />
        </View>
      </ProfilesCard>
    );
  const choiceFor = (id: string) => {
    const p = picked[id] ?? {};
    const harness = ready.find((x) => x.id === p.harness) ?? ready[0]!;
    // A picked model only counts on the harness it was picked for.
    const model = harness.models.find((m) => m.id === p.model) ?? harness.models.find((m) => m.isDefault) ?? harness.models[0];
    return { harness, model };
  };
  const roles = PROFILE_ROLES.filter((r) => missing.has(r.id));
  const noModel = roles.filter((r) => !choiceFor(r.id).model);
  const first = roles[0];
  const copyAll = () => {
    if (!first) return;
    const { harness, model } = choiceFor(first.id);
    setPicked(Object.fromEntries(roles.map((r) => [r.id, { harness: harness.id, model: model?.id }])));
  };
  const create = async () => {
    const choices = roles.map((r) => ({ r, ...choiceFor(r.id) }));
    const res = await act.run("setup.create_profiles", { choices: choices.map(({ r, harness, model }) => ({ role: r.role, harness: harness.id, model: model!.id })) });
    if (res === null) return;
    onCreated(PROFILE_ROLES.map((r) => {
      const c = choices.find((x) => x.r.id === r.id);
      return { name: r.name, id: r.id, runs: c ? `${c.harness.label} · ${c.model!.label}` : undefined };
    }));
  };
  const copy = roles.length > 1 && first;
  const note = noModel.length ? (
    <T size={12} style={{ color: c.statusDanger, textAlign: phone ? "center" : "left" }}>Pick a model for {noModel.map((r) => r.name).join(", ")} to continue.</T>
  ) : (
    <T muted size={12} style={{ textAlign: phone ? "center" : "left" }}>
      {`Creates ${roles.length === PROFILE_ROLES.length ? "the four profiles" : plural(roles.length, "missing profile")} in Paseo, with a foundry-<harness> provider that hides Paseo's own agent tools from them. Profiles you already have are never changed. Change a model later in Paseo's settings.`}
    </T>
  );
  return (
    <>
      <ProfilesCard phone={phone} action={phone && copy ? <Pressable accessibilityRole="button" onPress={copyAll} style={{ minHeight: 36, justifyContent: "center" }}><Text style={{ color: c.accent, fontSize: 13, fontWeight: "500" }}>{`Copy ${first.name} to all`}</Text></Pressable> : null}>
        {columns}
        {PROFILE_ROLES.map((r, i) => {
          if (!missing.has(r.id))
            return (
              <RoleRow key={r.id} phone={phone}>
                <RoleHead r={r} phone={phone} />
                <View style={{ flex: 2, flexBasis: 280, flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: 8 }}>
                  <Text style={{ color: c.statusSuccess, fontSize: 14 }}>✓</Text>
                  <T size={13} style={{ flexGrow: 1 }}>
                    Already set up as <T mono size={12}>{r.id}</T>
                  </T>
                  <T muted size={12}>Change it in Paseo's settings</T>
                </View>
              </RoleRow>
            );
          const { harness, model } = choiceFor(r.id);
          return (
            <RoleRow key={r.id} phone={phone}>
              <RoleHead r={r} phone={phone} />
              <View style={{ flexDirection: "row", gap: phone ? 8 : 16, flex: phone ? undefined : 2, flexBasis: phone ? undefined : 320, alignItems: "flex-start" }}>
                <View style={{ flex: 1, gap: 4 }}>
                  {phone && i === 0 ? <Caps>Harness</Caps> : null}
                  <Pick label={`${r.name} harness`} value={harness.id} options={ready.map((x) => ({ value: x.id, label: x.label }))} onChange={(v) => setPicked((o) => ({ ...o, [r.id]: { harness: v } }))} />
                </View>
                <View style={{ flex: 1, gap: 4 }}>
                  {phone && i === 0 ? <Caps>Model</Caps> : null}
                  {harness.models.length ? (
                    <Pick
                      label={`${r.name} model`}
                      value={model?.id}
                      options={harness.models.map((m) => ({ value: m.id, label: m.isDefault ? `${m.label} (default)` : m.label }))}
                      onChange={(v) => setPicked((o) => ({ ...o, [r.id]: { harness: harness.id, model: v } }))}
                    />
                  ) : (
                    <T size={12} style={{ color: c.statusDanger }}>Paseo lists no models for {harness.label}. Pick another harness, or add a model to {harness.label} in Paseo.</T>
                  )}
                </View>
              </View>
            </RoleRow>
          );
        })}
        {copy && !phone ? (
          <View style={{ flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: 10, paddingTop: 12, paddingBottom: 4, borderTopWidth: 1, borderColor: c.border }}>
            <T muted size={13} style={{ flexGrow: 1 }}>⧉  Want one setup everywhere?</T>
            <Btn label={`Copy ${first.name}'s choice to all roles`} onPress={copyAll} />
          </View>
        ) : null}
      </ProfilesCard>
      {phone ? (
        <View style={{ gap: 8, paddingTop: 4 }}>
          {note}
          <Btn label={act.pending ? "Creating profiles…" : "Create agent profiles"} kind="primary" disabled={!!noModel.length || act.pending} onPress={() => void create()} />
        </View>
      ) : (
        <View style={{ flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: 16 }}>
          <View style={{ flex: 1, flexBasis: 280 }}>{note}</View>
          <Btn label={act.pending ? "Creating profiles…" : "Create agent profiles"} kind="primary" disabled={!!noModel.length || act.pending} onPress={() => void create()} />
        </View>
      )}
    </>
  );
}

function RoleHead({ r, phone }: { r: (typeof PROFILE_ROLES)[number]; phone: boolean }) {
  if (phone)
    return (
      <T bold size={15}>
        {r.name} <T muted size={12}>{r.brief}</T>
      </T>
    );
  return (
    <View style={{ width: 250, gap: 1 }}>
      <T bold size={14}>{r.name}</T>
      <T muted size={12}>{r.does}</T>
      <T muted size={11} mono>{r.id}</T>
    </View>
  );
}

function RoleRow({ children, phone }: { children: React.ReactNode; phone: boolean }) {
  const c = useColors();
  return <View style={{ flexDirection: phone ? "column" : "row", flexWrap: phone ? "nowrap" : "wrap", alignItems: phone ? "stretch" : "center", gap: phone ? 8 : 16, paddingHorizontal: phone ? 14 : 0, paddingVertical: phone ? 12 : 14, borderTopWidth: 1, borderColor: c.border }}>{children}</View>;
}

/** Right after the profiles are created: what each role runs on, and the way on to the projects. */
function ProfilesCreated({ created, onDone, phone }: { created: Created[]; onDone: () => void; phone: boolean }) {
  const c = useColors();
  const check = (size: number) => (
    <View style={{ width: size, height: size, borderRadius: size / 2, backgroundColor: c.statusSuccess, alignItems: "center", justifyContent: "center" }}>
      <Text style={{ color: c.surface0, fontSize: size / 2, fontWeight: "700" }}>✓</Text>
    </View>
  );
  return (
    <Page crumbs={phone ? undefined : [{ label: "Foundry" }]}>
      <Card style={{ borderRadius: 12, padding: phone ? 16 : 24, gap: 18, borderColor: tint(c.statusSuccess, "66") }}>
        <View style={{ flexDirection: phone ? "column" : "row", alignItems: "center", gap: phone ? 10 : 14 }}>
          {check(phone ? 52 : 36)}
          <View style={{ flex: phone ? undefined : 1, alignItems: phone ? "center" : "flex-start" }}>
            <T bold size={phone ? 22 : 17} style={{ textAlign: phone ? "center" : "left" }}>{phone ? "Agent profiles are set up" : "Foundry's agent profiles are set up"}</T>
            <T muted size={13}>Change their models any time in Paseo's settings.</T>
          </View>
        </View>
        <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 10 }}>
          {created.map((r) => (
            <View key={r.id} style={{ flexBasis: 280, flexGrow: 1, gap: 2, paddingVertical: 12, paddingHorizontal: 14, borderRadius: 10, borderWidth: 1, borderColor: c.border, backgroundColor: c.surface2 }}>
              <T bold>{r.name}</T>
              <T size={13}>{r.runs ?? "Already set up"}</T>
              <T muted size={11} mono>{r.id}</T>
            </View>
          ))}
        </View>
        <View style={{ flexDirection: phone ? "column" : "row", alignItems: phone ? "stretch" : "center", gap: 12, paddingTop: 12, borderTopWidth: 1, borderColor: c.border }}>
          <T muted size={13} style={{ flex: phone ? undefined : 1, textAlign: phone ? "center" : "left" }}>{phone ? "Foundry is ready. Open any Paseo project next." : "Foundry is ready. Open any Paseo project to plan and build features in it."}</T>
          <Btn label="Go to projects" kind="primary" onPress={onDone} />
        </View>
      </Card>
    </Page>
  );
}

/** Changes you must acknowledge before the actions they cover run again. */
function GateList({ ob }: { ob: any }) {
  const act = useAct();
  return (
    <>
      {(ob?.gates ?? []).map((g: any) => (
        <View key={g.id} style={{ gap: 4 }}>
          <Badge label="changes how Foundry acts on your code" tone="warning" />
          <T size={13}>{g.text}</T>
          <Row>
            <Btn label="Got it" kind="primary" onPress={() => void act.run("onboarding.ack_gate", { id: g.id })} />
          </Row>
        </View>
      ))}
    </>
  );
}

/** After an update: one line that opens the notes, and any change you must acknowledge as a card of its own. */
function WhatsNew({ ob }: { ob: any }) {
  const phone = useWindowDimensions().width < 600;
  const act = useAct();
  const c = useColors();
  const [open, setOpen] = useState(false);
  if (!ob) return null;
  const notes = ob.whats_new?.length ? ob.whats_new : null;
  const dismiss = () => void act.run("onboarding.ack_whats_new");
  return (
    <>
      {ob.gates?.length ? (
        <Card tone="warning">
          <GateList ob={ob} />
        </Card>
      ) : null}
      {notes && open ? (
        <Card style={{ borderRadius: 12, padding: 16, gap: 8 }}>
          <Row>
            <T bold style={{ flex: 1 }}>What's new in Foundry {ob.version}</T>
            <Btn label="Hide" onPress={() => setOpen(false)} />
          </Row>
          {notes.map((n: any) => (
            <View key={n.version} style={{ gap: 2 }}>
              {notes.length > 1 ? <T muted size={12}>{n.version}</T> : null}
              {n.notes.map((x: string, i: number) => <T key={i} size={13}>• {x}</T>)}
            </View>
          ))}
          <Row>
            <Btn label="Dismiss" onPress={dismiss} />
          </Row>
        </Card>
      ) : notes ? (
        <View accessibilityRole="summary" style={{ flexDirection: "row", alignItems: "center", gap: phone ? 10 : 12, paddingVertical: phone ? 0 : 6, paddingLeft: 14, paddingRight: phone ? 0 : 6, borderRadius: 10, borderWidth: 1, borderColor: c.border, backgroundColor: c.surface1 }}>
          {phone ? null : <Badge label="New" tone="info" />}
          <Text style={{ flex: 1, fontSize: 13, color: c.foreground }}>
            Foundry was updated.{" "}
            <Text accessibilityRole="link" onPress={() => setOpen(true)} style={{ color: c.accent }}>{phone ? "What's new" : "See what's new"}</Text>
          </Text>
          {phone ? (
            <Pressable accessibilityRole="button" accessibilityLabel="Dismiss" onPress={dismiss} style={{ width: 44, height: 44, alignItems: "center", justifyContent: "center" }}>
              <Text style={{ color: c.foregroundMuted, fontSize: 16 }}>✕</Text>
            </Pressable>
          ) : (
            <Pressable accessibilityRole="button" onPress={dismiss} style={{ minHeight: 36, paddingHorizontal: 12, justifyContent: "center" }}>
              <Text style={{ color: c.foregroundMuted, fontSize: 13, fontWeight: "500" }}>Dismiss</Text>
            </Pressable>
          )}
        </View>
      ) : null}
    </>
  );
}

function DataDeleted({ home }: { home: string }) {
  return (
    <Page crumbs={[{ label: "Foundry" }]}>
      <Card>
        <T bold>Foundry's data was deleted.</T>
        <T size={13}>{home} is gone. Uninstall Foundry in Paseo's plugin settings, or reload it there to start fresh.</T>
      </Card>
    </Page>
  );
}

/** Foundry couldn't open its database; nothing was changed. */
function SafeMode({ info }: { info: any }) {
  return (
    <Page crumbs={[{ label: "Foundry" }]}>
      <Card>
        <Badge label="safe mode" tone="danger" />
        <T bold>Foundry couldn't open its data, so it changed nothing and is paused.</T>
        <T size={13}>{info.message}</T>
        <T size={13}>Your data is untouched in {info.home}.</T>
        {info.backup ? <T size={13}>The copy taken before the last upgrade is {info.backup}.</T> : null}
        <T muted size={12}>
          {info.code === "STORE_TOO_NEW"
            ? "A newer Foundry wrote this data. Install that version again to use it."
            : info.partial
              ? "Part of the upgrade was applied, so the previous Foundry version won't open this data as it is. To go back to that version, restore the copy named above (the message says how). Or report the message above."
              : "Reinstall the previous Foundry version to keep working, or report the message above."}
        </T>
      </Card>
    </Page>
  );
}

const projectStats = (s: State, id: number) => {
  const rows = (s.overview.rows as any[]).filter((r) => r.project_id === id && r.status === "active");
  return {
    inProgress: rows.filter((r) => r.bucket === "in_progress").length,
    pending: rows.filter((r) => r.bucket === "pending").length,
    done: rows.filter((r) => r.bucket === "completed").length,
    waiting: rows.reduce((n, r) => n + (r.waiting_on_you ?? 0), 0),
  };
};

/** A Paseo project: one used with Foundry opens its home; any other asks before Foundry starts work in it. */
function ProjectCard({ projectRef, f, s, phone }: { projectRef: ProjectRef; f: any; s: State; phone: boolean }) {
  const p = useProject(projectRef);
  const act = useAct();
  const c = useColors();
  const [confirming, setConfirming] = useState(false);
  if (!p) return null;
  const adopt = async () => {
    const r = await act.run("project.adopt", { repo: p.rootPath, name: p.displayName, acknowledged: true });
    if (r?.key) go(SCREEN.home, { project: r.key });
  };
  const st = f ? projectStats(s, f.id) : null;
  const box = { flexBasis: phone ? "100%" : 260, flexGrow: 1, maxWidth: phone ? "100%" : "32%", borderRadius: 12, padding: phone ? 14 : 16, paddingHorizontal: 16, gap: phone ? 8 : 10 } as const;
  if (f && st) {
    const total = st.done + st.inProgress + st.pending;
    return (
      <Card onPress={() => go(SCREEN.home, { project: f.key })} style={{ ...box, borderColor: st.waiting ? tint(c.accent, "80") : c.border }}>
        <Row>
          <T bold size={15}>{f.name}</T>
          <KeyPill k={f.key} />
          <View style={{ flex: 1 }} />
          {st.waiting ? <Badge label={phone ? `${st.waiting} waiting` : `${st.waiting} waiting on you`} tone="warning" /> : null}
        </Row>
        {total ? (
          <View accessibilityRole="image" accessibilityLabel={`${st.done} done, ${st.inProgress} in progress, ${st.pending} pending`} style={{ flexDirection: "row", gap: 2, height: 6, borderRadius: 3, overflow: "hidden" }}>
            {st.done ? <View style={{ flex: st.done, backgroundColor: c.statusSuccess }} /> : null}
            {st.inProgress ? <View style={{ flex: st.inProgress, backgroundColor: c.accent }} /> : null}
            {st.pending ? <View style={{ flex: st.pending, backgroundColor: c.border }} /> : null}
          </View>
        ) : null}
        <Counts inProgress={st.inProgress} pending={st.pending} done={st.done} />
      </Card>
    );
  }
  if (confirming)
    return (
      <Card style={{ ...box, maxWidth: "100%", flexBasis: "100%" }}>
        <T bold size={15}>{p.displayName}</T>
        <T size={13}>
          Foundry's agents will work in this repo in their own Paseo workspaces, each on its own branch: one per feature, one per task, and
          one for the project manager. Your checkout and your base branch are left as they are.
        </T>
        <T size={13}>
          Nothing is pushed until you ship a feature. Then Foundry opens a GitHub pull request when the repo has a remote, or merges into
          your base branch locally once you say so. You can change how each project ships on its page.
        </T>
        <Row wrap>
          <Btn label={act.pending ? "Setting up…" : "Yes, start here"} kind="primary" disabled={act.pending} onPress={() => void adopt()} />
          <Btn label="Cancel" onPress={() => setConfirming(false)} />
        </Row>
      </Card>
    );
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`Start using Foundry here: ${p.displayName}`}
      onPress={() => setConfirming(true)}
      style={{ ...box, flexDirection: phone ? "row" : "column", alignItems: phone ? "center" : "flex-start", minHeight: phone ? 56 : undefined, borderWidth: 1, borderStyle: "dashed", borderColor: c.border }}
    >
      <View style={{ flex: phone ? 1 : undefined }}>
        <T bold size={15}>{p.displayName}</T>
      </View>
      <Text style={{ color: c.accent, fontSize: 13 }}>{phone ? "Start" : "Start using Foundry here"}</Text>
    </Pressable>
  );
}

/** A project's features by stage as an icon and a count each; a stage with none isn't shown. */
function Counts({ inProgress, pending, done }: { inProgress: number; pending: number; done: number }) {
  const c = useColors();
  const label = [inProgress && `${inProgress} in progress`, pending && `${pending} pending`, done && `${done} done`].filter(Boolean).join(", ");
  if (!label) return null;
  const ring = { width: 13, height: 13, borderRadius: 7, borderWidth: 2 } as const;
  const item = (n: number, icon: React.ReactNode) =>
    n ? (
      <View style={{ flexDirection: "row", alignItems: "center", gap: 4 }}>
        {icon}
        <Text style={{ color: c.foregroundMuted, fontSize: 13 }}>{n}</Text>
      </View>
    ) : null;
  return (
    <View accessibilityRole="text" accessibilityLabel={label} style={{ flexDirection: "row", gap: 14 }}>
      {item(inProgress, <View style={{ ...ring, borderColor: c.accent, overflow: "hidden" }}><View style={{ position: "absolute", right: 0, top: 0, bottom: 0, width: "50%", backgroundColor: c.accent }} /></View>)}
      {item(pending, <View style={{ ...ring, borderColor: c.foregroundMuted, borderStyle: "dashed" }} />)}
      {item(done, <View style={{ width: 13, height: 13, borderRadius: 7, backgroundColor: c.statusSuccess, alignItems: "center", justifyContent: "center" }}><Text style={{ color: c.surface0, fontSize: 9, fontWeight: "700", lineHeight: 11 }}>✓</Text></View>)}
    </View>
  );
}

/** Which Foundry project each Paseo root path is, compared by realpath on the server. */
function useRootMatch(roots: string[], s: State | undefined): Record<string, number | null> | undefined {
  const action = useRpc(actionRpc);
  const key = [...roots].sort();
  return useQuery({
    queryKey: ["foundry-root-match", key, (s?.projects ?? []).map((p: any) => `${p.id}:${p.repo}`).join(",")],
    enabled: roots.length > 0 && !!s,
    staleTime: 30_000,
    queryFn: () => action({ action: "project.match_roots", args: { roots: key } }) as Promise<Record<string, number | null>>,
  }).data;
}

/** Foundry projects whose repo isn't (or is no longer) a Paseo project, so they stay reachable. */
function Orphans({ s, hostId, phone }: { s: State; hostId: string; phone: boolean }) {
  const c = useColors();
  // Grouping by root path is the way to read every project's path from one hook.
  const rootList = useProjects({ hosts: [hostId], groupBy: (p) => p.rootPath }).map((g) => g.key);
  const match = useRootMatch(rootList, s);
  // Until the server has compared real paths, fall back to the spelling (BUGS U8).
  const used = match ? new Set(Object.values(match).filter((x): x is number => x != null)) : null;
  const roots = new Set(rootList);
  const orphans = s.projects.filter((p: any) => (used ? !used.has(p.id) : !roots.has(p.repo)));
  if (!orphans.length) return null;
  return (
    <Group title="Other Foundry projects">
      {orphans.map((p: any) => (
        <Card key={p.key} onPress={() => go(SCREEN.home, { project: p.key })} style={{ flexBasis: phone ? "100%" : 260, flexGrow: 1, maxWidth: phone ? "100%" : "32%", borderRadius: 12, padding: 16, gap: 8, opacity: 0.8, flexDirection: phone ? "row" : "column", alignItems: phone ? "center" : "stretch" }}>
          <View style={{ flex: phone ? 1 : undefined, gap: 4 }}>
            <Row>
              <T bold size={15}>{p.name}</T>
              <KeyPill k={p.key} />
            </Row>
            <T muted size={12}>Not a Paseo project</T>
          </View>
          {phone ? <Text style={{ color: c.foregroundMuted, fontSize: 18 }}>›</Text> : null}
        </Card>
      ))}
    </Group>
  );
}

/** Loop files on base that don't validate: tasks can't use them until they're fixed. */
function BadLoops({ project }: { project: any }) {
  const bad = useLoops(project.id).data?.invalid ?? [];
  if (!bad.length) return null;
  return (
    <Banner tone="warning" title={bad.length === 1 ? "A loop file can't be used" : `${bad.length} loop files can't be used`} action={<Btn label="Open Loops" onPress={() => go(SCREEN.loops, { project: project.key })} />}>
      {bad.map((x) => (
        <BannerText key={x.name}>
          <T mono size={12}>.foundry/loops/{x.name}.yaml</T>: {x.errors.join(" ")}
        </BannerText>
      ))}
    </Banner>
  );
}

/**
 * A project whose paseo.json on base has no check scripts runs no gates in any check step. Say so, and
 * offer the scripts Foundry would suggest for its toolchain as a quick task that adds them.
 */
function NoChecks({ project }: { project: any }) {
  const action = useRpc(actionRpc);
  const act = useAct();
  const q = useQuery({
    queryKey: ["foundry-checks", project.key],
    staleTime: 60_000,
    queryFn: () => action({ action: "project.checks", args: { project: project.key } }) as Promise<any>,
  });
  const d = q.data;
  if (!d || d.error || d.scripts?.length) return null;
  const names = (d.suggested ?? []).map((x: any) => x.command).join(" and ");
  if (d.task) {
    return (
      <Banner tone="info" title="Adding checks to this project" action={<Btn label="Open it" onPress={() => go(SCREEN.issue, { key: d.task.key })} />}>
        <BannerText>
          <T mono size={12}>{d.task.key}</T> is adding {names || "check scripts"} to <T mono size={12}>paseo.json</T> ({d.task.status.replace("_", " ")}).
        </BannerText>
      </Banner>
    );
  }
  return (
    <Banner
      tone="warning"
      title="No checks run in this project"
      action={
        d.suggested?.length ? (
          <Btn
            label={act.busy("project.add_checks") ? "Creating…" : "Create a task to add them"}
            disabled={act.pending}
            onPress={async () => {
              const r = await act.run("project.add_checks", { project: project.key }, "Quick task created");
              if (r) void q.refetch();
            }}
          />
        ) : undefined
      }
    >
      <BannerText>
        <T mono size={12}>paseo.json</T> on {project.base_ref} has no check scripts, so tasks reach review without the build, lint or tests running.
        {d.suggested?.length ? ` Detected: ${d.detected.join(", ")}. Suggested: ${d.suggested.map((x: any) => x.command).join(", ")}.` : ` Add scripts of type "script" that run them.`}
      </BannerText>
    </Banner>
  );
}

/** "Stop all Foundry work" was used: nothing starts, is supervised or followed until you resume (BUGS UI2). */
function Halted({ halted }: { halted: boolean }) {
  const act = useAct();
  if (!halted) return null;
  return (
    <Banner tone="danger" title="Foundry is stopped" action={<Btn label="Resume Foundry" kind="danger" disabled={act.pending} onPress={() => void act.run("foundry.resume", {})} />}>
      <BannerText>All Foundry work was stopped from Settings. Nothing starts, no running work is supervised and PRs aren't followed until you resume.</BannerText>
    </Banner>
  );
}

/** Auto-start paused after repeated infrastructure failures: say why, and resume it once Paseo is fixed. */
function AutostartPaused({ paused }: { paused: { at: string; why: string } | null }) {
  const act = useAct();
  if (!paused) return null;
  return (
    <Banner tone="warning" title="Auto-start paused" action={<Btn label="Resume auto-start" disabled={act.pending} onPress={() => void act.run("autostart.resume", {})} />}>
      <BannerText>{paused.why}. Foundry isn't starting tasks or retries on its own until you resume. Running tasks carry on.</BannerText>
    </Banner>
  );
}

/** Quick tasks: one task, no feature, shipped on its own. Discovered work waiting for a start or a drop
 * is in Waiting on you, so it isn't repeated here. */
function QuickTasks({ s, project, onNew }: { s: any; project: any; onNew: () => void }) {
  const act = useAct();
  const c = useColors();
  const quick = (s.issues as any[])
    .filter((i) => i.project_id === project.id && !i.feature_id && i.status !== "Cancelled" && !(i.origin === "discovered" && i.status === "Backlog"))
    .slice(-12)
    .reverse();
  const link = (label: string, key: string) => (
    <Pressable accessibilityRole="link" onPress={() => go(SCREEN.issue, { key })} hitSlop={6} style={{ alignSelf: "flex-start" }}>
      <Text style={{ color: c.accent, fontSize: 12 }}>{label}</Text>
    </Pressable>
  );
  return (
    <View accessibilityRole="summary" style={{ backgroundColor: c.surface1, borderColor: c.border, borderWidth: 1, borderRadius: 12, overflow: "hidden" }}>
      <View style={{ flexDirection: "row", alignItems: "center", paddingVertical: 12, paddingHorizontal: 14 }}>
        <Text accessibilityRole="header" style={{ flex: 1, color: c.foreground, fontSize: 15, fontWeight: "600" }}>Quick tasks</Text>
        <Pressable accessibilityRole="button" accessibilityLabel="New quick task" onPress={onNew} hitSlop={8}>
          <Text style={{ color: c.accent, fontSize: 13 }}>New</Text>
        </Pressable>
      </View>
      {!quick.length ? (
        <View style={{ paddingVertical: 12, paddingHorizontal: 14, borderTopWidth: 1, borderColor: c.border }}>
          <T muted size={13}>None yet. A quick task is one change with no spec.</T>
        </View>
      ) : null}
      {quick.map((i) => (
        <Pressable key={i.key} onPress={() => go(SCREEN.issue, { key: i.key })} style={{ paddingVertical: 12, paddingHorizontal: 14, gap: 4, borderTopWidth: 1, borderColor: c.border }}>
          <Row wrap gap={6}>
            <T mono muted size={12}>{i.key}</T>
            <View style={{ flex: 1 }} />
            <SupervisionBadges issue={i} attempt={(s.attempts as any[]).find((a) => a.issue_key === i.key)} />
            <Badge label={i.status.replace("_", " ")} tone={STATUS_TONE[i.status]} />
          </Row>
          <T size={13}>{i.title}</T>
          {i.status === "In_Review" ? link("Review it", i.key) : null}
          {i.status === "Awaiting_Human" ? link("Answer it", i.key) : null}
          {(s.ships ?? []).some((x: any) => x.key === `ship:issue:${i.key}`) ? <T muted size={12}>PR open</T> : null}
          {i.status === "Backlog" && i.waits_on?.length ? <T muted size={12}>Waits on {i.waits_on.join(", ")}</T> : null}
          {i.status === "Backlog" && !i.waits_on?.length ? (
            <Row>
              <Btn label="Start" disabled={act.pending} onPress={() => void act.run("issue.start", { key: i.key })} />
            </Row>
          ) : null}
        </Pressable>
      ))}
    </View>
  );
}
