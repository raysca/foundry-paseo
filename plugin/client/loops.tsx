// The Loops library and a loop's page (the loop designer). The library lists a project's loops with their
// latest version, the tasks pinned to them and any draft; it duplicates, archives and deletes them, with the
// protection the store enforces (built-ins read only, a loop in use can't be deleted). A loop's page shows
// a version on the canvas, its steps, its YAML and its history with diffs.
import { PmTarget, Screen } from "./pm";
import type { PluginScreenProps } from "@getpaseo/plugin/client";
import { useRpc } from "@getpaseo/plugin/client";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { AppState, Modal, Pressable, Text, View, useWindowDimensions } from "react-native";
import { actionRpc } from "../shared/rpc";
import { KIND_LABEL, LoopCanvas, stepSummary, type Step } from "./canvas";
import { Editor } from "./editor";
import { useColors, plural, when, Badge, Btn, Card, Choice, DiffLines, Empty, Failed, Field, go, Page, Row, SCREEN, T, tint, useAct, useFoundry, usable, type ActError } from "./kit";

export function LoopsScreen(props: PluginScreenProps) {
  return (
    <Screen theme={props.theme}>
      <PmTarget project={props.params.project!} />
      {props.params.loop ? <LoopPage key={props.params.loop} projectKey={props.params.project!} name={props.params.loop} startEditing={props.params.edit === "1"} /> : <Library projectKey={props.params.project!} />}
    </Screen>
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
    <Card tone="warning">
      <T bold>Base is checked out at {ask.path}</T>
      <T muted size={13}>Foundry will commit the loop change there. That checkout has no uncommitted changes (Foundry refuses when it has).</T>
      <View style={{ flexDirection: "row", justifyContent: "flex-end", gap: 8 }}>
        <Btn label="Cancel" onPress={() => setAsk(null)} />
        <Btn label="Commit there" kind="primary" onPress={() => void ask.retry()} />
      </View>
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
  const c = useColors();
  const phone = useWindowDimensions().width < 600;
  const project = s?.projects.find((p) => p.key === projectKey);
  const list = useLoopQuery<{ default: string; loops: LoopRow[]; new: { name: string; status: string; updated_at: string; pr: any }[] }>("loop.list", { project: projectKey }, !!project);
  const [filter, setFilter] = useState<"active" | "archived" | "invalid">("active");
  const [adding, setAdding] = useState(false);
  if (!s && blocked) return blocked;
  if (!project) return <Page><T>{s ? `No Foundry project ${projectKey}.` : "Loading…"}</T></Page>;
  const loops = list.data?.loops ?? [];
  const shown = loops.filter((l) => (filter === "invalid" ? l.invalid : filter === "archived" ? l.archived : !l.archived && !l.invalid));
  const card = (l: LoopRow) => <LoopCard key={l.name} projectKey={projectKey} project={project} l={l} isDefault={list.data?.default === l.name} all={loops} phone={phone} />;
  const own = shown.filter((l) => l.source === "project");
  const builtIn = shown.filter((l) => l.source === "built-in");
  const drafts = filter === "active" ? (list.data?.new ?? []) : [];
  const count = (f: typeof filter) => loops.filter((l) => (f === "invalid" ? l.invalid : f === "archived" ? l.archived : !l.archived && !l.invalid)).length;
  const body = (
    <>
      <Choice value={filter} onChange={setFilter} options={(["active", "archived", "invalid"] as const).map((f) => ({ value: f, label: `${f[0]!.toUpperCase()}${f.slice(1)} ${count(f)}` }))} />
      {adding ? <Duplicate projectKey={projectKey} from="backend" names={loops.map((l) => l.name)} onDone={() => setAdding(false)} pickFrom={loops.filter((l) => l.latest && !l.archived).map((l) => l.name)} /> : null}
      {list.error ? <Failed error={list.error} what="the loops" onRetry={() => void list.refetch()} /> : null}
      {drafts.length ? (
        <Group title={phone ? "" : "Not published yet"}>
          {drafts.map((d) => (
            <Card key={d.name} style={{ borderStyle: "dashed", borderRadius: 12, paddingVertical: 12, paddingHorizontal: 16, flexGrow: 1, flexShrink: 1, minWidth: 0, flexBasis: 420 }} onPress={() => go(SCREEN.loops, { project: projectKey, loop: d.name })}>
              <Row>
                <T mono bold style={{ flexGrow: 1, flexShrink: 1 }}>{d.name}</T>
                <Badge label={d.status === "publishing" ? (d.pr ? `waiting on PR #${d.pr.number}` : "publishing") : phone ? "draft" : "draft, not published"} tone={d.status === "publishing" ? "info" : "warning"} />
                {phone ? null : <T muted>›</T>}
              </Row>
            </Card>
          ))}
        </Group>
      ) : null}
      {own.length ? <Group title={phone ? "" : "Project loops"}>{own.map(card)}</Group> : null}
      {builtIn.length ? <Group title={phone ? "Built in · read only" : "Built in"}>{builtIn.map(card)}</Group> : null}
      {!shown.length && !drafts.length ? <Empty text={filter === "active" ? "No loops." : `No ${filter} loops.`} /> : null}
    </>
  );
  if (phone)
    return (
      <View>
        <View style={{ flexDirection: "row", alignItems: "center", minHeight: 52, paddingHorizontal: 4, borderBottomWidth: 1, borderColor: c.border }}>
          <Pressable accessibilityRole="button" accessibilityLabel={`Back to ${project.name}`} onPress={() => go(SCREEN.home, { project: project.key })} style={{ width: 44, height: 44, alignItems: "center", justifyContent: "center" }}>
            <Text style={{ color: c.foreground, fontSize: 22 }}>‹</Text>
          </Pressable>
          <View style={{ flex: 1 }}>
            <T bold>Loops</T>
            <T muted size={12}>{project.name}</T>
          </View>
          <Pressable accessibilityRole="button" accessibilityLabel="New loop" onPress={() => setAdding(true)} style={{ width: 44, height: 44, alignItems: "center", justifyContent: "center" }}>
            <Text style={{ color: c.foreground, fontSize: 22 }}>+</Text>
          </Pressable>
        </View>
        <View style={{ paddingVertical: 12, paddingHorizontal: 16, gap: 12 }}>{body}</View>
      </View>
    );
  return (
    <Page crumbs={[{ label: "Foundry", onPress: () => go(SCREEN.home) }, { label: project.name, onPress: () => go(SCREEN.home, { project: project.key }) }, { label: "Loops" }]}>
      <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 16, alignItems: "flex-end" }}>
        <View style={{ flexGrow: 1, flexShrink: 1, flexBasis: 300, gap: 4 }}>
          <T bold size={26}>Loops</T>
          <T muted size={13} style={{ maxWidth: 720 }}>The steps a task runs through. Tasks keep the version they were planned with; publishing makes a new version and you choose which waiting tasks move. Built-ins are read only: duplicate one to make your own.</T>
        </View>
        {!adding ? <Btn label="New loop" kind="primary" onPress={() => setAdding(true)} /> : null}
      </View>
      {body}
    </Page>
  );
}

