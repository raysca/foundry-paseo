// Milestones on the project home (M3.6): each with its target date, its features, the tasks left and the
// forecast with its basis. You create, edit, order and fill them here; the project manager proposes the
// same changes as cards in its chat.
import { useState } from "react";
import { Pressable, View } from "react-native";
import { Badge, Btn, Card, ConfirmBtn, Field, go, Pick, plural, Row, SCREEN, Section, T, useAct, useColors, type State } from "./kit";

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
/** "6 Dec", or "6 Dec 2027" outside this year, for a YYYY-MM-DD date. */
export function dayLabel(d: string | null | undefined) {
  if (!d) return "";
  const [y, m, dd] = d.split("-").map(Number);
  return `${dd} ${MONTHS[(m ?? 1) - 1]}${y !== new Date().getFullYear() ? ` ${y}` : ""}`;
}

/** Where a milestone stands against its date, as one badge. */
export function ForecastBadge({ m }: { m: any }) {
  if (m.done) return <Badge label="done" tone="success" />;
  if (m.forecast_date == null) return m.features.length ? <Badge label="no forecast yet" /> : null;
  if (m.late_days != null && m.late_days > 0) return <Badge label={`${plural(m.late_days, "day")} late`} tone="danger" />;
  if (m.late_days != null) return <Badge label="on track" tone="success" />;
  return <Badge label={`forecast ${dayLabel(m.forecast_date)}`} tone="info" />;
}

export function Roadmap({ s, project }: { s: State; project: any }) {
  const r = ((s as any).roadmaps as any[] | undefined)?.find((x) => x.project_id === project.id);
  const [adding, setAdding] = useState(false);
  if (!r) return null;
  const ms = r.milestones as any[];
  if (!ms.length && !adding)
    return (
      <Section title="Milestones" trailing={<Btn label="New milestone" onPress={() => setAdding(true)} />}>
        <T muted size={13}>Group features into milestones with target dates, and Foundry forecasts each one from how fast tasks have been finishing.</T>
      </Section>
    );
  return (
    <Section title="Milestones" trailing={!adding ? <Btn label="New milestone" onPress={() => setAdding(true)} /> : undefined}>
      {adding ? <MilestoneForm project={project} onClose={() => setAdding(false)} /> : null}
      {ms.map((m, n) => (
        <MilestoneCard key={m.id} m={m} project={project} unassigned={r.unassigned} up={n > 0 ? ms[n - 1].id : null} down={n < ms.length - 1 ? ms[n + 1].id : null} order={ms.map((x) => x.id)} />
      ))}
      <T muted size={12}>{r.basis}</T>
    </Section>
  );
}

