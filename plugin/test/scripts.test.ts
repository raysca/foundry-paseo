// The shell scripts run under macOS's bash 3.2 as well as bash 5. Raymond's dev-reset failed there:
// "${2:-{\}}" gives {} in bash 5 but {\} in bash 3.2, which isn't JSON.
import { test } from "node:test";
import assert from "node:assert/strict";
import { chmodSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { execFileSync } from "node:child_process";

const ROOT = join(__dirname, "../..");
const scripts = [...readdirSync(join(ROOT, "scripts")).map((f) => join(ROOT, "scripts", f)), ...readdirSync(join(ROOT, "e2e")).map((f) => join(ROOT, "e2e", f))].filter((f) => f.endsWith(".sh"));

test("no script escapes a brace inside a ${var:-default}, which bash 3.2 keeps", () => {
  const bad: string[] = [];
  for (const f of scripts)
    readFileSync(f, "utf8")
      .split("\n")
      .forEach((line, i) => {
        if (line.trimStart().startsWith("#")) return;
        if (/\$\{[^}]*:-[^}]*\\\}/.test(line)) bad.push(`${f.slice(ROOT.length + 1)}:${i + 1}: ${line.trim()}`);
      });
  assert.deepEqual(bad, []);
});

test("fact() sends {} when called with no args, and the args as given otherwise", () => {
  // A stand-in foundry.mjs that prints what it was given.
  const plugin = mkdtempSync(join(tmpdir(), "foundry-fact-"));
  mkdirSync(join(plugin, "bin"));
  writeFileSync(join(plugin, "bin", "foundry.mjs"), "console.log(JSON.stringify(process.argv.slice(2)))\n");
  chmodSync(join(plugin, "bin", "foundry.mjs"), 0o755);
  for (const f of ["scripts/dev-reset.sh", "scripts/uninstall-local.sh", "e2e/lib.sh"]) {
    const def = readFileSync(join(ROOT, f), "utf8").split("\n").find((l) => l.startsWith("fact()"))!;
    const run = (args: string) => execFileSync("bash", ["-c", `PLUGIN=${JSON.stringify(plugin)}; ROOT=${JSON.stringify(join(plugin, ".."))}; ${def.replace('"$ROOT/plugin/bin/foundry.mjs"', `"${plugin}/bin/foundry.mjs"`)}\nfact ${args}`], { encoding: "utf8" }).trim();
    assert.deepEqual(JSON.parse(run("dev.reset_plan")), ["act", "dev.reset_plan", "{}"], f);
    assert.deepEqual(JSON.parse(run(`dev.reset '{"token":"t"}'`)), ["act", "dev.reset", '{"token":"t"}'], f);
  }
});
