// The loop editor (after LoopForge's): a palette and the step list on the left, the canvas in the middle,
// the selected step's properties on the right, and a YAML tab showing the same draft as text. Every change
// autosaves the draft; Publish asks which tasks waiting on older versions move to the new one.
import { useEffect, useRef, useState } from "react";
import { Pressable, Text, View } from "react-native";
import { KIND_LABEL, LoopCanvas, type Step } from "./canvas";
import { Badge, Btn, Card, Choice, ConfirmBtn, DiffLines, Field, go, Row, SCREEN, T, useAct, useColors, useFoundry } from "./kit";
import { useBaseWrite, useLoopQuery } from "./loops";

/** Step kinds the palette adds, with their starting fields. */
export const PALETTE: { kind: string; make: (steps: Step[]) => Step }[] = [
  { kind: "agent", make: (steps) => ({ kind: "agent", name: fresh(steps, "build") }) },
  { kind: "check", make: (steps) => ({ kind: "check", name: fresh(steps, "check") }) },
  { kind: "repro", make: (steps) => ({ kind: "repro", name: fresh(steps, "repro") }) },
  { kind: "page", make: (steps) => ({ kind: "page", name: fresh(steps, "pages") }) },
  { kind: "review", make: (steps) => ({ kind: "review", name: fresh(steps, "review"), back_to: lastAgent(steps), max_reworks: 1 }) },
  { kind: "human", make: (steps) => ({ kind: "human", name: fresh(steps, "sign-off"), back_to: lastAgent(steps), max_reworks: 1 }) },
];

function fresh(steps: Step[], base: string) {
  let name = base;
  for (let n = 2; steps.some((s) => s.name === name); n++) name = `${base}-${n}`;
  return name;
}
function lastAgent(steps: Step[]) {
  return [...steps].reverse().find((s) => s.kind === "agent")?.name;
}

/** Drop empty optional fields so the YAML stays as short as a hand-written one. */
function clean(s: Step): Step {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(s)) if (v !== undefined && v !== "" && !(typeof v === "number" && Number.isNaN(v))) out[k] = v;
  return out as unknown as Step;
}

interface Saved {
  yaml: string;
  steps: Step[] | null;
  errors: string[];
  located: { message: string; step: number | null }[];
}

