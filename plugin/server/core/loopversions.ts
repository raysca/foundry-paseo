// Loop versions: every loop a project can use is kept as numbered versions in the store, and a task pins
// the version it was given (when its task list was approved, its quick task created, or its loop changed).
// Editing a loop file on base makes a new version; it never changes what a pinned task runs. Built-ins are
// versioned too (ref: the Foundry version), so a Foundry update doesn't change an upcoming task either.
import { createHash } from "node:crypto";
import { VERSION } from "../../shared/changes";
import { git } from "./git";
import { BUILTIN_LOOPS, DEFAULT_LOOP, loopNames, projectLoops, resolveLoop, validateLoop, type LoopDef, type ProjectLoops } from "./loops";
import { FoundryError, type Actor } from "./model";
import { parse, type Issue, type LoopVersion, type Store } from "./store";

/** Statuses a task can be moved to another loop version in: not running and not finished. */
export const MOVABLE = ["Backlog", "Ready", "Failed", "Blocked"];

/** A loop's content hash: its steps with keys in a stable order (the name and source aren't content). */
export function loopHash(def: LoopDef) {
  const stable = (v: unknown): unknown =>
    Array.isArray(v) ? v.map(stable) : v && typeof v === "object" ? Object.fromEntries(Object.keys(v).sort().map((k) => [k, stable((v as Record<string, unknown>)[k])])) : v;
  return createHash("sha1").update(JSON.stringify(stable(def.steps))).digest("hex");
}

export interface LoopRegistry {
  project: ProjectLoops;
  /** The latest version of every loop the project can use, by name. */
  latest: Record<string, LoopVersion>;
}

export class LoopVersions {
  constructor(private store: Store, private foundryVersion = VERSION) {}

  /**
   * Read the project's loops from base and record a new version of each whose content changed: a project
   * file (source "file") wins over a built-in of the same name, as it does when a loop is resolved.
   */
  async sync(projectId: number): Promise<LoopRegistry> {
    const p = this.store.project(projectId);
    if (!p) throw new FoundryError("NOT_FOUND", `No project ${projectId}`);
    const project = await projectLoops(p.repo, p.base_ref);
    const baseSha = Object.keys(project.loops).length ? (await git(p.repo, "rev-parse", p.base_ref).catch(() => "")).trim() || null : null;
    const latest: Record<string, LoopVersion> = {};
    for (const name of loopNames(project)) {
      const def = project.loops[name] ?? BUILTIN_LOOPS[name]!;
      const hash = loopHash(def);
      const last = this.store.latestLoopVersion(projectId, name);
      latest[name] =
        last && last.hash === hash
          ? last
          : this.store.addLoopVersion({ projectId, name, hash, def, source: def.source === "built-in" ? "built-in" : "file", ref: def.source === "built-in" ? this.foundryVersion : baseSha });
    }
    return { project, latest };
  }

  /** The loop name a task runs: its own, else its project's default, else backend. */
  effectiveName(i: Pick<Issue, "loop" | "project_id">) {
    return i.loop || this.store.project(i.project_id)?.default_loop || DEFAULT_LOOP;
  }

  /**
   * A synchronous pinner for a project, for code that creates tasks inside a transaction: it gives the
   * latest version of the loop a task names (or the project default), or throws LOOP_MISSING/LOOP_INVALID.
   */
  async pinner(projectId: number) {
    const reg = await this.sync(projectId);
    const p = this.store.project(projectId)!;
    return (loop: string | null | undefined) => {
      const name = loop || p.default_loop || DEFAULT_LOOP;
      resolveLoop(name, null, reg.project); // LOOP_MISSING / LOOP_INVALID, with the names available
      return reg.latest[name]!.id;
    };
  }

  /** Pin a task to the latest version of its loop. */
  async pin(key: string, actor: Actor = "system") {
    const i = this.store.issue(key);
    if (!i) throw new FoundryError("NOT_FOUND", `No issue ${key}`);
    const id = (await this.pinner(i.project_id))(i.loop);
    if (id !== i.loop_version_id) this.setPin(i, id, actor);
    return this.store.loopVersion(id)!;
  }

