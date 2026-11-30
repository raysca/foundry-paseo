// Foundry's server entry: wires the store, the Paseo adapter, settings, hooks and plugin RPC.
import { createHash, randomBytes } from "node:crypto";
import { readFileSync, existsSync } from "node:fs";
import { basename, dirname, join } from "node:path";
import { homedir, tmpdir } from "node:os";
import { DaemonClient } from "@getpaseo/client/internal/daemon-client";
import type { PluginServerContext, PluginHandlerContext } from "@getpaseo/plugin/server";
import { Store, backupsNewestFirst } from "./server/core/store";
import { Foundry, deleteOwnData } from "./server/core/foundry";
import { attention, featuresOverview } from "./server/core/overview";
import { adoptRepo, matchRoots } from "./server/core/projects";
import { ADD_CHECKS_TITLE, paseoScripts, suggestChecks, withSuggested } from "./server/core/checks";
import { FoundryError } from "./server/core/model";
import { PaseoAdapter, type AdapterConfig } from "./server/adapter/paseo";
import { buildTools } from "./server/adapter/tools";
import { actionRpc, bootstrapRpc, setupRpc, stateRpc } from "./shared/rpc";
import { Install } from "./server/core/install";
import { CHANGES, VERSION } from "./shared/changes";
import { foundrySettings, type FoundrySettings } from "./shared/settings";

const RESET_TOKEN_MS = 5 * 60_000;
let resetToken: { value: string; until: number } | null = null;

/** Event kinds the screens read from the state (the rest come with a task's review). */
/** Chat messages the state carries per thread; older ones are counted in the chat screen. */
const CHAT_PER_THREAD = 150;
const LEAN_EVENTS = new Set(["pr_closed", "pr_merged", "pr_new_commits"]);

type PaseoApi = PluginHandlerContext["paseo"];
const PLUGIN_ID = "foundry";