export function Editor({ projectKey, name, baseVersionId, initialYaml, initialSteps, pinnedElsewhere, versions, onClose }: { projectKey: string; name: string; baseVersionId: number | null; initialYaml: string; initialSteps: Step[]; pinnedElsewhere: string[]; versions: { id: number; n: number }[]; onClose: () => void }) {
  const act = useAct();
  const [steps, setSteps] = useState<Step[]>(initialSteps);
  const [yaml, setYaml] = useState(initialYaml);
  const [base, setBaseState] = useState<number | null>(baseVersionId);
  // The autosave reads the base through a ref, so a rebase is saved with the new base.
  const baseRef = useRef<number | null>(baseVersionId);
  const setBase = (id: number | null) => ((baseRef.current = id), setBaseState(id));
  const [view, setView] = useState<"visual" | "yaml">("visual");
  const [selected, setSelected] = useState<number | null>(initialSteps.length ? 0 : null);
  const [saved, setSaved] = useState<Saved | null>(null);
  const [state, setState] = useState<"saved" | "saving" | "unsaved">("saved");
  const [publishing, setPublishing] = useState(false);
  const pending = useRef<{ steps?: Step[]; yaml?: string } | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  // A refused save keeps the change queued and says why, with Retry; it is not sent twice (BUGS UI8).
  const [saveError, setSaveError] = useState<string | null>(null);
  const [confirmClose, setConfirmClose] = useState(false);
  const live = useRef(true);
  /** Saves what is queued; false when the save was refused (the change stays queued). */
  const save = async (): Promise<boolean> => {
    const what = pending.current;
    pending.current = null;
    if (!what) return true;
    if (live.current) setState("saving");
    const args = { project: projectKey, name, base_version_id: baseRef.current, ...(what.steps ? { steps: what.steps.map(clean) } : { yaml: what.yaml }) };
    const r = await act.attempt("loop.draft_save", args);
    if (!live.current) return !r.error;
    if (r.error) {
      pending.current ??= what;
      setState("unsaved");
      setSaveError(`${r.error.code}: ${r.error.message}`);
      return false;
    }
    setSaveError(null);
    const res = r.result as Saved;
    setSaved(res);
    setState(pending.current ? "unsaved" : "saved");
    // Each view follows the other: the steps as YAML, or the YAML's steps when it parses.
    if (what.steps) setYaml(res.yaml);
    else if (res.steps) {
      const loaded = res.steps;
      setSteps(loaded);
      // A draft opens from its YAML: select its first step once the steps are known.
      setSelected((sel) => sel ?? (loaded.length ? 0 : null));
    }
    return true;
  };
  const queue = (what: { steps?: Step[]; yaml?: string }) => {
    pending.current = what;
    setState("unsaved");
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => void save(), 600);
  };
  useEffect(() => {
    // Check the draft as it opens.
    pending.current = { yaml: initialYaml };
    void save();
    return () => {
      // Leaving the editor (or the screen) saves a change still waiting for its timer.
      if (timer.current) clearTimeout(timer.current);
      live.current = false;
      if (pending.current) void save();
    };
  }, []);

  /** Close once everything is saved; a change that can't be saved is only dropped when you say so. */
  const close = async () => {
    if (timer.current) clearTimeout(timer.current);
    if (await save()) onClose();
    else setConfirmClose(true);
  };

  const edit = (next: Step[], sel: number | null = selected) => {
    setSteps(next);
    setSelected(sel);
    queue({ steps: next });
  };
  const setStep = (i: number, patch: Partial<Step>) => {
    const next = steps.map((s, n) => (n === i ? ({ ...s, ...patch } as Step) : s));
    // Renaming an agent step keeps the reviews that send back to it.
    const old = steps[i]!.name;
    if (patch.name !== undefined && patch.name !== old) next.forEach((s, n) => n !== i && s.back_to === old && (next[n] = { ...s, back_to: patch.name }));
    edit(next, i);
  };
  const add = (kind: string) => {
    const at = selected === null ? steps.length : selected + 1;
    const made = PALETTE.find((p) => p.kind === kind)!.make(steps.slice(0, at));
    edit([...steps.slice(0, at), made, ...steps.slice(at)], at);
  };
  const move = (i: number, by: number) => {
    const j = i + by;
    if (j < 0 || j >= steps.length) return;
    const next = [...steps];
    [next[i], next[j]] = [next[j]!, next[i]!];
    edit(next, j);
  };
  const remove = (i: number) => edit(steps.filter((_, n) => n !== i), steps.length > 1 ? Math.max(0, i - 1) : null);

  const errorsByStep: Record<number, string[]> = {};
  for (const e of saved?.located ?? []) if (e.step !== null) (errorsByStep[e.step] ??= []).push(e.message);
  const valid = saved ? !saved.errors.length : false;
  const sel = selected !== null ? steps[selected] : undefined;

  const problems = saved?.errors.length ?? 0;
  return (
    <View style={{ gap: 14 }}>
      <Row wrap>
        <T mono bold size={20}>{name}</T>
        <Badge label="editing" tone="warning" />
        <View style={{ flexGrow: 1 }} />
        <Choice value={view} onChange={setView} options={[{ value: "visual", label: "Canvas" }, { value: "yaml", label: "YAML" }]} />
      </Row>
      <Card style={{ paddingVertical: 10, paddingHorizontal: 14 }}>
        <Row wrap>
          <Badge label={base ? `draft · based on v${baseLabel(base)}` : "draft · new loop"} tone="warning" />
          <T muted size={12}>{state === "saving" ? "Saving…" : state === "unsaved" ? "Unsaved changes" : "Draft saved"}</T>
          {problems ? <Badge label={`${problems} problem${problems === 1 ? "" : "s"}`} tone="danger" /> : saved ? <Badge label="valid" tone="success" /> : null}
          <View style={{ flexGrow: 1 }} />
          <Btn label="Close editor" disabled={state === "saving"} onPress={() => void close()} />
          <ConfirmBtn
            label="Discard draft"
            question={base ? `Discard every unpublished change to ${name}? The published version stays.` : `Discard ${name}? It was never published, so the whole loop goes.`}
            confirmLabel="Yes, discard"
            onConfirm={async () => {
              if (await act.run("loop.draft_discard", { project: projectKey, name })) (base ? onClose() : go(SCREEN.loops, { project: projectKey }));
            }}
          />
          <Btn label="Publish" kind="primary" disabled={!valid || state !== "saved"} onPress={() => setPublishing(true)} />
        </Row>
        {/* Why Publish is greyed out. */}
        {problems ? <T muted size={12} style={{ textAlign: "right" }}>Fix the problem{problems === 1 ? "" : "s"} to publish.</T> : null}
        {saveError ? (
          <Card tone="danger">
            <T size={13}>Your last change wasn't saved: {saveError}</T>
            <Row wrap>
              <Btn label="Retry save" onPress={() => void save()} />
              {confirmClose ? <Btn label="Close and lose it" kind="danger" onPress={onClose} /> : null}
              {confirmClose ? <Btn label="Keep editing" onPress={() => setConfirmClose(false)} /> : null}
            </Row>
          </Card>
        ) : null}
        {saved?.located.filter((e) => e.step === null).map((e) => <T key={e.message} size={12}>⚠ {e.message}</T>)}
      </Card>
      {publishing ? <Publish projectKey={projectKey} name={name} base={base} pinnedElsewhere={pinnedElsewhere} onRebase={(id) => (setBase(id), queue({ steps }))} onDone={() => setPublishing(false)} onPublished={onClose} /> : null}
      {view === "visual" ? (
        <>
          <LoopCanvas steps={steps} selected={selected} onSelect={setSelected} errors={errorsByStep} />
          <View style={{ flexDirection: "row", gap: 20, alignItems: "flex-start", flexWrap: "wrap" }}>
            <View style={{ flexGrow: 1, flexShrink: 1, flexBasis: 280, maxWidth: 340, gap: 14 }}>
              <Card style={{ padding: 14, gap: 10 }}>
                <Label>Add a step</Label>
                <Row wrap gap={6}>
                  {PALETTE.map((p) => (
                    <Btn key={p.kind} label={`+ ${KIND_LABEL[p.kind]}`} onPress={() => add(p.kind)} />
                  ))}
                </Row>
                <T muted size={12}>A new step goes after the selected one.</T>
              </Card>
              <Card style={{ paddingVertical: 10, paddingHorizontal: 6, gap: 2 }}>
                <View style={{ paddingHorizontal: 8, paddingBottom: 6 }}><Label>Steps</Label></View>
                {steps.map((s, i) => (
                  <StepItem key={`${i}-${s.name}`} s={s} i={i} last={i === steps.length - 1} selected={i === selected} errors={errorsByStep[i]} onSelect={() => setSelected(i)} onUp={() => move(i, -1)} onDown={() => move(i, 1)} onRemove={() => remove(i)} />
                ))}
                {!steps.length ? <T muted size={13}>No steps yet: add an agent first.</T> : null}
              </Card>
            </View>
            <View style={{ flexGrow: 3, flexShrink: 1, flexBasis: 360, minWidth: 0 }}>{sel ? <Properties key={selected} step={sel} steps={steps} i={selected!} errors={errorsByStep[selected!] ?? []} onChange={(patch) => setStep(selected!, patch)} /> : <T muted>Select a step to edit it.</T>}</View>
          </View>
        </>
      ) : (
        <Card>
          <T muted size={12}>The draft as it will be written to .foundry/loops/{name}.yaml. Changes here show on the canvas once they parse.</T>
          <Field value={yaml} onChange={(t) => (setYaml(t), queue({ yaml: t }))} multiline mono />
          {saved?.errors.map((e) => <T key={e} size={12}>⚠ {e}</T>)}
        </Card>
      )}
    </View>
  );

  function baseLabel(id: number) {
    return versions.find((v) => v.id === id)?.n ?? "?";
  }
}

