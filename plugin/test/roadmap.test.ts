// Milestones and the roadmap forecast (M3.6): you create, edit, order and fill milestones; the forecast
// is arithmetic from recent throughput and always says its basis.
import { test } from "node:test";
import assert from "node:assert/strict";
import { Store } from "../server/core/store";
import { FoundryError } from "../server/core/model";
import { DEFAULT_TASKS_PER_FEATURE, Milestones } from "../server/core/roadmap";

const code = (c: string) => (e: unknown) => e instanceof FoundryError && e.code === c;
const NOW = Date.parse("2026-12-01T12:00:00Z");

function setup() {
  const store = new Store(":memory:");
  const p = store.createProject({ key: "SHT", name: "Shout", repo: "/tmp/shout", baseRef: "main" });
  const ms = new Milestones(store);
  let n = 0;
  const feature = (title: string, stage = "build") => {
    const f = store.createFeature({ projectId: p.id, slug: `f${++n}`, title, idea: title, flow: "standard", branch: `f${n}` });
    store.run("UPDATE features SET stage=? WHERE id=?", stage, f.id);
    return store.feature(f.id)!;
  };
  const tasks = (featureId: number | null, statuses: string[]) =>
    statuses.map((status) => store.createIssue({ projectId: p.id, featureId, origin: featureId ? "feature" : "quick", title: `t ${status}`, status: status as never }));
  /** `n` tasks that reached Done `daysAgo` days before NOW. */
  const finished = (count: number, daysAgo: number) => {
    for (const i of tasks(null, Array(count).fill("Done")))
      store.run(
        "INSERT INTO events(at,actor,kind,project_id,issue_key,detail) VALUES(?,?,?,?,?,?)",
        new Date(NOW - daysAgo * 86_400_000).toISOString().replace("T", " ").slice(0, 19),
        "you",
        "issue_status",
        p.id,
        i.key,
        JSON.stringify({ from: "In_Review", to: "Done" }),
      );
  };
  return { store, p, ms, feature, tasks, finished };
}

test("you create, edit, order and delete milestones; every change is ledgered", () => {
  const { store, p, ms, feature } = setup();
  const a = ms.create(p.id, { name: "Beta", goal: "Usable by friends", targetDate: "2026-12-20" });
  const b = ms.create(p.id, { name: "Launch" });
  assert.deepEqual(ms.list(p.id).map((m) => [m.name, m.position]), [["Beta", 0], ["Launch", 1]]);
  assert.throws(() => ms.create(p.id, { name: "beta" }), code("MILESTONE_NAME_TAKEN"));
  assert.throws(() => ms.create(p.id, { name: "  " }), code("MILESTONE_NAME_REQUIRED"));
  assert.throws(() => ms.create(p.id, { name: "X", targetDate: "2026-02-30" }), code("INVALID_DATE"));
  assert.throws(() => ms.create(p.id, { name: "X", targetDate: "next week" }), code("INVALID_DATE"));

  ms.update(a.id, { targetDate: "2027-01-10", goal: "Friends use it daily" });
  assert.equal(ms.get(a.id).target_date, "2027-01-10");
  assert.throws(() => ms.update(b.id, { name: "Beta" }), code("MILESTONE_NAME_TAKEN"));
  ms.update(a.id, { targetDate: null });
  assert.equal(ms.get(a.id).target_date, null);

  ms.reorder(p.id, [b.id]);
  assert.deepEqual(ms.list(p.id).map((m) => m.name), ["Launch", "Beta"]);

  const f = feature("CSV export");
  ms.assign(f.id, a.id);
  assert.equal(store.feature(f.id)!.milestone_id, a.id);
  ms.assign(f.id, b.id);
  ms.remove(b.id);
  assert.equal(store.feature(f.id)!.milestone_id, null, "a deleted milestone's features stay, in no milestone");
  const kinds = store.events({ limit: 50 }).map((e) => e.kind);
  for (const k of ["milestone_created", "milestone_updated", "milestones_reordered", "feature_milestone", "milestone_deleted"]) assert.ok(kinds.includes(k), k);
});

