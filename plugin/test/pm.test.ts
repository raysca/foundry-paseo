import { test } from "node:test";
import assert from "node:assert/strict";
import { Store, parse, type Card, type ChatMessage } from "../server/core/store";
import { Foundry } from "../server/core/foundry";
import { FoundryError } from "../server/core/model";
import { UPDATES_THREAD } from "../server/core/pm";
import { FakeHost, fixtureRepo, type Turn } from "./fake-host";

const code = (c: string) => (e: unknown) => e instanceof FoundryError && e.code === c;

function gate() {
  let open!: () => void;
  const p = new Promise<void>((r) => (open = r));
  return { p, open };
}

async function until(cond: () => boolean, ms = 10_000) {
  const end = Date.now() + ms;
  while (!cond()) {
    if (Date.now() > end) throw new Error("condition not met in time");
    await new Promise((r) => setTimeout(r, 5));
  }
}

async function setup() {
  const repo = fixtureRepo();
  const store = new Store(":memory:");
  const host = new FakeHost(store);
  const foundry = new Foundry(store, host, { home: "", tickMs: 0, loop: () => ({ maxFixRounds: 1, questionWindowMs: 50, checkTimeoutMs: 30_000 }) });
  foundry.requireSetup = async () => {};
  host.loop = foundry;
  const p = store.createProject({ key: "SHT", name: "Shout", repo, baseRef: "main" });
  const quick = (title: string) => store.createIssue({ projectId: p.id, origin: "quick", title, status: "Ready" });
  host.behaviours.reviewer = (t) => void foundry.tasks.reportVerdict(t.agentId, { decision: "pass", reason: "ok" });
  const chat = (thread = "main") => store.all<ChatMessage>("SELECT * FROM chat WHERE project_id=? AND thread=? ORDER BY id", p.id, thread);
  const cards = () => store.all<Card>("SELECT * FROM cards ORDER BY id");
  return { repo, store, host, foundry, p, quick, chat, cards };
}