function Label({ children }: { children: React.ReactNode }) {
  return <T muted bold size={11} style={{ textTransform: "uppercase", letterSpacing: 0.6 }}>{children}</T>;
}

/** One row of the step list: tap the name to select it; move it up or down, or remove it. */
function StepItem({ s, i, last, selected, errors, onSelect, onUp, onDown, onRemove }: { s: Step; i: number; last: boolean; selected: boolean; errors?: string[]; onSelect: () => void; onUp: () => void; onDown: () => void; onRemove: () => void }) {
  const c = useColors();
  return (
    <View style={{ flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: 4, paddingVertical: 4, paddingHorizontal: 8, borderRadius: 6, backgroundColor: selected ? c.surface2 : "transparent", borderLeftWidth: 2, borderLeftColor: selected ? c.accent : "transparent" }}>
      <Pressable accessibilityRole="button" accessibilityState={{ selected }} accessibilityLabel={`Select ${s.name}`} onPress={onSelect} style={{ flexGrow: 1, flexShrink: 1, flexDirection: "row", alignItems: "center", gap: 6, minHeight: 32 }}>
        <Text style={{ color: c.foreground, fontSize: 13, fontWeight: selected ? "600" : "400" }}>{`${i + 1}. ${s.name}`}</Text>
        {errors?.length ? <Text accessibilityLabel="has a problem" style={{ color: c.statusDanger }}>⚠</Text> : null}
        <Text style={{ color: c.foregroundMuted, fontSize: 11 }}>{KIND_LABEL[s.kind] ?? s.kind}</Text>
      </Pressable>
      <Btn label="↑" a11yLabel={`Move ${s.name} up`} disabled={i === 0} onPress={onUp} />
      <Btn label="↓" a11yLabel={`Move ${s.name} down`} disabled={last} onPress={onDown} />
      <ConfirmBtn label="✕" kind="secondary" a11yLabel={`Remove ${s.name}`} question={`Remove ${s.name} from the draft?`} confirmLabel="Yes, remove it" onConfirm={onRemove} />
    </View>
  );
}

