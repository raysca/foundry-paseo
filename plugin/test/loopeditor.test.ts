// Loop Designer, part 2: the loop actions. Duplicate a loop as a draft, publish it to .foundry/loops on base
// (a commit on base, or a PR for a project that ships by PR), edit and publish a new version choosing which
// pinned tasks move, and the protection: built-ins are read only, a stale publish is refused, a loop in use
// can't be deleted but can be archived, and an archived loop can't be picked while pinned tasks still run.
import { test } from "node:test";
import assert from "node:assert/strict";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Store } from "../server/core/store";
import { Foundry } from "../server/core/foundry";
import { FoundryError } from "../server/core/model";
import { FakeHost, fixtureRepo, run } from "./fake-host";

const code = (c: string) => (e: unknown) => e instanceof FoundryError && e.code === c;
const FAKE_GH = readFileSync(join(__dirname, "../../e2e/fake-gh/gh"), "utf8");

function fakeGitHub(repo: string) {
  const dir = mkdtempSync(join(tmpdir(), "foundry-gh-"));
  const remote = join(dir, "remote.git");
  run(dir, "git", "init", "-q", "--bare", remote);
  run(repo, "git", "remote", "add", "origin", remote);
  run(repo, "git", "push", "-q", "origin", "main");
  writeFileSync(join(dir, "gh"), FAKE_GH);
  chmodSync(join(dir, "gh"), 0o755);
  const state = join(dir, "gh-state.json");
  process.env.PATH = `${dir}:${process.env.PATH}`;
  process.env.FAKE_GH_STATE = state;
  process.env.FAKE_GH_REMOTE = remote;
  const read = () => JSON.parse(readFileSync(state, "utf8")) as { prs: { number: number; state: string; head: string; base: string; title: string }[] };
  const set = (n: number, s: string) => {
    const st = read();
    st.prs.find((p) => p.number === n)!.state = s;
    writeFileSync(state, JSON.stringify(st));
  };
  return { remote, read, set };
}

function setup(o: { remote?: boolean } = {}) {
  const repo = fixtureRepo();
  const gh = o.remote ? fakeGitHub(repo) : null;
  const store = new Store(":memory:");
  const host = new FakeHost(store);
  const foundry = new Foundry(store, host, { home: "", tickMs: 0, loop: () => ({ maxFixRounds: 2, questionWindowMs: 50, checkTimeoutMs: 30_000, planningTimeoutMs: 0 }) });
  foundry.requireSetup = async () => {};
  host.loop = foundry;
  host.behaviours.builder = (t) => t.write("done.txt", "ok\n");
  host.behaviours.reviewer = (t) => void foundry.tasks.reportVerdict(t.agentId, { decision: "pass", reason: "ok" });
  const p = store.createProject({ key: "SHT", name: "Shout", repo, baseRef: "main" });
  if (!o.remote) store.setShipMode(p.id, "local_merge");
  const pinned = (key: string) => {
    const v = store.loopVersion(store.issue(key)!.loop_version_id!)!;
    return `${v.name} v${v.n}`;
  };
  const onBase = (name: string) => run(repo, "git", "show", `main:.foundry/loops/${name}.yaml`);
  return { repo, gh, store, host, foundry, p, pinned, onBase };
}

