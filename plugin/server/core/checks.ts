// What a check step runs. Checks are the project's own paseo.json scripts, read from base so a builder
// can't change what runs; Foundry keeps no check list of its own. A task's own checks add to its loop's.
import { rmSync } from "node:fs";
import { join } from "node:path";
import { git } from "./git";
import type { LoopStep } from "./loops";

export interface PaseoScript {
  name: string;
  command: string;
}

export interface TaskChecks {
  scripts?: string[];
  paths?: string[];
  /** For a repro step: the script that runs the reproducing test, and the files that hold it. */
  repro?: { script?: string; files?: string[] };
  /** For a page step: the pages (paths like /settings) the change affects, passed to the page check script. */
  pages?: string[];
}

/** The paseo.json script a page step runs by default. Check steps that name no scripts leave it out. */
export const PAGE_SCRIPT = "page-check";

/** paseo.json scripts of type "service" at a ref (the app a page check runs against). */
export async function paseoServices(repo: string, ref: string): Promise<string[]> {
  const raw = await git(repo, "show", `${ref}:paseo.json`).catch(() => null);
  if (!raw) return [];
  try {
    const cfg = JSON.parse(raw) as { scripts?: Record<string, { type?: string; command?: string }> };
    return Object.entries(cfg.scripts ?? {})
      .filter(([, s]) => s && s.type === "service" && typeof s.command === "string")
      .map(([name]) => name);
  } catch {
    return [];
  }
}

export type PageResolution = { kind: "run"; service: string; script: PaseoScript } | { kind: "skip"; hint: string } | { kind: "unknown"; message: string };

/**
 * What a page step runs: its service (the step's, else the only service, else one named web, app or
 * dev, else the first) and its page check script (the step's, else "page-check"). A project without
 * either skips the step; a name the step gives that paseo.json doesn't have is a failure.
 */
export function resolvePage(step: Extract<LoopStep, { kind: "page" }>, scripts: PaseoScript[], services: string[]): PageResolution {
  const scriptName = step.script ?? PAGE_SCRIPT;
  const script = scripts.find((s) => s.name === scriptName);
  if (step.script && !script) return { kind: "unknown", message: `paseo.json has no script "${step.script}" for the page check.` };
  if (step.service && !services.includes(step.service)) return { kind: "unknown", message: `paseo.json has no service "${step.service}" for the page check.` };
  const service = step.service ?? (services.length === 1 ? services[0] : (["web", "app", "dev"].find((n) => services.includes(n)) ?? services[0]));
  if (!script || !service)
    return { kind: "skip", hint: `Add a script of type "service" that starts the app and a "${PAGE_SCRIPT}" script that checks its pages to paseo.json. The page check gets FOUNDRY_PAGE_URL, FOUNDRY_PAGES and FOUNDRY_SCREENSHOTS.` };
  return { kind: "run", service, script };
}

/** Screenshot files a page check left in its folder, in name order. */
export const SHOT_FILE = /\.(png|jpe?g|webp|gif)$/i;

/** paseo.json scripts of type "script" at a ref. */
export async function paseoScripts(repo: string, ref: string): Promise<PaseoScript[]> {
  const raw = await git(repo, "show", `${ref}:paseo.json`).catch(() => null);
  if (!raw) return [];
  try {
    const cfg = JSON.parse(raw) as { scripts?: Record<string, { type?: string; command?: string }> };
    return Object.entries(cfg.scripts ?? {})
      .filter(([, s]) => s && s.type === "script" && typeof s.command === "string")
      .map(([name, s]) => ({ name, command: s.command as string }));
  } catch {
    return [];
  }
}

export interface ResolvedChecks {
  scripts: PaseoScript[];
  paths: string[];
  /** Script names the loop or task asked for that paseo.json doesn't have. */
  unknown: string[];
}

/** The scripts and required paths one check step runs for one task: the step's, plus the task's own. */
export function resolveChecks(step: Extract<LoopStep, { kind: "check" }>, task: TaskChecks, available: PaseoScript[]): ResolvedChecks {
  const byName = new Map(available.map((s) => [s.name, s]));
  // An empty list: none (only the task's own checks).
  // No scripts named: every paseo.json script but the page check (it needs its service; see page steps).
  const wanted = step.scripts ? [...step.scripts] : available.filter((s) => s.name !== PAGE_SCRIPT).map((s) => s.name);
  for (const s of task.scripts ?? []) if (!wanted.includes(s)) wanted.push(s);
  const scripts: PaseoScript[] = [];
  const unknown: string[] = [];
  for (const n of wanted) {
    const s = byName.get(n);
    if (s) scripts.push(s);
    else unknown.push(n);
  }
  return { scripts, paths: [...new Set([...(step.paths ?? []), ...(task.paths ?? [])])], unknown };
}

/** Files a check must see as they are on base: paseo.json and any file its commands name, when base has them. */
export async function filesFromBase(repo: string, baseRef: string, scripts: PaseoScript[]): Promise<string[]> {
  const onBase = (t: string) => git(repo, "cat-file", "-e", `${baseRef}:${t}`).then(() => true, () => false);
  const out = new Set<string>();
  if (await onBase("paseo.json")) out.add("paseo.json");
  for (const s of scripts) for (const t of s.command.split(/\s+/)) if (t && !t.startsWith("-") && /[/.]/.test(t) && (await onBase(t))) out.add(t);
  return [...out];
}