function NumberField({ label, value, onChange, hint }: { label: string; value: number | undefined; onChange: (v: number | undefined) => void; hint?: string }) {
  const [text, setText] = useState(value === undefined ? "" : String(value));
  return (
    <Prop label={label} hint={hint}>
      <Field
        value={text}
        onChange={(t) => {
          setText(t);
          const n = t.trim() === "" ? undefined : Number(t);
          if (n === undefined || (Number.isInteger(n) && n >= 0)) onChange(n);
        }}
        placeholder="default"
      />
    </Prop>
  );
}

function Prop({ label, hint, children }: { label: string; hint?: string; children: React.ReactNode }) {
  return (
    <View style={{ gap: 4 }}>
      <T muted size={12}>{label}</T>
      {children}
      {hint ? <T muted size={11}>{hint}</T> : null}
    </View>
  );
}

function ListField({ label, value, onChange, hint, placeholder }: { label: string; value: string[] | undefined; onChange: (v: string[] | undefined) => void; hint?: string; placeholder?: string }) {
  const [text, setText] = useState((value ?? []).join(", "));
  return (
    <Prop label={label} hint={hint}>
      <Field value={text} onChange={(t) => (setText(t), onChange(t.trim() ? t.split(",").map((x) => x.trim()).filter(Boolean) : undefined))} placeholder={placeholder} mono />
    </Prop>
  );
}

