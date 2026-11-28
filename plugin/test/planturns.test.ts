// Planning turns that could leave a feature locked or half created (BUGS F1, F3, F4, F5, F6, S6).
import { test } from "node:test";
import assert from "node:assert/strict";
import { Store } from "../server/core/store";
import { Locks } from "../server/core/locks";
import { Planning } from "../server/core/planning";
import { FoundryError } from "../server/core/model";
import { FakeHost, fixtureRepo, run } from "./fake-host";

const code = (c: string) => (e: unknown) => e instanceof FoundryError && e.code === c;

function setup(o: { turnTimeoutMs?: number; beforeStart?: () => Promise<void> } = {}) {
  const repo = fixtureRepo();
  const store = new Store(":memory:");
  const host = new FakeHost(store);
  const locks = new Locks();
  const mk = (turnTimeoutMs: number) => new Planning(store, host, locks, { questionWindowMs: 50, turnTimeoutMs }, o.beforeStart ?? (async () => {}), async () => {});
  const planning = mk(o.turnTimeoutMs ?? 0);
  host.loop = { onTurnEnd: (id, out, t) => planning.onTurnEnd(id, out, t) };
  const p = store.createProject({ key: "SHT", name: "Shout", repo, baseRef: "main" });
  return { repo, store, host, locks, planning, p, mk };
}

/** A planner that holds its turn open until released or interrupted. */
function holdingPlanner(host: FakeHost) {
  let release!: () => void;
  const held = new Promise<void>((r) => (release = r));
  host.behaviours.planner = async (t) => {
    await Promise.race([held, t.stopped]);
    return "canceled";
  };
  return () => release();
}

const rowsFor = (store: Store, featureId: number) =>
  store
    .all<{ name: string }>("SELECT m.name FROM sqlite_master m JOIN pragma_table_info(m.name) c WHERE m.type='table' AND c.name='feature_id'")
    .flatMap(({ name }) => (store.get<{ n: number }>(`SELECT COUNT(*) n FROM ${name} WHERE feature_id=?`, featureId)!.n ? [name] : []));

test("a Paseo turn ending in place of Foundry's own releases the feature (F1)", async () => {
  const { store, host, planning, p } = setup();
  const release = holdingPlanner(host);
  const f = await planning.createFeature({ projectId: p.id, idea: "Shout mode" });
  assert.ok(planning.isBusy(f.id));
  const agentId = store.feature(f.id)!.planner_agent_id!;
  await planning.onTurnEnd(agentId, { kind: "completed" }, false);
  assert.equal(planning.isBusy(f.id), false, "the feature is no longer locked");
  const ff = store.feature(f.id)!;
  assert.match(ff.planning_error ?? "", /turn started in Paseo/);
  assert.equal(store.get<{ status: string }>("SELECT status FROM runs WHERE kind='plan' AND feature_id=?", f.id)!.status, "failed");
  release();
  await host.idle();
});

test("a turn tracked again after a restart still times out (F3)", async () => {
  const { store, host, planning, p, mk } = setup();
  const release = holdingPlanner(host);
  const f = await planning.createFeature({ projectId: p.id, idea: "Shout mode" });
  const agentId = store.feature(f.id)!.planner_agent_id!;
  // A restart: a new Planning with a short timeout finds the turn still running.
  const after = mk(30);
  host.agentStatus = async () => "running" as never;
  await after.recover();
  assert.ok(after.isBusy(f.id));
  await new Promise((r) => setTimeout(r, 120));
  assert.ok(host.interrupted.includes(agentId), "the re-tracked turn was interrupted at the timeout");
  release();
  await host.idle();
});

test("a create that fails after the workspace exists leaves nothing behind (F4, S6)", async () => {
  const { repo, store, host, planning, p } = setup();
  const real = host.createWorktreeWorkspace.bind(host);
  // Paseo made the worktree, then reading its head fails.
  host.createWorktreeWorkspace = async (o) => ({ ...(await real(o)), path: "/nonexistent/foundry-ws" });
  // Archiving a worktree workspace removes the worktree, as Paseo does, so its branch can go.
  host.archiveWorkspace = async (id) => {
    host.archived.push(id);
    run(repo, "git", "worktree", "remove", "--force", host.workspaces.get(id)!.path);
  };
  await assert.rejects(planning.createFeature({ projectId: p.id, idea: "Shout mode", grill: "normal" }), code("CREATE_FAILED"));
  assert.equal(store.all("SELECT id FROM features").length, 0);
  assert.deepEqual(rowsFor(store, 1), []);
  assert.deepEqual(host.archived, ["ws-1"], "the worktree is archived");
  assert.equal(run(repo, "git", "branch", "--list", "shout-mode"), "", "the branch is deleted");
});

test("two features created at the same moment with one title get distinct slugs (F5)", async () => {
  const { host, planning, p } = setup();
  const [a, b] = await Promise.all([planning.createFeature({ projectId: p.id, idea: "Shout mode" }), planning.createFeature({ projectId: p.id, idea: "Shout mode" })]);
  assert.deepEqual([a.slug, b.slug].sort(), ["shout-mode", "shout-mode-2"]);
  await host.idle();
});

test("a turn refused by a setup gate keeps the error code (F6)", async () => {
  const { store, planning, p } = setup({
    beforeStart: async () => {
      throw new FoundryError("SETUP_INCOMPLETE", "Finish setup first.");
    },
  });
  const f = await planning.createFeature({ projectId: p.id, idea: "Shout mode" });
  assert.equal(store.feature(f.id)!.planning_error, "SETUP_INCOMPLETE: Finish setup first.");
  assert.equal(planning.isBusy(f.id), false);
});