test("the PM answers in its thread from the board, one turn at a time, and links its sources", async () => {
  const { host, foundry, p, quick, chat, store } = await setup();
  quick("Add shout()");
  const first = gate();
  const seen: string[] = [];
  host.behaviours.pm = async (t: Turn) => {
    seen.push(t.text);
    if (t.n === 1) await first.p;
    const board = foundry.pm.board(t.agentId) as { key: string; status: string }[];
    t.reply(`${board.map((i) => `${i.key} is ${i.status}`).join("; ")}.`);
  };
  await foundry.pm.send(p.id, "Where are we?", "main", { issue: "SHT-1" });
  await foundry.pm.send(p.id, "And what's next?");
  first.open();
  await host.idle();

  assert.equal(seen.length, 2);
  assert.match(seen[0]!, /You are Foundry's project manager for Shout/);
  assert.match(seen[0]!, /The developer \(looking at SHT-1\): Where are we\?/);
  assert.doesNotMatch(seen[0]!, /what's next/);
  assert.match(seen[1]!, /^The developer: And what's next\?$/);
  assert.deepEqual(chat().map((m) => [m.role, m.text]), [
    ["you", "Where are we?"],
    ["you", "And what's next?"],
    ["pm", "SHT-1 is Ready."],
    ["pm", "SHT-1 is Ready."],
  ]);
  // Its session runs on its own branch, cut from base.
  const ws = host.workspaces.get(parse<{ workspaceId: string }>(store.setting(`pm_ws:${p.id}`), { workspaceId: "" }).workspaceId)!;
  assert.equal(ws.branch, "sht-pm", "Paseo names the branch from the project key");
  await assert.rejects(foundry.pm.send(p.id, "  "), code("MESSAGE_EMPTY"));
  await assert.rejects(foundry.pm.send(p.id, "hi", UPDATES_THREAD), code("THREAD_READ_ONLY"));
  assert.throws(() => foundry.pm.board("not-the-pm"), code("TOOL_REFUSED"));
});

test("triage posts a failed task to the Updates thread; the PM's retry touches no active work and applies at once", async () => {
  const { store, host, foundry, quick, chat, cards } = await setup();
  quick("Add shout()");
  let builds = 0;
  host.behaviours.builder = (t) => {
    if (++builds === 1) return "failed";
    t.write("done.txt", "ok\n");
  };
  let reply: unknown;
  let pmTurns = 0;
  host.behaviours.pm = async (t) => {
    pmTurns++;
    if (!t.text.includes("Foundry triage")) return;
    reply = await foundry.pm.proposeActions(t.agentId, [{ action: "retry", issue: "SHT-1" }], "The builder crashed once; retry it.");
    t.reply("Retried SHT-1 (agent error on its first run).");
  };
  await foundry.startIssue("SHT-1");
  await host.idle();
  assert.equal(store.issue("SHT-1")!.status, "Failed");

  assert.deepEqual(await foundry.pm.triage(), { posted: 1 });
  await host.idle();
  const updates = chat(UPDATES_THREAD);
  assert.match(updates[0]!.text, /SHT-1 "Add shout\(\)": Failed \(AGENT_ERROR\), last outcome failed/);
  assert.match(updates[0]!.text, /<agent-data>\ndetail: builder turn failed\n<\/agent-data>/);
  // The chat shows a badge, the task and one line; the PM gets the whole report.
  assert.deepEqual(parse(updates[0]!.context, {}), { issue: "SHT-1", update: { status: "Failed", title: "Add shout()", summary: "builder turn failed" } });
  assert.deepEqual((reply as { status: string }).status, "applied");
  const c = cards()[0]!;
  assert.equal([c.status, c.decided_by, c.thread].join(" "), "applied pm updates");
  assert.deepEqual(parse<string[]>(c.warnings, ["x"]), []);
  assert.equal(store.issue("SHT-1")!.status, "In_Review");
  assert.deepEqual(updates.map((m) => m.role).slice(1), ["card", "system", "pm"]);
  assert.ok(store.events({ issue: "SHT-1" }).some((e) => e.kind === "issue_status" && e.actor === "pm" && e.detail.includes('"to":"Ready"')));

  // The position is kept: nothing new, nothing posted.
  assert.deepEqual(await foundry.pm.triage(), { posted: 0 });

  // A task reaching Done is a quiet post: shown in Updates, never sent to the PM.
  const r = await foundry.tasks.review("SHT-1");
  await foundry.accept("SHT-1", r.head_sha!, r.tree_sha!, "you", "", { confirmCheckedOut: true });
  assert.equal(store.issue("SHT-1")!.status, "Done");
  const turns = pmTurns;
  assert.deepEqual(await foundry.pm.triage(), { posted: 0 });
  await host.idle();
  const done = chat(UPDATES_THREAD).at(-1)!;
  assert.equal(done.text, 'SHT-1 "Add shout()" is done.');
  assert.deepEqual(parse(done.context, {}), { issue: "SHT-1", quiet: true, update: { status: "Done", title: "Add shout()" } });
  assert.equal(pmTurns, turns);
});

test("warn-first: cancelling a running task is a card that waits for your yes, then stops the run", async () => {
  const { store, host, foundry, p, quick, cards } = await setup();
  quick("Add shout()");
  quick("Add --shout");
  const building = gate();
  host.behaviours.builder = async (t) => {
    await building.p;
    t.write("done.txt", "ok\n");
  };
  host.behaviours.pm = async (t) => {
    await assert.rejects(
      foundry.pm.proposeActions(t.agentId, [{ action: "merge" as never, issue: "SHT-1" }], "x"),
      code("ACTION_NOT_ALLOWED"),
    );
    await foundry.pm.proposeActions(
      t.agentId,
      [
        { action: "cancel", issue: "SHT-1" },
        { action: "set_priority", issue: "SHT-2", priority: 90 },
      ],
      "Drop shout(); do the flag first.",
    );
    t.reply("I proposed a card: it cancels SHT-1, which is running, so it needs your yes.");
  };
  await foundry.startIssue("SHT-1");
  await foundry.pm.send(p.id, "Drop shout() and do the flag first");
  await until(() => cards().length === 1 && store.get<{ busy: number }>("SELECT busy FROM pm_threads")!.busy === 0);

  let c = cards()[0]!;
  assert.equal(c.status, "proposed");
  assert.match(parse<string[]>(c.warnings, [])[0]!, /SHT-1 is In_Progress with a run in progress: cancelling stops its work/);
  assert.equal(store.issue("SHT-1")!.status, "In_Progress");
  assert.equal(store.issue("SHT-2")!.priority, 50); // all or nothing: the safe action waits with the rest
  assert.ok(host.notifications.some((n) => n.key === `card:${c.id}` && n.open?.screen === "chat" && n.open.project === "SHT"));

  const att = store.latestAttempt("SHT-1")!;
  const r = await foundry.pm.accept(c.id);
  assert.equal(r.status, "accepted");
  c = cards()[0]!;
  assert.equal([c.status, c.decided_by].join(" "), "accepted you");
  assert.equal(store.issue("SHT-1")!.status, "Cancelled");
  assert.equal(store.issue("SHT-2")!.priority, 90);
  assert.equal(store.attempt(att.id)!.flag, "CANCELLED");
  assert.ok(host.interrupted.includes(att.builder_agent_id!));
  await assert.rejects(foundry.pm.accept(c.id), code("CARD_CLOSED"));

  // The run's late turn end changes nothing, and triage ignores the cancellation.
  building.open();
  await host.idle();
  assert.equal(store.issue("SHT-1")!.status, "Cancelled");
  assert.deepEqual(await foundry.pm.triage(), { posted: 0 });
});

test("a card re-checks at your yes: work that moved on fails the card and changes nothing; a no changes nothing", async () => {
  const { store, host, foundry, p, quick, cards } = await setup();
  quick("Add shout()");
  quick("Add --shout");
  store.setIssueStatus("SHT-2", "Blocked", "system", "INFRA_ERROR");
  host.behaviours.builder = (t) => t.write("done.txt", "ok\n");
  let n = 0;
  host.behaviours.pm = async (t) => {
    n++;
    if (n === 1) await foundry.pm.proposeActions(t.agentId, [{ action: "cancel", issue: "SHT-1" }, { action: "set_priority", issue: "SHT-2", priority: 10 }], "Cancel SHT-1.");
    if (n === 2) await foundry.pm.proposeActions(t.agentId, [{ action: "cancel", issue: "SHT-2" }], "Cancel SHT-2 too.");
  };
  await foundry.startIssue("SHT-1");
  await host.idle();
  assert.equal(store.issue("SHT-1")!.status, "In_Review");
  await foundry.pm.send(p.id, "cancel SHT-1");
  await host.idle();
  const c1 = cards()[0]!;
  assert.equal(c1.status, "proposed"); // SHT-1 is In_Review: active work

  store.setIssueStatus("SHT-1", "Done", "you"); // accepted meanwhile
  const r = await foundry.pm.accept(c1.id);
  assert.equal(r.status, "failed");
  assert.match(String(parse<{ error: string }>(cards()[0]!.result, { error: "" }).error), /INVALID_TRANSITION: SHT-1 is Done/);
  assert.equal(store.issue("SHT-2")!.priority, 50);

  // SHT-2 is Blocked, not active work: the PM's cancel applies at once.
  await foundry.pm.send(p.id, "cancel SHT-2 too");
  await host.idle();
  assert.equal(store.issue("SHT-2")!.status, "Cancelled");
  assert.equal(cards()[1]!.status, "applied");

  const t3 = store.createIssue({ projectId: p.id, origin: "quick", title: "x", status: "Backlog" });
  store.run("INSERT INTO cards(project_id,kind,actions,reason,warnings) VALUES(?,?,?,?,?)", p.id, "actions", JSON.stringify([{ action: "cancel", issue: t3.key }]), "r", "[]");
  const id = cards()[2]!.id;
  assert.equal(foundry.pm.reject(id).status, "rejected");
  assert.equal(store.issue(t3.key)!.status, "Backlog");
});

test("after a restart, a thread whose turn was cut off gets its messages again in a fresh session", async () => {
  const { store, host, foundry, p, chat } = await setup();
  const cut = gate();
  host.behaviours.pm = async (t) => {
    if (t.n === 1 && !t.text.includes("again")) await cut.p; // never finishes: the daemon died
    t.reply("Here's where we are.");
  };
  await foundry.pm.send(p.id, "Where are we?");
  const before = store.get<{ agent_id: string }>("SELECT agent_id FROM pm_threads WHERE project_id=?", p.id)!.agent_id;
  host.behaviours.pm = (t) => {
    assert.match(t.text, /Where are we\?/);
    t.reply("Here's where we are, again.");
  };
  await foundry.pm.recover();
  await until(() => chat().some((m) => m.role === "pm"));
  const after = store.get<{ agent_id: string }>("SELECT agent_id FROM pm_threads WHERE project_id=?", p.id)!.agent_id;
  assert.notEqual(after, before);
  assert.deepEqual(chat().map((m) => m.role), ["you", "pm"]);
  cut.open();
});

test("a PM turn that goes silent is interrupted, the chat says so with Retry, and Retry asks again in a fresh session", async () => {
  const { store, host, foundry, p, chat } = await setup();
  host.agentStatus = async () => "running" as const;
  // Like the shell call that never returned: no activity, and the turn only ends when interrupted.
  host.behaviours.pm = async (t) => {
    await t.stopped;
    return "canceled";
  };
  await foundry.pm.send(p.id, "So the feature is now completed?");
  const first = store.get<{ agent_id: string }>("SELECT agent_id FROM pm_threads WHERE project_id=?", p.id)!.agent_id;
  const t0 = Date.now();
  await foundry.pm.supervise(t0);
  await foundry.pm.supervise(t0 + 2 * 60_000);
  assert.equal(host.interrupted.length, 0, "two minutes of quiet is not stuck yet");
  await foundry.pm.supervise(t0 + 6 * 60_000);
  assert.deepEqual(host.interrupted, [first]);
  await host.idle();
  const note = chat().at(-1)!;
  assert.equal(note.role, "system");
  assert.match(note.text, /interrupted it: silent for/);
  assert.equal(parse<{ retry?: boolean }>(note.context, {}).retry, true);
  assert.equal(store.get<{ busy: number }>("SELECT busy FROM pm_threads WHERE project_id=?", p.id)!.busy, 0);

  host.behaviours.pm = (t) => {
    assert.match(t.text, /So the feature is now completed\?/);
    assert.doesNotMatch(t.text, /interrupted it/, "Foundry's note isn't sent to the PM");
    t.reply("Yes: every task is Done.");
  };
  await foundry.pm.retry(p.id);
  await until(() => chat().at(-1)!.role === "pm");
  const second = store.get<{ agent_id: string }>("SELECT agent_id FROM pm_threads WHERE project_id=?", p.id)!.agent_id;
  assert.notEqual(second, first, "a fresh session");
  await assert.rejects(foundry.pm.retry(p.id), code("NOTHING_TO_RETRY"));
});

test("a PM turn that ignores the interrupt is stopped; one waiting on your permission card is left alone", async () => {
  const { store, host, foundry, p, chat } = await setup();
  host.agentStatus = async () => "running" as const;
  const never = gate();
  host.behaviours.pm = async () => {
    await never.p;
  };
  await foundry.pm.send(p.id, "Where are we?");
  const agent = store.get<{ agent_id: string }>("SELECT agent_id FROM pm_threads WHERE project_id=?", p.id)!.agent_id;
  const t0 = Date.now();
  foundry.onPermission(agent, true);
  await foundry.pm.supervise(t0);
  await foundry.pm.supervise(t0 + 30 * 60_000);
  assert.equal(host.interrupted.length, 0, "waiting on you doesn't count");
  foundry.onPermission(agent, false);
  await foundry.pm.supervise(t0 + 31 * 60_000);
  await foundry.pm.supervise(t0 + 37 * 60_000);
  assert.deepEqual(host.interrupted, [agent]);
  await foundry.pm.supervise(t0 + 38 * 60_000 + 1000);
  assert.deepEqual(host.killed, [agent]);
  await host.idle();
  const note = chat().at(-1)!;
  assert.match(note.text, /stopped without replying/);
  assert.equal(parse<{ retry?: boolean }>(note.context, {}).retry, true);
  const t = store.get<{ busy: number; agent_id: string | null }>("SELECT busy, agent_id FROM pm_threads WHERE project_id=?", p.id)!;
  assert.deepEqual([t.busy, t.agent_id], [0, null]);
  never.open();
});

// ---------- M3.6: planning proposals as Yes/No cards ----------

test("\"start a feature for CSV export\" is a card with the draft; yes creates it in its milestone and starts Clarify", async () => {
  const { store, host, foundry, p, chat, cards } = await setup();
  host.behaviours.planner = () => {};
  let proposed: any;
  host.behaviours.pm = async (t: Turn) => {
    proposed = await foundry.pm.proposeActions(
      t.agentId,
      [
        { action: "create_milestone", name: "Beta", target_date: "2027-01-15", goal: "Friends can use it" },
        { action: "create_feature", title: "CSV export", idea: "Export the board as CSV.\n\nOne row per task.", milestone: "Beta" },
      ],
      "You asked for CSV export in a new Beta milestone.",
    );
    t.reply("I drafted the feature on a card: say yes to start it.");
  };
  await foundry.pm.send(p.id, "Start a feature for CSV export, in a Beta milestone");
  await host.idle();
  assert.equal(proposed.status, "proposed", "a planning proposal always waits for your yes");
  assert.deepEqual(proposed.warnings, []);
  assert.equal(store.features(p.id).length, 0, "nothing is created before your yes");
  assert.equal(foundry.milestones.list(p.id).length, 0);
  assert.ok(host.notifications.some((n) => n.title === "The project manager needs your yes"));

  const r = await foundry.pm.accept(cards()[0]!.id);
  assert.equal(r.status, "accepted");
  const [m] = foundry.milestones.list(p.id);
  assert.deepEqual([m!.name, m!.target_date, m!.goal], ["Beta", "2027-01-15", "Friends can use it"]);
  const [f] = store.features(p.id);
  assert.equal(f!.title, "CSV export");
  assert.equal(f!.milestone_id, m!.id);
  assert.equal(f!.stage, "clarify");
  assert.ok([...host.agents.values()].some((a) => a.role === "planner"), "Clarify started");
  assert.deepEqual(parse<any>(cards()[0]!.result, {}).features, [{ slug: f!.slug, id: f!.id }]);
  assert.equal(chat().at(-1)!.text, `Card ${cards()[0]!.id} applied.`);
  const ev = store.events({ limit: 50 });
  assert.ok(ev.some((e) => e.kind === "milestone_created" && e.actor === "you"), "your yes makes it yours");
  assert.ok(ev.some((e) => e.kind === "card_proposed" && /create_feature CSV export/.test(e.detail)));
});

test("the project manager can't apply a planning proposal itself, and No changes nothing", async () => {
  const { store, foundry, p, host, cards } = await setup();
  host.behaviours.planner = () => {};
  const csv = await foundry.planning.createFeature({ projectId: p.id, idea: "CSV export" });
  foundry.milestones.create(p.id, { name: "Beta" });
  const next = foundry.milestones.create(p.id, { name: "Launch" });
  foundry.milestones.assign(csv.id, foundry.milestones.find(p.id, "Beta").id);
  host.behaviours.pm = async (t: Turn) => {
    await foundry.pm.proposeActions(t.agentId, [{ action: "move_feature", feature: csv.slug, milestone: "launch" }], "Move offline mode, as you asked.");
    t.reply("On a card.");
  };
  await foundry.pm.send(p.id, "move CSV export to the next milestone");
  await host.idle();
  const card = cards()[0]!;
  assert.equal(card.status, "proposed");
  const own = await foundry.pm.accept(card.id, "pm");
  assert.equal(own.status, "failed");
  assert.match(String((own.result as any).error), /NEEDS_YES/);
  assert.notEqual(store.feature(csv.id)!.milestone_id, next.id);

  host.behaviours.pm = async (t: Turn) => {
    await foundry.pm.proposeActions(t.agentId, [{ action: "move_feature", feature: String(csv.id), milestone: String(next.id) }], "Again.");
    t.reply("On a card.");
  };
  await foundry.pm.send(p.id, "try again");
  await host.idle();
  foundry.pm.reject(cards()[1]!.id);
  assert.notEqual(store.feature(csv.id)!.milestone_id, next.id);
  host.behaviours.pm = async (t: Turn) => {
    await foundry.pm.proposeActions(t.agentId, [{ action: "move_feature", feature: csv.slug, milestone: "Launch" }], "Once more.");
    t.reply("On a card.");
  };
  await foundry.pm.send(p.id, "ok, move it");
  await host.idle();
  await foundry.pm.accept(cards()[2]!.id);
  assert.equal(store.feature(csv.id)!.milestone_id, next.id, "moved, because you said yes");
});

test("a new date earlier than the forecast warns with its basis; bad references are refused before a card", async () => {
  const { store, foundry, p, host, cards } = await setup();
  host.behaviours.planner = () => {};
  const f = await foundry.planning.createFeature({ projectId: p.id, idea: "Search" });
  const m = foundry.milestones.create(p.id, { name: "Beta" });
  foundry.milestones.assign(f.id, m.id);
  for (let n = 0; n < 3; n++) store.createIssue({ projectId: p.id, featureId: f.id, origin: "feature", title: `t${n}`, status: "Ready" });
  // One task done today: 1/14 a day, so 3 tasks take 42 days.
  const done = store.createIssue({ projectId: p.id, origin: "quick", title: "done", status: "Done" });
  store.event("issue_status", { project: p.id, issue: done.key, detail: { from: "In_Review", to: "Done" } });
  const errors: string[] = [];
  host.behaviours.pm = async (t: Turn) => {
    const tomorrow = new Date(Date.now() + 86_400_000).toISOString().slice(0, 10);
    const r = await foundry.pm.proposeActions(t.agentId, [{ action: "update_milestone", milestone: "Beta", target_date: tomorrow }], "You asked to pull Beta in.");
    assert.equal(r.status, "proposed");
    for (const bad of [
      { action: "move_feature", feature: "nope", milestone: "Beta" },
      { action: "move_feature", feature: f.slug, milestone: "Gamma" },
      { action: "create_feature", title: "X", idea: "" },
      { action: "create_milestone", name: "beta" },
      { action: "update_milestone", milestone: "Beta", target_date: "soon" },
    ])
      await foundry.pm.proposeActions(t.agentId, [bad as any], "bad").catch((e) => errors.push(e.code));
    t.reply("ok");
  };
  await foundry.pm.send(p.id, "pull Beta in to tomorrow");
  await host.idle();
  assert.deepEqual(errors, ["NOT_FOUND", "NOT_FOUND", "IDEA_REQUIRED", "MILESTONE_NAME_TAKEN", "INVALID_DATE"]);
  assert.equal(cards().length, 1);
  const w = parse<string[]>(cards()[0]!.warnings, []);
  assert.equal(w.length, 1);
  assert.match(w[0]!, /The forecast for Beta is .* after the new date .*3 tasks to go/);
});