/** The selected step's fields, as the loop file has them. */
function Properties({ step, steps, i, errors, onChange }: { step: Step; steps: Step[]; i: number; errors: string[]; onChange: (patch: Partial<Step>) => void }) {
  const agents = steps.slice(0, i).filter((s) => s.kind === "agent").map((s) => s.name);
  const [name, setName] = useState(step.name);
  const [prompt, setPrompt] = useState(step.prompt ?? "");
  const checkMode = step.scripts === undefined ? "all" : step.scripts.length ? "listed" : "none";
  return (
    <Card tone={errors.length ? "danger" : undefined} style={{ padding: 16, gap: 14 }}>
      <Row wrap>
        <T bold size={15}>{`${i + 1}. ${step.name}`}</T>
        <T muted size={13}>{KIND_LABEL[step.kind] ?? step.kind}</T>
      </Row>
      {errors.length ? (
        <Card tone="danger" style={{ gap: 4 }}>
          {errors.map((e) => <T key={e} size={13}>⚠ {e}</T>)}
        </Card>
      ) : null}
      <Prop label="Name" hint="Lower case words; reviews name the step they send back to.">
        <Field value={name} onChange={(t) => (setName(t), onChange({ name: t }))} mono />
      </Prop>
      {(step.kind === "agent" && steps.findIndex((x) => x.kind === "agent") === i) || step.kind === "review" ? (
        <ProfilePick value={step.profile} role={step.kind === "agent" ? "builder" : "reviewer"} onChange={(v) => onChange({ profile: v })} />
      ) : null}
      {step.kind === "human" ? (
        <Prop label="Prompt: what you check before signing off (shown on the sign-off card)">
          <Field value={prompt} onChange={(t) => (setPrompt(t), onChange({ prompt: t || undefined }))} multiline />
        </Prop>
      ) : null}
      {step.kind === "agent" || step.kind === "review" ? (
        <Prop label={step.kind === "agent" ? "Prompt: the work domain the builder gets on top of the task" : "Prompt: what the reviewer checks besides the task"}>
          <Field value={prompt} onChange={(t) => (setPrompt(t), onChange({ prompt: t || undefined }))} multiline />
        </Prop>
      ) : null}
      {step.kind === "check" ? (
        <>
          <Prop label="Scripts it runs, from paseo.json (the task's own checks always run too)">
            <Choice
              value={checkMode}
              onChange={(m) => onChange({ scripts: m === "all" ? undefined : m === "none" ? [] : step.scripts?.length ? step.scripts : ["test"] })}
              options={[
                { value: "all", label: "Every script" },
                { value: "listed", label: "These scripts" },
                { value: "none", label: "None" },
              ]}
            />
          </Prop>
          {checkMode === "listed" ? <ListField key="scripts" label="Script names" value={step.scripts} onChange={(v) => onChange({ scripts: v ?? [] })} placeholder="test, lint" /> : null}
          <ListField label="Only when the change touches (paths, optional)" value={step.paths} onChange={(v) => onChange({ paths: v })} placeholder="src/, package.json" />
        </>
      ) : null}
      {step.kind === "repro" ? (
        <Prop label="Test script" hint="Left empty: the task's repro script, else its first check, else test.">
          <Field value={step.script ?? ""} onChange={(t) => onChange({ script: t || undefined })} placeholder="test" mono />
        </Prop>
      ) : null}
      {step.kind === "page" ? (
        <>
          <Prop label="Service" hint="The paseo.json service to start. Left empty: the only one.">
            <Field value={step.service ?? ""} onChange={(t) => onChange({ service: t || undefined })} placeholder="web" mono />
          </Prop>
          <Prop label="Page check script" hint="Left empty: page-check.">
            <Field value={step.script ?? ""} onChange={(t) => onChange({ script: t || undefined })} placeholder="page-check" mono />
          </Prop>
        </>
      ) : null}
      {["check", "repro", "page"].includes(step.kind) ? (
        <>
          <NumberField label="On failure: fix rounds before it comes to you" value={step.max_fix_rounds} onChange={(v) => onChange({ max_fix_rounds: v })} hint="Each round sends the failing output back to the builder. Empty: the project's setting." />
          <NumberField label="Timeout (minutes)" value={step.timeout_minutes} onChange={(v) => onChange({ timeout_minutes: v })} />
        </>
      ) : null}
      {step.kind === "review" || step.kind === "human" ? (
        <>
          <Prop label={step.kind === "review" ? "On rework, send back to" : "On reject, send back to"}>
            {agents.length ? <Choice value={step.back_to ?? ""} onChange={(v) => onChange({ back_to: v || undefined })} options={[{ value: "", label: "nowhere (comes to you)" }, ...agents.map((a) => ({ value: a, label: a }))]} /> : <T size={12}>Add an agent step before this one.</T>}
          </Prop>
          <NumberField label="Max reworks" value={step.max_reworks} onChange={(v) => onChange({ max_reworks: v })} />
        </>
      ) : null}
    </Card>
  );
}

/**
 * Publish: a note, and which tasks waiting on an older version move to the new one (none by default).
 * A stale draft shows what changed on base and can be rebased onto the latest version.
 */
