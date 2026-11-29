// The loop designer's actions: list, read, history and diff of a project's loops; drafts; publish,
// archive and delete, each written to .foundry/loops on base the way the project ships (a commit on base,
// or a PR when the project ships by PR and has a remote). Protection: built-ins are read only
// (LOOP_READ_ONLY), a publish names the version it was based on (LOOP_STALE when base moved), and a loop
// tasks are pinned to can't be deleted (LOOP_IN_USE) until they move or finish; archiving hides it instead.
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { parse as parseYaml, parseDocument, stringify } from "yaml";
import { checkedOutAt, real } from "./delivery";
import { changedPaths, git, gitEnv, identEnv } from "./git";
import { createPr, firstRemote, pushBranch, viewPr } from "./github";
import type { Locks } from "./locks";
import { BUILTIN_LOOPS, loopNames, parseLoopFile, type LoopDef } from "./loops";
import { loopHash, MOVABLE, type LoopVersions } from "./loopversions";
import { FoundryError, type Actor } from "./model";
import { parse, type Issue, type LoopDraft, type LoopVersion, type Store } from "./store";

export const LOOP_IDENT = ["-c", "user.name=Foundry loops", "-c", "user.email=foundry@localhost"];
const UNFINISHED = "status NOT IN ('Done','Cancelled')";
const RUNNING = ["In_Progress", "In_Review", "Awaiting_Human"];

export interface LoopPr {
  number: number;
  url: string;
  branch: string;
  remote: string;
}

/** A loop as YAML, for a version that has no file to show (a built-in, or an old version). */
export function loopYaml(def: LoopDef, o: { archived?: boolean } = {}) {
  return stringify({ ...(o.archived ? { archived: true } : {}), steps: def.steps });
}

export class LoopEditor {
  constructor(
    private store: Store,
    private locks: Locks,
    private versions: LoopVersions,
  ) {}

  private project(projectId: number) {
    const p = this.store.project(projectId);
    if (!p) throw new FoundryError("NOT_FOUND", `No project ${projectId}`);
    return p;
  }

  /** Tasks pinned to a loop (any version), or naming it with no pin yet, that aren't finished. */
  pinnedTasks(projectId: number, name: string) {
    return this.store.all<Issue>(
      `SELECT * FROM issues WHERE project_id=? AND ${UNFINISHED} AND (loop_version_id IN (SELECT id FROM loop_versions WHERE project_id=? AND name=?) OR (loop_version_id IS NULL AND loop=?)) ORDER BY key`,
      projectId,
      projectId,
      name,
      name,
    );
  }

  /** Proposed task lists (not approved yet) with a task naming the loop: feature ids. */
  private proposalsNaming(projectId: number, name: string) {
    return this.store
      .all<{ feature_id: number; tasks: string }>("SELECT tp.feature_id, tp.tasks FROM task_proposals tp JOIN features f ON f.id=tp.feature_id WHERE f.project_id=? AND tp.status='proposed'", projectId)
      .filter((r) => parse<{ loop?: string }[]>(r.tasks, []).some((t) => t.loop === name))
      .map((r) => r.feature_id);
  }