export default function contribute(server: PluginServerContext) {
  // Not ~/.foundry: the earlier Go Foundry and the prototype kept their own databases there.
  const home = process.env.FOUNDRY_HOME ?? join(homedir(), ".foundry-paseo");
  let store: Store;
  try {
    store = new Store(join(home, "foundry.db"));
  } catch (e) {
    // The database couldn't be opened or upgraded. It is left exactly as it was; Foundry starts in safe
    // mode so the screens can say what happened instead of the plugin failing to load.
    return safeMode(server, home, e instanceof FoundryError ? e : new FoundryError("STORE_OPEN_FAILED", String((e as Error)?.message ?? e)));
  }
  const install = new Install(store, VERSION, CHANGES);
  install.onStart();
  // Development helpers (dev reset): opt in with FOUNDRY_DEV=1, or a dev-mode file in the data folder
  // (scripts/install-local.sh --dev writes it). Read on each use, so adding the file needs no reload.
  const devMode = () => process.env.FOUNDRY_DEV === "1" || existsSync(join(home, "dev-mode"));

  // Effective settings: Paseo plugin settings, then an optional overlay file (the e2e kit writes one).
  const settings: FoundrySettings = foundrySettings.schema.parse({}) as FoundrySettings;
  const adapterCfg: AdapterConfig = { daemonUrl: process.env.FOUNDRY_DAEMON_URL ?? settings.daemonUrl };
  const overlayPath = join(home, "config.json");
  const apply = (v: FoundrySettings) => {
    Object.assign(settings, v);
    if (existsSync(overlayPath)) Object.assign(settings, JSON.parse(readFileSync(overlayPath, "utf8")));
    adapterCfg.daemonUrl = process.env.FOUNDRY_DAEMON_URL ?? settings.daemonUrl;
  };
  apply(settings);
  const registered = server.registerSettings(foundrySettings);
  const loadSettings = async () => {
    const s = await registered.read();
    if (s.status === "ready") apply(s.values as FoundrySettings);
  };
  void loadSettings();
  const unsubSettings = registered.subscribe(() => void loadSettings());

  // Paseo hands server code its SDK only inside hook and handler contexts. Foundry must run with no
  // client open and right after a restart, so at start it calls its own foundry.bootstrap RPC over a
  // short-lived loopback connection; from then on everything goes through that SDK.
  let current: PaseoApi | null = null;
  const paseo = new Proxy({} as PaseoApi, {
    get(_t, k) {
      if (!current) throw new Error("Paseo SDK not attached yet");
      return (current as any)[k];
    },
  });
  const adapter = new PaseoAdapter(server, paseo, store, adapterCfg);
  const foundry = new Foundry(store, adapter, {
    home,
    loop: () => ({
      maxFixRounds: settings.maxFixRounds,
      questionWindowMs: settings.questionWindowSeconds * 1000,
      checkTimeoutMs: 10 * 60_000,
      idleTimeoutMs: settings.idleMinutes * 60_000,
      turnTimeoutMs: settings.turnMinutes * 60_000,
      maxRetries: settings.retries,
      retryBackoffMs: settings.retryBackoffSeconds * 1000,
    }),
    digest: () => ({ digestTime: settings.digestTime, stallHours: settings.stallHours }),
  });
  let started = false;
  const attach = (p: PaseoApi, via: string) => {
    current = p;
    if (started) return;
    started = true;
    store.event("sdk_attached", { detail: { via } });
    void foundry.recover().catch((e) => store.event("recover_error", { detail: { error: String(e?.stack ?? e) } }));
  };
  const unhook = adapter.install(foundry, buildTools(foundry), (p) => attach(p, "hook"));
  let hooked = true;
  // Called when the data is deleted and again at unload: only the first call removes the hooks.
  const removeHooks = () => {
    if (hooked) unhook();
    hooked = false;
  };

  const handle = server.handle.bind(server) as (c: unknown, h: (i: any, ctx: PluginHandlerContext) => unknown) => void;
  // Set once you delete Foundry's data before uninstalling: from then on Foundry only says so.
  let deleted: string | null = null;
  const withSdk = <I, O>(fn: (input: I) => Promise<O> | O) => async (input: I, ctx: PluginHandlerContext) => {
    if (deleted)
      return { deleted, error: { code: "DATA_DELETED", message: `Foundry's data was deleted. Uninstall Foundry in Paseo's settings, or reload it to start fresh.` } };
    attach(ctx.paseo, "rpc");
    try {
      return await fn(input);
    } catch (e) {
      // FoundryError codes are part of what screens and agents react to: keep them on the wire.
      if (e instanceof FoundryError) return { error: { code: e.code, message: e.message, detail: e.detail } };
      throw e;
    }
  };

  handle(bootstrapRpc, withSdk(() => ({ ok: true })));
  handle(setupRpc, withSdk(() => foundry.runSetupCheck()));
  handle(
    stateRpc,
    withSdk((input: { lean?: boolean; etag?: string }) => {
      const state: Record<string, unknown> = {
        setup: foundry.setupStatus(),
        projects: store.projects(),
        overview: featuresOverview(store),
        features: store.features().map((f) => ({ ...f, planning_busy: foundry.planning.isBusy(f.id) })),
        issues: withWaits(store),
        attempts: store.all("SELECT * FROM attempts ORDER BY id DESC LIMIT 200"),
        runs: store.all("SELECT * FROM runs ORDER BY id DESC LIMIT 200"),
        // Only the versions a screen can show: each loop's latest, and the ones tasks and recent attempts ran (BUGS S15).
        loop_versions: store.all(
          `SELECT id,project_id,name,n,hash,source,ref,author,note,archived,created_at FROM loop_versions
           WHERE id IN (SELECT MAX(id) FROM loop_versions GROUP BY project_id, name)
              OR id IN (SELECT loop_version_id FROM issues WHERE loop_version_id IS NOT NULL)
              OR id IN (SELECT loop_version_id FROM (SELECT loop_version_id FROM attempts ORDER BY id DESC LIMIT 200) WHERE loop_version_id IS NOT NULL)
           ORDER BY project_id, name, n DESC`,
        ),
        loop_drafts: store.all("SELECT id,project_id,name,base_version_id,author,status,note,pr,updated_at FROM loop_drafts ORDER BY project_id, name"),
        // Open comments everywhere; resolved ones only for features still in flight (BUGS S15).
        comments: store.all("SELECT * FROM doc_comments WHERE status<>'resolved' OR feature_id IN (SELECT id FROM features WHERE status='active' AND stage<>'done') ORDER BY id"),
        docs: store.all("SELECT * FROM feature_docs ORDER BY feature_id, kind"),
        requirements: store.all("SELECT * FROM requirements WHERE retired=0 ORDER BY feature_id, ref"),
        proposals: store.all("SELECT * FROM task_proposals WHERE status IN ('proposed','approved') ORDER BY id DESC LIMIT 50"),
        slices: store.all("SELECT * FROM slices ORDER BY feature_id, n"),
        questions: store.all("SELECT * FROM questions WHERE status IN ('live','waiting') ORDER BY id"),
        verifications: store.all("SELECT * FROM verifications WHERE id IN (SELECT MAX(id) FROM verifications GROUP BY feature_id, COALESCE(slice_id, 0)) ORDER BY id DESC"),
        // The newest messages of every thread, not of all threads together: a busy thread (Updates) must
        // not push the others out of the picker or cut their history (BUGS UI3).
        chat: store.all(`SELECT * FROM (SELECT *, ROW_NUMBER() OVER (PARTITION BY project_id, thread ORDER BY id DESC) AS nth FROM chat) WHERE nth<=${CHAT_PER_THREAD} ORDER BY id`),
        chat_per_thread: CHAT_PER_THREAD,
        cards: store.all("SELECT * FROM cards ORDER BY id DESC LIMIT 100"),
        // Each project's milestones with the forecast and its basis (M3.6).
        roadmaps: store.projects().map((p) => foundry.milestones.roadmap(p.id)),
        // Waiting on you across projects, most unblocking first (M3.6).
        waiting: foundry.waiting(),
        pm_threads: (() => {
          const waiting = foundry.pm.waitingThreads();
          return store
            .all<{ project_id: number; thread: string; busy: number; last_turn_at: string | null }>("SELECT project_id, thread, busy, last_turn_at FROM pm_threads")
            .map((t) => ({ ...t, waiting_permission: waiting.some((w) => w.project_id === t.project_id && w.thread === t.thread) }));
        })(),
        ships: store.all("SELECT key, value FROM settings WHERE key LIKE 'ship:%' AND value<>''"),
        holds: heldBranches(store),
        events: store.events({ limit: 200 }),
        onboarding: install.status(),
        autostart_paused: foundry.tasks.autostartPaused(),
        halted: foundry.halted,
        dev: devMode(),
        safe_mode: null,
      };
      if (input?.lean) {
        // The screens read a task's runs and events from its review; from the state they only need PR events.
        delete state.runs;
        // The newest PR event of each feature and task, however many other events came after (BUGS UI10).
        const kinds = [...LEAN_EVENTS].map((k) => `'${k}'`).join(",");
        state.events = store.all(
          `SELECT * FROM events WHERE id IN (SELECT MAX(id) FROM events WHERE kind IN (${kinds}) GROUP BY COALESCE(feature_id, 0), COALESCE(issue_key, '')) ORDER BY id`,
        );
      }
      const etag = createHash("sha1").update(JSON.stringify(state)).digest("base64url").slice(0, 16);
      return input?.etag === etag ? { unchanged: true, etag } : { ...state, etag };
    }),
  );
  handle(
    actionRpc,
    withSdk(async ({ action, args }: { action: string; args: Record<string, any> }) => {
      install.requireGates(action);
      const pid = () => {
        const id = Number(args.id ?? args.project_id ?? store.projectByKey(String(args.project))?.id);
        if (!id) throw new FoundryError("NOT_FOUND", `No project ${args.project ?? args.id}`);
        return id;
      };
      switch (action) {
        case "project.create":
          return store.createProject({ key: String(args.key), name: String(args.name ?? args.key), repo: String(args.repo), baseRef: String(args.baseRef ?? "main") });
        case "project.adopt": {
          // The first time a repo is used, the screen shows what Foundry will do there; adopting confirms it.
          if (args.acknowledged !== true)
            throw new FoundryError("ACK_REQUIRED", "Confirm what Foundry will do in this repo first.", { notice: "project" });
          await foundry.requireProfiles();
          const p = await adoptRepo(store, { repo: String(args.repo ?? ""), name: args.name ? String(args.name) : undefined });
          if (p.created) install.ackProject(p.id);
          return p;
        }
        case "attention":
          return attention(store, !!foundry.tasks.autostartPaused());
        case "pm.retry":
          return foundry.pm.retry(pid(), String(args.thread ?? "main"));
        case "chat.mark_read":
          store.markChatRead(pid(), String(args.thread ?? "main"));
          return { ok: true };
        case "project.checks": {
          // Whether any check runs in this project, and what Foundry would suggest if none does.
          const proj = store.project(pid())!;
          const scripts = await paseoScripts(proj.repo, proj.base_ref);
          const { detected, suggested } = scripts.length ? { detected: [], suggested: [] } : await suggestChecks(proj.repo, proj.base_ref);
          const task = store.get<{ key: string; status: string }>(
            "SELECT key, status FROM issues WHERE project_id=? AND origin='quick' AND title=? AND status NOT IN ('Done','Cancelled') ORDER BY key DESC LIMIT 1",
            proj.id,
            ADD_CHECKS_TITLE,
          );
          return { scripts: scripts.map((x) => x.name), detected, suggested, task: task ?? null };
        }
        case "project.add_checks": {
          const proj = store.project(pid())!;
          if ((await paseoScripts(proj.repo, proj.base_ref)).length) throw new FoundryError("CHECKS_PRESENT", `paseo.json on ${proj.base_ref} already has check scripts.`);
          const { suggested } = await suggestChecks(proj.repo, proj.base_ref);
          if (!suggested.length) throw new FoundryError("NO_SUGGESTION", "Foundry found no toolchain it knows on base (Cargo.toml, package.json, go.mod, pyproject.toml). Add check scripts to paseo.json yourself.");
          const json = await withSuggested(proj.repo, proj.base_ref, suggested);
          return foundry.quick.create({
            projectId: proj.id,
            title: ADD_CHECKS_TITLE,
            description: [
              `Write paseo.json at the repository root so Foundry's check steps run the project's gates. It should be exactly this (anything already in paseo.json is kept):`,
              "```json",
              json,
              "```",
              "Run each script's command once. If one fails because of a problem already in the code, don't change the code: keep the script and say which one fails and why in your final message, so the developer can decide.",
            ].join("\n"),
            start: true,
          });
        }
        case "project.match_roots":
          return matchRoots(store, Array.isArray(args.roots) ? args.roots.map(String) : []);
        case "onboarding.dismiss_welcome":
          return install.dismissWelcome();
        case "onboarding.ack_whats_new":
          return install.ackWhatsNew();
        case "onboarding.ack_gate":
          return install.ackGate(String(args.id ?? ""));
        case "setup.check":
          return foundry.runSetupCheck();
        case "setup.harnesses":
          return foundry.harnesses();
        case "setup.create_profiles":
          return foundry.createProfiles(Array.isArray(args.choices) ? args.choices : []);
        case "uninstall.leftovers":
          return foundry.leftovers();
        case "uninstall.stop_work":
          return foundry.stopAllWork();
        case "uninstall.remove_profiles":
          return foundry.removeOwnProfiles(Array.isArray(args.ids) ? args.ids.map(String) : []);
        case "uninstall.delete_data": {
          // Typed confirmation: the data folder's name. A final copy is kept beside the folder unless you say not to.
          if (args.confirm !== basename(home))
            throw new FoundryError("CONFIRM_REQUIRED", `Type ${basename(home)} to confirm deleting Foundry's data in ${home}.`);
          // Order matters (BUGS S16): stop everything that writes, take the final copy of a quiet database,
          // and mark the data deleted before the folder goes, so nothing touches a closed or missing store.
          foundry.stop();
          removeHooks();
          let backup: string | null = null;
          if (args.keepBackup !== false) {
            const stamp = new Date().toISOString().replace(/[-:]/g, "").replace(/\..*/, "");
            backup = join(dirname(home), `${basename(home)}-final-backup-${stamp}.db`);
            store.copyTo(backup);
          }
          deleted = home;
          store.close();
          // Only Foundry's own files go: FOUNDRY_HOME may name a folder that holds other things (BUGS IN2).
          const { kept } = deleteOwnData(home);
          return { deleted: home, backup, kept };
        }
        case "dev.reset_plan": {
          if (!devMode()) throw new FoundryError("UNKNOWN_ACTION", `Unknown action ${action}`);
          // A reset needs the token from a plan read in the last few minutes: no client can reset blind (BUGS U14).
          resetToken = { value: randomBytes(12).toString("hex"), until: Date.now() + RESET_TOKEN_MS };
          return { ...(await foundry.devResetPlan()), token: resetToken.value, expires_in_s: RESET_TOKEN_MS / 1000 };
        }
        case "dev.reset": {
          if (!devMode()) throw new FoundryError("UNKNOWN_ACTION", `Unknown action ${action}`);
          const ok = resetToken && resetToken.until > Date.now() && args.token === resetToken.value;
          if (!ok) throw new FoundryError("CONFIRM_REQUIRED", 'Read the plan first with dev.reset_plan, then pass its token: {"token":"…"}. A token lasts five minutes and works once.');
          resetToken = null;
          const stamp = new Date().toISOString().replace(/[-:]/g, "").replace(/\..*/, "");
          const r = await foundry.devReset(join(tmpdir(), `foundry-reset-${stamp}.db`));
          // Reload so every part of Foundry starts again from the empty database, as on a first install.
          setTimeout(() => void adapter.reloadSelf().catch(() => {}), 300);
          return r;
        }
        case "issue.start":
          return foundry.startIssue(String(args.key));
        case "issue.accept":
          return foundry.accept(String(args.key), String(args.head_sha), String(args.tree_sha), "you", String(args.feedback ?? ""), { confirmCheckedOut: args.confirm === true });
        case "issue.rework":
          return foundry.tasks.rework(String(args.key), String(args.head_sha), String(args.tree_sha), String(args.feedback ?? ""));
        case "issue.flag_draft":
          return foundry.tasks.flagDraft(String(args.key));
        case "issue.cancel_flagged": {
          const r = await foundry.tasks.cancelAtReview(String(args.key), String(args.head_sha), String(args.tree_sha));
          await foundry.delivery.checkBuildDone();
          return r;
        }
        case "issue.review":
          return foundry.tasks.review(String(args.key));
        case "issue.followup":
          return foundry.tasks.followUp(String(args.key), String(args.text ?? ""));
        case "issue.followup_cancel":
          return foundry.tasks.cancelFollowUp(Number(args.id));
        case "issue.create_quick":
          return foundry.quick.create({
            projectId: Number(args.project_id ?? store.projectByKey(String(args.project))?.id),
            title: String(args.title ?? ""),
            description: args.description ? String(args.description) : "",
            loop: args.loop ? String(args.loop) : null,
            checks: args.checks && typeof args.checks === "object" ? args.checks : {},
            start: args.start !== false,
          });
        case "issue.cancel": {
          // A task that isn't running (Backlog, Ready, Failed, Blocked): discovered work you don't want, a quick task you dropped.
          const i = store.issue(String(args.key));
          if (!i) throw new FoundryError("NOT_FOUND", `No issue ${args.key}`);
          if (!["Backlog", "Ready", "Failed", "Blocked"].includes(i.status)) throw new FoundryError("INVALID_TRANSITION", `${i.key} is ${i.status}; ask the project manager to cancel running work`, { current: i.status });
          foundry.tasks.cancel(i.key, "you");
          return { key: i.key, status: "Cancelled" };
        }
        case "issue.refresh_pr":
          return { results: await foundry.quick.refreshPrs(String(args.key), "you") };
        case "feature.create": {
          const milestone = args.milestone == null || args.milestone === "" ? null : Number(args.milestone);
          // A milestone that isn't there is refused before anything is made.
          if (milestone != null) foundry.milestones.get(milestone);
          const created = await foundry.planning.createFeature({
            projectId: Number(args.project_id ?? store.projectByKey(String(args.project))?.id),
            idea: String(args.idea ?? ""),
            title: args.title ? String(args.title) : undefined,
            flow: args.flow,
            grill: args.grill ?? null,
          });
          return milestone != null ? foundry.milestones.assign(created.id, milestone) : created;
        }
        case "feature.doc":
          return foundry.planning.readDoc(Number(args.id), args.kind);
        case "feature.answer":
          return foundry.planning.answer(Number(args.id), args.answers ?? {});
        case "feature.approve_spec":
          return foundry.planning.approveSpec(Number(args.id), String(args.sha));
        case "feature.approve_plan":
          return foundry.planning.approvePlan(Number(args.id), String(args.sha));
        case "feature.approve_tasks":
          return foundry.planning.approveTasks(Number(args.id), Number(args.proposal), String(args.sha), "you", { spec: args.spec_sha, plan: args.plan_sha });
        case "feature.edit_slices":
          return foundry.planning.editSlices(Number(args.id), args.op);
        case "feature.cut_task":
          return foundry.planning.cutTask(Number(args.id), String(args.ref), args.cut !== false);
        case "feature.revise":
          return foundry.planning.revise(Number(args.id), args.kind, String(args.note ?? ""), "you", (args.comments ?? []).map(Number));
        case "feature.comment":
          return foundry.planning.comment(Number(args.id), args.kind, String(args.sha ?? ""), Number(args.line), String(args.body ?? ""));
        case "feature.resolve_comment":
          return foundry.planning.resolveComment(Number(args.comment));
        case "feature.delete_comment":
          return foundry.planning.deleteComment(Number(args.comment));
        case "feature.revisions":
          return { revisions: await foundry.planning.revisions(Number(args.id), args.kind) };
        case "feature.doc_diff":
          return foundry.planning.docDiff(Number(args.id), args.kind, String(args.from ?? ""), String(args.to ?? ""));
        case "feature.edit_doc":
          return foundry.planning.editDoc(Number(args.id), args.kind, String(args.text ?? ""), String(args.base_sha ?? ""));
        case "feature.discard_change":
          return foundry.planning.discardChange(Number(args.id));
        case "feature.retry":
          return foundry.planning.retry(Number(args.id));
        case "feature.adopt_head":
          return foundry.adoptIntegrationHead(Number(args.id), args.slice == null ? null : Number(args.slice), String(args.head_sha ?? ""));
        case "feature.pause":
          return foundry.planning.setStatus(Number(args.id), "paused");
        case "feature.resume":
          return foundry.planning.setStatus(Number(args.id), "active");
        case "feature.cancel":
          return foundry.planning.setStatus(Number(args.id), "cancelled");
        case "feature.verify":
          return foundry.delivery.verify(Number(args.id), "you", args.force === true, args.slice ? Number(args.slice) : null);
        case "feature.ship_with_gaps":
          return foundry.delivery.shipWithGaps(Number(args.id), "you", args.slice ? Number(args.slice) : null);
        case "feature.task_from_failure":
          return foundry.delivery.taskFromFailure(Number(args.id), String(args.title ?? ""), String(args.description ?? ""), Array.isArray(args.requirement_refs) ? args.requirement_refs.map(String) : [], "you", args.slice ? Number(args.slice) : null);
        case "feature.refresh_pr":
          return { results: await foundry.delivery.refreshPrs(Number(args.id), "you") };
        case "run.screenshot": {
          // A page check's screenshot, by name from the run's own list (never a path from the client).
          const r = store.get<{ detail: string }>("SELECT detail FROM runs WHERE id=?", Number(args.id));
          const d = r ? (JSON.parse(r.detail) as { dir?: string; screenshots?: string[] }) : {};
          const file = String(args.file ?? "");
          if (!d.dir || !d.screenshots?.includes(file) || !existsSync(join(d.dir, file))) throw new FoundryError("NOT_FOUND", `No screenshot ${file} on run ${args.id}.`);
          const ext = file.split(".").pop()!.toLowerCase();
          const mime = ext === "jpg" || ext === "jpeg" ? "image/jpeg" : `image/${ext}`;
          return { uri: `data:${mime};base64,${readFileSync(join(d.dir, file)).toString("base64")}` };
        }
        case "autostart.resume":
          return foundry.tasks.resumeAutostart("you");
        case "foundry.resume":
          return foundry.resume("you");
        case "project.loops":
          return foundry.tasks.loops(Number(args.id ?? store.projectByKey(String(args.project))?.id));
        case "project.set_default_loop":
          return foundry.tasks.setDefaultLoop(Number(args.id ?? store.projectByKey(String(args.project))?.id), args.loop ? String(args.loop) : null);
        // The loop designer. A loop is named by project and name; a version by its id.
        case "loop.list":
          return foundry.loops.list(pid());
        case "loop.get":
          return foundry.loops.get(pid(), String(args.name), args.version_id !== undefined ? Number(args.version_id) : undefined);
        case "loop.history":
          return foundry.loops.history(pid(), String(args.name));
        case "loop.diff":
          return foundry.loops.diff(pid(), String(args.name), Number(args.from), Number(args.to));
        case "loop.draft_save":
          return foundry.loops.saveDraft(pid(), String(args.name), Array.isArray(args.steps) ? { steps: args.steps as unknown[] } : String(args.yaml ?? ""), args.base_version_id == null ? null : Number(args.base_version_id));
        case "loop.draft_discard":
          return foundry.loops.discardDraft(pid(), String(args.name));
        case "loop.duplicate":
          return foundry.loops.duplicate(pid(), String(args.from), String(args.to), { versionId: args.version_id !== undefined ? Number(args.version_id) : undefined });
        case "loop.publish":
          return foundry.loops.publish(pid(), String(args.name), {
            baseVersionId: args.base_version_id == null ? null : Number(args.base_version_id),
            yaml: args.yaml !== undefined ? String(args.yaml) : undefined,
            note: args.note ? String(args.note) : undefined,
            move: (args.move as string[] | undefined)?.map(String),
            confirmCheckedOut: args.confirm === true,
          });
        case "loop.archive":
        case "loop.unarchive":
          return foundry.loops.archive(pid(), String(args.name), action === "loop.archive", { confirmCheckedOut: args.confirm === true });
        case "loop.restore":
          return foundry.loops.restore(pid(), String(args.name), { confirmCheckedOut: args.confirm === true });
        case "loop.delete":
          return foundry.loops.delete(pid(), String(args.name), { confirmCheckedOut: args.confirm === true });
        case "loop.move_tasks":
          // Move tasks that aren't running to a loop's latest version, or to a version by id.
          return foundry.tasks.versions.move((args.keys as string[] | undefined)?.map(String) ?? [], { loop: args.loop ? String(args.loop) : undefined, versionId: args.version_id !== undefined ? Number(args.version_id) : undefined });
        case "issue.set_loop":
          return foundry.tasks.setIssueLoop(String(args.key), args.loop ? String(args.loop) : null);
        case "project.set_ship_mode":
          return store.setShipMode(Number(args.id ?? store.projectByKey(String(args.project))?.id), args.mode);
        case "feature.prepare_ship":
          return foundry.delivery.prepare(Number(args.id), "you", args.slice ? Number(args.slice) : null);
        case "feature.accept_ship":
          return foundry.delivery.acceptShip(Number(args.id), String(args.head_sha), String(args.tree_sha), { confirmCheckedOut: args.confirm === true, slice: args.slice ? Number(args.slice) : null });
        case "pm.send": {
          const p = typeof args.project === "string" && isNaN(Number(args.project)) ? store.projectByKey(args.project) : store.project(Number(args.project));
          if (!p) throw new FoundryError("NOT_FOUND", `No project ${args.project}`);
          return foundry.pm.send(p.id, String(args.text ?? ""), String(args.thread ?? "main"), {
            ...(args.feature ? { feature: Number(args.feature) } : {}),
            ...(args.issue ? { issue: String(args.issue) } : {}),
          });
        }
        case "milestone.create":
          return foundry.milestones.create(pid(), { name: String(args.name ?? ""), goal: args.goal == null ? undefined : String(args.goal), targetDate: args.target_date ? String(args.target_date) : null });
        case "milestone.update":
          return foundry.milestones.update(Number(args.milestone), {
            name: args.name == null ? undefined : String(args.name),
            goal: args.goal == null ? undefined : String(args.goal),
            targetDate: args.target_date === undefined ? undefined : args.target_date ? String(args.target_date) : null,
          });
        case "milestone.delete":
          return foundry.milestones.remove(Number(args.milestone));
        case "milestone.reorder":
          return foundry.milestones.reorder(pid(), ((args.order ?? []) as unknown[]).map(Number));
        case "feature.set_milestone":
          return foundry.milestones.assign(Number(args.id), args.milestone == null || args.milestone === "" ? null : Number(args.milestone));
        case "digest.send":
          return foundry.digest.send();
        case "card.accept":
          return foundry.pm.accept(Number(args.id));
        case "card.reject":
          return foundry.pm.reject(Number(args.id));
        case "issue.signoff":
          // A human gate: sign off (or reject with a note) at the commit you looked at.
          return foundry.tasks.signOff(String(args.key), { decision: args.decision === "reject" ? "reject" : "approve", sha: String(args.sha ?? ""), note: args.note ? String(args.note) : undefined });
        case "question.answer":
          return foundry.tasks.answer(Number(args.id), String(args.text ?? ""));
        case "dev.seed_feature":
          // Test-only until Loop 1 lands: a feature already planned and approved, with its tasks.
          if (process.env.FOUNDRY_DEV !== "1") throw new FoundryError("UNKNOWN_ACTION", `Unknown action ${action}`);
          return seedFeature(foundry, args as SeedArgs);
        default:
          throw new FoundryError("UNKNOWN_ACTION", `Unknown action ${action}`);
      }
    }),
  );

  let kickTimer: NodeJS.Timeout | null = null;
  const kick = async (attempt = 0): Promise<void> => {
    if (started) return;
    const client = new DaemonClient({
      url: adapterCfg.daemonUrl,
      clientId: `${PLUGIN_ID}-bootstrap-${Date.now()}`,
      clientType: "cli",
      password: process.env.FOUNDRY_DAEMON_PASSWORD,
    } as never);
    try {
      await client.connect();
      await client.invokePluginRpc(PLUGIN_ID, bootstrapRpc.name, {});
    } catch (e) {
      store.event("bootstrap_retry", { detail: { error: String(e), attempt } });
      if (attempt < 40) kickTimer = setTimeout(() => void kick(attempt + 1), 1500);
    } finally {
      await client.close().catch(() => {});
    }
  };
  kickTimer = setTimeout(() => void kick(), 500);

  return async () => {
    if (kickTimer) clearTimeout(kickTimer);
    foundry.stop();
    unsubSettings();
    removeHooks();
    await adapter.close();
    store.close();
  };
}

