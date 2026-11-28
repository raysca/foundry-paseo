// Server fixes from BUGS batch H: a finished verifier's turns, one permission hook, follow-ups while a
// task waits on your answer.
import { test } from "node:test";
import assert from "node:assert/strict";
import { Store } from "../server/core/store";
import { Foundry } from "../server/core/foundry";
import { PaseoAdapter } from "../server/adapter/paseo";
import { FakeHost, fixtureRepo } from "./fake-host";

function foundry() {
  const store = new Store(":memory:");
  const host = new FakeHost(store);
  const f = new Foundry(store, host, { home: "", tickMs: 0, loop: () => ({ maxFixRounds: 1, questionWindowMs: 50, checkTimeoutMs: 30_000 }) });
  const p = store.createProject({ key: "SHT", name: "Shout", repo: fixtureRepo(), baseRef: "main" });
  return { store, host, f, p };
}

test("a follow-up while the task waits on your answer goes with the answer, not as a new attempt (S18)", async () => {
  const { store, f, p } = foundry();
  const i = store.createIssue({ projectId: p.id, origin: "quick", title: "Shout", status: "Ready" });
  const a = store.createAttempt(i.key, "shout", { name: "backend", steps: [] });
  store.updateAttempt(a.id, { builder_agent_id: "b1", workspace_id: "ws-1", step: "ended", outcome: "needs_human", ended_at: new Date().toISOString() });
  store.run("UPDATE issues SET status='Awaiting_Human' WHERE key=?", i.key);
  store.run("INSERT INTO questions(issue_key,attempt_id,agent_id,text,choices,status) VALUES(?,?,?,?,?,'waiting')", i.key, a.id, "b1", "Also -s?", "[]");
  const r = await f.tasks.followUp(i.key, "And keep the tests green.");
  assert.ok("queued" in r);
  assert.equal(store.all("SELECT id FROM attempts WHERE issue_key=?", i.key).length, 1, "no new attempt");
  assert.equal(store.issue(i.key)!.status, "Awaiting_Human");
});

test("only a verifier with a Verify running is treated as one (S7)", () => {
  const { store, f, p } = foundry();
  const feat = store.createFeature({ projectId: p.id, slug: "s", title: "S", idea: "S", flow: "standard", branch: "" });
  store.run("INSERT INTO verifications(feature_id,reviewer_agent_id,status) VALUES(?,?,'passed')", feat.id, "v-old");
  store.run("INSERT INTO verifications(feature_id,reviewer_agent_id,status) VALUES(?,?,'running')", feat.id, "v-now");
  assert.equal(f.delivery.isVerifier("v-old"), false);
  assert.equal(f.delivery.isVerifier("v-now"), true);
});

test("a read-only role's permission request is denied without marking it waiting on you; a builder's waits (S10)", async () => {
  const store = new Store(":memory:");
  const hooks: Record<string, (e: any, ctx: any) => Promise<unknown>> = {};
  const server = { addHook: (name: string, fn: any) => ((hooks[name] = fn), () => {}) };
  const answers: unknown[] = [];
  const paseo = { agents: { ref: () => ({ respondToPermission: async (r: unknown) => void answers.push(r) }) } };
  const adapter = new PaseoAdapter(server as never, paseo as never, store, { daemonUrl: "ws://x" } as never);
  const waiting: [string, boolean][] = [];
  adapter.install({ onPermission: (id: string, w: boolean) => void waiting.push([id, w]), onNativeQuestion: async () => null } as never, {}, () => {});
  for (const [id, role] of [["r1", "reviewer"], ["b1", "builder"]] as const)
    store.registerAgent({ agent_id: id, role, project_id: null, feature_id: null, issue_key: null, attempt_id: null, workspace_id: null });
  await hooks["agent.permission.before"]!({ agent: { id: "r1" }, request: { id: "q1", kind: "tool" } }, { paseo });
  await hooks["agent.permission.before"]!({ agent: { id: "b1" }, request: { id: "q2", kind: "tool" } }, { paseo });
  assert.deepEqual(waiting, [["b1", true]]);
  assert.equal(answers.length, 1, "the reviewer's request was answered (denied)");
});
