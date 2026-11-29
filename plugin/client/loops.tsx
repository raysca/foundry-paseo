// The Loops library and a loop's page (the loop designer). The library lists a project's loops with their
// latest version, the tasks pinned to them and any draft; it duplicates, archives and deletes them, with the
// protection the store enforces (built-ins read only, a loop in use can't be deleted). A loop's page shows
// a version on the canvas, its steps, its YAML and its history with diffs.
import type { PluginScreenProps } from "@getpaseo/plugin/client";
import { useRpc } from "@getpaseo/plugin/client";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { AppState, ScrollView, View } from "react-native";
import { actionRpc } from "../shared/rpc";
import { KIND_LABEL, LoopCanvas, stepSummary, type Step } from "./canvas";
import { Editor } from "./editor";
import { useColors, plural, when, Badge, Btn, Card, Choice, DiffLines, Empty, Failed, Field, go, Page, Row, SCREEN, T, Themed, useAct, useFoundry, usable, type ActError } from "./kit";

export function LoopsScreen(props: PluginScreenProps) {
  return (
    <Themed theme={props.theme}>
      <ScrollView keyboardShouldPersistTaps="handled">{props.params.loop ? <LoopPage key={props.params.loop} projectKey={props.params.project!} name={props.params.loop} startEditing={props.params.edit === "1"} /> : <Library projectKey={props.params.project!} />}</ScrollView>
    </Themed>
  );
}

/**
 * A read-only loop action, cached and refreshed every 4 s while Paseo is in front, like every other
 * poll; never in the background. An immutable one (a diff between two fixed versions) is read once
 * (BUGS UI7).
 */
export function useLoopQuery<T>(action: string, args: Record<string, unknown>, enabled = true, o: { immutable?: boolean } = {}) {
  const rpc = useRpc(actionRpc);
  return useQuery({
    queryKey: ["foundry-loop", action, args],
    enabled,
    refetchInterval: o.immutable ? false : () => (AppState.currentState === "active" ? 4000 : false),
    ...(o.immutable ? { staleTime: Infinity } : {}),
    queryFn: async () => {
      const r = (await rpc({ action, args })) as any;
      if (r && typeof r === "object" && r.error) throw Object.assign(new Error(r.error.message), { code: r.error.code });
      return r as T;
    },
  });
}

/**
 * Run a loop action that writes to base. When base is checked out in your checkout, it asks before
 * committing there (BASE_CHECKED_OUT), then runs it again with confirm.
 */
export function useBaseWrite() {
  const act = useAct();
  const qc = useQueryClient();
  const [ask, setAsk] = useState<{ path: string; retry: () => Promise<void> } | null>(null);
  const run = async (name: string, args: Record<string, unknown>, done?: (r: any) => void, refused?: (e: ActError) => boolean) => {
    const r = await act.attempt(name, args);
    void qc.invalidateQueries({ queryKey: ["foundry-loop"] });
    void qc.invalidateQueries({ queryKey: ["foundry-loops"] });
    if (r.error?.code === "BASE_CHECKED_OUT") {
      setAsk({ path: String((r.error.details as any)?.path ?? "your checkout"), retry: async () => (setAsk(null), run(name, { ...args, confirm: true }, done, refused)) });
      return;
    }
    if (r.error) {
      if (!refused?.(r.error)) await act.run(name, args); // shows the refusal as a toast
      return;
    }
    done?.(r.result);
  };
  const confirm = ask ? (
    <Card>
      <T size={13}>Base is checked out at {ask.path}. Foundry will commit the loop change there (your checkout has no uncommitted changes).</T>
      <Row>
        <Btn label="Commit there" kind="primary" onPress={() => void ask.retry()} />
        <Btn label="Cancel" onPress={() => setAsk(null)} />
      </Row>
    </Card>
  ) : null;
  return { run, confirm, pending: act.pending };
}

interface LoopRow {
  name: string;
  source: "built-in" | "project";
  archived: boolean;
  invalid: string[] | null;
  latest: { id: number; n: number; source: string; author: string | null; note: string; created_at: string } | null;
  steps: { kind: string; name: string }[];
  pinned: { upcoming: string[]; running: string[] };
  /** Removed from base; its versions (and the tasks pinned to them) are still in Foundry. */
  deleted?: boolean;
  draft: { status: string; base_version_id: number | null; updated_at: string; pr: { url: string; number: number } | null } | null;
}