test("a feature can't go in another project's milestone", () => {
  const { store, ms, feature } = setup();
  const other = store.createProject({ key: "OTH", name: "Other", repo: "/tmp/other", baseRef: "main" });
  const m = ms.create(other.id, { name: "Elsewhere" });
  assert.throws(() => ms.assign(feature("X").id, m.id), code("NOT_FOUND"));
});

test("the forecast is tasks left over recent throughput, milestone after milestone, and says its basis", () => {
  const { p, ms, feature, tasks, finished } = setup();
  // 14 tasks in the last 14 days: one a day. Older work doesn't count.
  finished(10, 3);
  finished(4, 13);
  finished(20, 30);
  const beta = ms.create(p.id, { name: "Beta", targetDate: "2026-12-05" });
  const launch = ms.create(p.id, { name: "Launch", targetDate: "2027-01-31" });
  const csv = feature("CSV export");
  tasks(csv.id, ["Done", "Done", "In_Progress", "Ready", "Ready", "Cancelled"]);
  ms.assign(csv.id, beta.id);
  const dark = feature("Dark mode");
  tasks(dark.id, ["In_Review", "Backlog"]);
  ms.assign(dark.id, beta.id);
  // No task list yet: counts as the average of planned features (5 and 2 tasks: 4 when rounded).
  const offline = feature("Offline mode", "spec");
  ms.assign(offline.id, launch.id);
  feature("Loose end", "plan");

  const r = ms.roadmap(p.id, NOW);
  assert.deepEqual(r.throughput, { window_days: 14, done: 14, per_day: 1 });
  assert.equal(r.tasks_per_feature, 4);
  const [b, l] = r.milestones;
  assert.equal(b!.tasks_left, 5);
  assert.equal(b!.forecast_date, "2026-12-06");
  assert.equal(b!.late_days, 1, "a day past its target");
  assert.match(b!.basis, /5 tasks to go at 1 a day \(14 done in the last 14 days\) is 5 days\./);
  assert.equal(l!.tasks_left, 4);
  assert.equal(l!.estimated_tasks, 4);
  assert.equal(l!.forecast_date, "2026-12-10", "after Beta's 5 tasks, its own 4");
  assert.ok(l!.late_days! < 0);
  assert.match(l!.basis, /That counts 5 tasks in milestones before it\./);
  assert.match(l!.basis, /1 feature with no task list yet counts as 4 tasks each\./);
  assert.deepEqual(r.unassigned.map((f) => f.title), ["Loose end"]);
});

test("with no recent throughput there is no forecast, and the roadmap says why", () => {
  const { p, ms, feature, tasks } = setup();
  const m = ms.create(p.id, { name: "Beta" });
  const f = feature("Search");
  tasks(f.id, ["Ready"]);
  ms.assign(f.id, m.id);
  const r = ms.roadmap(p.id, NOW);
  assert.equal(r.milestones[0]!.forecast_date, null);
  assert.match(r.milestones[0]!.basis, /no task finished in the last 14 days/);
  assert.match(r.basis, /nothing can be forecast yet/);
  // With nothing planned anywhere, a feature with no task list counts as the default.
  const g = feature("Export", "clarify");
  ms.assign(g.id, m.id);
  assert.equal(ms.roadmap(p.id, NOW).tasks_per_feature, 1);
  const { p: p2, ms: ms2, feature: feature2 } = setup();
  const m2 = ms2.create(p2.id, { name: "Only ideas" });
  ms2.assign(feature2("Idea", "clarify").id, m2.id);
  assert.equal(ms2.roadmap(p2.id, NOW).milestones[0]!.tasks_left, DEFAULT_TASKS_PER_FEATURE);
});

test("a milestone whose features all shipped is done", () => {
  const { p, ms, feature } = setup();
  const m = ms.create(p.id, { name: "Alpha" });
  ms.assign(feature("Shout", "done").id, m.id);
  const r = ms.roadmap(p.id, NOW).milestones[0]!;
  assert.equal(r.done, true);
  assert.match(r.basis, /Every feature in it has shipped/);
});
