// Agent reviews stay bound to the commit they reviewed (BUGS SV2, SV5).
import { test } from "node:test";
import assert from "node:assert/strict";
import { Store } from "../server/core/store";
import { Locks } from "../server/core/locks";
import { TaskLoop } from "../server/core/taskloop";
import { ensureIntegration } from "../server/core/features";
import { FakeHost, fixtureRepo, run, type Behaviour } from "./fake-host";

async function setup(reviewer: (loop: TaskLoop, store: Store) => Behaviour) {
  const repo = fixtureRepo();
  const store = new Store(":memory:");
  const host = new FakeHost(store);
  const loop = new TaskLoop(store, host, new Locks(), { maxFixRounds: 2, questionWindowMs: 50, checkTimeoutMs: 30_000 });
  host.loop = loop;
  host.behaviours.builder = (t) => t.write("done.txt", "ok\n");
  host.behaviours.reviewer = reviewer(loop, store);
  const p = store.createProject({ key: "SHT", name: "Shout", repo, baseRef: "main" });
  const f0 = store.createFeature({ projectId: p.id, slug: "shout", title: "Shout", idea: "louder", flow: "standard", branch: "foundry/feature/shout" });
  const f = await ensureIntegration(store, host, f0.id);
  const i = store.createIssue({ projectId: p.id, featureId: f.id, origin: "feature", title: "x", status: "Ready" });
  return { store, host, loop, i };
}

test("SV2: a reviewer's commit is reset, and the task can be accepted", async () => {
  const { store, host, loop, i } = await setup((loop) => (t) => {
    t.write("fmt.txt", "formatted\n");
    t.git("add", "-A");
    t.git("commit", "-q", "-m", "reviewer fmt");
    loop.reportVerdict(t.agentId, { decision: "pass", reason: "ok" });
  });
  await loop.start(i.key, "you");
  await host.idle();
  const a = store.latestAttempt(i.key)!;
  assert.equal(store.issue(i.key)!.status, "In_Review");
  assert.equal(run(a.worktree_path!, "git", "rev-parse", "HEAD").trim(), a.head_sha);
  assert.equal(store.all("SELECT 1 FROM events WHERE kind='reviewer_changes_reset'").length, 1);
  const r = await loop.review(i.key);
  await loop.accept(i.key, r.head_sha!, r.tree_sha!);
  assert.equal(store.issue(i.key)!.status, "Done");
});

test("SV5: code that moves during review is checked and reviewed again before it comes to you", async () => {
  let rounds = 0;
  const { store, host, loop, i } = await setup((loop, store) => async (t) => {
    rounds++;
    if (rounds === 1) {
      // You message the builder in Paseo meanwhile: it edits and ends a turn Foundry didn't start.
      const a = store.attemptByAgent(t.agentId)!;
      t.write("extra.txt", "unreviewed\n");
      await loop.onTurnEnd(a.builder_agent_id!, { kind: "completed" }, false);
    }
    loop.reportVerdict(t.agentId, { decision: "pass", reason: "ok" });
  });
  await loop.start(i.key, "you");
  await host.idle();
  const a = store.latestAttempt(i.key)!;
  assert.equal(rounds, 2);
  assert.equal(store.issue(i.key)!.status, "In_Review");
  assert.equal(store.all("SELECT 1 FROM events WHERE kind='review_outdated'").length, 1);
  // The pass on record is for the commit the task is at now, and a review ran at it.
  const passes = store.all<{ head_sha: string }>("SELECT head_sha FROM reviews WHERE attempt_id=? AND decision='pass'", a.id);
  assert.deepEqual(passes.map((x) => x.head_sha), [a.head_sha]);
  assert.ok(store.all<{ sha: string }>("SELECT sha FROM runs WHERE attempt_id=? AND kind='review'", a.id).some((r) => r.sha === a.head_sha));
});

test("SV8: accepting a task while a spec-change turn writes in the feature's worktree is refused with FEATURE_BUSY", async () => {
  const { Foundry } = await import("../server/core/foundry");
  const { FoundryError } = await import("../server/core/model");
  const repo = fixtureRepo();
  const store = new Store(":memory:");
  const host = new FakeHost(store);
  const foundry = new Foundry(store, host, { home: "", tickMs: 0, loop: () => ({ maxFixRounds: 1, questionWindowMs: 50, checkTimeoutMs: 30_000 }) });
  foundry.requireSetup = async () => {};
  host.loop = foundry;
  host.behaviours.builder = (t) => t.write("done.txt", "ok\n");
  host.behaviours.reviewer = (t) => void foundry.tasks.reportVerdict(t.agentId, { decision: "pass", reason: "ok" });
  const p = store.createProject({ key: "SHT", name: "Shout", repo, baseRef: "main" });
  const f0 = store.createFeature({ projectId: p.id, slug: "shout", title: "Shout", idea: "louder", flow: "standard", branch: "foundry/feature/shout" });
  const f = await ensureIntegration(store, host, f0.id);
  const i = store.createIssue({ projectId: p.id, featureId: f.id, origin: "feature", title: "x", status: "Ready" });
  await foundry.tasks.start(i.key, "you");
  await host.idle();
  const a = store.latestAttempt(i.key)!;
  foundry.planning.isBusy = (id: number) => id === f.id;
  await assert.rejects(foundry.accept(i.key, a.head_sha!, a.tree_sha!), (e) => e instanceof FoundryError && e.code === "FEATURE_BUSY");
  assert.equal(store.setting(`feature_hold:${f.id}`) || null, null);
  foundry.planning.isBusy = () => false;
  await foundry.accept(i.key, a.head_sha!, a.tree_sha!);
  assert.equal(store.issue(i.key)!.status, "Done");
});