interface SeedArgs {
  project: string;
  slug: string;
  title: string;
  tasks: { title: string; description?: string; depends_on?: number[]; loop?: string; checks?: Record<string, unknown>; requirement_refs?: string[] }[];
  /** The approved spec's requirements, so the feature's coverage shows (scripts/sample-project.sh). */
  requirements?: { ref: string; title: string; criteria?: string[] }[];
}

async function seedFeature(foundry: Foundry, a: SeedArgs) {
  const store = foundry.store;
  const p = store.projectByKey(a.project);
  if (!p) throw new FoundryError("NOT_FOUND", `No project ${a.project}`);
  const f = store.createFeature({ projectId: p.id, slug: a.slug, title: a.title, idea: a.title, flow: "standard", branch: "" });
  for (const d of store.docs(f.id)) store.updateDoc(f.id, d.kind, { status: "approved" });
  await foundry.ensureIntegration(f.id);
  const keys = store.tx(() => {
    if (a.requirements?.length) store.setRequirements(f.id, a.requirements.map((r) => ({ ref: r.ref, title: r.title, criteria: r.criteria ?? [] })), null);
    const keys: string[] = [];
    for (const t of a.tasks) {
      const deps = (t.depends_on ?? []).map((n) => keys[n]!);
      const i = store.createIssue({ projectId: p.id, featureId: f.id, origin: "feature", title: t.title, description: t.description ?? "", status: deps.length ? "Backlog" : "Ready", loop: t.loop ?? null, checks: t.checks ?? {}, requirementRefs: t.requirement_refs ?? [] });
      for (const d of deps) store.addDep(i.key, d);
      keys.push(i.key);
    }
    store.setStage(f.id, "build", "you");
    return keys;
  });
  return { feature: store.feature(f.id), issues: keys };
}