// ---------- the library ----------
function Library({ projectKey }: { projectKey: string }) {
  const { s, blocked } = usable(useFoundry());
  const project = s?.projects.find((p) => p.key === projectKey);
  const list = useLoopQuery<{ default: string; loops: LoopRow[]; new: { name: string; status: string; updated_at: string; pr: any }[] }>("loop.list", { project: projectKey }, !!project);
  const [filter, setFilter] = useState<"active" | "archived" | "invalid">("active");
  const [adding, setAdding] = useState(false);
  if (!s && blocked) return blocked;
  if (!project) return <Page><T>{s ? `No Foundry project ${projectKey}.` : "Loading…"}</T></Page>;
  const loops = list.data?.loops ?? [];
  const shown = loops.filter((l) => (filter === "invalid" ? l.invalid : filter === "archived" ? l.archived : !l.archived && !l.invalid));
  const card = (l: LoopRow) => <LoopCard key={l.name} projectKey={projectKey} project={project} l={l} isDefault={list.data?.default === l.name} all={loops} />;
  const own = shown.filter((l) => l.source === "project");
  const builtIn = shown.filter((l) => l.source === "built-in");
  const drafts = filter === "active" ? (list.data?.new ?? []) : [];
  return (
    <Page crumbs={[{ label: "Foundry", onPress: () => go(SCREEN.home) }, { label: project.name, onPress: () => go(SCREEN.home, { project: project.key }) }, { label: "Loops" }]}>
      <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 16, alignItems: "flex-end" }}>
        <View style={{ flexGrow: 1, flexShrink: 1, flexBasis: 300, gap: 4 }}>
          <T bold size={26}>Loops</T>
          <T muted size={13}>
            The steps a task runs through. Tasks keep the version they were planned with; publishing makes a new version and you choose which waiting tasks move. Built-ins are read only: duplicate one to make your own in .foundry/loops on {project.base_ref}.
          </T>
        </View>
        {!adding ? <Btn label="New loop" kind="primary" onPress={() => setAdding(true)} /> : null}
      </View>
      <Choice
        value={filter}
        onChange={setFilter}
        options={[
          { value: "active", label: `Active ${loops.filter((l) => !l.archived && !l.invalid).length}` },
          { value: "archived", label: `Archived ${loops.filter((l) => l.archived).length}` },
          { value: "invalid", label: `Invalid ${loops.filter((l) => l.invalid).length}` },
        ]}
      />
      {adding ? <Duplicate projectKey={projectKey} from="backend" names={loops.map((l) => l.name)} onDone={() => setAdding(false)} title="New loop, starting from" pickFrom={loops.filter((l) => l.latest && !l.archived).map((l) => l.name)} /> : null}
      {list.error ? <Failed error={list.error} what="the loops" onRetry={() => void list.refetch()} /> : null}
      {drafts.length ? (
        <Group title="Not published yet">
          {drafts.map((d) => (
            <Card key={d.name} style={{ borderStyle: "dashed", flexGrow: 1, flexShrink: 1, minWidth: 0, flexBasis: 420 }} onPress={() => go(SCREEN.loops, { project: projectKey, loop: d.name })}>
              <Row wrap>
                <T mono bold style={{ flexGrow: 1 }}>{d.name}</T>
                <Badge label={d.status === "publishing" ? (d.pr ? `waiting on PR #${d.pr.number}` : "publishing") : "draft, not published"} tone={d.status === "publishing" ? "info" : "warning"} />
                <T muted>›</T>
              </Row>
            </Card>
          ))}
        </Group>
      ) : null}
      {own.length ? <Group title="Project loops">{own.map(card)}</Group> : null}
      {builtIn.length ? <Group title="Built in">{builtIn.map(card)}</Group> : null}
      {!shown.length && !drafts.length ? <Empty text={filter === "active" ? "No loops." : `No ${filter} loops.`} /> : null}
    </Page>
  );
}

/** A labelled group of cards, two to a row when there's room. */
function Group({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <View style={{ gap: 8 }}>
      <T muted bold size={11} style={{ textTransform: "uppercase", letterSpacing: 0.6 }}>{title}</T>
      <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 12, alignItems: "stretch" }}>{children}</View>
    </View>
  );
}

