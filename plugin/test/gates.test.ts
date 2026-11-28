// Loop Designer, part 5: a human gate step (the task waits for your sign-off at its commit; reject sends it
// back for a rework) and a Paseo profile per agent step (the executor and model a step's agent runs on).
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { Store } from "../server/core/store";
import { Foundry } from "../server/core/foundry";
import { FoundryError } from "../server/core/model";
import { parseLoopFile } from "../server/core/loops";
import { FakeHost, fixtureRepo, run } from "./fake-host";

const code = (c: string) => (e: unknown) => e instanceof FoundryError && e.code === c;

const GATED = `steps:
  - kind: agent
    name: build
    profile: fast-builder
  - kind: check
    name: check
  - kind: human
    name: sign-off
    prompt: Check the wording reads well.
    back_to: build
    max_reworks: 1
  - kind: review
    name: review
    back_to: build
    profile: strict-reviewer
`;

function setup() {
  const repo = fixtureRepo();
  mkdirSync(join(repo, ".foundry/loops"), { recursive: true });
  writeFileSync(join(repo, ".foundry/loops/gated.yaml"), GATED);
  run(repo, "git", "add", "-A");
  run(repo, "git", "commit", "-q", "-m", "gated loop");
  const store = new Store(":memory:");
  const host = new FakeHost(store);
  const foundry = new Foundry(store, host, { home: "", tickMs: 0, loop: () => ({ maxFixRounds: 2, questionWindowMs: 50, checkTimeoutMs: 30_000, planningTimeoutMs: 0 }) });
  foundry.requireSetup = async () => {};
  host.loop = foundry;
  let n = 0;
  host.behaviours.builder = (t) => t.write("done.txt", `ok ${++n}\n`);
  host.behaviours.reviewer = (t) => void foundry.tasks.reportVerdict(t.agentId, { decision: "pass", reason: "ok" });
  const p = store.createProject({ key: "SHT", name: "Shout", repo, baseRef: "main" });
  store.setShipMode(p.id, "local_merge");
  return { repo, store, host, foundry, p };
}

test("loop files: a human gate sends back to an earlier agent; only the first agent step and reviews name a profile", () => {
  assert.deepEqual(parseLoopFile("gated", { steps: [{ kind: "agent", name: "build" }, { kind: "human", name: "ok", back_to: "build", prompt: "Look" }] }).errors, []);
  assert.deepEqual(parseLoopFile("x", { steps: [{ kind: "agent", name: "build" }, { kind: "human", name: "ok", back_to: "later" }] }).errors, ['Step "ok" goes back to "later", which is not an earlier step.']);
  assert.deepEqual(parseLoopFile("x", { steps: [{ kind: "agent", name: "build" }, { kind: "human", name: "ok", scripts: ["test"] }] }).errors, ['Step 2 (human) has an unknown field "scripts".']);
  assert.deepEqual(parseLoopFile("x", { steps: [{ kind: "agent", name: "build" }, { kind: "agent", name: "polish", profile: "big" }] }).errors, ['Step "polish": only the first agent step can name a profile (later agent steps continue its session).']);
  assert.deepEqual(parseLoopFile("x", { steps: [{ kind: "agent", name: "build", profile: 3 }] }).errors, ["Step 1: profile must be a Paseo profile id."]);
});

test("a task waits at the human gate for your sign-off at its commit; reject sends it back, sign off carries on through review", async () => {
  const { store, host, foundry, p } = setup();
  const i = await foundry.quick.create({ projectId: p.id, title: "Tidy the wording", loop: "gated", start: true });
  await host.idle();
  const a = store.latestAttempt(i.key)!;
  assert.equal(host.agents.get(a.builder_agent_id!)!.profile, "fast-builder", "the first agent step's profile");
  assert.deepEqual([store.issue(i.key)!.status, a.step, a.waiting], ["Awaiting_Human", "gate", "signoff"]);
  assert.deepEqual(host.notifications.filter((x) => x.key.startsWith(`gate:${i.key}:`)).map((x) => [x.title, x.open]), [[`${i.key} Tidy the wording`, { screen: "issue", key: i.key }]], "names the task and opens it");
  // Supervision doesn't time a gate.
  await foundry.tasks.supervise(Date.now() + 10 * 60 * 60_000);
  assert.equal(store.latestAttempt(i.key)!.step, "gate");

  await assert.rejects(foundry.tasks.signOff(i.key, { decision: "approve", sha: "0".repeat(40) }), code("STALE_REVIEW"));
  await assert.rejects(foundry.tasks.signOff(i.key, { decision: "reject", sha: a.head_sha! }), code("FEEDBACK_REQUIRED"));
  await assert.rejects(foundry.tasks.signOff(i.key, { decision: "approve", sha: a.head_sha! }, "pm"), code("TOOL_REFUSED"));

  const r = await foundry.tasks.signOff(i.key, { decision: "reject", sha: a.head_sha!, note: "Say shout, not yell." });
  assert.equal(r.result, "rework");
  await host.idle();
  const b = store.latestAttempt(i.key)!;
  assert.equal(b.id, a.id, "the same attempt, reworked");
  assert.match(host.agents.get(b.builder_agent_id!)!.messages.at(-1)!, /didn't sign off "sign-off"[\s\S]*Say shout, not yell\./);
  assert.notEqual(b.head_sha, a.head_sha);
  assert.deepEqual([store.issue(i.key)!.status, b.step, b.reworks], ["Awaiting_Human", "gate", 1], "back at the gate after its checks");
  // Back at the gate: a second push, not one Paseo drops as a repeat of the first (its key dedupes for a minute).
  const gateKeys = host.notifications.filter((x) => x.key.startsWith(`gate:${i.key}:`)).map((x) => x.key);
  assert.equal(new Set(gateKeys).size, 2, `two distinct gate notifications: ${gateKeys}`);

  const ok = await foundry.tasks.signOff(i.key, { decision: "approve", sha: b.head_sha! });
  assert.equal(ok.result, "advance");
  await host.idle();
  const c = store.latestAttempt(i.key)!;
  assert.deepEqual([store.issue(i.key)!.status, c.outcome], ["In_Review", "passed"]);
  assert.equal(host.agents.get(c.reviewer_agent_id!)!.profile, "strict-reviewer", "the review step's profile");
  assert.ok(store.events({ issue: i.key }).some((e) => e.kind === "gate_signed_off" && e.actor === "you"));
  await assert.rejects(foundry.tasks.signOff(i.key, { decision: "approve", sha: c.head_sha! }), code("NOT_AT_GATE"));
});

test("a reject past the gate's reworks comes to you flagged GATE_REJECTED; a task's own profile wins over its loop's", async () => {
  const { store, host, foundry, p } = setup();
  const i = await foundry.quick.create({ projectId: p.id, title: "Tidy", loop: "gated" });
  store.updateIssue(i.key, { profile: "my-own" });
  await foundry.tasks.start(i.key, "you");
  await host.idle();
  assert.equal(host.agents.get(store.latestAttempt(i.key)!.builder_agent_id!)!.profile, "my-own");
  await foundry.tasks.signOff(i.key, { decision: "reject", sha: store.latestAttempt(i.key)!.head_sha!, note: "Again." });
  await host.idle();
  await foundry.tasks.signOff(i.key, { decision: "reject", sha: store.latestAttempt(i.key)!.head_sha!, note: "Still not right." });
  const a = store.latestAttempt(i.key)!;
  assert.deepEqual([store.issue(i.key)!.status, a.outcome, a.flag], ["In_Review", "needs_human", "GATE_REJECTED"]);
});
