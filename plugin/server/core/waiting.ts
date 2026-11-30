// Waiting on you, across projects (M3.6, FR-L4): every item that needs the developer, ordered by how much
// downstream work answering it unblocks, then oldest first. The daily digest posts it to each project's
// chat at a set local time with one push, and a stall nudge pushes an item once it has waited too long.
import type { NotifyOpen } from "../../shared/screens";
import type { Host } from "./host";
import { TERMINAL_STATUSES } from "./model";
import { featureRow } from "./overview";
import type { Milestones } from "./roadmap";
import { parse, type Store } from "./store";

export type WaitKind = "review" | "question" | "signoff" | "discovered" | "doc" | "clarify" | "planning_failed" | "delivery" | "card";

export interface WaitItem {
  /** Stable for the same thing waiting for the same reason: nudges are remembered by it. */
  id: string;
  kind: WaitKind;
  project_id: number;
  project_key: string;
  project_name: string;
  /** The task, when it is one. */
  key: string | null;
  feature_id: number | null;
  card_id: number | null;
  title: string;
  /** What it needs from you, in a few words. */
  detail: string;
  /** When it started waiting (SQLite UTC "YYYY-MM-DD HH:MM:SS"). */
  since: string;
  /** Tasks that can't move until you act: unfinished tasks that depend on it, or a feature's tasks left. */
  unblocks: number;
  open: NotifyOpen;
}

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
/** Milliseconds for SQLite's UTC "YYYY-MM-DD HH:MM:SS" or an ISO time. */
export const epoch = (ts: string) => Date.parse(/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}/.test(ts) ? `${ts.replace(" ", "T")}Z` : ts);

/** Unfinished tasks that depend on `key`, directly or through others. */
function downstream(store: Store, key: string, seen = new Set<string>()): number {
  for (const d of store.dependents(key)) {
    if (seen.has(d.issue_key)) continue;
    const i = store.issue(d.issue_key);
    if (!i || TERMINAL_STATUSES.includes(i.status)) continue;
    seen.add(d.issue_key);
    downstream(store, d.issue_key, seen);
  }
  return seen.size;
}

/** When a task last changed status (it has waited since then). */
function statusSince(store: Store, key: string, fallback: string) {
  return store.get<{ at: string }>("SELECT at FROM events WHERE issue_key=? AND kind='issue_status' ORDER BY id DESC LIMIT 1", key)?.at ?? fallback;
}