/** A loop's steps as small boxes joined by arrows, wrapping on a narrow screen. */
function StepFlow({ steps }: { steps: { kind: string; name: string }[] }) {
  const c = useColors();
  return (
    <View style={{ flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: 6 }} accessibilityLabel="Steps">
      {steps.map((st, n) => (
        <View key={st.name} style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
          {n ? <T muted size={12}>→</T> : null}
          <View style={{ borderWidth: 1, borderColor: c.border, backgroundColor: c.surface2, borderRadius: 6, paddingHorizontal: 8, paddingVertical: 4 }}>
            <T size={12}>{n + 1}. {st.name}</T>
            <T muted size={11}>{KIND_LABEL[st.kind] ?? st.kind}</T>
          </View>
        </View>
      ))}
    </View>
  );
}

function LoopCard({ projectKey, project, l, isDefault, all }: { projectKey: string; project: any; l: LoopRow; isDefault: boolean; all: LoopRow[] }) {
  const w = useBaseWrite();
  const act = useAct();
  const [mode, setMode] = useState<null | "duplicate" | "delete">(null);
  const [inUse, setInUse] = useState<{ tasks: string[]; upcoming: string[]; running: string[]; proposals: number[] } | null>(null);
  const [moveTo, setMoveTo] = useState("backend");
  const [more, setMore] = useState(false);
  const open = () => go(SCREEN.loops, { project: projectKey, loop: l.name });
  const pinnedTotal = l.pinned.upcoming.length + l.pinned.running.length;
  const targets = all.filter((x) => x.name !== l.name && !x.archived && !x.invalid).map((x) => x.name);
  return (
    <Card style={{ flexGrow: 1, flexShrink: 1, minWidth: 0, flexBasis: 420, padding: 14, gap: 10 }}>
      <Row wrap>
        <T mono bold size={15}>{l.name}</T>
        <Badge label={l.source === "built-in" ? "built-in, read only" : "project"} tone={l.source === "built-in" ? "muted" : "info"} />
        {l.latest ? <Badge label={`v${l.latest.n}`} /> : null}
        {isDefault ? <Badge label="project default" tone="success" /> : null}
        {l.archived ? <Badge label="archived" tone="warning" /> : null}
        {l.deleted ? <Badge label="deleted from base" tone="warning" /> : null}
        {l.invalid ? <Badge label="invalid" tone="danger" /> : null}
        {l.draft ? <Badge label={l.draft.status === "publishing" ? (l.draft.pr ? `waiting on PR #${l.draft.pr.number}` : "publishing") : "draft pending"} tone="warning" /> : null}
      </Row>
      {l.steps.length ? <StepFlow steps={l.steps} /> : null}
      {l.invalid ? <T size={12}>⚠ {l.invalid.join(" ")}</T> : null}
      {l.deleted ? <T size={12}>Its file is gone from {project.base_ref}. Tasks pinned to it still run it; move them to another loop when they aren't running.</T> : null}
      <View style={{ flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: 8 }}>
      <T muted size={12} style={{ flexGrow: 1, flexShrink: 1, flexBasis: 180 }}>
        {pinnedTotal ? `${plural(l.pinned.upcoming.length + l.pinned.running.length, "task")} on it (${l.pinned.upcoming.length} waiting, ${l.pinned.running.length} running)` : "No tasks on it"}
        {l.latest ? ` · v${l.latest.n} ${l.latest.source === "built-in" ? "ships with Foundry" : `${l.latest.source === "editor" ? "published" : "from a file edit"}${l.latest.author ? ` by ${l.latest.author}` : ""}`} ${when(l.latest.created_at, "date")}` : ""}
        {l.latest?.note ? ` · ${l.latest.note}` : ""}
      </T>
        <Btn label="Open" onPress={open} />
        {l.latest ? <Btn label="Duplicate" onPress={() => setMode(mode === "duplicate" ? null : "duplicate")} /> : null}
        <Btn label={more ? "×" : "⋯"} a11yLabel={more ? `Close actions for ${l.name}` : `More actions for ${l.name}`} onPress={() => setMore(!more)} />
      </View>
      {more ? (
      <Row wrap>
        {!isDefault && !l.archived && !l.invalid && !l.deleted ? <Btn label="Make default" disabled={act.pending} onPress={() => void act.run("project.set_default_loop", { id: project.id, loop: l.name })} /> : null}
        {l.source === "project" && !l.invalid && !l.deleted ? <Btn label={l.archived ? "Unarchive" : "Archive"} disabled={w.pending} onPress={() => void w.run(l.archived ? "loop.unarchive" : "loop.archive", { project: projectKey, name: l.name })} /> : null}
        {l.source === "project" && !l.deleted ? <Btn label="Delete" kind="danger" onPress={() => (setMode(mode === "delete" ? null : "delete"), setInUse(null))} /> : null}
        {l.source === "built-in" && isDefault ? <T muted size={12}>Built-ins can't be archived or deleted.</T> : null}
      </Row>
      ) : null}
      {w.confirm}
      {mode === "duplicate" ? <Duplicate projectKey={projectKey} from={l.name} names={all.map((x) => x.name)} onDone={() => setMode(null)} /> : null}
      {mode === "delete" ? (
        <Card>
          {!inUse ? (
            <>
              <T size={13}>Delete {l.name}? Its file is removed from {project.base_ref}. Its versions stay in Foundry, so finished tasks keep their history.</T>
              <Row>
                <Btn
                  label="Delete"
                  kind="danger"
                  disabled={w.pending}
                  onPress={() =>
                    void w.run("loop.delete", { project: projectKey, name: l.name }, () => setMode(null), (e) => {
                      if (e.code !== "LOOP_IN_USE") return false;
                      const d = (e.details ?? {}) as any;
                      const tasks = (d.tasks ?? []) as string[];
                      setInUse({ tasks, upcoming: (d.upcoming ?? tasks) as string[], running: (d.running ?? []) as string[], proposals: (d.proposals ?? []) as number[] });
                      return true;
                    })
                  }
                />
                <Btn label="Cancel" onPress={() => setMode(null)} />
              </Row>
            </>
          ) : (
            <>
              <Badge label="LOOP_IN_USE" tone="danger" />
              <T size={13}>
                {l.name} is in use{inUse.tasks.length ? ` by ${inUse.tasks.join(", ")}` : ""}
                {inUse.proposals.length ? `${inUse.tasks.length ? " and" : " by"} ${inUse.proposals.length} proposed task list(s)` : ""}. Move the tasks to another loop and delete it, or archive it: it leaves every picker now, and the tasks on it still finish.
              </T>
              {inUse.proposals.length ? <T muted size={12}>Change the loop on the proposed task list first: open its feature's task list.</T> : null}
              {inUse.running.length ? (
                <T muted size={12}>
                  {inUse.running.join(", ")} {inUse.running.length === 1 ? "is" : "are"} running or waiting on you, so {inUse.running.length === 1 ? "it" : "they"} can't move now. Delete once{" "}
                  {inUse.running.length === 1 ? "it finishes" : "they finish"}, or archive instead.
                </T>
              ) : null}
              {inUse.upcoming.length && !inUse.proposals.length ? (
                <Row wrap>
                  <T muted size={13}>Move the ones not running to:</T>
                  <Choice value={moveTo} onChange={setMoveTo} options={targets.map((n) => ({ value: n, label: n }))} />
                  <Btn
                    label={inUse.running.length ? `Move ${inUse.upcoming.length}` : `Move ${inUse.upcoming.length} and delete`}
                    kind="danger"
                    disabled={w.pending}
                    onPress={async () => {
                      // Only movable tasks are moved; the delete follows when nothing else holds the loop (BUGS L4).
                      const moved = await act.run("loop.move_tasks", { keys: inUse.upcoming, loop: moveTo });
                      if (!moved) return;
                      if (inUse.running.length) setInUse({ ...inUse, tasks: inUse.running, upcoming: [] });
                      else await w.run("loop.delete", { project: projectKey, name: l.name }, () => setMode(null));
                    }}
                  />
                </Row>
              ) : null}
              <Row>
                {!l.archived ? <Btn label="Archive instead" disabled={w.pending} onPress={() => void w.run("loop.archive", { project: projectKey, name: l.name }, () => setMode(null))} /> : null}
                <Btn label="Cancel" onPress={() => setMode(null)} />
              </Row>
            </>
          )}
        </Card>
      ) : null}
    </Card>
  );
}

/** Duplicate a loop as a draft under a new name, then open it. */
function Duplicate({ projectKey, from, names, onDone, title, pickFrom }: { projectKey: string; from: string; names: string[]; onDone: () => void; title?: string; pickFrom?: string[] }) {
  const act = useAct();
  const [source, setSource] = useState(from);
  const [name, setName] = useState(`${from}-copy`);
  const bad = !/^[a-z0-9][a-z0-9-]*$/.test(name) ? "Use lower case letters, digits and dashes." : names.includes(name) ? "That name is taken." : "";
  return (
    <Card>
      {pickFrom ? (
        <Row wrap>
          <T muted size={13}>{title}</T>
          <Choice value={source} onChange={(v) => (setSource(v), setName(`${v}-copy`))} options={pickFrom.map((n) => ({ value: n, label: n }))} />
        </Row>
      ) : (
        <T muted size={13}>Duplicate {from} as a draft named:</T>
      )}
      <Field value={name} onChange={setName} placeholder="careful" mono />
      {bad ? <T size={12}>{bad}</T> : null}
      <Row>
        <Btn
          label="Create draft"
          kind="primary"
          disabled={!!bad || act.pending}
          onPress={async () => {
            const r = await act.run("loop.duplicate", { project: projectKey, from: source, to: name });
            if (r) {
              onDone();
              go(SCREEN.loops, { project: projectKey, loop: name, edit: "1" });
            }
          }}
        />
        <Btn label="Cancel" onPress={onDone} />
      </Row>
    </Card>
  );
}

// ---------- a loop's page ----------
interface LoopGet {
  name: string;
  read_only: boolean;
  archived: boolean;
  invalid: string[] | null;
  version: VersionInfo | null;
  latest_id: number | null;
  def: { steps: Step[] } | null;
  yaml: string | null;
  draft: any;
}
interface VersionInfo {
  id: number;
  n: number;
  source: string;
  ref: string | null;
  author: string | null;
  note: string;
  archived: boolean;
  created_at: string;
  steps: number;
  pinned: string[];
  attempts: number;
}

export function LoopPage({ projectKey, name, startEditing }: { projectKey: string; name: string; startEditing?: boolean }) {
  const { s, blocked } = usable(useFoundry());
  const [editing, setEditing] = useState(!!startEditing);
  const project = s?.projects.find((p) => p.key === projectKey);
  const [versionId, setVersionId] = useState<number | undefined>(undefined);
  const got = useLoopQuery<LoopGet>("loop.get", { project: projectKey, name, ...(versionId !== undefined ? { version_id: versionId } : {}) }, !!project);
  const history = useLoopQuery<{ versions: VersionInfo[] }>("loop.history", { project: projectKey, name }, !!project && !!got.data?.version);
  const [selected, setSelected] = useState<number | null>(0);
  const [tab, setTab] = useState<"steps" | "yaml">("steps");
  const [duplicating, setDuplicating] = useState(false);
  if (!s && blocked) return blocked;
  if (!project) return <Page><T>{s ? `No Foundry project ${projectKey}.` : "Loading…"}</T></Page>;
  const crumbs = [
    { label: "Foundry", onPress: () => go(SCREEN.home) },
    { label: project.name, onPress: () => go(SCREEN.home, { project: projectKey }) },
    { label: "Loops", onPress: () => go(SCREEN.loops, { project: projectKey }) },
    { label: name },
  ];
  if (got.error) return <Page crumbs={crumbs}><Failed error={got.error} what={`loop ${name}`} onRetry={() => void got.refetch()} /></Page>;
  const g = got.data;
  if (!g) return <Page crumbs={crumbs}><T>Loading…</T></Page>;
  const steps = g.def?.steps ?? [];
  const v = g.version;
  const sel = selected !== null ? steps[selected] : undefined;
  const publishing = g.draft?.status === "publishing";
  const canEdit = !g.read_only && !publishing;
  // A new loop (a duplicate not published yet) has only its draft: it opens in the editor.
  if ((editing || (!v && g.draft && !publishing)) && canEdit) {
    const movable = new Set(["Backlog", "Ready", "Failed", "Blocked"]);
    const pinned = (history.data?.versions ?? []).flatMap((x) => x.pinned).filter((k) => movable.has(s?.issues.find((i: any) => i.key === k)?.status));
    return (
      <Page crumbs={crumbs}>
        <Row wrap>
          <T bold size={18}>{name}</T>
          <Badge label="editing" tone="warning" />
        </Row>
        <Editor
          projectKey={projectKey}
          name={name}
          baseVersionId={g.draft ? g.draft.base_version_id : (v?.id ?? null)}
          initialYaml={g.draft ? g.draft.yaml : (g.yaml ?? "steps: []\n")}
          initialSteps={g.draft ? [] : steps}
          pinnedElsewhere={pinned}
          versions={(history.data?.versions ?? []).map((x) => ({ id: x.id, n: x.n }))}
          onClose={() => (setEditing(false), setVersionId(undefined), void got.refetch(), void history.refetch())}
        />
      </Page>
    );
  }
  const old = !!v && g.latest_id !== v.id;
  return (
    <Page crumbs={crumbs}>
      <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 12, alignItems: "flex-start" }}>
        <View style={{ flexGrow: 1, flexShrink: 1, flexBasis: 260, gap: 4 }}>
          <Row wrap>
            <T mono bold size={22}>{name}</T>
            {v ? <Badge label={`v${v.n}${old ? " (not the latest)" : ""}`} tone={old ? "warning" : "muted"} /> : null}
            <Badge label={g.read_only ? "built-in, read only" : "project"} tone={g.read_only ? "muted" : "info"} />
            {g.archived ? <Badge label="archived" tone="warning" /> : null}
            {g.invalid ? <Badge label="invalid on base" tone="danger" /> : null}
            {g.draft && !publishing ? <Badge label="draft pending" tone="warning" /> : null}
            {publishing ? <Badge label={g.draft.pr ? `waiting on PR #${g.draft.pr.number}` : "publish waiting on base"} tone="info" /> : null}
          </Row>
          {v ? <T muted size={13}>{plural(steps.length, "step")} · {plural(v.pinned.length, "task")} on this version · {old ? "read only" : `ran ${plural(v.attempts, "attempt")}`}</T> : null}
        </View>
        <Row wrap>
          {old ? <Btn label="Back to the latest" onPress={() => setVersionId(undefined)} /> : null}
          {v ? <Btn label="Duplicate" onPress={() => setDuplicating(!duplicating)} /> : null}
          {canEdit && !old ? <Btn label={g.draft ? "Continue draft" : "Edit"} kind="primary" onPress={() => setEditing(true)} /> : null}
        </Row>
      </View>
      {duplicating ? <Duplicate projectKey={projectKey} from={name} names={[name]} onDone={() => setDuplicating(false)} /> : null}
      {g.read_only ? <T muted size={13}>Built-in loops are read only. Duplicate one to change it.</T> : null}
      {g.draft && !publishing && !old ? <T muted size={13}>You have unpublished changes from {when(g.draft.updated_at, "date")}.</T> : null}
      {publishing ? <T muted size={13}>The next version publishes {g.draft.pr ? `when PR #${g.draft.pr.number} merges` : "when base takes the commit"}. Editing waits until then.</T> : null}
      {g.invalid ? (
        <Card tone="danger">
          <T bold>⚠ The file on base can't be used</T>
          {g.invalid.map((e) => <T key={e} size={13}>{e}</T>)}
        </Card>
      ) : null}
      {steps.length ? <LoopCanvas steps={steps} selected={selected} onSelect={setSelected} /> : null}
      {/* The step (or the YAML) beside the history; stacked on a phone. */}
      <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 24, alignItems: "flex-start" }}>
        <Card style={{ flexGrow: 3, flexShrink: 1, flexBasis: 420, minWidth: 0, padding: 16, gap: 12 }}>
          <Row wrap>
            <T bold size={15} style={{ flexGrow: 1 }}>{tab === "yaml" ? `YAML${v ? ` · v${v.n}` : ""}` : sel ? `${selected! + 1}. ${sel.name}` : "Step"}</T>
            <Choice value={tab} onChange={setTab} options={[{ value: "steps", label: "Step" }, { value: "yaml", label: "YAML" }]} />
          </Row>
          {tab === "steps" ? sel ? <StepDetails step={sel} /> : <T muted>Select a step on the canvas.</T> : <T mono size={12}>{g.yaml ?? ""}</T>}
        </Card>
        <View style={{ flexGrow: 1, flexShrink: 1, flexBasis: 300, minWidth: 0 }}>
          {history.data ? (
            <History
              projectKey={projectKey}
              name={name}
              versions={history.data.versions}
              viewing={v?.id ?? null}
              onView={(id) => setVersionId(id === g.latest_id ? undefined : id)}
            />
          ) : history.error ? (
            // Loading and failure are shown like the rest of the loop screens (BUGS UI11).
            <Failed error={history.error} what="this loop's history" onRetry={() => void history.refetch()} />
          ) : got.data?.version ? (
            <T muted size={12}>Loading the history…</T>
          ) : null}
        </View>
      </View>
    </Page>
  );
}