  /**
   * Pin every unfinished task that has no version yet (tasks from before loop versions, and tasks made
   * where no pinner ran) to the latest version of its loop. A loop that's missing or invalid stays unpinned:
   * starting the task reports it.
   */
  async pinUnpinned() {
    const rows = this.store.all<Issue>("SELECT * FROM issues WHERE loop_version_id IS NULL AND status NOT IN ('Done','Cancelled')");
    const byProject = new Map<number, Issue[]>();
    for (const i of rows) byProject.set(i.project_id, [...(byProject.get(i.project_id) ?? []), i]);
    for (const [projectId, issues] of byProject) {
      const pin = await this.pinner(projectId).catch(() => null);
      if (!pin) continue;
      for (const i of issues) {
        try {
          this.setPin(i, pin(i.loop), "system");
        } catch {
          // missing or invalid: left for start to report
        }
      }
    }
  }

  /**
   * Move tasks that aren't running to a loop version: the latest of `loop` (a name), or the version `id`.
   * All or nothing; each task gets an event naming who moved it.
   */
  async move(keys: string[], to: { loop?: string; versionId?: number }, actor: Actor = "you") {
    if (!keys.length) throw new FoundryError("NOT_FOUND", "Name the tasks to move");
    const issues = keys.map((k) => this.store.issue(k) ?? (() => { throw new FoundryError("NOT_FOUND", `No issue ${k}`); })());
    const projectId = issues[0]!.project_id;
    if (issues.some((i) => i.project_id !== projectId)) throw new FoundryError("INVALID_ARGUMENT", "Move tasks of one project at a time");
    for (const i of issues)
      if (!MOVABLE.includes(i.status)) throw new FoundryError("INVALID_TRANSITION", `${i.key} is ${i.status}; move its loop when it isn't running`, { issue: i.key, current: i.status });
    let v: LoopVersion;
    if (to.versionId !== undefined) {
      const found = this.store.loopVersion(to.versionId);
      if (!found || found.project_id !== projectId) throw new FoundryError("NOT_FOUND", `No loop version ${to.versionId} in this project`);
      const errors = validateLoop(parse<LoopDef>(found.def, { name: found.name, source: "project", steps: [] }));
      if (errors.length) throw new FoundryError("LOOP_INVALID", `${found.name} v${found.n} is invalid: ${errors.join(" ")}`, { loop: found.name, errors });
      v = found;
    } else if (to.loop) {
      v = this.store.loopVersion((await this.pinner(projectId))(to.loop))!;
    } else throw new FoundryError("INVALID_ARGUMENT", "Name a loop or a loop version");
    this.store.tx(() => {
      for (const i of issues) {
        // A task keeps naming no loop when it moves to its project default's version.
        const loop = i.loop === null && v.name === this.effectiveName(i) ? null : v.name;
        if (loop !== i.loop) this.store.updateIssue(i.key, { loop, ...(i.flag === "LOOP_MISSING" ? { flag: null } : {}) }, actor);
        this.setPin(this.store.issue(i.key)!, v.id, actor);
      }
    });
    return { loop: v.name, version: v.n, moved: issues.map((i) => i.key) };
  }

  /** The loop a task's next attempt runs: its pinned version, else the latest from base (and it's pinned to that). */
  async forStart(i: Issue): Promise<{ def: LoopDef; versionId: number }> {
    if (i.loop_version_id) {
      const v = this.store.loopVersion(i.loop_version_id)!;
      const def = parse<LoopDef>(v.def, { name: v.name, source: "project", steps: [] });
      const errors = validateLoop(def);
      if (errors.length) throw new FoundryError("LOOP_INVALID", `${v.name} v${v.n} is invalid: ${errors.join(" ")}`, { loop: v.name, errors });
      return { def: structuredClone(def), versionId: v.id };
    }
    const reg = await this.sync(i.project_id);
    const def = resolveLoop(i.loop, this.store.project(i.project_id)!.default_loop, reg.project);
    const v = reg.latest[def.name]!;
    this.setPin(i, v.id, "system");
    return { def, versionId: v.id };
  }

  private setPin(i: Issue, versionId: number, actor: Actor) {
    if (i.loop_version_id === versionId) return;
    const v = this.store.loopVersion(versionId)!;
    const from = i.loop_version_id ? this.store.loopVersion(i.loop_version_id) : null;
    this.store.run("UPDATE issues SET loop_version_id=?, updated_at=datetime('now') WHERE key=?", versionId, i.key);
    this.store.event("issue_loop_pinned", { actor, project: i.project_id, feature: i.feature_id, issue: i.key, detail: { loop: v.name, n: v.n, from: from ? { loop: from.name, n: from.n } : null } });
  }
}