export function waitingOnYou(store: Store, milestones: Milestones, projectId?: number): WaitItem[] {
  const items: WaitItem[] = [];
  for (const p of store.projects()) {
    if (projectId && p.id !== projectId) continue;
    const base = { project_id: p.id, project_key: p.key, project_name: p.name };
    const featureTitle = (id: number | null) => (id ? store.feature(id)?.title : undefined);
    const signoffs = new Map(store.activeAttempts().filter((a) => a.waiting === "signoff").map((a) => [a.issue_key, a]));
    for (const i of store.issues({ projectId: p.id })) {
      const on = featureTitle(i.feature_id);
      const task = { ...base, key: i.key, feature_id: i.feature_id, card_id: null, title: i.title, open: { screen: "issue", key: i.key } as NotifyOpen };
      const gate = signoffs.get(i.key);
      if (gate) {
        items.push({ ...task, id: `signoff:${i.key}:${gate.id}`, kind: "signoff", detail: `Waits for your sign-off${on ? ` · ${on}` : ""}`, since: gate.started_at ?? i.updated_at, unblocks: downstream(store, i.key) });
      } else if (i.status === "In_Review") {
        const since = statusSince(store, i.key, i.updated_at);
        items.push({ ...task, id: `review:${i.key}:${since}`, kind: "review", detail: `Ready for your review${on ? ` · ${on}` : ""}`, since, unblocks: downstream(store, i.key) });
      } else if (i.status === "Awaiting_Human") {
        const q = store.get<{ id: number; text: string; asked_at: string }>("SELECT id, text, asked_at FROM questions WHERE issue_key=? AND status IN ('live','waiting') ORDER BY id DESC LIMIT 1", i.key);
        const since = q?.asked_at ?? statusSince(store, i.key, i.updated_at);
        items.push({ ...task, id: `question:${i.key}:${q?.id ?? since}`, kind: "question", detail: `Has a question for you${q ? `: ${q.text.split("\n")[0]!.slice(0, 120)}` : ""}`, since, unblocks: downstream(store, i.key) });
      } else if (i.origin === "discovered" && i.status === "Backlog") {
        items.push({ ...task, id: `discovered:${i.key}`, kind: "discovered", detail: `Found${i.found_in ? ` in ${i.found_in}` : " by an agent"}: start it or drop it`, since: i.created_at, unblocks: downstream(store, i.key) });
      }
    }
    // A feature waits on you beyond its tasks: a doc to review, Clarify questions, a failed planning turn,
    // Verify or Ship. Nothing of its remaining work can move until you act, so it unblocks all of it.
    const left = new Map<number, number>();
    const r = milestones.roadmap(p.id);
    for (const f of [...r.milestones.flatMap((m) => m.features), ...r.unassigned]) left.set(f.id, f.tasks_left);
    for (const f of store.features(p.id)) {
      if (f.status !== "active" || f.stage === "done") continue;
      const row = featureRow(store, f);
      const own = row.waiting_on_you - row.progress.split.in_review - row.progress.split.waiting;
      if (own <= 0) continue;
      const doc = store.docs(f.id).find((d) => d.status === "in_review");
      const questions = store.get<{ n: number; at: string | null }>("SELECT COUNT(*) n, MIN(asked_at) at FROM questions WHERE feature_id=? AND issue_key IS NULL AND status IN ('live','waiting')", f.id);
      const [kind, detail]: [WaitKind, string] = f.planning_error
        ? ["planning_failed", "Planning failed: retry or change it"]
        : doc
          ? ["doc", `${doc.kind === "tasks" ? "The task list" : `${doc.kind[0]!.toUpperCase()}${doc.kind.slice(1)}`} is in review`]
          : questions?.n
            ? ["clarify", `${plural(questions.n, "Clarify question")} for you`]
            : ["delivery", row.delivery_label ?? "Waiting on you"];
      const since = kind === "clarify" && questions?.at ? questions.at : f.updated_at;
      items.push({
        ...base,
        id: `${kind}:f${f.id}:${doc?.head_sha ?? since}`,
        kind,
        key: null,
        feature_id: f.id,
        card_id: null,
        title: f.title,
        detail,
        since,
        unblocks: kind === "delivery" ? 0 : (left.get(f.id) ?? 0),
        open: { screen: "feature", id: f.id },
      });
    }
    // Cards wait for your yes; a card that retries or reprioritises a task unblocks what depends on it.
    for (const c of store.all<{ id: number; actions: string; reason: string; thread: string; created_at: string }>("SELECT id, actions, reason, thread, created_at FROM cards WHERE project_id=? AND status='proposed' ORDER BY id", p.id)) {
      const acts = parse<{ action: string; issue?: string }[]>(c.actions, []);
      const keys = [...new Set(acts.map((a) => a.issue).filter((k): k is string => !!k))];
      const unblocks = acts.some((a) => a.action === "retry") ? keys.reduce((n, k) => n + 1 + downstream(store, k), 0) : 0;
      items.push({
        ...base,
        id: `card:${c.id}`,
        kind: "card",
        key: null,
        feature_id: null,
        card_id: c.id,
        title: c.reason.split("\n")[0]!.slice(0, 120) || `Card ${c.id}`,
        detail: "The project manager needs your yes",
        since: c.created_at,
        unblocks,
        open: { screen: "chat", project: p.key, thread: c.thread },
      });
    }
  }
  return items.sort((a, b) => b.unblocks - a.unblocks || epoch(a.since) - epoch(b.since));
}

/** One line for the digest and the nudge: "SHT-3 Add shout(): has a question for you… (unblocks 3 tasks)". */
export function itemLine(i: WaitItem) {
  return `${i.key ? `${i.key} ` : ""}${i.title}: ${i.detail[0]!.toLowerCase()}${i.detail.slice(1)}${i.unblocks ? ` (unblocks ${plural(i.unblocks, "task")})` : ""}`;
}

export interface DigestSettings {
  /** Local time of day "HH:MM" for the daily digest; empty turns it off. */
  digestTime: string;
  /** Push a nudge for an item that has waited this many hours; 0 turns nudges off. */
  stallHours: number;
}

const localDay = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;

/**
 * The daily digest and stall nudges. The digest goes once a local day, at or after the set time (a daemon
 * that was off at that time sends it when it's back the same day). It is posted to the Main thread of
 * each project with something waiting, as a Foundry note the project manager isn't asked about, with one
 * push across projects. A nudge pushes each item once when it has waited stallHours, and again only if it
 * starts waiting anew.
 */
export class Digest {
  constructor(
    private store: Store,
    private host: Host,
    private milestones: Milestones,
    private settings: () => DigestSettings,
  ) {}

  /** Post a Foundry note to a project's chat thread, shown to you and never sent to the project manager. */
  private note(projectId: number, text: string, context: Record<string, unknown>) {
    this.store.run("INSERT INTO chat(project_id,thread,role,text,context) VALUES(?,?,?,?,?)", projectId, "main", "system", text, JSON.stringify({ quiet: true, ...context }));
  }