function StepDetails({ step }: { step: Step }) {
  const rows: [string, string][] = [
    ["Kind", KIND_LABEL[step.kind] ?? step.kind],
    ["Runs", stepSummary(step)],
    ...(step.prompt ? ([["Prompt", step.prompt]] as [string, string][]) : []),
    ...(step.back_to ? ([["Sends back to", step.back_to]] as [string, string][]) : []),
    ...(step.max_reworks !== undefined ? ([["Max reworks", String(step.max_reworks)]] as [string, string][]) : []),
    ...(step.max_fix_rounds !== undefined ? ([["Max fix rounds", String(step.max_fix_rounds)]] as [string, string][]) : []),
    ...(step.timeout_minutes !== undefined ? ([["Timeout", `${step.timeout_minutes} min`]] as [string, string][]) : []),
    ...(step.paths?.length ? ([["Paths", step.paths.join(", ")]] as [string, string][]) : []),
  ];
  return (
    <View style={{ gap: 8 }}>
      {rows.map(([k, val]) => (
        <Row key={k} wrap>
          <T muted size={13} style={{ width: 120 }}>{k}</T>
          <T size={13} style={{ flexShrink: 1 }}>{val}</T>
        </Row>
      ))}
    </View>
  );
}

export function Code({ text }: { text: string }) {
  return (
    <Card>
      <T mono size={12}>{text}</T>
    </Card>
  );
}

