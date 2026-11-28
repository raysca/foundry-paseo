// A tapped notification opens one of Foundry's registered screens, on the thing it is about.
import { test } from "node:test";
import assert from "node:assert/strict";
import { openTarget, SCREEN } from "../shared/screens";

test("notification targets are registered screens with the params each screen reads", () => {
  assert.deepEqual(openTarget({ screen: "issue", key: "SHT-4" }), { type: "screen", screenId: SCREEN.issue, params: { key: "SHT-4" } });
  assert.deepEqual(openTarget({ screen: "feature", id: 7 }), { type: "screen", screenId: SCREEN.feature, params: { id: "7" } });
  assert.deepEqual(openTarget({ screen: "chat", project: "SHT", thread: "updates" }), { type: "screen", screenId: SCREEN.chat, params: { project: "SHT", thread: "updates" } });
  assert.deepEqual(openTarget({ screen: "home" }), { type: "screen", screenId: SCREEN.home, params: {} });
  assert.deepEqual(openTarget({ screen: "home", project: "SHT" }).params, { project: "SHT" });
});
