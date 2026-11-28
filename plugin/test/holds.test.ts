// A feature whose branch moved outside Foundry: the hold is published, can be adopted at a named head, and
// lifts by itself when the branch is put back (BUGS S4). Adopting a project waits for the agents (BUGS UX1).
import { test } from "node:test";
import assert from "node:assert/strict";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { Store } from "../server/core/store";
import { Foundry } from "../server/core/foundry";
import { FoundryError } from "../server/core/model";
import { ensureIntegration } from "../server/core/features";
import { adoptIntegrationHead, releaseUntouchedHolds } from "../server/core/slices";
import { FakeHost, fixtureRepo, run } from "./fake-host";

const code = (c: string) => (e: unknown) => e instanceof FoundryError && e.code === c;

async function moved() {
  const store = new Store(":memory:");
  const host = new FakeHost(store);
  const p = store.createProject({ key: "SHT", name: "Shout", repo: fixtureRepo(), baseRef: "main" });
  const f0 = store.createFeature({ projectId: p.id, slug: "shout-mode", title: "Shout mode", idea: "Shout", flow: "standard", branch: "" });
  const f = await ensureIntegration(store, host, f0.id);
  const path = f.integration_path!;
  const foundryHead = f.head_sha!;
  // You commit to the feature branch by hand; Foundry notices at the next merge and holds the feature.
  writeFileSync(join(path, "hand.txt"), "by hand\n");
  run(path, "git", "add", "-A");
  run(path, "git", "-c", "user.name=you", "-c", "user.email=you@example.com", "commit", "-qm", "by hand");
  store.setSetting(`feature_hold:${f.id}`, "INTEGRATION_MOVED");
  return { store, host, f, path, foundryHead, yours: run(path, "git", "rev-parse", "HEAD") };
}

test("adopting the moved head is SHA-bound, refuses uncommitted changes, and lifts the hold", async () => {
  const { store, f, path, foundryHead, yours } = await moved();
  assert.equal(await releaseUntouchedHolds(store), 0, "still moved: the hold stays");
  await assert.rejects(adoptIntegrationHead(store, f.id, null, foundryHead), code("STALE_HEAD"));
  writeFileSync(join(path, "wip.txt"), "uncommitted\n");
  await assert.rejects(adoptIntegrationHead(store, f.id, null, yours), code("INTEGRATION_DIRTY"));
  run(path, "git", "clean", "-fq");
  assert.deepEqual(await adoptIntegrationHead(store, f.id, null, yours), { head: yours });
  assert.equal(store.feature(f.id)!.head_sha, yours);
  assert.equal(store.setting(`feature_hold:${f.id}`), "");
  assert.equal(store.events({ limit: 20 }).filter((e: any) => e.kind === "integration_adopted").length, 1);
});

test("a branch put back where Foundry left it lifts the hold by itself", async () => {
  const { store, f, path, foundryHead } = await moved();
  run(path, "git", "reset", "-q", "--hard", foundryHead);
  assert.equal(await releaseUntouchedHolds(store), 1);
  assert.equal(store.setting(`feature_hold:${f.id}`), "");
  assert.equal(store.feature(f.id)!.head_sha, foundryHead, "Foundry's head is unchanged");
});

test("adopting a project is refused until Foundry's agent profiles exist (UX1)", async () => {
  const store = new Store(":memory:");
  const host = new FakeHost(store);
  const foundry = new Foundry(store, host, { home: "/tmp/none", tickMs: 0, loop: () => ({ maxFixRounds: 1, questionWindowMs: 50, checkTimeoutMs: 30_000 }) });
  host.profiles.length = 0;
  await assert.rejects(foundry.requireProfiles(), (e: any) => e.code === "PROFILE_MISSING" && e.detail.open.screenId === "foundry");
  await foundry.createProfiles((["builder", "reviewer", "planner", "pm"] as const).map((role) => ({ role, harness: "claude", model: "m" })));
  await foundry.requireProfiles();
});