function History({ projectKey, name, versions, viewing, onView }: { projectKey: string; name: string; versions: VersionInfo[]; viewing: number | null; onView: (id: number) => void }) {
  const [diffOf, setDiffOf] = useState<number | null>(null);
  const c = useColors();
  const prev = (id: number) => versions[versions.findIndex((v) => v.id === id) + 1];
  const diff = useLoopQuery<{ diff: string }>("loop.diff", { project: projectKey, name, from: diffOf ? prev(diffOf)?.id : 0, to: diffOf ?? 0 }, !!diffOf && !!prev(diffOf), { immutable: true });
  return (
    <Card style={{ paddingVertical: 4, paddingHorizontal: 16, gap: 0 }}>
      <T muted bold size={11} style={{ textTransform: "uppercase", letterSpacing: 0.6, paddingVertical: 10 }}>History ({versions.length})</T>
      {versions.map((v) => (
        <View key={v.id} style={{ borderTopWidth: 1, borderTopColor: c.border, paddingVertical: 12, gap: 4 }}>
          <Row wrap>
            <T mono bold>v{v.n}</T>
            {v.id === viewing ? <Badge label="viewing" tone="info" /> : null}
            <Badge label={v.source === "built-in" ? `built-in ${v.ref ?? ""}` : v.source === "editor" ? "published in Foundry" : "file edit on base"} />
            <T muted size={12}>
              {v.author ? `${v.author} · ` : ""}
              {when(v.created_at)} · {v.steps} steps
              {v.pinned.length ? ` · on it: ${v.pinned.join(", ")}` : ""}
            </T>
          </Row>
          {v.note ? <T size={13}>{v.note}</T> : null}
          <Row>
            {v.id !== viewing ? <Btn label="View" onPress={() => onView(v.id)} /> : null}
            {prev(v.id) ? <Btn label={diffOf === v.id ? "Hide changes" : `Changes from v${prev(v.id)!.n}`} onPress={() => setDiffOf(diffOf === v.id ? null : v.id)} /> : null}
          </Row>
          {diffOf === v.id ? (
            diff.data ? (
              diff.data.diff ? <DiffLines diff={diff.data.diff} /> : <T muted size={12}>No change to the steps.</T>
            ) : diff.error ? (
              <Failed error={diff.error} what={`the changes from v${prev(v.id)?.n ?? ""}`} onRetry={() => void diff.refetch()} />
            ) : (
              <T muted size={12}>Loading the changes…</T>
            )
          ) : null}
        </View>
      ))}
    </Card>
  );
}