  /** Due now? The set time has passed today (local) and today's digest hasn't gone. */
  due(now = new Date()) {
    const t = /^(\d{1,2}):(\d{2})$/.exec(this.settings().digestTime.trim());
    if (!t) return false;
    const minutes = now.getHours() * 60 + now.getMinutes();
    if (minutes < Number(t[1]) * 60 + Number(t[2])) return false;
    return this.store.setting("digest:last") !== localDay(now);
  }

  /** Called by the scheduler: send the digest when due, and any nudges. */
  async tick(now = new Date()) {
    if (this.due(now)) await this.send(now);
    await this.nudge(now);
  }

  /** The digest now, whatever the time (also the "Send the digest now" action). */
  async send(now = new Date()) {
    this.store.setSetting("digest:last", localDay(now));
    const all = waitingOnYou(this.store, this.milestones);
    const since = new Date(now.getTime() - 86_400_000).toISOString().replace("T", " ").slice(0, 19);
    const posted: number[] = [];
    for (const p of this.store.projects()) {
      const mine = all.filter((i) => i.project_id === p.id);
      const done = this.store.get<{ n: number }>("SELECT COUNT(DISTINCT issue_key) n FROM events WHERE kind='issue_status' AND project_id=? AND json_extract(detail,'$.to')='Done' AND at>=?", p.id, since)?.n ?? 0;
      const roadmap = this.milestones.roadmap(p.id, now.getTime());
      const open = roadmap.milestones.filter((m) => !m.done && m.features.length);
      if (!mine.length && !done && !open.length) continue;
      const lines = [`**Daily digest for ${p.name}**`];
      lines.push(mine.length ? `\n${plural(mine.length, "thing")} waiting on you, most unblocking first:\n${mine.map((i) => `- ${itemLine(i)}`).join("\n")}` : "\nNothing waits on you.");
      lines.push(`\nIn the last day: ${plural(done, "task")} done.`);
      if (open.length)
        lines.push(
          `\nMilestones:\n${open
            .map((m) => `- ${m.name}: ${plural(m.tasks_left, "task")} left${m.forecast_date ? `, forecast ${m.forecast_date}` : ", no forecast yet"}${m.target_date ? `, due ${m.target_date}` : ""}${m.late_days && m.late_days > 0 ? ` (${plural(m.late_days, "day")} late)` : ""}`)
            .join("\n")}`,
        );
      this.note(p.id, lines.join("\n"), { digest: true });
      posted.push(p.id);
    }
    this.store.event("digest_sent", { detail: { projects: posted, waiting: all.length } });
    if (all.length) {
      const one = new Set(all.map((i) => i.project_id)).size === 1;
      await this.host
        .notify({
          title: `Foundry: ${plural(all.length, "thing")} waiting on you`,
          body: `First: ${itemLine(all[0]!)}`,
          key: `digest:${localDay(now)}`,
          open: one ? { screen: "chat", project: all[0]!.project_key, thread: "main" } : { screen: "home" },
        })
        .catch(() => {});
    }
    return { projects: posted, waiting: all.length, first: all[0] ? itemLine(all[0]) : null };
  }

  /** Push each item once when it has waited stallHours. */
  async nudge(now = new Date()) {
    const hours = this.settings().stallHours;
    if (!hours) return { nudged: 0 };
    let n = 0;
    // What had already stalled before nudges began (an update, or nudges turned on) isn't pushed in a burst:
    // the digest lists it. Only what stalls from then on is nudged.
    let start = this.store.setting("nudge:start");
    if (!start) this.store.setSetting("nudge:start", (start = now.toISOString()));
    for (const i of waitingOnYou(this.store, this.milestones)) {
      const waited = (now.getTime() - epoch(i.since)) / 3_600_000;
      if (!(waited >= hours)) continue;
      const key = `nudged:${i.id}`;
      if (this.store.setting(key)) continue;
      this.store.setSetting(key, now.toISOString());
      if (epoch(i.since) + hours * 3_600_000 < Date.parse(start)) continue;
      const text = `${itemLine(i)}. It has waited on you for ${plural(Math.floor(waited), "hour")}.`;
      this.note(i.project_id, text, { nudge: true, ...(i.key ? { issue: i.key } : {}), ...(i.feature_id ? { feature: i.feature_id } : {}) });
      this.store.event("stall_nudge", { project: i.project_id, issue: i.key ?? undefined, feature: i.feature_id ?? undefined, detail: { item: i.id, hours: Math.floor(waited) } });
      await this.host.notify({ title: `Still waiting on you: ${i.key ?? i.title}`, body: text, key: `nudge:${i.id}`, open: i.open }).catch(() => {});
      n++;
    }
    return { nudged: n };
  }
}