  /** The loops library: every loop with its latest version, tasks pinned, draft and validity. */
  async list(projectId: number) {
    const p = this.project(projectId);
    const { project, latest } = await this.versions.sync(projectId);
    const onBase = [...loopNames(project, { archived: true }), ...Object.keys(project.invalid).filter((n) => !latest[n])];
    // A loop deleted from base keeps its versions, and tasks may still be pinned to them: it stays listed (BUGS L9).
    const gone = this.store.all<{ name: string }>("SELECT DISTINCT name FROM loop_versions WHERE project_id=? ORDER BY name", projectId).map((r) => r.name).filter((n) => !onBase.includes(n));
    for (const n of gone) latest[n] = this.store.latestLoopVersion(projectId, n)!;
    const names = [...onBase, ...gone];
    const drafts = this.store.loopDrafts(projectId);
    return {
      default: p.default_loop ?? "backend",
      loops: names.map((name) => {
        const v = latest[name];
        const pinned = this.pinnedTasks(projectId, name);
        const draft = drafts.find((d) => d.name === name);
        return {
          name,
          source: BUILTIN_LOOPS[name] && !project.loops[name] ? "built-in" : "project",
          archived: (project.archived ?? []).includes(name),
          deleted: gone.includes(name),
          invalid: project.invalid[name] ?? null,
          latest: v ? { id: v.id, n: v.n, source: v.source, author: v.author, note: v.note, created_at: v.created_at } : null,
          steps: v ? parse<LoopDef>(v.def, { name, source: "project", steps: [] }).steps.map((s) => ({ kind: s.kind, name: s.name })) : [],
          pinned: { upcoming: pinned.filter((i) => !RUNNING.includes(i.status)).map((i) => i.key), running: pinned.filter((i) => RUNNING.includes(i.status)).map((i) => i.key) },
          draft: draft ? { status: draft.status, base_version_id: draft.base_version_id, updated_at: draft.updated_at, pr: parse<LoopPr | null>(draft.pr ?? "null", null) } : null,
        };
      }),
      // A draft for a loop that isn't on base yet (a duplicate, a new loop).
      new: drafts.filter((d) => !names.includes(d.name)).map((d) => ({ name: d.name, status: d.status, updated_at: d.updated_at, pr: parse<LoopPr | null>(d.pr ?? "null", null) })),
    };
  }

  /** One loop: a version (the latest by default) with its YAML, and the draft if there is one. */
  async get(projectId: number, name: string, versionId?: number) {
    const p = this.project(projectId);
    const { project, latest } = await this.versions.sync(projectId);
    const draft = this.store.loopDraft(projectId, name) ?? null;
    const v = versionId !== undefined ? this.store.loopVersion(versionId) : latest[name];
    if (versionId !== undefined && (!v || v.project_id !== projectId || v.name !== name)) throw new FoundryError("NOT_FOUND", `No version ${versionId} of ${name}`);
    if (!v && !draft && !project.invalid[name]) throw new FoundryError("LOOP_MISSING", `Loop "${name}" is not on base`, { loop: name, available: loopNames(project) });
    const onBase = project.loops[name] || project.invalid[name] ? await git(p.repo, "show", `${p.base_ref}:${await this.fileOf(p.repo, p.base_ref, name)}`).catch(() => null) : null;
    const def = v ? parse<LoopDef>(v.def, { name, source: "project", steps: [] }) : null;
    return {
      name,
      read_only: Boolean(BUILTIN_LOOPS[name]),
      archived: (project.archived ?? []).includes(name),
      invalid: project.invalid[name] ?? null,
      version: v ? this.versionInfo(v) : null,
      latest_id: latest[name]?.id ?? null,
      def,
      // The file as it is on base for the latest version; otherwise the version as YAML.
      yaml: v && latest[name]?.id === v.id && onBase !== null ? onBase : def ? loopYaml(def, { archived: Boolean(v?.archived) }) : onBase,
      draft: draft ? { ...draft, move: parse<string[]>(draft.move, []), pr: parse<LoopPr | null>(draft.pr ?? "null", null) } : null,
      // The file on base when it can't be used: its steps as far as they parse, each error with its step.
      broken: project.invalid[name] && onBase !== null ? this.check(name, onBase) : null,
    };
  }

  /** Every version of a loop, newest first, with the tasks pinned to each. */
  async history(projectId: number, name: string) {
    await this.versions.sync(projectId);
    const vs = this.store.loopVersions(projectId, name);
    if (!vs.length) throw new FoundryError("LOOP_MISSING", `Loop "${name}" has no versions`, { loop: name });
    return { name, versions: vs.map((v) => this.versionInfo(v)) };
  }

  private versionInfo(v: LoopVersion) {
    const pinned = this.store.all<{ key: string; status: string }>(`SELECT key, status FROM issues WHERE loop_version_id=? AND ${UNFINISHED} ORDER BY key`, v.id);
    const ran = this.store.get<{ n: number }>("SELECT COUNT(*) n FROM attempts WHERE loop_version_id=?", v.id)!.n;
    return { id: v.id, n: v.n, source: v.source, ref: v.ref, author: v.author, note: v.note, archived: Boolean(v.archived), created_at: v.created_at, steps: parse<LoopDef>(v.def, { name: v.name, source: "project", steps: [] }).steps.length, pinned: pinned.map((x) => x.key), attempts: ran };
  }

