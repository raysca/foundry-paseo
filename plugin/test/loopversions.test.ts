// Loop Designer, part 1: loop versions and pinning. Every loop a project can use is kept as numbered
// versions; a task pins the version it was given, so editing or deleting a loop file on base never changes
// what an upcoming task runs. You move tasks to another version yourself; a running attempt keeps its copy.
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { Store } from "../server/core/store";
import { Foundry } from "../server/core/foundry";
import { FoundryError } from "../server/core/model";
import { BUILTIN_LOOPS } from "../server/core/loops";
import { LoopVersions, loopHash } from "../server/core/loopversions";
import { VERSION } from "../shared/changes";
import { FakeHost, fixtureRepo, run } from "./fake-host";

const code = (c: string) => (e: unknown) => e instanceof FoundryError && e.code === c;

const careful = (reworks: number, extra = "") => `steps:
  - kind: agent
    name: build
    prompt: Work carefully.${extra}
  - kind: check
    name: check
  - kind: review
    name: review
    back_to: build
    max_reworks: ${reworks}
`;

function commitLoop(repo: string, name: string, body: string | null) {
  mkdirSync(join(repo, ".foundry/loops"), { recursive: true });
  const path = join(repo, ".foundry/loops", `${name}.yaml`);
  if (body === null) rmSync(path);
  else writeFileSync(path, body);
  run(repo, "git", "add", "-A");
  run(repo, "git", "commit", "-q", "-m", `loop ${name}`);
}

function setup() {
  const repo = fixtureRepo();
  commitLoop(repo, "careful", careful(1));
  const store = new Store(":memory:");
  const host = new FakeHost(store);
  const foundry = new Foundry(store, host, { home: "", tickMs: 0, loop: () => ({ maxFixRounds: 2, questionWindowMs: 50, checkTimeoutMs: 30_000, planningTimeoutMs: 0 }) });
  foundry.requireSetup = async () => {};
  host.loop = foundry;
  host.behaviours.builder = (t) => t.write("done.txt", "ok\n");
  host.behaviours.reviewer = (t) => void foundry.tasks.reportVerdict(t.agentId, { decision: "pass", reason: "ok" });
  const p = store.createProject({ key: "SHT", name: "Shout", repo, baseRef: "main" });
  store.setShipMode(p.id, "local_merge");
  const versions = (name: string) => store.loopVersions(p.id, name).map((v) => `v${v.n}:${v.source}`);
  const pinned = (key: string) => {
    const v = store.loopVersion(store.issue(key)!.loop_version_id!)!;
    return `${v.name} v${v.n}`;
  };
  return { repo, store, host, foundry, p, versions, pinned };
}

test("loops are versioned from base: built-ins carry the Foundry version, a file its commit, and only a content change makes a new version", async () => {
  const { repo, store, foundry, p, versions } = setup();
  const listed = await foundry.tasks.loops(p.id);
  assert.deepEqual(listed.loops.map((l) => `${l.name} v${l.version}`), ["backend v1", "frontend v1", "bugfix v1", "docs v1", "careful v1"]);
  const backend = store.latestLoopVersion(p.id, "backend")!;
  assert.deepEqual([backend.source, backend.ref, backend.hash], ["built-in", VERSION, loopHash(BUILTIN_LOOPS.backend!)]);
  const c1 = store.latestLoopVersion(p.id, "careful")!;
  assert.deepEqual([c1.source, c1.ref], ["file", run(repo, "git", "rev-parse", "main").trim()]);
  assert.equal(JSON.parse(c1.def).steps[2].max_reworks, 1);

  // Reading again, or a commit that leaves the loop's content alone (keys reordered), adds nothing.
  await foundry.tasks.loops(p.id);
  commitLoop(repo, "careful", careful(1).replace("    back_to: build\n    max_reworks: 1\n", "    max_reworks: 1\n    back_to: build\n"));
  await foundry.tasks.loops(p.id);
  assert.deepEqual(versions("careful"), ["v1:file"]);

  // A hand edit merged on base is a new version.
  commitLoop(repo, "careful", careful(2));
  await foundry.tasks.loops(p.id);
  assert.deepEqual(versions("careful"), ["v2:file", "v1:file"]);
  assert.ok(store.events({}).some((e) => e.kind === "loop_version_added" && /"loop":"careful","n":2/.test(e.detail ?? "")));

  // A project file named like a built-in takes over its name as a new version; removing it goes back.
  commitLoop(repo, "backend", careful(3));
  await foundry.tasks.loops(p.id);
  commitLoop(repo, "backend", null);
  await foundry.tasks.loops(p.id);
  assert.deepEqual(versions("backend"), ["v3:built-in", "v2:file", "v1:built-in"]);

  // A newer Foundry with a changed built-in records it as a new version, under its own Foundry version.
  const changed = structuredClone(BUILTIN_LOOPS.docs!);
  const saved = BUILTIN_LOOPS.docs!;
  BUILTIN_LOOPS.docs = { ...changed, steps: [...changed.steps.slice(0, 2), { kind: "review", name: "review", back_to: "write", max_reworks: 2 }] };
  try {
    await new LoopVersions(store, "9.9.9").sync(p.id);
  } finally {
    BUILTIN_LOOPS.docs = saved;
  }
  assert.deepEqual(store.loopVersions(p.id, "docs").map((v) => `v${v.n}:${v.ref}`), ["v2:9.9.9", `v1:${VERSION}`]);
});