/**
 * Puts the files from filesFromBase back as they are on base in a check worktree, so a task can't change
 * what its checks run. A base with no paseo.json has nothing to restore; a paseo.json the task added is
 * removed instead, because Paseo would run scripts from it. Before, Foundry ran
 * `git checkout <base> -- paseo.json` regardless, which fails when base has none and blocked the task.
 */
export async function restoreFromBase(worktree: string, baseRef: string, files: string[]): Promise<void> {
  if (files.length) await git(worktree, "checkout", "-q", baseRef, "--", ...files);
  if (!files.includes("paseo.json")) rmSync(join(worktree, "paseo.json"), { force: true });
}

export function tail(text: string, chars = 4000) {
  return text.length > chars ? text.slice(-chars) : text;
}

/** Test files by name: tests/, test/, __tests__/, spec/ folders, *.test.* and *.spec.* files, test_*.py. */
export const TEST_FILE = /(^|\/)(tests?|__tests__|spec)\/|[._-](test|spec)\.[a-z0-9]+$|(^|\/)test_[^/]+\.py$|_test\.go$/i;

/**
 * The script a repro step runs: the step's, else the task's repro script, else the task's first check,
 * else paseo.json's "test", else its first script. Null when paseo.json has no scripts.
 */
export function reproScript(step: Extract<LoopStep, { kind: "repro" }>, task: TaskChecks, available: PaseoScript[]): string | null {
  return step.script ?? task.repro?.script ?? task.scripts?.[0] ?? (available.some((s) => s.name === "test") ? "test" : (available[0]?.name ?? null));
}

/** Split a change into the test that reproduces the bug and the fix. Deleted files never count as tests. */
export function splitRepro(changed: { status: string; path: string }[], files?: string[]) {
  const isTest = (c: { status: string; path: string }) => c.status !== "D" && (files?.length ? files.includes(c.path) : TEST_FILE.test(c.path));
  return { tests: changed.filter(isTest), fix: changed.filter((c) => !isTest(c)) };
}

/** The quick task that adds suggested check scripts; one at a time per project. */
export const ADD_CHECKS_TITLE = "Add check scripts to paseo.json";

/**
 * Check scripts to suggest for a project whose paseo.json has none, from the toolchain files on base.
 * Foundry still keeps no check list of its own: these are only offered, and run once they are in
 * paseo.json on base, like any other script.
 */
export async function suggestChecks(repo: string, baseRef: string): Promise<{ detected: string[]; suggested: PaseoScript[] }> {
  const files = new Set(
    (await git(repo, "ls-tree", "--name-only", baseRef).catch(() => ""))
      .split("\n")
      .map((x) => x.trim())
      .filter(Boolean),
  );
  const detected: string[] = [];
  const suggested: PaseoScript[] = [];
  const add = (name: string, command: string) => {
    if (!suggested.some((s) => s.name === name)) suggested.push({ name, command });
  };
  if (files.has("Cargo.toml")) {
    detected.push("Rust (Cargo.toml)");
    const ws = /^\s*\[workspace\]/m.test(await git(repo, "show", `${baseRef}:Cargo.toml`).catch(() => ""));
    add("fmt", "cargo fmt --all -- --check");
    add("clippy", `cargo clippy ${ws ? "--workspace " : ""}--all-targets -- -D warnings`);
    add("test", `cargo test${ws ? " --workspace" : ""}`);
  }
  if (files.has("package.json")) {
    detected.push("Node (package.json)");
    const pm = files.has("pnpm-lock.yaml") ? "pnpm" : files.has("yarn.lock") ? "yarn" : files.has("bun.lockb") || files.has("bun.lock") ? "bun" : "npm";
    const run = (s: string) => (pm === "npm" ? (s === "test" ? "npm test" : `npm run ${s}`) : `${pm} ${s === "test" ? "test" : `run ${s}`}`);
    let scripts: Record<string, string> = {};
    try {
      scripts = (JSON.parse(await git(repo, "show", `${baseRef}:package.json`)) as { scripts?: Record<string, string> }).scripts ?? {};
    } catch {
      scripts = {};
    }
    for (const s of ["typecheck", "lint", "test"]) if (scripts[s] && !/no test specified/.test(scripts[s]!)) add(s, run(s));
  }
  if (files.has("go.mod")) {
    detected.push("Go (go.mod)");
    add("vet", "go vet ./...");
    add("test", "go test ./...");
  }
  if (files.has("pyproject.toml") || files.has("setup.py") || files.has("pytest.ini")) {
    detected.push("Python");
    const py = await git(repo, "show", `${baseRef}:pyproject.toml`).catch(() => "");
    if (/\[tool\.ruff/.test(py) || files.has("ruff.toml")) add("lint", "ruff check .");
    add("test", "pytest");
  }
  return { detected, suggested };
}

/** paseo.json on base with the suggested scripts added; everything already in it is kept. */
export async function withSuggested(repo: string, baseRef: string, suggested: PaseoScript[]): Promise<string> {
  let cfg: { scripts?: Record<string, unknown> } & Record<string, unknown> = {};
  try {
    cfg = JSON.parse((await git(repo, "show", `${baseRef}:paseo.json`).catch(() => "")) || "{}");
  } catch {
    cfg = {};
  }
  const scripts = { ...(cfg.scripts ?? {}) };
  for (const s of suggested) if (!(s.name in scripts)) scripts[s.name] = { type: "script", command: s.command };
  return JSON.stringify({ ...cfg, scripts }, null, 2);
}
