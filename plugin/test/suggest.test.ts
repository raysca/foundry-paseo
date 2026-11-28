import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { run } from "./fake-host";
import { paseoScripts, suggestChecks, withSuggested } from "../server/core/checks";

const repoWith = (files: Record<string, string>) => {
  const repo = mkdtempSync(join(tmpdir(), "foundry-suggest-"));
  run(repo, "git", "init", "-q", "-b", "main");
  for (const [f, c] of Object.entries(files)) writeFileSync(join(repo, f), c);
  run(repo, "git", "add", "-A");
  run(repo, "git", "-c", "user.email=t@t", "-c", "user.name=t", "commit", "-q", "-m", "init");
  return repo;
};

test("a Rust workspace with no paseo.json gets fmt, clippy and test across the workspace suggested", async () => {
  const repo = repoWith({ "Cargo.toml": '[workspace]\nmembers = ["crates/*"]\n' });
  const { detected, suggested } = await suggestChecks(repo, "main");
  assert.deepEqual(detected, ["Rust (Cargo.toml)"]);
  assert.deepEqual(suggested, [
    { name: "fmt", command: "cargo fmt --all -- --check" },
    { name: "clippy", command: "cargo clippy --workspace --all-targets -- -D warnings" },
    { name: "test", command: "cargo test --workspace" },
  ]);
  // Written into paseo.json, they are scripts Foundry's check step runs.
  const json = await withSuggested(repo, "main", suggested);
  const repo2 = repoWith({ "paseo.json": json });
  assert.deepEqual((await paseoScripts(repo2, "main")).map((s) => s.name), ["fmt", "clippy", "test"]);
});

test("a Node project gets only the package scripts it has, with its package manager; paseo.json's other entries are kept", async () => {
  const repo = repoWith({
    "package.json": JSON.stringify({ scripts: { test: "vitest", lint: "eslint .", build: "tsc" } }),
    "pnpm-lock.yaml": "",
    "paseo.json": JSON.stringify({ scripts: { web: { type: "service", command: "pnpm dev" } } }),
  });
  const { suggested } = await suggestChecks(repo, "main");
  assert.deepEqual(suggested, [
    { name: "lint", command: "pnpm run lint" },
    { name: "test", command: "pnpm test" },
  ]);
  const cfg = JSON.parse(await withSuggested(repo, "main", suggested));
  assert.deepEqual(Object.keys(cfg.scripts), ["web", "lint", "test"]);
  assert.equal(cfg.scripts.web.type, "service");
});

test("nothing is suggested for a toolchain Foundry doesn't know", async () => {
  const repo = repoWith({ "README.md": "hi\n" });
  assert.deepEqual(await suggestChecks(repo, "main"), { detected: [], suggested: [] });
});
