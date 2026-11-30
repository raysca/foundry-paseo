// Waiting on you across projects, the daily digest and stall nudges (M3.6, FR-L4).
import { test } from "node:test";
import assert from "node:assert/strict";
import { Store, type ChatMessage } from "../server/core/store";
import { Foundry } from "../server/core/foundry";
import { FakeHost } from "./fake-host";

function setup(digest = { digestTime: "08:30", stallHours: 24 }) {
  const store = new Store(":memory:");
  const host = new FakeHost(store);
  const settings = { ...digest };
  const foundry = new Foundry(store, host, { home: "", tickMs: 0, loop: () => ({ maxFixRounds: 1, questionWindowMs: 50, checkTimeoutMs: 30_000 }), digest: () => settings });
  const p = store.createProject({ key: "SHT", name: "Shout", repo: "/tmp/shout", baseRef: "main" });
  const task = (title: string, status: string, projectId = p.id) => store.createIssue({ projectId, origin: "quick", title, status: status as never });
  const ask = (key: string, text: string, at = "2026-12-01 07:00:00") =>
    store.run("INSERT INTO questions(issue_key,agent_id,text,status,asked_at) VALUES(?,?,?,'waiting',?)", key, "agent", text, at);
  const chat = (projectId = p.id) => store.all<ChatMessage>("SELECT * FROM chat WHERE project_id=? ORDER BY id", projectId);
  return { store, host, foundry, p, task, ask, chat, settings };
}

/** A local time on 1 Dec 2026. */
const at = (h: number, m = 0) => new Date(2026, 11, 1, h, m);

test("the digest arrives at the set local time as a push, and lists a question that blocks three tasks above one that blocks none", async () => {
  const { store, host, foundry, p, task, ask, chat } = setup();
  const lone = task("Pick a colour", "Awaiting_Human");
  ask(lone.key, "Red or blue?", "2026-12-01 06:00:00");
  const blocker = task("Choose the CSV delimiter", "Awaiting_Human");
  ask(blocker.key, "Comma or semicolon?", "2026-12-01 07:00:00");
  // Three unfinished tasks wait on the blocker, one of them through another.
  const a = task("Write the exporter", "Ready");
  const b = task("Export button", "Backlog");
  const c = task("Docs for export", "Backlog");
  const done = task("Old work", "Done");
  store.addDep(a.key, blocker.key);
  store.addDep(b.key, a.key);
  store.addDep(c.key, blocker.key);
  store.addDep(done.key, blocker.key);

  const items = foundry.waiting();
  assert.deepEqual(items.map((i) => [i.key, i.kind, i.unblocks]), [[blocker.key, "question", 3], [lone.key, "question", 0]], "most unblocking first, though the other is older");

  await foundry.digest.tick(at(8, 29));
  assert.equal(host.notifications.length, 0, "not before the set time");
  await foundry.digest.tick(at(8, 30));
  const push = host.notifications.find((n) => n.key.startsWith("digest:"))!;
  assert.ok(push, "the digest is a push");
  assert.equal(push.title, "Foundry: 2 things waiting on you");
  assert.deepEqual(push.open, { screen: "chat", project: "SHT", thread: "main" });
  const post = chat().at(-1)!;
  assert.equal(post.role, "system");
  assert.match(post.context!, /"quiet":true/, "a note for you; the project manager isn't asked about it");
  const lines = post.text.split("\n");
  const first = lines.findIndex((l) => l.includes("Comma or semicolon?"));
  const second = lines.findIndex((l) => l.includes("Red or blue?"));
  assert.ok(first > 0 && second > first, post.text);
  assert.match(lines[first]!, /\(unblocks 3 tasks\)/);
  assert.doesNotMatch(lines[second]!, /unblocks/);

  // Once a day.
  await foundry.digest.tick(at(17));
  assert.equal(host.notifications.filter((n) => n.key.startsWith("digest:")).length, 1);
  await foundry.digest.tick(new Date(2026, 11, 2, 8, 31));
  assert.equal(host.notifications.filter((n) => n.key.startsWith("digest:")).length, 2, "the next day's");
  assert.ok(store.events({ limit: 20 }).some((e) => e.kind === "digest_sent"));
});

