// Milestones and the roadmap (M3.6). You own them: a milestone has a name, a goal, an optional target
// date and its features, and you create, edit, order and fill them directly or by saying yes to the
// project manager's card. The roadmap forecasts each milestone from recent throughput, arithmetic only,
// and always shows its basis: how many tasks finished lately, how many are left, and which ones are guesses.
import { FoundryError, TERMINAL_STATUSES, type Actor } from "./model";
import type { Feature, Store } from "./store";

export interface Milestone {
  id: number;
  project_id: number;
  name: string;
  goal: string;
  /** YYYY-MM-DD, or null for no date. */
  target_date: string | null;
  position: number;
  created_at: string;
}

/** Throughput is measured over this many days. */
export const WINDOW_DAYS = 14;
/** A feature with no task list yet counts as this many tasks when the project has no planned feature to go by. */
export const DEFAULT_TASKS_PER_FEATURE = 5;
const DAY = 86_400_000;

export interface RoadmapFeature {
  id: number;
  slug: string;
  title: string;
  stage: string;
  status: string;
  tasks_total: number;
  tasks_left: number;
  /** No task list yet: tasks_left is the project's average, a guess. */
  estimated: boolean;
}

export interface RoadmapMilestone extends Milestone {
  features: RoadmapFeature[];
  tasks_left: number;
  /** Of tasks_left, how many are guesses for features with no task list. */
  estimated_tasks: number;
  /** Every feature shipped (or cancelled), and at least one shipped. */
  done: boolean;
  /** The day the milestone's last task is forecast to finish, or null with no throughput to go by. */
  forecast_date: string | null;
  /** Days the forecast is past the target date (0 or less: on time); null without both dates. */
  late_days: number | null;
  /** In words: the arithmetic behind forecast_date. */
  basis: string;
}

export interface Roadmap {
  project_id: number;
  throughput: { window_days: number; done: number; per_day: number };
  tasks_per_feature: number;
  milestones: RoadmapMilestone[];
  /** Features in no milestone (not cancelled, not done). */
  unassigned: RoadmapFeature[];
  basis: string;
}

const DATE = /^\d{4}-\d{2}-\d{2}$/;

function validDate(d: string) {
  if (!DATE.test(d)) return false;
  const t = Date.parse(`${d}T00:00:00Z`);
  return Number.isFinite(t) && new Date(t).toISOString().slice(0, 10) === d;
}

const day = (ms: number) => new Date(ms).toISOString().slice(0, 10);
const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const rate = (n: number) => (Number.isInteger(n) ? String(n) : n.toFixed(1));

export class Milestones {
  constructor(private store: Store) {}

  list(projectId: number) {
    return this.store.all<Milestone>("SELECT * FROM milestones WHERE project_id=? ORDER BY position, id", projectId);
  }

  get(id: number) {
    const m = this.store.get<Milestone>("SELECT * FROM milestones WHERE id=?", id);
    if (!m) throw new FoundryError("NOT_FOUND", `No milestone ${id}`);
    return m;
  }

  /** A milestone of this project by id or by name (case ignored), for the project manager's proposals. */
  find(projectId: number, ref: string | number) {
    const all = this.list(projectId);
    const m = all.find((x) => String(x.id) === String(ref)) ?? all.find((x) => x.name.toLowerCase() === String(ref).trim().toLowerCase());
    if (!m) throw new FoundryError("NOT_FOUND", `No milestone ${ref} in this project`);
    return m;
  }

  private check(projectId: number, o: { name?: string; targetDate?: string | null }, self?: number) {
    if (o.name !== undefined) {
      const name = o.name.trim();
      if (!name) throw new FoundryError("MILESTONE_NAME_REQUIRED", "Give the milestone a name.");
      if (name.length > 80) throw new FoundryError("MILESTONE_NAME_REQUIRED", "Keep the name under 80 characters.");
      const taken = this.store.get<{ id: number }>("SELECT id FROM milestones WHERE project_id=? AND lower(name)=lower(?)", projectId, name);
      if (taken && taken.id !== self) throw new FoundryError("MILESTONE_NAME_TAKEN", `There's already a milestone called ${name}.`);
    }
    if (o.targetDate && !validDate(o.targetDate)) throw new FoundryError("INVALID_DATE", "Write the target date as YYYY-MM-DD.");
  }

  /** Validate a create without writing it (for a card the project manager proposes). */
  validateCreate(projectId: number, o: { name: string; targetDate?: string | null }) {
    if (!this.store.project(projectId)) throw new FoundryError("NOT_FOUND", `No project ${projectId}`);
    this.check(projectId, o);
  }

