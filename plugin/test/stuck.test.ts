// States nothing gets out of: a PM reply dropped by its own watchdog (BUGS SV4), and tasks waiting on
// a cancelled dependency (BUGS SV6).
import { test } from "node:test";
import assert from "node:assert/strict";
import { Store, type ChatMessage } from "../server/core/store";
import { Locks } from "../server/core/locks";
import { TaskLoop } from "../server/core/taskloop";
import { Foundry } from "../server/core/foundry";
import { ensureIntegration } from "../server/core/features";
import { FakeHost, fixtureRepo } from "./fake-host";

test("SV4: supervision leaves a PM turn alone while its agent is still being created, and the reply reaches the chat", async () => {
  const repo = fixtureRepo();
  const store = new Store(":memory:");
  const host = new FakeHost(store);
  const foundry = new Foundry(store, host, { home: "", tickMs: 0, loop: () => ({ maxFixRounds: 1, questionWindowMs: 50, checkTimeoutMs: 30_000 }) });
  foundry.requireSetup = async () => {};
  host.loop = foundry;
  const p = store.createProject({ key: "SHT", name: "Shout", repo, baseRef: "main" });
  const chat = () => store.all<ChatMessage>("SELECT role,text FROM chat WHERE project_id=? ORDER BY id", p.id);
  // Paseo doesn't know an agent before it is created.
  const known = new Set<string>();
  host.agentStatus = async (id?: string) => (known.has(id!) ? "running" : "gone");
  // Creating the PM workspace runs the project's setup: slow.
  const origWs = host.createWorktreeWorkspace.bind(host);
  host.createWorktreeWorkspace = async (o) => {
    await new Promise((r) => setTimeout(r, 300));
    return origWs(o);
  };
  const origStart = host.startAgent.bind(host);
  host.startAgent = async (s) => {
    known.add(s.agentId);
    return origStart(s);
  };
  host.behaviours.pm = (t) => t.reply("Here is the answer.");
  const sending = foundry.pm.send(p.id, "Where are we?");
  await new Promise((r) => setTimeout(r, 50));
  await foundry.pm.supervise(); // a scheduler tick while the workspace is made
  await sending;
  await host.idle();
  assert.ok(chat().some((m) => m.role === "pm" && m.text === "Here is the answer."));
  assert.ok(!chat().some((m) => /stopped without replying/.test(m.text)));
});

test("SV6: cancelling a task drops it from its dependents, which move to Ready and can start", async () => {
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
  const a = store.createIssue({ projectId: p.id, featureId: f.id, origin: "feature", title: "a", status: "Ready" });
  const b = store.createIssue({ projectId: p.id, featureId: f.id, origin: "feature", title: "b", status: "Backlog" });
  const c = store.createIssue({ projectId: p.id, featureId: f.id, origin: "feature", title: "c", status: "Backlog" });
  store.addDep(b.key, a.key);
  store.addDep(c.key, a.key);
  store.addDep(c.key, b.key); // c still waits for b
  loop.cancel(a.key, "you");
  assert.equal(store.issue(b.key)!.status, "Ready");
  assert.equal(store.issue(c.key)!.status, "Backlog");
  assert.deepEqual(store.deps(c.key).map((d) => d.depends_on), [b.key]);
  assert.equal(store.events({ issue: b.key }).filter((e) => e.kind === "dependency_dropped").length, 1);
  await loop.start(b.key, "you");
  await host.idle();
  assert.equal(store.issue(b.key)!.status, "In_Review");
});