test("an empty digest time turns it off; with nothing anywhere no digest is posted", async () => {
  const off = setup({ digestTime: "", stallHours: 0 });
  off.task("Q", "Awaiting_Human");
  await off.foundry.digest.tick(at(9));
  assert.equal(off.host.notifications.length, 0);
  const quiet = setup();
  await quiet.foundry.digest.tick(at(9));
  assert.equal(quiet.host.notifications.length, 0);
  assert.equal(quiet.chat().length, 0);
});

test("waiting on you spans projects, with reviews, feature docs and cards; the push opens Foundry's home", async () => {
  const { store, host, foundry, p, task } = setup();
  const other = store.createProject({ key: "WEB", name: "Web", repo: "/tmp/web", baseRef: "main" });
  task("Ready to look at", "In_Review", other.id);
  const f = store.createFeature({ projectId: p.id, slug: "csv", title: "CSV export", idea: "csv", flow: "standard", branch: "csv" });
  store.run("UPDATE features SET stage='spec' WHERE id=?", f.id);
  store.updateDoc(f.id, "spec", { status: "in_review", head_sha: "abc" });
  store.run("INSERT INTO cards(project_id,kind,actions,reason,thread) VALUES(?,?,?,?,?)", p.id, "actions", JSON.stringify([{ action: "create_milestone", name: "Beta" }]), "Add a Beta milestone", "main");
  const items = foundry.waiting();
  assert.deepEqual(items.map((i) => [i.project_key, i.kind]).sort(), [["SHT", "card"], ["SHT", "doc"], ["WEB", "review"]]);
  const doc = items.find((i) => i.kind === "doc")!;
  assert.equal(doc.unblocks, 5, "a spec in review holds up the feature's estimated tasks");
  assert.equal(doc.detail, "Spec is in review");
  assert.deepEqual(items[0]!.kind, "doc");
  await foundry.digest.send(at(9));
  assert.deepEqual(host.notifications.at(-1)!.open, { screen: "home" });
});

test("a stall nudge pushes an item once after it has waited the set hours", async () => {
  const { store, host, foundry, task, ask, chat } = setup({ digestTime: "", stallHours: 24 });
  // Stalled before nudges began: listed by the digest, not pushed in a burst.
  const old = task("Old question", "Awaiting_Human");
  ask(old.key, "Still there?", "2026-11-20 08:00:00");
  await foundry.digest.nudge(new Date(Date.parse("2026-12-01T08:00:00Z")));
  assert.equal(host.notifications.length, 0);
  const q = task("Pick a colour", "Awaiting_Human");
  ask(q.key, "Red or blue?", "2026-12-01 08:00:00");
  await foundry.digest.nudge(new Date(Date.parse("2026-12-02T07:00:00Z")));
  assert.equal(host.notifications.length, 0, "23 hours is not yet");
  await foundry.digest.nudge(new Date(Date.parse("2026-12-02T08:30:00Z")));
  const n = host.notifications.at(-1)!;
  assert.equal(n.title, `Still waiting on you: ${q.key}`);
  assert.deepEqual(n.open, { screen: "issue", key: q.key });
  assert.match(chat().at(-1)!.text, /has waited on you for 24 hours/);
  await foundry.digest.nudge(new Date(Date.parse("2026-12-03T08:30:00Z")));
  assert.equal(host.notifications.length, 1, "once per item");
  // Asked again: a new wait, so a new nudge once it stalls.
  // Only this task's question: answering the old one too would leave it waiting since its status change,
  // which is the real clock and so made the count depend on today's date.
  store.run("UPDATE questions SET status='answered' WHERE issue_key=?", q.key);
  ask(q.key, "Green then?", "2026-12-03 09:00:00");
  await foundry.digest.nudge(new Date(Date.parse("2026-12-04T09:30:00Z")));
  assert.equal(host.notifications.length, 2);
  assert.ok(store.events({ limit: 20 }).some((e) => e.kind === "stall_nudge"));
});