/**
 * Feature and slice holds, for the screens. A branch that moved outside Foundry carries the head it was
 * found at, so "Adopt current head" can name the SHA it adopts (BUGS S4).
 */
/** Every issue, with the dependencies it still waits on, so a screen can say why it can't start (BUGS UX9). */
function withWaits(store: Store) {
  const waits = new Map<string, string[]>();
  for (const d of store.all<{ issue_key: string; depends_on: string }>(
    "SELECT d.issue_key, d.depends_on FROM issue_deps d JOIN issues i ON i.key=d.depends_on WHERE i.status<>'Done' ORDER BY d.depends_on",
  ))
    waits.set(d.issue_key, [...(waits.get(d.issue_key) ?? []), d.depends_on]);
  return store.issues().map((i) => ({ ...i, waits_on: waits.get(i.key) ?? [] }));
}

function heldBranches(store: Store) {
  return store.all<{ key: string; value: string }>("SELECT key, value FROM settings WHERE (key LIKE 'slice_hold:%' OR key LIKE 'feature_hold:%') AND value<>''").map((h) => {
    if (h.value !== "INTEGRATION_MOVED") return h;
    const id = Number(h.key.split(":")[1]);
    const featureId = h.key.startsWith("feature_hold:") ? id : store.slice(id)?.feature_id;
    const ev = store.get<{ detail: string }>("SELECT detail FROM events WHERE kind='integration_moved_outside_foundry' AND feature_id=? ORDER BY id DESC LIMIT 1", featureId ?? -1);
    const head = ev ? (JSON.parse(ev.detail) as { head?: string }).head ?? null : null;
    return { ...h, head };
  });
}

/** Foundry couldn't open its database. Nothing was changed; the screens show why and how to recover. */
function safeMode(server: PluginServerContext, home: string, e: FoundryError) {
  const backups = backupsNewestFirst(home);
  // A partly applied upgrade names the copy to restore itself (BUGS IN3).
  const partial = e.detail?.partial === true;
  const named = typeof e.detail?.backup === "string" ? (e.detail.backup as string) : null;
  const info = { code: e.code, message: e.message, home, partial, backup: named ?? backups[0] ?? null };
  const refuse = { error: { code: "STORE_SAFE_MODE", message: `Foundry is in safe mode: ${e.message}`, detail: info } };
  const handle = server.handle.bind(server) as (c: unknown, h: (i: any, ctx: PluginHandlerContext) => unknown) => void;
  handle(bootstrapRpc, () => ({ ok: true }));
  handle(setupRpc, () => ({ at: new Date().toISOString(), findings: [{ level: "error", code: "STORE_SAFE_MODE", message: e.message }] }));
  handle(stateRpc, () => ({ safe_mode: info, projects: [], features: [], issues: [], overview: { buckets: {}, rows: [] } }));
  handle(actionRpc, () => refuse);
  return () => {};
}
