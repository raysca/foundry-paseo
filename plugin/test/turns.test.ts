// Which agent turns are Foundry's (BUGS F2, S3), and agent status the daemon couldn't give (BUGS S2).
import { test } from "node:test";
import assert from "node:assert/strict";
import { Store } from "../server/core/store";
import { PaseoAdapter } from "../server/adapter/paseo";
import { Locks } from "../server/core/locks";
import { Planning } from "../server/core/planning";
import { FakeHost, fixtureRepo } from "./fake-host";

type Row = { turnId: string; item: { type: string; text: string; clientMessageId?: string } };

/** Just enough of Paseo for the turn hooks: a timeline per agent, and sends that land in it. */
function rig(o: { sendFails?: boolean; statusError?: string } = {}) {
  const store = new Store(":memory:");
  const hooks: Record<string, (e: any, ctx: any) => Promise<unknown>> = {};
  const server = { addHook: (name: string, fn: any) => ((hooks[name] = fn), () => {}) };
  const timeline: Row[] = [];
  const sent: { text: string; messageId?: string }[] = [];
  const paseo = {
    agents: {
      ref: () => ({
        send: async (text: string, opts?: { messageId?: string }) => {
          if (o.sendFails) throw new Error("daemon unreachable");
          sent.push({ text, messageId: opts?.messageId });
        },
        refresh: async () => {
          if (o.statusError) throw new Error(o.statusError);
          return { agent: { status: "idle" } };
        },
        timeline: { refetch: async () => ({ entries: timeline }) },
      }),
    },
  };
  const adapter = new PaseoAdapter(server as never, paseo as never, store, { daemonUrl: "ws://x" } as never);
  const ends: { tracked: boolean }[] = [];
  const starts: boolean[] = [];
  adapter.install(
    { onTurnStart: (_id: string, t: boolean) => void starts.push(t), onTurnEnd: async (_id: string, _o: unknown, tracked: boolean) => void ends.push({ tracked }) } as never,
    {},
    () => {},
  );
  store.registerAgent({ agent_id: "a1", role: "builder", project_id: null, feature_id: null, issue_key: null, attempt_id: null, workspace_id: null });
  const agent = { id: "a1" };
  /** A turn starts from a message: Paseo records it with the turn's id, then fires the hooks. */
  const turn = async (turnId: string, text: string, clientMessageId?: string) => {
    timeline.push({ turnId, item: { type: "user_message", text, clientMessageId } });
    await hooks["agent.turn.before"]!({ agent, turnId }, { paseo });
    await hooks["agent.turn.after"]!({ agent, turnId, outcome: { kind: "completed" } }, { paseo });
  };
  return { store, adapter, sent, turn, starts, ends };
}

test("a message you type while Foundry's is queued doesn't take Foundry's turn (F2)", async () => {
  const r = rig();
  await r.adapter.send("a1", "Foundry's rework note");
  const mine = r.sent[0]!.messageId!;
  assert.match(mine, /^foundry-/);
  // Your message runs first, then Foundry's.
  await r.turn("t1", "hello from the Paseo app", "client-123");
  await r.turn("t2", "Foundry's rework note", mine);
  assert.deepEqual(r.starts, [false, true]);
  assert.deepEqual(r.ends.map((e) => e.tracked), [false, true]);
});

test("a send that fails is not expected any more (S3)", async () => {
  const r = rig({ sendFails: true });
  await assert.rejects(r.adapter.send("a1", "note"));
  await r.turn("t1", "yours", undefined);
  assert.deepEqual(r.ends.map((e) => e.tracked), [false]);
});

test("a daemon that doesn't answer is unknown, not gone; a missing agent is gone (S2)", async () => {
  assert.equal(await rig({ statusError: "socket hang up" }).adapter.agentStatus("a1"), "unknown");
  assert.equal(await rig({ statusError: "Agent not found: a1" }).adapter.agentStatus("a1"), "gone");
});

test("recovery asks again about a planning turn whose agent status was unknown, instead of failing it (S2)", async () => {
  const store = new Store(":memory:");
  const host = new FakeHost(store);
  const locks = new Locks();
  let release!: () => void;
  const held = new Promise<void>((res) => (release = res));
  host.behaviours.planner = async (t) => {
    await Promise.race([held, t.stopped]);
    return "canceled";
  };
  const mk = () => new Planning(store, host, locks, { questionWindowMs: 50, turnTimeoutMs: 0, statusRetryMs: 20 }, async () => {}, async () => {});
  const before = mk();
  host.loop = { onTurnEnd: (id, out, t) => before.onTurnEnd(id, out, t) };
  const p = store.createProject({ key: "SHT", name: "Shout", repo: fixtureRepo(), baseRef: "main" });
  const f = await before.createFeature({ projectId: p.id, idea: "Shout mode" });
  // A restart while the daemon is still coming up: the first answers are unknown, then running.
  const after = mk();
  const answers = ["unknown", "unknown", "running"] as const;
  let n = 0;
  host.agentStatus = async () => answers[Math.min(n++, answers.length - 1)] as never;
  await after.recover();
  assert.equal(after.isBusy(f.id), false, "not decided yet");
  assert.equal(store.feature(f.id)!.planning_error, null, "and not failed");
  await new Promise((res) => setTimeout(res, 150));
  assert.ok(after.isBusy(f.id), "tracked once the daemon said it is running");
  assert.equal(store.feature(f.id)!.planning_error, null);
  release();
  await host.idle();
});