  validateUpdate(id: number, o: { name?: string; goal?: string; targetDate?: string | null }) {
    const m = this.get(id);
    this.check(m.project_id, o, id);
    return m;
  }

  create(projectId: number, o: { name: string; goal?: string; targetDate?: string | null }, actor: Actor = "you") {
    this.validateCreate(projectId, o);
    const position = (this.store.get<{ n: number | null }>("SELECT MAX(position) n FROM milestones WHERE project_id=?", projectId)?.n ?? -1) + 1;
    const r = this.store.run(
      "INSERT INTO milestones(project_id,name,goal,target_date,position) VALUES(?,?,?,?,?)",
      projectId,
      o.name.trim(),
      (o.goal ?? "").trim(),
      o.targetDate || null,
      position,
    );
    const id = Number(r.lastInsertRowid);
    this.store.event("milestone_created", { actor, project: projectId, detail: { milestone: id, name: o.name.trim(), target_date: o.targetDate || null } });
    return this.get(id);
  }

  update(id: number, o: { name?: string; goal?: string; targetDate?: string | null }, actor: Actor = "you") {
    const m = this.validateUpdate(id, o);
    const patch: Record<string, string | null> = {};
    if (o.name !== undefined && o.name.trim() !== m.name) patch.name = o.name.trim();
    if (o.goal !== undefined && o.goal.trim() !== m.goal) patch.goal = o.goal.trim();
    if (o.targetDate !== undefined && (o.targetDate || null) !== m.target_date) patch.target_date = o.targetDate || null;
    if (!Object.keys(patch).length) return m;
    const cols = Object.keys(patch);
    this.store.run(`UPDATE milestones SET ${cols.map((c) => `${c}=?`).join(", ")} WHERE id=?`, ...cols.map((c) => patch[c]!), id);
    const from = Object.fromEntries(cols.map((c) => [c, (m as unknown as Record<string, unknown>)[c]]));
    this.store.event("milestone_updated", { actor, project: m.project_id, detail: { milestone: id, from, to: patch } });
    return this.get(id);
  }

  /** Delete a milestone; its features stay, in no milestone. */
  remove(id: number, actor: Actor = "you") {
    const m = this.get(id);
    this.store.tx(() => {
      const moved = this.store.all<{ id: number }>("SELECT id FROM features WHERE milestone_id=?", id).map((f) => f.id);
      this.store.run("UPDATE features SET milestone_id=NULL WHERE milestone_id=?", id);
      this.store.run("DELETE FROM milestones WHERE id=?", id);
      this.store.event("milestone_deleted", { actor, project: m.project_id, detail: { milestone: id, name: m.name, features: moved } });
    });
    return { deleted: id };
  }

  /** Put the project's milestones in this order (ids not listed keep their relative order after these). */
  reorder(projectId: number, ids: number[], actor: Actor = "you") {
    const all = this.list(projectId);
    for (const id of ids) if (!all.some((m) => m.id === id)) throw new FoundryError("NOT_FOUND", `No milestone ${id} in this project`);
    const order = [...ids, ...all.map((m) => m.id).filter((id) => !ids.includes(id))];
    this.store.tx(() => {
      order.forEach((id, n) => this.store.run("UPDATE milestones SET position=? WHERE id=?", n, id));
      this.store.event("milestones_reordered", { actor, project: projectId, detail: { order } });
    });
    return this.list(projectId);
  }

  /** Validate a move; returns the feature and the milestone (null: out of any milestone). */
  validateAssign(featureId: number, milestoneId: number | null) {
    const f = this.store.feature(featureId);
    if (!f) throw new FoundryError("NOT_FOUND", `No feature ${featureId}`);
    const m = milestoneId == null ? null : this.get(milestoneId);
    if (m && m.project_id !== f.project_id) throw new FoundryError("NOT_FOUND", `Milestone ${m.id} is in another project`);
    return { f, m };
  }

  /** Put a feature in a milestone, or in none. */
  assign(featureId: number, milestoneId: number | null, actor: Actor = "you") {
    const { f, m } = this.validateAssign(featureId, milestoneId);
    if (f.milestone_id === (m?.id ?? null)) return this.store.feature(featureId)!;
    this.store.updateFeature(featureId, { milestone_id: m?.id ?? null });
    this.store.event("feature_milestone", { actor, project: f.project_id, feature: f.id, detail: { from: f.milestone_id, to: m?.id ?? null, name: m?.name ?? null } });
    return this.store.feature(featureId)!;
  }