/** A labelled group of cards, two to a row when there's room. */
function Group({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <View style={{ gap: 8 }}>
      {title ? <T muted bold size={11} style={{ textTransform: "uppercase", letterSpacing: 0.6 }}>{title}</T> : null}
      <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 12, alignItems: "stretch" }}>{children}</View>
    </View>
  );
}

/** A loop's steps as small chips joined by short lines, wrapping on a narrow screen. */
function StepFlow({ steps }: { steps: { kind: string; name: string }[] }) {
  const c = useColors();
  return (
    <View style={{ flexDirection: "row", flexWrap: "wrap", alignItems: "center", rowGap: 6 }} accessibilityLabel="Steps">
      {steps.map((st, n) => (
        <View key={st.name} style={{ flexDirection: "row", alignItems: "center" }}>
          {n ? <View style={{ width: 14, height: 1, backgroundColor: c.border }} /> : null}
          <View style={{ flexDirection: "row", alignItems: "center", gap: 6, borderWidth: 1, borderColor: c.border, backgroundColor: c.surface2, borderRadius: 6, paddingHorizontal: 10, paddingVertical: 4 }}>
            <T size={12}>{n + 1}. {st.name}</T>
            <T muted size={11}>{KIND_LABEL[st.kind] ?? st.kind}</T>
          </View>
        </View>
      ))}
    </View>
  );
}