  /** Two versions of a loop as YAML, with git's diff between them (older first). */
  async diff(projectId: number, name: string, fromId: number, toId: number) {
    const p = this.project(projectId);
    const [a, b] = [fromId, toId].map((id) => {
      const v = this.store.loopVersion(id);
      if (!v || v.project_id !== projectId || v.name !== name) throw new FoundryError("NOT_FOUND", `No version ${id} of ${name}`);
      return v;
    });
    const ya = loopYaml(parse<LoopDef>(a!.def, { name, source: "project", steps: [] }));
    const yb = loopYaml(parse<LoopDef>(b!.def, { name, source: "project", steps: [] }));
    const tmp = mkdtempSync(join(tmpdir(), "foundry-loopdiff-"));
    try {
      writeFileSync(join(tmp, "a"), ya);
      writeFileSync(join(tmp, "b"), yb);
      const [ha, hb] = [await git(p.repo, "hash-object", "-w", join(tmp, "a")), await git(p.repo, "hash-object", "-w", join(tmp, "b"))];
      const diff = ha === hb ? "" : await git(p.repo, "diff", ha, hb);
      return { name, from: { id: a!.id, n: a!.n, yaml: ya }, to: { id: b!.id, n: b!.n, yaml: yb }, diff };
    } finally {
      rmSync(tmp, { recursive: true, force: true });
    }
  }

  // ---------- drafts ----------
  private assertWritable(name: string) {
    if (BUILTIN_LOOPS[name]) throw new FoundryError("LOOP_READ_ONLY", `"${name}" is a built-in loop. Duplicate it to change it.`, { loop: name });
    if (!/^[a-z0-9][a-z0-9-]*$/.test(name)) throw new FoundryError("LOOP_INVALID", `"${name}" is not a loop name: use lower case letters, digits and dashes.`, { loop: name, errors: ["bad name"] });
  }

  /** Validate a loop's YAML as its file would be read: the parsed definition and whether it says archived. */
  validate(name: string, text: string) {
    let doc: unknown;
    try {
      doc = parseYaml(text);
    } catch (e) {
      return { def: null, errors: [`It isn't valid YAML: ${(e as Error).message.split("\n")[0]}`], archived: false };
    }
    const r = parseLoopFile(name, doc);
    return { ...r, archived: (doc as { archived?: unknown } | null)?.archived === true };
  }

  /**
   * Save a draft of a loop (autosaved by the editor), as YAML or as steps from the visual editor (written as
   * YAML, keeping the draft's leading comment lines). A draft is kept until it's published or discarded. The
   * answer has the YAML, the steps as parsed (null when the YAML doesn't parse) and what doesn't validate.
   */
  async saveDraft(projectId: number, name: string, input: string | { steps: unknown[] }, baseVersionId: number | null, actor: Actor = "you") {
    this.project(projectId);
    this.assertWritable(name);
    const cur = this.store.loopDraft(projectId, name);
    if (cur?.status === "publishing") throw new FoundryError("PR_OPEN", `${name} has a publish waiting on base`, { pr: parse<LoopPr | null>(cur.pr ?? "null", null) });
    let yaml: string;
    if (typeof input === "string") yaml = input;
    else {
      const head = (cur?.yaml ?? "").split("\n").filter((l, i, all) => all.slice(0, i + 1).every((x) => x.startsWith("#"))).join("\n");
      const archived = cur ? this.validate(name, cur.yaml).archived : false;
      yaml = `${head ? `${head}\n` : ""}${stringify({ ...(archived ? { archived: true } : {}), steps: input.steps })}`;
    }
    const d = this.store.saveLoopDraft({ projectId, name, baseVersionId, yaml, author: actor });
    return { draft: d, ...this.check(name, yaml) };
  }