test("duplicate backend as a draft, publish it to base, edit it and publish v2 moving only the tasks you tick", async () => {
  const { repo, store, host, foundry, p, pinned, onBase } = setup();
  const L = foundry.loops;
  // Built-ins are read only.
  await assert.rejects(L.saveDraft(p.id, "backend", "steps: []\n", null), code("LOOP_READ_ONLY"));
  await assert.rejects(L.publish(p.id, "backend", { baseVersionId: null, yaml: "steps: []\n" }), code("LOOP_READ_ONLY"));

  const { draft } = await L.duplicate(p.id, "backend", "careful");
  assert.match(draft.yaml, /^# Copied from backend v1\nsteps:\n  - kind: agent\n    name: build\n/);
  await assert.rejects(L.duplicate(p.id, "docs", "careful"), code("KEY_TAKEN"));
  const listed = await L.list(p.id);
  assert.deepEqual(listed.new.map((d) => [d.name, d.status]), [["careful", "draft"]]);

  // An invalid draft is saved (with its errors) but can't be published.
  const bad = await L.saveDraft(p.id, "careful", "steps:\n  - kind: review\n    name: review\n", null);
  assert.deepEqual(bad.errors, ["The first step must be the agent (the builder's turn)."]);
  await assert.rejects(L.publish(p.id, "careful", { baseVersionId: null }), code("LOOP_INVALID"));
  await L.saveDraft(p.id, "careful", draft.yaml.replace("name: build\n", "name: build\n    prompt: Work carefully.\n"), null);

  // main is checked out in the developer's checkout: committing there needs confirming.
  await assert.rejects(L.publish(p.id, "careful", { baseVersionId: null, note: "first cut" }), code("BASE_CHECKED_OUT"));
  const v1 = await L.publish(p.id, "careful", { baseVersionId: null, note: "first cut", confirmCheckedOut: true });
  assert.ok("version" in v1 && v1.version);
  assert.deepEqual([v1.version!.n, v1.version!.source, v1.version!.author, v1.version!.note], [1, "editor", "you", "first cut"]);
  assert.match(onBase("careful"), /# Copied from backend v1\n[\s\S]*prompt: Work carefully\./);
  assert.match(run(repo, "git", "log", "-1", "--format=%an %s", "main"), /^Foundry loops loops: add careful: first cut/);
  assert.match(readFileSync(join(repo, ".foundry/loops/careful.yaml"), "utf8"), /Work carefully/, "the checkout has it too");
  assert.equal(store.loopDraft(p.id, "careful"), undefined, "the draft became v1");

  const one = await foundry.quick.create({ projectId: p.id, title: "One", loop: "careful" });
  const two = await foundry.quick.create({ projectId: p.id, title: "Two", loop: "careful" });
  assert.deepEqual([pinned(one.key), pinned(two.key)], ["careful v1", "careful v1"]);

  // Edit: v2 allows two reworks; only Two moves onto it.
  const got = await L.get(p.id, "careful");
  assert.equal(got.version!.n, 1);
  assert.deepEqual(got.version!.pinned, [one.key, two.key]);
  await L.saveDraft(p.id, "careful", got.yaml!.replace("max_reworks: 1", "max_reworks: 2"), got.version!.id);
  const v2 = await L.publish(p.id, "careful", { baseVersionId: got.version!.id, note: "two reworks", move: [two.key], confirmCheckedOut: true });
  assert.ok("version" in v2 && v2.version!.n === 2);
  assert.deepEqual([pinned(one.key), pinned(two.key)], ["careful v1", "careful v2"]);
  assert.ok(store.events({}).some((e) => e.kind === "loop_published" && /"moved":\["SHT-2"\]/.test(e.detail ?? "")));

  // A publish based on v1 now is stale.
  await assert.rejects(L.publish(p.id, "careful", { baseVersionId: got.version!.id, yaml: got.yaml!, confirmCheckedOut: true }), code("LOOP_STALE"));

  // History and diff.
  const h = await L.history(p.id, "careful");
  assert.deepEqual(h.versions.map((v) => [v.n, v.note, v.pinned]), [[2, "two reworks", [two.key]], [1, "first cut", [one.key]]]);
  const d = await L.diff(p.id, "careful", h.versions[1]!.id, h.versions[0]!.id);
  assert.match(d.diff, /-    max_reworks: 1\n\+    max_reworks: 2/);

  // Each runs its own version.
  await foundry.tasks.start(one.key, "you");
  await host.idle();
  assert.equal(JSON.parse(store.latestAttempt(one.key)!.loop!).steps[2].max_reworks, 1);
});

test("a loop in use can't be deleted; archiving hides it from pickers while pinned tasks still run; delete works once they're done", async () => {
  const { repo, store, host, foundry, p, pinned } = setup();
  const L = foundry.loops;
  await L.duplicate(p.id, "backend", "careful");
  await L.publish(p.id, "careful", { baseVersionId: null, confirmCheckedOut: true });
  const one = await foundry.quick.create({ projectId: p.id, title: "One", loop: "careful" });
  const two = await foundry.quick.create({ projectId: p.id, title: "Two", loop: "careful" });

  await assert.rejects(L.delete(p.id, "careful", { confirmCheckedOut: true }), (e: unknown) => code("LOOP_IN_USE")(e) && JSON.stringify((e as FoundryError).detail.tasks) === JSON.stringify([one.key, two.key]));
  await assert.rejects(L.delete(p.id, "backend"), code("LOOP_READ_ONLY"));

  const a = await L.archive(p.id, "careful", true, { confirmCheckedOut: true });
  assert.equal(a.archived, true);
  assert.match(run(repo, "git", "show", "main:.foundry/loops/careful.yaml"), /^archived: true$/m);
  const row = (await L.list(p.id)).loops.find((l) => l.name === "careful")!;
  assert.deepEqual([row.archived, row.latest!.n, row.pinned.upcoming], [true, 1, [one.key, two.key]], "archiving isn't a new version");
  assert.ok(!(await foundry.tasks.loops(p.id)).loops.some((l) => l.name === "careful"), "gone from the picker");
  await assert.rejects(foundry.quick.create({ projectId: p.id, title: "x", loop: "careful" }), code("LOOP_ARCHIVED"));
  await assert.rejects(foundry.tasks.setIssueLoop(two.key, "careful"), code("LOOP_ARCHIVED"));

  // A pinned task still runs on it.
  await foundry.tasks.start(one.key, "you");
  await host.idle();
  assert.equal(store.issue(one.key)!.status, "In_Review");
  assert.equal(pinned(one.key), "careful v1");

  // Two moves to another loop; One finishes. Then delete goes through and keeps the versions.
  await foundry.tasks.versions.move([two.key], { loop: "backend" });
  // BUGS L4: the refusal says which tasks can move now and which are running.
  await assert.rejects(L.delete(p.id, "careful", { confirmCheckedOut: true }), (e: any) => e.code === "LOOP_IN_USE" && JSON.stringify([e.detail.upcoming, e.detail.running]) === JSON.stringify([[], [one.key]]));
  const at = store.latestAttempt(one.key)!;
  await foundry.accept(one.key, at.head_sha!, at.tree_sha!, "you", "", { confirmCheckedOut: true });
  assert.equal(store.issue(one.key)!.status, "Done");
  const del = await L.delete(p.id, "careful", { confirmCheckedOut: true });
  assert.equal("deleted" in del && del.deleted, true);
  assert.ok(!existsSync(join(repo, ".foundry/loops/careful.yaml")));
  assert.equal((await L.history(p.id, "careful")).versions.length, 1, "its versions stay for history");
  // BUGS L9: still listed, marked deleted, with its last version.
  const gone = (await L.list(p.id)).loops.find((l) => l.name === "careful")!;
  assert.deepEqual([gone.deleted, gone.latest?.n], [true, 1]);
  assert.ok(store.events({}).some((e) => e.kind === "loop_deleted"));

  // Restore puts its last version's file back on base; it is the same version, not a new one.
  await L.restore(p.id, "careful", { confirmCheckedOut: true });
  assert.ok(existsSync(join(repo, ".foundry/loops/careful.yaml")));
  const back = (await L.list(p.id)).loops.find((l) => l.name === "careful")!;
  assert.deepEqual([back.deleted, back.latest?.n, back.steps.map((s) => s.name)], [false, 1, gone.steps.map((s) => s.name)]);
  await assert.rejects(L.restore(p.id, "careful", { confirmCheckedOut: true }), code("KEY_TAKEN"));
  assert.ok(store.events({}).some((e) => e.kind === "loop_restored"));
});

test("on a project that ships by PR, publishing opens a PR; the version lands when base has it, and a closed PR gives the draft back", async () => {
  const { repo, gh, store, foundry, p, pinned } = setup({ remote: true });
  const L = foundry.loops;
  const one = await foundry.quick.create({ projectId: p.id, title: "One" });
  await L.duplicate(p.id, "backend", "careful");
  const r = await L.publish(p.id, "careful", { baseVersionId: null, note: "new loop", move: [one.key] });
  assert.ok("pr" in r);
  assert.deepEqual([r.pr!.number, r.pr!.branch], [1, "loops/careful-v1"]);
  assert.equal(gh!.read().prs[0]!.base, "main");
  assert.equal(store.loopDraft(p.id, "careful")!.status, "publishing");
  await assert.rejects(L.saveDraft(p.id, "careful", "steps: []\n", null), code("PR_OPEN"));
  assert.equal(pinned(one.key), "backend v1", "nothing moves until it lands");

  // Merged on GitHub, and the developer pulls: the version is recorded as the designer's, and One moves.
  gh!.set(1, "MERGED");
  run(repo, "git", "merge", "-q", "--ff-only", "loops/careful-v1");
  await L.refreshPrs();
  const v = store.latestLoopVersion(p.id, "careful")!;
  assert.deepEqual([v.n, v.source, v.note], [1, "editor", "new loop"]);
  assert.equal(pinned(one.key), "careful v1");
  assert.equal(store.loopDraft(p.id, "careful"), undefined);

  // A second publish whose PR is closed: the content goes back to being a draft.
  const got = await L.get(p.id, "careful");
  await L.saveDraft(p.id, "careful", got.yaml!.replace("max_reworks: 1", "max_reworks: 3"), got.version!.id);
  const r2 = await L.publish(p.id, "careful", { baseVersionId: got.version!.id });
  assert.ok("pr" in r2 && r2.pr?.branch === "loops/careful-v2");
  gh!.set(2, "CLOSED");
  await L.refreshPrs();
  const d = store.loopDraft(p.id, "careful")!;
  assert.deepEqual([d.status, /max_reworks: 3/.test(d.yaml)], ["draft", true]);
});

test("the visual editor saves steps as YAML (keeping the draft's comments) and gets back what doesn't validate, step by step", async () => {
  const { foundry, p } = setup();
  const L = foundry.loops;
  await L.duplicate(p.id, "backend", "careful");
  const r = await L.saveDraft(p.id, "careful", { steps: [{ kind: "agent", name: "build" }, { kind: "check", name: "check", scripts: ["test"] }, { kind: "review", name: "review", back_to: "check" }, { kind: "review", name: "review" }] }, null);
  assert.match(r.yaml, /^# Copied from backend v1\nsteps:\n  - kind: agent\n    name: build\n  - kind: check\n    name: check\n    scripts:\n      - test\n/);
  assert.deepEqual(new Set(r.located.map((e) => `${e.step}: ${e.message}`)), new Set(['3: Step name "review" is used twice.', '2: Step "review" must go back to an agent step.']));
  assert.equal(r.steps!.length, 4);
  const y = await L.saveDraft(p.id, "careful", "steps: [\n", null);
  assert.equal(y.steps, null);
  assert.match(y.errors[0]!, /isn't valid YAML/);
  const ok = await L.saveDraft(p.id, "careful", { steps: [{ kind: "agent", name: "build" }] }, null);
  assert.deepEqual([ok.errors, ok.located], [[], []]);
});

test("a merged loop PR lands without a pull when base isn't checked out, and a publish never reuses a branch another PR has (BUGS L2, L3)", async () => {
  const { repo, gh, store, foundry, p } = setup({ remote: true });
  const L = foundry.loops;
  // Someone already has a branch with the name Foundry would pick.
  run(repo, "git", "branch", "loops/careful-v1", "main");
  run(repo, "git", "checkout", "-q", "-b", "elsewhere");
  await L.duplicate(p.id, "backend", "careful");
  const r = await L.publish(p.id, "careful", { baseVersionId: null, note: "new loop" });
  assert.ok("pr" in r);
  assert.equal(r.pr!.branch, "loops/careful-v1-2");
  assert.equal(run(repo, "git", "rev-parse", "loops/careful-v1"), run(repo, "git", "rev-parse", "main"), "the other branch is untouched");
  // Merged on GitHub: the remote's main has it, this machine's main doesn't yet.
  run(repo, "git", "push", "-q", "origin", "loops/careful-v1-2:main");
  gh!.set(1, "MERGED");
  await L.refreshPrs();
  assert.equal(store.latestLoopVersion(p.id, "careful")?.source, "editor", "landed from the fetched base");
  assert.equal(store.loopDraft(p.id, "careful"), undefined);
});

test("auto-start notes a setup that blocks it once, and once again when it clears (BUGS L5)", async () => {
  const { store, foundry } = setup();
  let ok = false;
  const loop = foundry.tasks as any;
  loop.beforeStart = async () => {
    if (!ok) throw new FoundryError("SETUP_INCOMPLETE", "Fix setup");
  };
  assert.equal(await loop.setupAllowsAutoStart(), false);
  assert.equal(await loop.setupAllowsAutoStart(), false);
  ok = true;
  assert.equal(await loop.setupAllowsAutoStart(), true);
  assert.deepEqual(store.events({}).filter((e) => e.kind.startsWith("autostart_")).map((e) => e.kind), ["autostart_blocked", "autostart_unblocked"]);
});

test("an invalid file on base: get returns its steps as far as they parse, with each error placed on its step", async () => {
  const { repo, foundry, p } = setup();
  mkdirSync(join(repo, ".foundry/loops"), { recursive: true });
  writeFileSync(join(repo, ".foundry/loops/bad.yaml"), "steps:\n  - kind: agent\n    name: build\n  - kind: review\n    name: review\n    back_to: deploy\n");
  run(repo, "git", "add", "-A");
  run(repo, "git", "commit", "-q", "-m", "bad loop");
  const g = await foundry.loops.get(p.id, "bad");
  assert.ok(g.invalid?.length);
  assert.deepEqual(g.broken?.steps?.map((s: any) => s.name), ["build", "review"]);
  assert.ok(g.broken!.located.some((e) => e.step === 1), JSON.stringify(g.broken!.located));
});