function MilestoneCard({ m, project, unassigned, up, down, order }: { m: any; project: any; unassigned: any[]; up: number | null; down: number | null; order: number[] }) {
  const act = useAct();
  const c = useColors();
  const [editing, setEditing] = useState(false);
  const move = (other: number) => {
    const next = [...order];
    const a = next.indexOf(m.id);
    const b = next.indexOf(other);
    [next[a], next[b]] = [next[b]!, next[a]!];
    void act.run("milestone.reorder", { project: project.key, order: next });
  };
  if (editing) return <MilestoneForm project={project} m={m} onClose={() => setEditing(false)} />;
  const live = (m.features as any[]).filter((f) => f.status !== "cancelled");
  return (
    <Card>
      <Row wrap>
        <T bold size={16}>{m.name}</T>
        <ForecastBadge m={m} />
        {m.target_date ? <T muted size={12}>due {dayLabel(m.target_date)}</T> : null}
      </Row>
      {m.goal ? <T size={13}>{m.goal}</T> : null}
      {!m.done && live.length ? (
        <T muted size={13}>
          {plural(m.tasks_left, "task")} left{m.estimated_tasks ? ` (${m.estimated_tasks} estimated)` : ""}
          {m.forecast_date ? ` · forecast ${dayLabel(m.forecast_date)}` : ""}
        </T>
      ) : null}
      <T muted size={12}>{m.basis}</T>
      {live.length ? (
        <View style={{ borderTopWidth: 1, borderColor: c.border, marginTop: 4 }}>
          {live.map((f) => (
            <Pressable key={f.id} accessibilityRole="link" onPress={() => go(SCREEN.feature, { id: String(f.id) })} style={{ flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: 8, paddingVertical: 8, borderBottomWidth: 1, borderColor: c.border }}>
              <T size={13} style={{ flexGrow: 1, flexShrink: 1, minWidth: 0 }}>{f.title}</T>
              {f.stage === "done" ? <Badge label="shipped" tone="success" /> : <T muted size={12}>{f.stage} · {f.estimated ? `~${f.tasks_left} tasks (no task list yet)` : `${f.tasks_left} of ${f.tasks_total} left`}</T>}
            </Pressable>
          ))}
        </View>
      ) : null}
      <Row wrap>
        {unassigned.length ? (
          <View style={{ flexBasis: 220, flexGrow: 1 }}>
            <Pick label="Add a feature" placeholder="Add a feature…" value={undefined} options={unassigned.map((f) => ({ value: String(f.id), label: f.title }))} onChange={(id) => void act.run("feature.set_milestone", { id, milestone: m.id })} />
          </View>
        ) : null}
        <Btn label="Edit" onPress={() => setEditing(true)} />
        {up ? <Btn label="↑" a11yLabel={`Move ${m.name} earlier`} disabled={act.pending} onPress={() => move(up)} /> : null}
        {down ? <Btn label="↓" a11yLabel={`Move ${m.name} later`} disabled={act.pending} onPress={() => move(down)} /> : null}
      </Row>
    </Card>
  );
}

function MilestoneForm({ project, m, onClose }: { project: any; m?: any; onClose: () => void }) {
  const act = useAct();
  const [name, setName] = useState(m?.name ?? "");
  const [goal, setGoal] = useState(m?.goal ?? "");
  const [date, setDate] = useState(m?.target_date ?? "");
  const save = async () => {
    const args = { name, goal, target_date: date.trim() || null };
    const r = m ? await act.run("milestone.update", { milestone: m.id, ...args }) : await act.run("milestone.create", { project: project.key, ...args });
    if (r) onClose();
  };
  return (
    <Card style={{ gap: 10 }}>
      <T bold>{m ? `Edit ${m.name}` : "New milestone"}</T>
      <Field value={name} onChange={setName} placeholder="Name, e.g. Beta" />
      <Field value={goal} onChange={setGoal} placeholder="Goal: what's true when it's done" multiline />
      <Field value={date} onChange={setDate} placeholder="Target date (YYYY-MM-DD), optional" mono />
      <Row wrap>
        <Btn label={m ? "Save" : "Create milestone"} kind="primary" disabled={!name.trim() || act.pending} onPress={save} />
        <Btn label="Cancel" onPress={onClose} />
        {m ? (
          <ConfirmBtn
            label="Delete"
            question={`Delete ${m.name}? Its features stay, in no milestone.`}
            confirmLabel="Yes, delete it"
            disabled={act.pending}
            onConfirm={async () => (await act.run("milestone.delete", { milestone: m.id })) && onClose()}
          />
        ) : null}
      </Row>
    </Card>
  );
}

/** The milestone a feature is in, with a picker to change it. */
export function FeatureMilestone({ s, f }: { s: State; f: any }) {
  const act = useAct();
  const r = ((s as any).roadmaps as any[] | undefined)?.find((x) => x.project_id === f.project_id);
  if (!r?.milestones.length) return null;
  const options = [{ value: "", label: "No milestone" }, ...r.milestones.map((m: any) => ({ value: String(m.id), label: m.target_date ? `${m.name} · due ${dayLabel(m.target_date)}` : m.name }))];
  return (
    <View style={{ flexDirection: "row", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
      <T muted size={13}>Milestone</T>
      <View style={{ flexBasis: 220, flexGrow: 0 }}>
        <Pick label="Milestone" value={f.milestone_id ? String(f.milestone_id) : ""} options={options} onChange={(v) => void act.run("feature.set_milestone", { id: f.id, milestone: v || null })} />
      </View>
    </View>
  );
}