  /** A draft's YAML checked: its steps (as far as they parse) and the errors, each with the step it's about. */
  check(name: string, yaml: string) {
    const r = this.validate(name, yaml);
    let steps: unknown[] | null = null;
    try {
      const doc = parseYaml(yaml) as { steps?: unknown } | null;
      steps = Array.isArray(doc?.steps) ? (doc!.steps as unknown[]) : null;
    } catch {
      steps = null;
    }
    const names = (steps ?? []).map((s) => String((s as { name?: unknown })?.name ?? ""));
    const located = r.errors.map((message) => {
      const n = /^Step (\d+)/.exec(message);
      const q = /^Step "([^"]+)"/.exec(message);
      const twice = /name "([^"]+)" is used twice/.exec(message);
      const step = n ? Number(n[1]) - 1 : q ? names.indexOf(q[1]!) : twice ? names.lastIndexOf(twice[1]!) : message.startsWith("The first step") ? 0 : null;
      return { message, step: step !== null && step >= 0 ? step : null };
    });
    return { yaml, steps, errors: r.errors, located };
  }

  async discardDraft(projectId: number, name: string) {
    const d = this.store.loopDraft(projectId, name);
    if (!d) throw new FoundryError("NOT_FOUND", `No draft of ${name}`);
    if (d.status === "publishing") throw new FoundryError("PR_OPEN", `${name} has a publish waiting on base; close its PR to drop it`, { pr: parse<LoopPr | null>(d.pr ?? "null", null) });
    this.store.deleteLoopDraft(d.id);
    return { discarded: name };
  }

  /** Duplicate a loop (a built-in or a project loop, at any version) as a draft under a new name. */
  async duplicate(projectId: number, from: string, to: string, o: { versionId?: number } = {}, actor: Actor = "you") {
    this.assertWritable(to);
    const { project, latest } = await this.versions.sync(projectId);
    if (project.loops[to] || project.invalid[to] || this.store.loopDraft(projectId, to)) throw new FoundryError("KEY_TAKEN", `There is already a loop or draft named "${to}"`, { loop: to });
    const v = o.versionId !== undefined ? this.store.loopVersion(o.versionId) : latest[from];
    if (!v || v.project_id !== projectId || v.name !== from) throw new FoundryError("LOOP_MISSING", `Loop "${from}" is not on base`, { loop: from, available: loopNames(project) });
    const yaml = `# Copied from ${from} v${v.n}\n${loopYaml(parse<LoopDef>(v.def, { name: from, source: "project", steps: [] }))}`;
    const d = this.store.saveLoopDraft({ projectId, name: to, baseVersionId: null, yaml, author: actor });
    this.store.event("loop_duplicated", { actor, project: projectId, detail: { from, n: v.n, to } });
    return { draft: d };
  }

  // ---------- publish, archive, delete ----------
  /**
   * Publish a loop: the draft (or the YAML given) becomes the file on base. SHA-bound: it names the version
   * it was based on (null for a new loop) and is refused with LOOP_STALE if base has moved since. `move`
   * names tasks pinned to an older version to move onto the new one; the rest stay where they are.
   */
  async publish(projectId: number, name: string, o: { baseVersionId: number | null; yaml?: string; note?: string; move?: string[]; confirmCheckedOut?: boolean }, actor: Actor = "you") {
    this.assertWritable(name);
    return this.locks.with(`loops:${projectId}`, async () => {
      const draft = this.store.loopDraft(projectId, name);
      if (draft?.status === "publishing") throw new FoundryError("PR_OPEN", `${name} has a publish waiting on base`, { pr: parse<LoopPr | null>(draft.pr ?? "null", null) });
      const yaml = o.yaml ?? draft?.yaml;
      if (yaml === undefined) throw new FoundryError("NOT_FOUND", `No draft of ${name} to publish`);
      const r = this.validate(name, yaml);
      if (!r.def) throw new FoundryError("LOOP_INVALID", `Loop "${name}" is invalid: ${r.errors.join(" ")}`, { loop: name, errors: r.errors });
      const { project, latest } = await this.versions.sync(projectId);
      this.assertBase(name, o.baseVersionId, latest[name] ?? null, Boolean(project.invalid[name]));
      for (const k of o.move ?? []) {
        const i = this.store.issue(k);
        if (!i || i.project_id !== projectId) throw new FoundryError("NOT_FOUND", `No issue ${k} in this project`);
      }
      const hash = loopHash(r.def);
      const body = yaml.endsWith("\n") ? yaml : `${yaml}\n`;
      return this.write(projectId, name, body, { hash, note: o.note ?? "", move: o.move ?? [], confirm: o.confirmCheckedOut, actor, track: true, message: `loops: ${latest[name] ? "update" : "add"} ${name}${o.note ? `: ${o.note}` : ""}` });
    });
  }

  private assertBase(name: string, baseVersionId: number | null, current: LoopVersion | null, invalidOnBase: boolean) {
    // An invalid file on base has no version: a draft that fixes it is based on nothing.
    if ((current?.id ?? null) !== baseVersionId && !(invalidOnBase && baseVersionId === null))
      throw new FoundryError("LOOP_STALE", current ? `${name} changed on base since you started (now v${current.n}). Review the change, then publish again.` : `${name} is no longer on base.`, { loop: name, current: current ? { id: current.id, n: current.n } : null });
  }

  /** Archive (or bring back) a project loop: its file says `archived: true`. Pinned tasks still run. */
  async archive(projectId: number, name: string, archived: boolean, o: { confirmCheckedOut?: boolean } = {}, actor: Actor = "you") {
    this.assertWritable(name);
    return this.locks.with(`loops:${projectId}`, async () => {
      const p = this.project(projectId);
      const { project, latest } = await this.versions.sync(projectId);
      if (!project.loops[name]) throw new FoundryError("LOOP_MISSING", `Loop "${name}" is not on base`, { loop: name, available: loopNames(project) });
      if ((project.archived ?? []).includes(name) === archived) return { loop: name, archived, unchanged: true };
      const pending = this.store.loopDraft(projectId, name);
      if (pending?.status === "publishing") throw new FoundryError("PR_OPEN", `${name} has a publish waiting on base`, { pr: parse<LoopPr | null>(pending.pr ?? "null", null) });
      const doc = parseDocument(await git(p.repo, "show", `${p.base_ref}:${await this.fileOf(p.repo, p.base_ref, name)}`));
      if (archived) doc.set("archived", true);
      else doc.delete("archived");
      const out = await this.write(projectId, name, String(doc), { hash: latest[name]!.hash, note: archived ? "archived" : "unarchived", move: [], confirm: o.confirmCheckedOut, actor, track: false, message: `loops: ${archived ? "archive" : "unarchive"} ${name}` });
      if (!("pr" in out)) this.store.event(archived ? "loop_archived" : "loop_unarchived", { actor, project: projectId, detail: { loop: name } });
      return { ...out, archived };
    });
  }

  /**
   * Delete a project loop's file. Refused with LOOP_IN_USE while tasks that aren't finished are pinned to it
   * or a proposed task list names it: move them, or archive the loop instead. Its versions stay for history.
   */
  async delete(projectId: number, name: string, o: { confirmCheckedOut?: boolean } = {}, actor: Actor = "you") {
    this.assertWritable(name);
    return this.locks.with(`loops:${projectId}`, async () => {
      const { project } = await this.versions.sync(projectId);
      if (!project.loops[name] && !project.invalid[name]) throw new FoundryError("LOOP_MISSING", `Loop "${name}" is not on base`, { loop: name, available: loopNames(project) });
      const pinned = this.pinnedTasks(projectId, name);
      const tasks = pinned.map((i) => i.key);
      // Only tasks that aren't running can move; a running one has to finish (or be stopped) first (BUGS L4).
      const upcoming = pinned.filter((i) => MOVABLE.includes(i.status)).map((i) => i.key);
      const running = tasks.filter((k) => !upcoming.includes(k));
      const proposals = this.proposalsNaming(projectId, name);
      if (tasks.length || proposals.length)
        throw new FoundryError("LOOP_IN_USE", `${name} is in use by ${[tasks.length ? `${tasks.length} task(s) (${tasks.join(", ")})` : "", proposals.length ? `${proposals.length} proposed task list(s)` : ""].filter(Boolean).join(" and ")}. Move them to another loop, or archive ${name} so they can finish on it.`, { loop: name, tasks, upcoming, running, proposals });
      const pending = this.store.loopDraft(projectId, name);
      if (pending?.status === "publishing") throw new FoundryError("PR_OPEN", `${name} has a publish waiting on base`, { pr: parse<LoopPr | null>(pending.pr ?? "null", null) });
      const out = await this.write(projectId, name, null, { hash: "", note: "deleted", move: [], confirm: o.confirmCheckedOut, actor, track: false, message: `loops: delete ${name}` });
      if (!("pr" in out)) this.store.event("loop_deleted", { actor, project: projectId, detail: { loop: name } });
      return out;
    });
  }

  /**
   * Put back the file of a loop removed from base outside Foundry: its latest version, as it was on base
   * when that version was read (or the version as YAML when that commit is gone).
   */
  async restore(projectId: number, name: string, o: { confirmCheckedOut?: boolean } = {}, actor: Actor = "you") {
    this.assertWritable(name);
    return this.locks.with(`loops:${projectId}`, async () => {
      const p = this.project(projectId);
      const { project } = await this.versions.sync(projectId);
      if (project.loops[name] || project.invalid[name]) throw new FoundryError("KEY_TAKEN", `${name} is already on base`, { loop: name });
      const v = this.store.latestLoopVersion(projectId, name);
      if (!v) throw new FoundryError("LOOP_MISSING", `Loop "${name}" has no version to restore`, { loop: name, available: loopNames(project) });
      const path = `.foundry/loops/${name}.yaml`;
      const was = v.ref ? await git(p.repo, "show", `${v.ref}:${path}`).catch(() => git(p.repo, "show", `${v.ref}:.foundry/loops/${name}.yml`)).catch(() => null) : null;
      const body = was ?? loopYaml(parse<LoopDef>(v.def, { name, source: "project", steps: [] }), { archived: Boolean(v.archived) });
      const out = await this.write(projectId, name, body.endsWith("\n") ? body : `${body}\n`, { hash: v.hash, note: "restored", move: [], confirm: o.confirmCheckedOut, actor, track: false, message: `loops: restore ${name}` });
      if (!("pr" in out)) this.store.event("loop_restored", { actor, project: projectId, detail: { loop: name, version: v.n } });
      return out;
    });
  }

  /** The file a loop lives in on a ref (.yaml or .yml); a new loop gets .yaml. */
  private async fileOf(repo: string, ref: string, name: string) {
    const list = await git(repo, "ls-tree", "--name-only", `${ref}:.foundry/loops`).catch(() => "");
    const f = list.split("\n").find((x) => x === `${name}.yaml` || x === `${name}.yml`);
    return `.foundry/loops/${f ?? `${name}.yaml`}`;
  }

  /**
   * Write one loop file (or remove it) as a commit on top of base, without touching any checkout, then
   * land it the way the project ships: fast-forward base (merging in the checkout when base is checked
   * out, which needs confirming), or push a branch and open a PR. The draft remembers the publish until
   * base has it; then it becomes a version (see LoopVersions.sync).
   */
  private async write(projectId: number, name: string, body: string | null, o: { hash: string; note: string; move: string[]; confirm?: boolean; actor: Actor; message: string; track: boolean }) {
    const p = this.project(projectId);
    const path = await this.fileOf(p.repo, p.base_ref, name);
    const base = await git(p.repo, "rev-parse", p.base_ref);
    const tmp = mkdtempSync(join(tmpdir(), "foundry-loop-"));
    let commit: string;
    try {
      const env = { ...identEnv(LOOP_IDENT), GIT_INDEX_FILE: join(tmp, "index") };
      await gitEnv(p.repo, env, "read-tree", base);
      if (body === null) await gitEnv(p.repo, env, "update-index", "--force-remove", path);
      else {
        writeFileSync(join(tmp, "file"), body);
        const blob = await git(p.repo, "hash-object", "-w", join(tmp, "file"));
        await gitEnv(p.repo, env, "update-index", "--add", "--cacheinfo", `100644,${blob},${path}`);
      }
      const tree = await gitEnv(p.repo, env, "write-tree");
      commit = await gitEnv(p.repo, env, "commit-tree", tree, "-p", base, "-m", o.message);
    } finally {
      rmSync(tmp, { recursive: true, force: true });
    }
    const remote = p.ship_mode === "pr" ? await firstRemote(p.repo) : null;
    // Only a publish is tracked as a draft until base has it; archive and delete leave any draft alone.
    const record = (pr: LoopPr | null) => {
      if (!o.track) return;
      const d = this.store.loopDraft(projectId, name) ?? this.store.saveLoopDraft({ projectId, name, baseVersionId: null, yaml: body ?? "", author: o.actor });
      this.store.patchLoopDraft(d.id, { status: "publishing", hash: o.hash, note: o.note, move: JSON.stringify(o.move), pr: pr ? JSON.stringify(pr) : null, ...(body !== null ? { yaml: body } : {}) });
    };
    if (remote) {
      const n = (this.store.latestLoopVersion(projectId, name)?.n ?? 0) + 1;
      // A branch name of its own: never move a branch that someone else's (or an earlier, closed) PR uses (BUGS L3).
      const mineNow = parse<LoopPr | null>(this.store.loopDraft(projectId, name)?.pr ?? "null", null)?.branch;
      const stem = body === null ? `loops/${name}-delete` : `loops/${name}-v${n}`;
      let branch = stem;
      for (let k = 2; branch !== mineNow && (await branchTaken(p.repo, remote, branch)); k++) branch = `${stem}-${k}`;
      await git(p.repo, "branch", "-f", branch, commit);
      await pushBranch(p.repo, remote, branch);
      const open = await viewPr(p.repo, branch).catch(() => null);
      const info = open?.state === "OPEN" ? open : await createPr(p.repo, { base: p.base_ref, branch, title: o.message, body: `${o.message}\n\nPublished from Foundry's loop designer.${o.move.length ? ` When it merges, Foundry moves ${o.move.join(", ")} onto it.` : ""}` });
      const pr = { number: info.number, url: info.url, branch, remote };
      record(pr);
      this.store.event("loop_pr_opened", { actor: o.actor, project: projectId, detail: { loop: name, url: pr.url, what: o.note || "publish" } });
      return { loop: name, pr };
    }
    // Merge locally: fast-forward base, in its checkout if it's checked out somewhere.
    const where = await checkedOutAt(p.repo, p.base_ref);
    if (where) {
      if ((await changedPaths(where)).length) throw new FoundryError("BASE_DIRTY", `${p.base_ref} is checked out at ${where} with uncommitted changes`, { path: where });
      const owned = this.store.ownedPaths().some((x) => real(x) === real(where));
      if (!owned && !o.confirm) throw new FoundryError("BASE_CHECKED_OUT", `${p.base_ref} is checked out at ${where}. Confirm to commit there.`, { path: where });
      await git(where, "merge", "--ff-only", "-q", commit);
    } else await git(p.repo, "update-ref", `refs/heads/${p.base_ref}`, commit, base);
    record(null);
    const { latest } = await this.versions.sync(projectId);
    const v = latest[name];
    return { loop: name, committed: commit, version: v && body !== null ? this.versionInfo(v) : null, deleted: body === null };
  }

  /** Loop PRs: a merged one lands when base has it; a closed one leaves its content as a draft again. */
  async refreshPrs() {
    for (const d of this.store.loopDrafts()) {
      const pr = parse<LoopPr | null>(d.pr ?? "null", null);
      if (d.status !== "publishing" || !pr) continue;
      const p = this.store.project(d.project_id);
      if (!p) continue;
      const info = await viewPr(p.repo, pr.number).catch(() => null);
      if (!info) continue;
      if (info.state === "CLOSED") {
        this.store.patchLoopDraft(d.id, { status: "draft", pr: null, hash: null, move: "[]" });
        this.store.event("loop_pr_closed", { project: d.project_id, detail: { loop: d.name, url: pr.url } });
      } else if (info.state === "MERGED") {
        // Bring the local base up to the remote's (fast-forward only; a checked-out base is left for you to
        // pull), so the merge lands now instead of whenever base is next pulled (BUGS L2).
        await git(p.repo, "fetch", "-q", pr.remote, `${p.base_ref}:${p.base_ref}`).catch(() => "");
        // The version is recorded once base (as this machine has it) carries the change.
        await this.versions.sync(d.project_id);
      }
    }
  }
}

/** A branch that exists here or on the remote. */
async function branchTaken(repo: string, remote: string, branch: string) {
  const local = await git(repo, "rev-parse", "--verify", "--quiet", `refs/heads/${branch}`).then(() => true, () => false);
  if (local) return true;
  const out = await git(repo, "ls-remote", "--heads", remote, branch).catch(() => "");
  return out.trim().length > 0;
}
