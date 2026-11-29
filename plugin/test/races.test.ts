// Concurrency: work that checks then acts across an await must not run twice (BUGS SV1, SV3).
import { test } from "node:test";
import assert from "node:assert/strict";
import { Store } from "../server/core/store";
import { Locks } from "../server/core/locks";
import { TaskLoop } from "../server/core/taskloop";
import { Foundry } from "../server/core/foundry";
import { ensureIntegration } from "../server/core/features";
import { FakeHost, fixtureRepo } from "./fake-host";

async function loopSetup() {
  const repo = fixtureRepo();
  const store = new Store(":memory:");
  const host = new FakeHost(store);
  const loop = new TaskLoop(store, host, new Locks(), { maxFixRounds: 2, questionWindowMs: 50, checkTimeoutMs: 30_000 });
  host.loop = loop;
  host.behaviours.builder = (t) => t.write("done.txt", "ok\n");
  host.behaviours.reviewer = (t) => void loop.reportVerdict(t.agentId, { decision: "pass", reason: "ok" });
  const p = store.createProject({ key: "SHT", name: "Shout", repo, baseRef: "main" });
  const f0 = store.createFeature({ projectId: p.id, slug: "shout", title: "Shout", idea: "louder", flow: "standard", branch: "foundry/feature/shout" });
  const f = await ensureIntegration(store, host, f0.id);
  const i = store.createIssue({ projectId: p.id, featureId: f.id, origin: "feature", title: "x", status: "Ready" });
  return { store, host, loop, i };
}

test("SV1: two starts of one Ready task at once make one attempt and one builder", async () => {
  const { store, host, loop, i } = await loopSetup();
  host.behaviours.builder = () => new Promise((r) => setTimeout(r, 200));
  const r = await Promise.allSettled([loop.start(i.key, "you"), loop.start(i.key, "you")]);
  assert.deepEqual(r.map((x) => x.status), ["fulfilled", "fulfilled"]);
  assert.equal(store.all("SELECT id FROM attempts WHERE issue_key=?", i.key).length, 1);
  await host.idle();
});

test("SV1: two follow-ups sent together run one after the other, never two attempts on one builder at once", async () => {
  const { store, host, loop, i } = await loopSetup();
  await loop.start(i.key, "you");
  await host.idle();
  assert.equal(store.issue(i.key)!.status, "In_Review");
  const [one, two] = await Promise.all([loop.followUp(i.key, "one"), loop.followUp(i.key, "two")]);
  // The first starts a turn; the second waits for that turn's end.
  assert.ok("id" in one!);
  assert.ok("queued" in two!);
  assert.ok(store.activeAttempts().length <= 1);
  await host.idle();
  const atts = store.all<{ n: number; ended_at: string; created_at: string }>("SELECT n,ended_at FROM attempts WHERE issue_key=? ORDER BY n", i.key);
  assert.equal(atts.length, 3);
  assert.ok(atts.every((a) => a.ended_at));
  assert.equal(store.issue(i.key)!.status, "In_Review");
});

test("SV3: overlapping scheduler ticks open the next slice's workspace once", async () => {
  const repo = fixtureRepo();
  const store = new Store(":memory:");
  const host = new FakeHost(store);
  const foundry = new Foundry(store, host, { home: "", tickMs: 0, loop: () => ({ maxFixRounds: 1, questionWindowMs: 50, checkTimeoutMs: 30_000 }) });
  foundry.requireSetup = async () => {};
  host.loop = foundry;
  const p = store.createProject({ key: "SHT", name: "Shout", repo, baseRef: "main" });
  const f0 = store.createFeature({ projectId: p.id, slug: "shout", title: "Shout", idea: "louder", flow: "standard", branch: "foundry/feature/shout" });
  for (const d of store.docs(f0.id)) store.updateDoc(f0.id, d.kind, { status: "approved" });
  const f = await ensureIntegration(store, host, f0.id);
  store.addSlice(f.id, { n: 1, title: "one", status: "building", branch: f.branch, workspaceId: f.integration_workspace_id, path: f.integration_path, headSha: f.head_sha });
  store.addSlice(f.id, { n: 2, title: "two", status: "planned" });
  store.setStage(f.id, "ship");
  let made = 0;
  const orig = host.createWorktreeWorkspace.bind(host);
  // Paseo runs the project's setup when it makes a workspace, which can take minutes.
  host.createWorktreeWorkspace = async (o) => {
    if (o.purpose === "integration") made++;
    await new Promise((r) => setTimeout(r, 300));
    return orig(o);
  };
  const later = (ms: number) => new Promise((r) => setTimeout(r, ms)).then(() => foundry.tick());
  await Promise.all([foundry.tick(), later(50), later(100)]);
  assert.equal(made, 1);
  assert.equal(store.slices(f.id).find((s) => s.n === 2)!.status, "building");
});