/** "3 tasks on it (1 waiting, 2 running)". */
function onIt(l: LoopRow, detail: boolean) {
  const up = l.pinned.upcoming.length;
  const run = l.pinned.running.length;
  if (!up && !run) return "No tasks on it";
  const parts = [up ? `${up} waiting` : "", run ? `${run} running` : ""].filter(Boolean).join(", ");
  return `${plural(up + run, "task")} on it${detail ? ` (${parts})` : ""}`;
}

/** "v2 published by Ray, 28 Nov" or "v1 ships with Foundry". */
function published(l: LoopRow) {
  const v = l.latest;
  if (!v) return "";
  if (l.source === "built-in") return `v${v.n} ships with Foundry`;
  return `v${v.n} published${v.author ? ` by ${v.author}` : ""}, ${when(v.created_at, "date")}`;
}

function LoopCard({ projectKey, project, l, isDefault, all, phone }: { projectKey: string; project: any; l: LoopRow; isDefault: boolean; all: LoopRow[]; phone: boolean }) {
  const w = useBaseWrite();
  const act = useAct();
  const c = useColors();
  const [mode, setMode] = useState<null | "duplicate" | "delete">(null);
  const [inUse, setInUse] = useState<{ tasks: string[]; upcoming: string[]; running: string[]; proposals: number[] } | null>(null);
  const targets = all.filter((x) => x.name !== l.name && !x.archived && !x.invalid).map((x) => x.name);
  const [moveTo, setMoveTo] = useState(targets[0] ?? "backend");
  const [more, setMore] = useState(false);
  const open = () => go(SCREEN.loops, { project: projectKey, loop: l.name });
  const edit = () => go(SCREEN.loops, { project: projectKey, loop: l.name, edit: "1" });
  const own = l.source === "project";
  const canDefault = !isDefault && !l.archived && !l.invalid && !l.deleted;
  const canArchive = own && !l.invalid && !l.deleted;
  const canDelete = own && !l.deleted;
  const pinned = l.pinned.upcoming.length + l.pinned.running.length;
  const archive = () => void w.run(l.archived ? "loop.unarchive" : "loop.archive", { project: projectKey, name: l.name });
  const makeDefault = () => void act.run("project.set_default_loop", { id: project.id, loop: l.name });
  const askDelete = () => (setMode(mode === "delete" ? null : "delete"), setInUse(null));
  return (
    <Card onPress={open} style={{ flexGrow: 1, flexShrink: 1, minWidth: 0, flexBasis: 420, borderRadius: 12, padding: phone ? 14 : 16, paddingRight: phone ? 4 : 16, paddingTop: phone ? 10 : 16, gap: phone ? 10 : 12 }}>
      <View style={{ flexDirection: "row", flexWrap: phone ? "nowrap" : "wrap", alignItems: "center", gap: phone ? 6 : 8 }}>
        <T mono bold size={15} style={phone ? { flex: 1 } : undefined}>{l.name}</T>
        {!phone ? <Badge label={own ? "project" : "built-in, read only"} tone={own ? "info" : "muted"} /> : null}
        {phone && isDefault ? <Badge label="default" tone="success" /> : null}
        {l.latest ? <Badge label={`v${l.latest.n}`} /> : null}
        {!phone && isDefault ? <Badge label="project default" tone="success" /> : null}
        {l.archived ? <Badge label="archived" tone="warning" /> : null}
        {l.deleted ? <Badge label="deleted from base" tone="warning" /> : null}
        {l.invalid ? <Badge label="invalid" tone="danger" /> : null}
        {l.draft ? <Badge label={l.draft.status === "publishing" ? (l.draft.pr ? `waiting on PR #${l.draft.pr.number}` : "publishing") : "draft pending"} tone="warning" /> : null}
        {phone ? (
          <Pressable accessibilityRole="button" accessibilityLabel={`Actions for ${l.name}`} onPress={() => setMore(true)} style={{ width: 40, height: 40, alignItems: "center", justifyContent: "center" }}>
            <Text style={{ color: c.foreground, fontSize: 18 }}>⋯</Text>
          </Pressable>
        ) : null}
      </View>
      <View style={{ gap: 8, paddingRight: phone ? 10 : 0 }}>
        {l.steps.length ? <StepFlow steps={l.steps} /> : null}
        {l.invalid ? <T size={12} style={{ color: c.statusWarning }}>⚠ {l.invalid.join(" ")}</T> : null}
        {l.deleted ? (
          <T muted size={12}>
            Removed from {project.base_ref}.{" "}
            {pinned ? `${plural(pinned, "task")} ${pinned === 1 ? "is" : "are"} pinned to v${l.latest?.n} and keep${pinned === 1 ? "s" : ""} running on it. ` : ""}New tasks can't use it.
          </T>
        ) : null}
        {phone ? <T muted size={12}>{onIt(l, false)}{own ? " · project loop" : ""}</T> : null}
      </View>
      {!phone ? (
        <View style={{ flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: 8 }}>
          <T muted size={12} style={{ flexGrow: 1, flexShrink: 1, flexBasis: 180 }}>
            {[onIt(l, true), published(l)].filter(Boolean).join(" · ")}
          </T>
          {l.invalid && own ? <Btn label="Open in the editor" onPress={edit} /> : <Btn label="Open" onPress={open} />}
          {l.deleted ? <Btn label="Restore the file" disabled={w.pending} onPress={() => void w.run("loop.restore", { project: projectKey, name: l.name })} /> : null}
          {l.latest ? <Btn label="Duplicate" onPress={() => setMode(mode === "duplicate" ? null : "duplicate")} /> : null}
          {canDefault || canArchive || canDelete ? (
            <Btn
              label={more ? "×" : "⋯"}
              a11yLabel={more ? `Close actions for ${l.name}` : `More actions for ${l.name}: ${[canDefault ? "make default" : "", canArchive ? (l.archived ? "unarchive" : "archive") : "", canDelete ? "delete" : ""].filter(Boolean).join(", ")}`}
              onPress={() => setMore(!more)}
            />
          ) : null}
        </View>
      ) : null}
      {!phone && more ? (
        <View style={{ flexDirection: "row", flexWrap: "wrap", justifyContent: "flex-end", gap: 8 }}>
          {canDefault ? <Btn label="Make default" disabled={act.pending} onPress={makeDefault} /> : null}
          {canArchive ? <Btn label={l.archived ? "Unarchive" : "Archive"} disabled={w.pending} onPress={archive} /> : null}
          {canDelete ? <Btn label="Delete…" kind="danger" onPress={askDelete} /> : null}
        </View>
      ) : null}
      {phone && more ? (
        <Sheet
          title={l.name}
          note={[l.latest ? `v${l.latest.n}` : "", isDefault ? "project default" : "", onIt(l, false)].filter(Boolean).join(" · ")}
          onClose={() => setMore(false)}
          items={[
            l.invalid && own ? { label: "Open in the editor", onPress: edit } : { label: "Open", onPress: open },
            ...(l.deleted ? [{ label: "Restore the file", onPress: () => void w.run("loop.restore", { project: projectKey, name: l.name }) }] : []),
            ...(l.latest ? [{ label: "Duplicate", onPress: () => setMode("duplicate") }] : []),
            { label: "Make default", onPress: makeDefault, disabled: !canDefault, note: isDefault ? "already default" : undefined },
            ...(canArchive ? [{ label: l.archived ? "Unarchive" : "Archive", onPress: archive }] : []),
            ...(canDelete ? [{ label: "Delete…", onPress: askDelete, danger: true }] : []),
          ]}
        />
      ) : null}
      {w.confirm}
      {mode === "duplicate" ? <Duplicate projectKey={projectKey} from={l.name} names={all.map((x) => x.name)} onDone={() => setMode(null)} /> : null}
      {mode === "delete" && !inUse ? (
        <View style={{ flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: 10, padding: 12, borderRadius: 8, borderWidth: 1, borderColor: c.statusDanger, backgroundColor: tint(c.statusDanger, "14") }}>
          <Text style={{ flexGrow: 1, flexShrink: 1, flexBasis: 240, fontSize: 13, color: c.foregroundMuted }}>
            <Text style={{ fontWeight: "700", color: c.foreground }}>Delete {l.name}?</Text> Its file is removed from {project.base_ref}. Its versions stay in Foundry, so tasks that ran on it keep their history.
          </Text>
          <Btn label="Cancel" onPress={() => setMode(null)} />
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
        </View>
      ) : null}
      {mode === "delete" && inUse ? (
        <View style={{ gap: 10, padding: 16, borderRadius: 12, borderWidth: 1, borderColor: c.statusWarning, backgroundColor: tint(c.statusWarning, "14") }}>
          <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
            <Text style={{ flex: 1, fontSize: 15, fontWeight: "600", color: c.foreground }}>
              <Text style={{ fontFamily: "monospace" }}>{l.name}</Text> is still in use
            </Text>
            <T mono size={11} style={{ color: c.statusWarning }}>LOOP_IN_USE</T>
          </View>
          <View style={{ gap: 2 }}>
            {inUse.running.length ? <T size={13}>• {inUse.running.join(", ")} {inUse.running.length === 1 ? "is" : "are"} running or waiting on you. {inUse.running.length === 1 ? "It" : "They"} can't move now: delete once {inUse.running.length === 1 ? "it finishes" : "they finish"}, or archive it.</T> : null}
            {inUse.upcoming.length ? <T size={13}>• {inUse.upcoming.join(", ")} {inUse.upcoming.length === 1 ? "is" : "are"} waiting and can move.</T> : null}
            {inUse.proposals.length ? <T size={13}>• {plural(inUse.proposals.length, "proposed task list")} name{inUse.proposals.length === 1 ? "s" : ""} it: change the loop on its feature's task list first.</T> : null}
          </View>
          {inUse.upcoming.length && !inUse.proposals.length ? (
            <View style={{ gap: 6 }}>
              <T size={13}>Move the ones not running to:</T>
              <Choice value={moveTo} onChange={setMoveTo} options={targets.map((n) => ({ value: n, label: n }))} />
            </View>
          ) : null}
          <View style={{ flexDirection: "row", flexWrap: "wrap", justifyContent: "flex-end", gap: 8 }}>
            <Btn label="Cancel" onPress={() => setMode(null)} />
            {!l.archived ? <Btn label="Archive instead" disabled={w.pending} onPress={() => void w.run("loop.archive", { project: projectKey, name: l.name }, () => setMode(null))} /> : null}
            {inUse.upcoming.length && !inUse.proposals.length ? (
              <Btn
                label={inUse.running.length ? `Move ${inUse.upcoming.length}` : `Move ${inUse.upcoming.length} and delete`}
                kind="primary"
                disabled={w.pending || act.pending}
                onPress={async () => {
                  // Only movable tasks are moved; the delete follows when nothing else holds the loop (BUGS L4).
                  const moved = await act.run("loop.move_tasks", { keys: inUse.upcoming, loop: moveTo });
                  if (!moved) return;
                  if (inUse.running.length) setInUse({ ...inUse, tasks: inUse.running, upcoming: [] });
                  else await w.run("loop.delete", { project: projectKey, name: l.name }, () => setMode(null));
                }}
              />
            ) : null}
          </View>
        </View>
      ) : null}
    </Card>
  );
}

/** A phone's bottom sheet of actions for one thing. */
function Sheet({ title, note, items, onClose }: { title: string; note?: string; items: { label: string; onPress: () => void; disabled?: boolean; note?: string; danger?: boolean }[]; onClose: () => void }) {
  const c = useColors();
  return (
    <Modal transparent visible animationType="slide" onRequestClose={onClose}>
      <Pressable accessibilityLabel="Close" onPress={onClose} style={{ flex: 1, backgroundColor: "rgba(5,6,8,0.55)" }} />
      <View accessibilityViewIsModal style={{ backgroundColor: c.surface1, borderTopWidth: 1, borderColor: c.border, borderTopLeftRadius: 16, borderTopRightRadius: 16, paddingTop: 8, paddingBottom: 28 }}>
        <View style={{ width: 36, height: 4, borderRadius: 2, backgroundColor: c.border, alignSelf: "center", marginTop: 4, marginBottom: 10 }} />
        <View style={{ paddingHorizontal: 16, paddingBottom: 10, gap: 6 }}>
          <T mono bold size={16}>{title}</T>
          {note ? <T muted size={12}>{note}</T> : null}
        </View>
        {items.map((x) => (
          <Pressable
            key={x.label}
            accessibilityRole="button"
            accessibilityState={{ disabled: !!x.disabled }}
            disabled={x.disabled}
            onPress={() => (onClose(), x.onPress())}
            style={{ flexDirection: "row", alignItems: "center", minHeight: 52, paddingHorizontal: 16, borderTopWidth: 1, borderColor: c.border }}
          >
            <Text style={{ flex: 1, fontSize: 15, color: x.disabled ? c.foregroundMuted : x.danger ? c.statusDanger : c.foreground }}>{x.label}</Text>
            {x.note ? <T muted size={12}>{x.note}</T> : null}
          </Pressable>
        ))}
      </View>
    </Modal>
  );
}

/** A free name like the one given: careful-2, careful-3… */
const freeName = (name: string, names: string[]) => {
  let k = 2;
  while (names.includes(`${name}-${k}`)) k++;
  return `${name}-${k}`;
};

/** Duplicate a loop as a draft under a new name, then open it; with `pickFrom`, the New loop card. */
function Duplicate({ projectKey, from, names, onDone, pickFrom }: { projectKey: string; from: string; names: string[]; onDone: () => void; pickFrom?: string[] }) {
  const act = useAct();
  const c = useColors();
  const [source, setSource] = useState(from);
  const [name, setName] = useState(`${from}-copy`);
  const bad = !/^[a-z0-9][a-z0-9-]*$/.test(name) ? "Use lower case letters, digits and dashes." : names.includes(name) ? `That name is taken. Try ${freeName(name, names)}.` : "";
  const field = (
    <View style={{ flexGrow: 1, flexShrink: 1, flexBasis: 200, gap: 4 }}>
      <Field value={name} onChange={setName} placeholder="careful" mono />
      {bad ? <T size={12} style={{ color: c.statusDanger }}>{bad}</T> : null}
    </View>
  );
  const buttons = (
    <>
      <Btn label="Cancel" onPress={onDone} />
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
    </>
  );
  if (!pickFrom)
    return (
      <View style={{ flexDirection: "row", flexWrap: "wrap", alignItems: "flex-start", gap: 8, padding: 12, borderRadius: 8, backgroundColor: c.surface2 }}>
        <T size={13} style={{ alignSelf: "center" }}>Duplicate {from} as a draft named</T>
        {field}
        {buttons}
      </View>
    );
  return (
    <Card style={{ borderColor: c.accent, borderRadius: 12, padding: 16, gap: 12 }}>
      <T bold size={15}>New loop, starting from</T>
      <Choice value={source} onChange={(v) => (setSource(v), setName(`${v}-copy`))} options={pickFrom.map((n) => ({ value: n, label: n }))} />
      <T size={13} bold>Name</T>
      <View style={{ flexDirection: "row", flexWrap: "wrap", alignItems: "flex-start", gap: 8 }}>
        {field}
        {buttons}
      </View>
      <T muted size={12}>A draft opens in the editor. Nothing changes for tasks until you publish it.</T>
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
            {v && (v.n > 1 || old) ? <Badge label={`v${v.n}${old ? " (not the latest)" : ""}`} tone={old ? "warning" : "muted"} /> : null}
            {g.read_only ? <Badge label="built-in, read only" tone="muted" /> : null}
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
          {/* One version has no history to show. */}
          {history.data && (history.data.versions.length > 1 || old) ? (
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
