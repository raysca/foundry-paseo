// A plugin reload (daemon restart, reloadPlugin) between a decision and the turn it is about must not
// change the outcome: a reviewer's verdict and a supervisor's stop are kept in the store, not in memory
// (BUGS.md S1, S9/S20, L1).
import { test } from "node:test";
import assert from "node:assert/strict";
import { Store, parse } from "../server/core/store";
import { Locks } from "../server/core/locks";
import { TaskLoop, type LoopSettings } from "../server/core/taskloop";
import { ensureIntegration } from "../server/core/features";
import { FoundryError } from "../server/core/model";
import { FakeHost, fixtureRepo, type Behaviour } from "./fake-host";

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const SETTINGS: LoopSettings = { maxFixRounds: 2, questionWindowMs: 50, checkTimeoutMs: 30_000, idleTimeoutMs: 0, turnTimeoutMs: 0, stopGraceMs: 5_000, retryBackoffMs: 60_000, activityPollMs: 0, maxRetries: 2 };

async function setup(settings: Partial<LoopSettings> = {}) {
  const repo = fixtureRepo();
  const store = new Store(":memory:");
  const host = new FakeHost(store);
  const make = () => new TaskLoop(store, host, new Locks(), { ...SETTINGS, ...settings });
  const first = make();
  host.loop = first;
  const p = store.createProject({ key: "SHT", name: "Shout", repo, baseRef: "main" });
  const f0 = store.createFeature({ projectId: p.id, slug: "shout", title: "Shout", idea: "louder", flow: "standard", branch: "foundry/feature/shout" });
  for (const d of store.docs(f0.id)) store.updateDoc(f0.id, d.kind, { status: "approved" });
  store.setStage(f0.id, "build");
  const f = await ensureIntegration(store, host, f0.id);
  const issue = store.createIssue({ projectId: p.id, featureId: f.id, origin: "feature", title: "Add shout", status: "Backlog" });
  /** A reload: a new TaskLoop on the same store gets every turn end from now on. */
  const reload = () => {
    const next = make();
    host.loop = next;
    return next;
  };
  return { store, host, first, issue, reload };
}

test("a reviewer's rework verdict survives a reload before its turn ends (it used to pass the task)", async () => {
  const { store, host, first, issue, reload } = await setup();
  let n = 0;
  host.behaviours.builder = (t) => t.write("done.txt", `ok ${++n}\n`);
  let loop: TaskLoop = first;
  let reviews = 0;
  host.behaviours.reviewer = (t) => {
    reviews++;
    if (reviews === 1) {
      loop.reportVerdict(t.agentId, { decision: "rework", reason: "Say shout, not yell." });
      loop = reload(); // the plugin reloads before the turn's end reaches it
      return;
    }
    loop.reportVerdict(t.agentId, { decision: "pass", reason: "fine" });
  };
  await first.start(issue.key, "you");
  await host.idle();
  const a = store.latestAttempt(issue.key)!;
  assert.equal(a.reworks, 1, "sent back for the rework");
  assert.notEqual(a.flag, "NO_REVIEW_VERDICT");
  assert.equal(store.issue(issue.key)!.status, "In_Review");
  assert.equal(a.outcome, "passed");
});

test("a verdict counts once per round: a second report, or one after the review ended, is refused", async () => {
  const { store, host, first, issue } = await setup();
  host.behaviours.builder = (t) => t.write("done.txt", "ok\n");
  let reviewer = "";
  host.behaviours.reviewer = (t) => {
    reviewer = t.agentId;
    first.reportVerdict(t.agentId, { decision: "pass", reason: "fine" });
    assert.throws(() => first.reportVerdict(t.agentId, { decision: "fail", reason: "changed my mind" }), (e) => e instanceof FoundryError && e.code === "TOOL_REFUSED");
  };
  await first.start(issue.key, "you");
  await host.idle();
  assert.equal(store.latestAttempt(issue.key)!.outcome, "passed");
  // A late report from the same reviewer after its review is over is refused (the attempt has ended).
  assert.throws(() => first.reportVerdict(reviewer, { decision: "fail", reason: "late" }), (e) => e instanceof FoundryError && e.code === "TOOL_REFUSED");
  assert.equal(store.events({ issue: issue.key }).filter((e) => e.kind === "verdict").length, 1, "only the first verdict was recorded");
});

test("a turn the supervisor stopped still ends as a timeout after a reload (it used to commit as a finished step)", async () => {
  const { store, host, first, issue, reload } = await setup({ idleTimeoutMs: 100 });
  host.behaviours.builder = async (t) => {
    if (t.n === 1) {
      await t.stopped; // silent until interrupted
      reload(); // the plugin reloads before the interrupted turn ends
      t.write("half.txt", "half done\n");
      return "completed"; // the harness reports the interrupted turn as completed
    }
    t.write("done.txt", "ok\n");
  };
  host.behaviours.reviewer = () => {};
  await first.start(issue.key, "you");
  const until = Date.now() + 5_000;
  while (!store.all<any>("SELECT * FROM attempts WHERE issue_key=? ORDER BY id", issue.key).some((a) => a.ended_at)) {
    if (Date.now() > until) throw new Error("timed out");
    await first.supervise();
    await sleep(15);
  }
  await host.idle();
  const a = store.all<any>("SELECT * FROM attempts WHERE issue_key=? ORDER BY id", issue.key).find((x) => x.ended_at)!;
  assert.deepEqual([a.outcome, a.reason], ["failed", "TIMEOUT"]);
  assert.ok(store.events({ issue: issue.key }).some((e) => e.kind === "turn_timeout" && /silent/.test(parse<{ why: string }>(e.detail, { why: "" }).why)));
});