  // ---------- forecast ----------
  /**
   * The roadmap of a project. Throughput is the tasks that reached Done in the last WINDOW_DAYS days.
   * Milestones are worked in order, so a milestone's forecast counts the tasks left in it and in every
   * milestone before it. A feature with no task list yet counts as the project's average tasks per
   * planned feature (DEFAULT_TASKS_PER_FEATURE with none to go by), and the basis says so.
   */
  roadmap(projectId: number, now = Date.now()): Roadmap {
    const since = new Date(now - WINDOW_DAYS * DAY).toISOString().replace("T", " ").slice(0, 19);
    const done = this.store.get<{ n: number }>(
      "SELECT COUNT(DISTINCT issue_key) n FROM events WHERE kind='issue_status' AND project_id=? AND json_extract(detail,'$.to')='Done' AND at>=?",
      projectId,
      since,
    )?.n ?? 0;
    const perDay = done / WINDOW_DAYS;
    const issues = this.store.issues({ projectId }).filter((i) => i.feature_id);
    const byFeature = new Map<number, { total: number; left: number }>();
    for (const i of issues) {
      if (i.status === "Cancelled") continue;
      const x = byFeature.get(i.feature_id!) ?? { total: 0, left: 0 };
      x.total++;
      if (!TERMINAL_STATUSES.includes(i.status)) x.left++;
      byFeature.set(i.feature_id!, x);
    }
    const planned = [...byFeature.values()].filter((x) => x.total > 0);
    const perFeature = planned.length ? Math.max(1, Math.round(planned.reduce((n, x) => n + x.total, 0) / planned.length)) : DEFAULT_TASKS_PER_FEATURE;
    const row = (f: Feature): RoadmapFeature => {
      const x = byFeature.get(f.id);
      const shipped = f.stage === "done" || f.status === "cancelled";
      const estimated = !shipped && !x?.total;
      return {
        id: f.id,
        slug: f.slug,
        title: f.title,
        stage: f.stage,
        status: f.status,
        tasks_total: x?.total ?? 0,
        tasks_left: shipped ? 0 : estimated ? perFeature : x!.left,
        estimated,
      };
    };
    const features = this.store.features(projectId);
    let ahead = 0;
    const milestones = this.list(projectId).map((m): RoadmapMilestone => {
      const fs = features.filter((f) => f.milestone_id === m.id).map(row);
      const live = fs.filter((f) => f.status !== "cancelled");
      const left = live.reduce((n, f) => n + f.tasks_left, 0);
      const guessed = live.filter((f) => f.estimated);
      const estimatedTasks = guessed.reduce((n, f) => n + f.tasks_left, 0);
      const isDone = live.length > 0 && live.every((f) => f.stage === "done");
      const cum = ahead + left;
      ahead = cum;
      let forecast: string | null = null;
      let basis: string;
      if (isDone) {
        basis = "Every feature in it has shipped.";
      } else if (!live.length) {
        basis = "No features in it yet.";
      } else if (!left) {
        basis = "No tasks left; its features are in Verify or Ship.";
        forecast = day(now);
      } else if (!done) {
        basis = `${plural(left, "task")} left, but no task finished in the last ${WINDOW_DAYS} days, so there's no forecast yet.`;
      } else {
        const days = Math.ceil(cum / perDay);
        forecast = day(now + days * DAY);
        basis = [
          `${plural(cum, "task")} to go at ${rate(perDay)} a day (${done} done in the last ${WINDOW_DAYS} days) is ${plural(days, "day")}.`,
          cum > left ? `That counts ${plural(cum - left, "task")} in milestones before it.` : "",
          guessed.length ? `${plural(guessed.length, "feature")} with no task list yet ${guessed.length === 1 ? "counts" : "count"} as ${perFeature} tasks each.` : "",
        ]
          .filter(Boolean)
          .join(" ");
      }
      const late = forecast && m.target_date ? Math.round((Date.parse(`${forecast}T00:00:00Z`) - Date.parse(`${m.target_date}T00:00:00Z`)) / DAY) : null;
      return { ...m, features: fs, tasks_left: left, estimated_tasks: estimatedTasks, done: isDone, forecast_date: forecast, late_days: late, basis };
    });
    const unassigned = features.filter((f) => !f.milestone_id && f.status !== "cancelled" && f.stage !== "done").map(row);
    return {
      project_id: projectId,
      throughput: { window_days: WINDOW_DAYS, done, per_day: Math.round(perDay * 100) / 100 },
      tasks_per_feature: perFeature,
      milestones,
      unassigned,
      basis: done
        ? `${plural(done, "task")} reached Done in the last ${WINDOW_DAYS} days: ${rate(perDay)} a day. Milestones are forecast in order, each after the ones before it.`
        : `No task reached Done in the last ${WINDOW_DAYS} days, so nothing can be forecast yet.`,
    };
  }
}