function Publish({ projectKey, name, base, pinnedElsewhere, onRebase, onDone, onPublished }: { projectKey: string; name: string; base: number | null; pinnedElsewhere: string[]; onRebase: (id: number) => void; onDone: () => void; onPublished: () => void }) {
  const w = useBaseWrite();
  const [note, setNote] = useState("");
  const [move, setMove] = useState<string[]>([]);
  const [stale, setStale] = useState<{ id: number; n: number } | null>(null);
  const [result, setResult] = useState<any>(null);
  const diff = useLoopQuery<{ diff: string }>("loop.diff", { project: projectKey, name, from: base ?? 0, to: stale?.id ?? 0 }, !!stale && !!base, { immutable: true });
  if (result)
    return (
      <Card>
        {result.pr ? <T size={13}>Opened PR #{result.pr.number} ({result.pr.url}). The new version is used once it merges and this machine's base has it; the tasks you picked move then.</T> : <T size={13}>Published {name} v{result.version?.n ?? ""}{move.length ? `; ${move.join(", ")} moved to it` : ""}.</T>}
        <Row>
          <Btn label="Done" kind="primary" onPress={onPublished} />
        </Row>
      </Card>
    );
  return (
    <Card>
      <T bold>Publish {name}</T>
      <Prop label="What changed (shown in its history and the commit)">
        <Field value={note} onChange={setNote} placeholder="Two reworks before it comes to me" />
      </Prop>
      {pinnedElsewhere.length ? (
        <Prop label="Tasks waiting on an older version stay on it unless you tick them. Running tasks always finish on the version they started with.">
          <Row wrap>
            {pinnedElsewhere.map((k) => (
              <Btn key={k} label={`${move.includes(k) ? "☑" : "☐"} ${k}`} onPress={() => setMove(move.includes(k) ? move.filter((x) => x !== k) : [...move, k])} />
            ))}
            <Btn label={move.length === pinnedElsewhere.length ? "Untick all" : "Tick all"} onPress={() => setMove(move.length === pinnedElsewhere.length ? [] : pinnedElsewhere)} />
          </Row>
        </Prop>
      ) : (
        <T muted size={12}>No tasks are waiting on an older version.</T>
      )}
      {stale ? (
        <>
          <Badge label="LOOP_STALE" tone="danger" />
          <T size={13}>{name} changed on base since your draft started (now v{stale.n}). Here's what changed there; rebase your draft on v{stale.n} to publish over it.</T>
          {diff.data?.diff ? <DiffLines diff={diff.data.diff} /> : null}
          <Row>
            <Btn label={`Rebase draft on v${stale.n}`} onPress={() => (onRebase(stale.id), setStale(null))} />
          </Row>
        </>
      ) : null}
      {w.confirm}
      <Row>
        <Btn
          label="Publish"
          kind="primary"
          disabled={w.pending || !!stale}
          onPress={() =>
            void w.run("loop.publish", { project: projectKey, name, base_version_id: base, note, move }, setResult, (e) => {
              if (e.code !== "LOOP_STALE") return false;
              const cur = (e.details as any)?.current;
              if (cur) setStale(cur);
              return !!cur;
            })
          }
        />
        <Btn label="Cancel" onPress={onDone} />
      </Row>
    </Card>
  );
}

/** The Paseo profile a step's agent runs on: the role's own (foundry-builder or foundry-reviewer) by default. */
function ProfilePick({ value, role, onChange }: { value: string | undefined; role: "builder" | "reviewer"; onChange: (v: string | undefined) => void }) {
  const s = useFoundry().data;
  const profiles: { id: string; name: string; provider: string; model: string | null }[] = s?.setup?.profiles ?? [];
  const known = !value || profiles.some((p) => p.id === value);
  return (
    <Prop label="Paseo profile (executor and model)" hint={known ? `Empty: foundry-${role}. A task's own profile wins.` : `No Paseo profile "${value}" on this daemon: the step would run on foundry-${role}.`}>
      <Choice value={value ?? ""} onChange={(v) => onChange(v || undefined)} options={[{ value: "", label: `foundry-${role}` }, ...profiles.filter((p) => p.id !== `foundry-${role}`).map((p) => ({ value: p.id, label: `${p.name}${p.model ? ` (${p.model})` : ""}` })), ...(known ? [] : [{ value: value!, label: `${value} (missing)` }])]} />
    </Prop>
  );
}