test("a task pins its loop version: editing the file doesn't change what it runs, and its attempt records the version it ran", async () => {
  const { repo, store, host, foundry, p, pinned } = setup();
  const before = await foundry.quick.create({ projectId: p.id, title: "Tidy the CLI", loop: "careful" });
  assert.equal(pinned(before.key), "careful v1");
  assert.ok(store.events({ issue: before.key }).some((e) => e.kind === "issue_created"));

  commitLoop(repo, "careful", careful(2));
  const after = await foundry.quick.create({ projectId: p.id, title: "Tidy the docs", loop: "careful" });
  assert.equal(pinned(after.key), "careful v2", "a task made after the edit gets the new version");
  assert.equal(pinned(before.key), "careful v1", "the edit didn't move the task planned before it");

  await foundry.tasks.start(before.key, "you");
  await host.idle();
  const a = store.latestAttempt(before.key)!;
  assert.equal(JSON.parse(a.loop!).steps[2].max_reworks, 1, "it ran the version it was pinned to");
  assert.equal(store.loopVersion(a.loop_version_id!)!.n, 1);

  // Deleting the file on base doesn't strand a pinned task: its version is kept in the store.
  commitLoop(repo, "careful", null);
  await foundry.tasks.start(after.key, "you");
  await host.idle();
  const b = store.latestAttempt(after.key)!;
  assert.equal(store.issue(after.key)!.flag, null);
  assert.equal(JSON.parse(b.loop!).steps[2].max_reworks, 2);
  assert.equal(store.issue(after.key)!.status, "In_Review");
  // A task made now can't name it.
  await assert.rejects(foundry.quick.create({ projectId: p.id, title: "x", loop: "careful" }), code("LOOP_MISSING"));
});

test("you move tasks that aren't running to another version or loop, all or nothing, with an event naming you", async () => {
  const { repo, store, host, foundry, p, pinned } = setup();
  const one = await foundry.quick.create({ projectId: p.id, title: "One", loop: "careful" });
  const two = await foundry.quick.create({ projectId: p.id, title: "Two", loop: "careful" });
  commitLoop(repo, "careful", careful(2));
  await foundry.tasks.loops(p.id);
  const v1 = store.loopVersions(p.id, "careful").find((v) => v.n === 1)!;

  const moved = await foundry.tasks.versions.move([one.key, two.key], { loop: "careful" });
  assert.deepEqual(moved, { loop: "careful", version: 2, moved: [one.key, two.key] });
  assert.deepEqual([pinned(one.key), pinned(two.key)], ["careful v2", "careful v2"]);
  const ev = store.events({ issue: one.key }).find((e) => e.kind === "issue_loop_pinned" && e.actor === "you")!;
  assert.deepEqual(JSON.parse(ev.detail!), { loop: "careful", n: 2, from: { loop: "careful", n: 1 } });

  // Back to an older version by id; to another loop by name.
  await foundry.tasks.versions.move([two.key], { versionId: v1.id });
  assert.equal(pinned(two.key), "careful v1");
  await foundry.tasks.versions.move([two.key], { loop: "docs" });
  assert.deepEqual([store.issue(two.key)!.loop, pinned(two.key)], ["docs", "docs v1"]);

  // A running task can't move, and nothing in the batch moves with it.
  await foundry.tasks.start(one.key, "you");
  assert.equal(store.issue(one.key)!.status, "In_Progress");
  await assert.rejects(foundry.tasks.versions.move([two.key, one.key], { loop: "backend" }), code("INVALID_TRANSITION"));
  assert.equal(pinned(two.key), "docs v1");
  await assert.rejects(foundry.tasks.versions.move([two.key], { versionId: 9999 }), code("NOT_FOUND"));
  await assert.rejects(foundry.tasks.versions.move([two.key], { loop: "mobile" }), code("LOOP_MISSING"));
  await host.idle();

  // Changing a task's loop pins the latest version of the new loop.
  await foundry.tasks.setIssueLoop(two.key, "careful");
  assert.equal(pinned(two.key), "careful v2");
});

test("tasks from before loop versions are pinned to what's on base on the next tick; a missing loop stays for start to report", async () => {
  const { store, foundry, p, pinned } = setup();
  const old = store.createIssue({ projectId: p.id, featureId: null, origin: "quick", title: "Old", status: "Backlog", loop: "careful" });
  const lost = store.createIssue({ projectId: p.id, featureId: null, origin: "quick", title: "Lost", status: "Backlog", loop: "mobile" });
  const plain = store.createIssue({ projectId: p.id, featureId: null, origin: "quick", title: "Plain", status: "Backlog" });
  const done = store.createIssue({ projectId: p.id, featureId: null, origin: "quick", title: "Done", status: "Cancelled" });
  store.setDefaultLoop(p.id, "docs");
  await foundry.tasks.versions.pinUnpinned();
  assert.equal(pinned(old.key), "careful v1");
  assert.equal(pinned(plain.key), "docs v1", "a task naming no loop pins its project's default");
  assert.equal(store.issue(plain.key)!.loop, null, "and still names none");
  assert.equal(store.issue(lost.key)!.loop_version_id, null);
  assert.equal(store.issue(done.key)!.loop_version_id, null);
  await assert.rejects(foundry.tasks.start(lost.key, "you"), code("LOOP_MISSING"));
  assert.equal(store.issue(lost.key)!.flag, "LOOP_MISSING");
});
