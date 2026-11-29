import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, symlinkSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { Store } from "../server/core/store";
import { attention, featureRow } from "../server/core/overview";
import { matchRoots } from "../server/core/projects";

const setup = () => {
  const store = new Store(":memory:");
  const p = store.createProject({ key: "SHT", name: "Shout", repo: "/r", baseRef: "main" });
  const f = store.createFeature({ projectId: p.id, slug: "shout", title: "Shout", idea: "louder", flow: "standard", branch: "foundry/feature/shout" });
  return { store, p, f };
};

test("a feature's phase says the project manager is drafting while a planning run is open, naming the doc (BUGS UX12)", () => {
  const { store, f } = setup();
  store.setStage(f.id, "plan", "system");
  const run = store.startRun("plan", { feature: f.id, agent: "a1", detail: { stage: "plan" } });
  let phase = featureRow(store, store.feature(f.id)!).phase;
  assert.equal(phase.state, "drafting");
  assert.equal(phase.doc, "plan");
  assert.ok(phase.since);

  store.endRun(run, "failed");
  store.updateFeature(f.id, { planning_error: "The turn timed out." });
  phase = featureRow(store, store.feature(f.id)!).phase;
  assert.equal(phase.state, "failed");

  store.updateFeature(f.id, { planning_error: null });
  store.updateDoc(f.id, "plan", { status: "in_review", head_sha: "abc" });
  phase = featureRow(store, store.feature(f.id)!).phase;
  assert.deepEqual([phase.state, phase.doc], ["awaiting_you", "plan"]);

  store.updateDoc(f.id, "plan", { status: "approved", approved_sha: "abc" });
  assert.equal(featureRow(store, store.feature(f.id)!).phase.state, "idle");
});

test("Paseo's project paths match Foundry projects by realpath, so a symlinked checkout isn't an orphan (BUGS U8)", () => {
  const dir = mkdtempSync(join(tmpdir(), "foundry-roots-"));
  const link = join(dir, "link");
  symlinkSync(dir, link);
  const store = new Store(":memory:");
  const p = store.createProject({ key: "SHT", name: "Shout", repo: dir, baseRef: "main" });
  assert.deepEqual(matchRoots(store, [link, `${dir}/`, "/elsewhere"]), { [link]: p.id, [`${dir}/`]: p.id, "/elsewhere": null });
});

test("the sidebar count adds what waits on you, cards to decide, unread chat and a paused auto-start; reading a thread clears its part (BUGS UX13)", () => {
  const { store, p, f } = setup();
  store.updateDoc(f.id, "spec", { status: "in_review", head_sha: "abc" });
  store.run("INSERT INTO chat(project_id,thread,role,text) VALUES(?,?,?,?)", p.id, "main", "you", "how is it going?");
  store.run("INSERT INTO chat(project_id,thread,role,text) VALUES(?,?,?,?)", p.id, "main", "pm", "fine");
  store.run("INSERT INTO chat(project_id,thread,role,text) VALUES(?,?,?,?)", p.id, "updates", "system", "SHT-1 failed");
  store.run("INSERT INTO cards(project_id,kind,actions) VALUES(?,?,?)", p.id, "retry", "[]");
  assert.deepEqual(attention(store, true), { total: 5, waiting: 1, reviews: 0, signoffs: 0, features: 1, cards: 1, unread: 2, paused: 1 });
  store.markChatRead(p.id, "main");
  assert.equal(attention(store, false).unread, 1, "your own messages never count, and a read thread is clear");
  store.markChatRead(p.id, "updates");
  store.run("INSERT INTO chat(project_id,thread,role,text) VALUES(?,?,?,?)", p.id, "main", "pm", "done");
  assert.deepEqual(store.unreadChat().map((r) => ({ ...r })), [{ project_id: p.id, thread: "main", n: 1 }]);
});
