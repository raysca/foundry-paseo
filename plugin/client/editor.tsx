// The loop editor: a status bar, the canvas, then "Add a step" and the step list on the left and the selected
// step's properties on the right, with a YAML view of the same draft. Every change autosaves the draft;
// Publish asks which tasks waiting on older versions move to the new one. On a phone: a step list, a
// screen per step, and Publish at the bottom.
import { useEffect, useRef, useState } from "react";
import { Icon } from "@getpaseo/plugin/client/ui";
import { Linking, Pressable, Text, View, useWindowDimensions } from "react-native";
import { KindIcon, KIND_LABEL, LoopCanvas, stepSummary, type Step } from "./canvas";
import { Badge, Btn, Card, Choice, DiffLines, Field, go, Row, SCREEN, T, tint, useAct, useColors, useFoundry } from "./kit";
import { IconLine, Sheet, useBaseWrite, useLoopQuery } from "./loops";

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

/** "WEB-7", "WEB-7 and WEB-8", "WEB-7, WEB-8 and WEB-9". */
const andList = (xs: string[]) => (xs.length < 2 ? xs.join("") : `${xs.slice(0, -1).join(", ")} and ${xs[xs.length - 1]}`);

export function Editor({ projectKey, projectName, baseRef, name, baseVersionId, initialYaml, initialSteps, waiting, running, versions, onClose }: { projectKey: string; projectName: string; baseRef: string; name: string; baseVersionId: number | null; initialYaml: string; initialSteps: Step[]; waiting: { key: string; n: number }[]; running: string[]; versions: { id: number; n: number }[]; onClose: () => void }) {
  const act = useAct();
  const c = useColors();
  const phone = useWindowDimensions().width < 600;
  const [steps, setSteps] = useState<Step[]>(initialSteps);
  const [yaml, setYaml] = useState(initialYaml);
  const [base, setBaseState] = useState<number | null>(baseVersionId);
  // The autosave reads the base through a ref, so a rebase is saved with the new base.
  const baseRef_ = useRef<number | null>(baseVersionId);
  const setBase = (id: number | null) => ((baseRef_.current = id), setBaseState(id));
  const [latestN, setLatestN] = useState(Math.max(0, ...versions.map((v) => v.n)));
  const [view, setView] = useState<"visual" | "yaml">("visual");
  const [selected, setSelected] = useState<number | null>(initialSteps.length ? 0 : null);
  const [saved, setSaved] = useState<Saved | null>(null);
  const [state, setState] = useState<"saved" | "saving" | "unsaved">("saved");
  const [publishing, setPublishing] = useState(false);
  const [discarding, setDiscarding] = useState(false);
  const [removing, setRemoving] = useState<number | null>(null);
  // Phone only: the step whose screen is open, the actions sheet, the palette at the end of the list.
  const [open, setOpen] = useState<number | null>(null);
  const [sheet, setSheet] = useState(false);
  const [adding, setAdding] = useState(false);
  const pending = useRef<{ steps?: Step[]; yaml?: string } | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  // A refused save keeps the change queued and says why, with Retry; it is not sent twice (BUGS UI8).
  const [saveError, setSaveError] = useState<string | null>(null);
  const live = useRef(true);
  /** Saves what is queued; false when the save was refused (the change stays queued). */
  const save = async (): Promise<boolean> => {
    const what = pending.current;
    pending.current = null;
    if (!what) return true;
    if (live.current) setState("saving");
    const args = { project: projectKey, name, base_version_id: baseRef_.current, ...(what.steps ? { steps: what.steps.map(clean) } : { yaml: what.yaml }) };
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

  /** Close once everything is saved; a change that can't be saved stays with the save-refused alert. */
  const close = async () => {
    if (timer.current) clearTimeout(timer.current);
    if (await save()) onClose();
  };
  const discard = async () => {
    if (await act.run("loop.draft_discard", { project: projectKey, name })) (base ? onClose() : go(SCREEN.loops, { project: projectKey }));
  };

  const edit = (next: Step[], sel: number | null = selected) => {
    setSteps(next);
    setSelected(sel);
    setRemoving(null);
    queue({ steps: next });
  };
  const setStep = (i: number, patch: Partial<Step>) => {
    const next = steps.map((s, n) => (n === i ? ({ ...s, ...patch } as Step) : s));
    // Renaming an agent step keeps the reviews that send back to it.
    const old = steps[i]!.name;
    if (patch.name !== undefined && patch.name !== old) next.forEach((s, n) => n !== i && s.back_to === old && (next[n] = { ...s, back_to: patch.name }));
    edit(next, i);
  };
  const add = (kind: string, at = selected === null ? steps.length : selected + 1) => {
    const made = PALETTE.find((p) => p.kind === kind)!.make(steps.slice(0, at));
    edit([...steps.slice(0, at), made, ...steps.slice(at)], at);
    return at;
  };
  const move = (i: number, by: number) => {
    const j = i + by;
    if (j < 0 || j >= steps.length) return;
    const next = [...steps];
    [next[i], next[j]] = [next[j]!, next[i]!];
    edit(next, j);
    if (open !== null) setOpen(j);
  };
  const remove = (i: number) => edit(steps.filter((_, n) => n !== i), steps.length > 1 ? Math.max(0, i - 1) : null);

  const errorsByStep: Record<number, string[]> = {};
  for (const e of saved?.located ?? []) if (e.step !== null) (errorsByStep[e.step] ??= []).push(e.message);
  const valid = saved ? !saved.errors.length : false;
  const sel = selected !== null ? steps[selected] : undefined;
  const problems = saved?.errors.length ?? 0;
  const baseN = base ? (versions.find((v) => v.id === base)?.n ?? "?") : null;
  const stateText = state === "saving" ? "Saving…" : state === "unsaved" ? "Unsaved changes" : "Draft saved";
  const problemBadge = problems ? <IconLine icon="TriangleAlert" color={c.statusDanger}><Badge label={`${problems} problem${problems === 1 ? "" : "s"}`} tone="danger" /></IconLine> : null;
  const draftBadge = <Badge label={baseN ? `draft · based on v${baseN}` : "draft · new loop"} tone="warning" />;
  const canPublish = valid && state === "saved";
  const publishHint = problems ? `Fix ${phone ? `${problems} ` : "the "}problem${problems === 1 ? "" : "s"} to publish.` : null;

  const alerts = (
    <>
      {saveError ? (
        <Alert title="Your last change wasn't saved">
          <T mono size={12} muted>{saveError}</T>
          <Row wrap>
            <Btn label="Retry save" icon="RotateCcw" kind="primary" onPress={() => void save()} />
            <Btn label="Keep editing" icon="Pencil" onPress={() => setSaveError(null)} />
            <Btn label="Close and lose it" icon="Trash2" kind="dangerText" onPress={onClose} />
          </Row>
        </Alert>
      ) : null}
      {discarding ? (
        <Alert title="Discard this draft?">
          <T size={13}>{baseN ? `Your changes since v${baseN} are lost. v${baseN} stays as it is.` : `${name} was never published, so the whole loop goes.`}</T>
          <View style={{ flexDirection: "row", gap: 8, justifyContent: "flex-end" }}>
            <Btn label="Keep it" onPress={() => setDiscarding(false)} />
            <Btn label="Discard" icon="Trash2" kind="danger" onPress={() => void discard()} />
          </View>
        </Alert>
      ) : null}
      {saved?.located.filter((e) => e.step === null).map((e) => <IconLine key={e.message} icon="TriangleAlert" color={c.statusDanger} size={12}><T size={12} style={{ color: c.statusDanger }}>{e.message}</T></IconLine>)}
      {publishing ? (
        <Publish
          projectKey={projectKey}
          name={name}
          base={base}
          next={latestN + 1}
          baseRef={baseRef}
          waiting={waiting}
          running={running}
          onRebase={(v) => (setBase(v.id), setLatestN(v.n), queue({ steps }))}
          onDone={() => setPublishing(false)}
          onPublished={onClose}
        />
      ) : null}
    </>
  );

  const yamlCard = (
    <Card style={{ padding: 16, gap: 10, borderRadius: 12 }}>
      <Row>
        <View style={{ flexGrow: 1 }}>
          <Label>YAML</Label>
        </View>
        {problemBadge}
      </Row>
      <T muted size={12}>The draft as it will be written to .foundry/loops/{name}.yaml. Edits show on the canvas once they parse.</T>
      <Field value={yaml} onChange={(t) => (setYaml(t), queue({ yaml: t }))} multiline mono />
      {saved?.errors.map((e) => <IconLine key={e} icon="TriangleAlert" color={c.statusDanger} size={12}><T size={12} style={{ color: c.statusDanger }}>{e}</T></IconLine>)}
    </Card>
  );

  if (phone) {
    const step = open !== null ? steps[open] : undefined;
    if (step && open !== null && view === "visual")
      return (
        <View>
          <TopBar title={`${open + 1}. ${step.name}`} sub={state === "saved" ? "Saved" : stateText} back="Back to steps" onBack={() => setOpen(null)} />
          <View style={{ flexDirection: "row", alignItems: "center", gap: 4, paddingVertical: 4, paddingLeft: 16, paddingRight: 8, borderBottomWidth: 1, borderColor: c.border }}>
            <KindIcon kind={step.kind} size={14} />
            <T muted size={13} style={{ flex: 1 }}>{`${KIND_LABEL[step.kind] ?? step.kind} · step ${open + 1} of ${steps.length}`}</T>
            <IconBtn icon="ArrowUp" a11y="Move this step up" disabled={open === 0} onPress={() => move(open, -1)} big />
            <IconBtn icon="ChevronLeft" a11y={open ? `Previous step: ${steps[open - 1]!.name}` : "Previous step"} disabled={open === 0} onPress={() => (setOpen(open - 1), setSelected(open - 1))} big />
            <IconBtn icon="ChevronRight" a11y={open < steps.length - 1 ? `Next step: ${steps[open + 1]!.name}` : "Next step"} disabled={open === steps.length - 1} onPress={() => (setOpen(open + 1), setSelected(open + 1))} big />
          </View>
          <View style={{ padding: 16, gap: 16 }}>
            {errorsByStep[open]?.length ? <ErrBox errors={errorsByStep[open]!} /> : null}
            <StepFields key={`${open}-${steps.length}`} step={step} steps={steps} i={open} phone onChange={(patch) => setStep(open, patch)} />
          </View>
          <Footer>
            {removing === open ? (
              <View style={{ gap: 8 }}>
                <T size={13}>{`Remove ${step.name} from the draft?`}</T>
                <Row>
                  <Btn label="Yes, remove it" icon="Trash2" kind="danger" onPress={() => (remove(open), setOpen(null))} />
                  <Btn label="Keep it" onPress={() => setRemoving(null)} />
                </Row>
              </View>
            ) : (
              <View style={{ flexDirection: "row", gap: 8 }}>
                <View style={{ flex: 1 }}>
                  <Btn label="Remove" icon="Trash2" kind="dangerText" a11yLabel={`Remove ${step.name}`} onPress={() => setRemoving(open)} />
                </View>
                <View style={{ flex: 2 }}>
                  <Btn label="Done" icon="Check" kind="primary" onPress={() => setOpen(null)} />
                </View>
              </View>
            )}
          </Footer>
        </View>
      );
    return (
      <View>
        <TopBar title={`Editing ${name}`} sub={`${projectName} · loops`} back="Close editor" onBack={() => void close()} more={() => setSheet(true)} />
        <View style={{ flexDirection: "row", alignItems: "center", gap: 8, paddingVertical: 10, paddingHorizontal: 16, borderBottomWidth: 1, borderColor: c.border }}>
          {draftBadge}
          <T muted size={12} style={{ flex: 1 }}>{stateText}</T>
          {problemBadge}
        </View>
        <View style={{ paddingVertical: 14, paddingHorizontal: 16, gap: 10 }}>
          {alerts}
          {view === "yaml" ? (
            yamlCard
          ) : (
            <View>
              {steps.map((s, i) => {
                const bad = errorsByStep[i]?.[0];
                return (
                  <View key={`${i}-${s.name}`} style={{ flexDirection: "row", gap: 12, alignItems: "stretch" }}>
                    <View style={{ width: 20, alignItems: "center" }}>
                      <View style={{ width: 20, height: 20, borderRadius: 10, borderWidth: 1, borderColor: c.border, backgroundColor: c.surface2, alignItems: "center", justifyContent: "center" }}>
                        <KindIcon kind={s.kind} />
                      </View>
                      {i < steps.length - 1 ? <View style={{ flex: 1, width: 1, minHeight: 8, backgroundColor: c.border }} /> : null}
                    </View>
                    <Pressable
                      accessibilityRole="button"
                      accessibilityLabel={`Step ${i + 1}: ${s.name}${bad ? ", has a problem" : ""}`}
                      onPress={() => (setOpen(i), setSelected(i), setRemoving(null))}
                      style={{ flex: 1, flexDirection: "row", alignItems: "center", gap: 8, borderWidth: 1, borderColor: bad ? c.statusDanger : c.border, borderRadius: 10, backgroundColor: c.surface1, paddingVertical: 10, paddingHorizontal: 12, marginBottom: 8, minHeight: 44 }}
                    >
                      <View style={{ flex: 1, gap: 2 }}>
                        <Text style={{ color: c.foreground, fontSize: 14, fontWeight: "600" }}>
                          {`${i + 1}. ${s.name} `}
                          <Text style={{ color: c.foregroundMuted, fontSize: 11, fontWeight: "400" }}>{KIND_LABEL[s.kind] ?? s.kind}</Text>
                        </Text>
                        {bad ? (
                          <IconLine icon="TriangleAlert" color={c.statusDanger} size={11}><T mono size={11} style={{ color: c.statusDanger }}>{bad}</T></IconLine>
                        ) : (
                          <T mono size={11} style={{ color: c.foregroundMuted }}>{stepSummary(s)}</T>
                        )}
                      </View>
                      <Icon name="ChevronRight" size={18} color={c.foregroundMuted} />
                    </Pressable>
                  </View>
                );
              })}
              {!steps.length ? <T muted size={13}>No steps yet: add an agent first.</T> : null}
              {adding ? (
                <Card style={{ padding: 14, gap: 10, borderRadius: 12 }}>
                  <Label>Add a step at the end</Label>
                  <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6 }}>
                    {PALETTE.map((p) => <AddChip key={p.kind} kind={p.kind} onPress={() => { const at = add(p.kind, steps.length); setAdding(false); setOpen(at); }} />)}
                  </View>
                  <Row>
                    <Btn label="Cancel" onPress={() => setAdding(false)} />
                  </Row>
                </Card>
              ) : (
                <Pressable accessibilityRole="button" onPress={() => setAdding(true)} style={{ minHeight: 48, borderRadius: 10, borderWidth: 1, borderStyle: "dashed", borderColor: c.border, flexDirection: "row", gap: 6, alignItems: "center", justifyContent: "center" }}>
                  <Icon name="Plus" size={16} color={c.foregroundMuted} />
                  <Text style={{ color: c.foregroundMuted, fontSize: 15, fontWeight: "500" }}>Add a step at the end</Text>
                </Pressable>
              )}
            </View>
          )}
        </View>
        {/* ponytail: at the end of the screen, not pinned; the screen scrolls in Paseo's own view. */}
        <Footer>
          <Btn label="Publish" icon="Rocket" kind="primary" disabled={!canPublish} onPress={() => setPublishing(true)} />
          {publishHint ? <T muted size={12} style={{ textAlign: "center" }}>{publishHint}</T> : null}
        </Footer>
        {sheet ? (
          <Sheet
            title={name}
            onClose={() => setSheet(false)}
            items={[
              { label: view === "visual" ? "YAML view" : "Steps view", icon: view === "visual" ? "FileCode" : "ListOrdered", onPress: () => setView(view === "visual" ? "yaml" : "visual") },
              { label: "Discard draft", icon: "Trash2", danger: true, onPress: () => setDiscarding(true) },
              { label: "Close editor", icon: "X", onPress: () => void close() },
            ]}
          />
        ) : null}
      </View>
    );
  }

  return (
    <View style={{ gap: 14 }}>
      <Row wrap>
        <Icon name="Pencil" size={16} color={c.accent} />
        <T mono bold size={20}>{name}</T>
        <Badge label="editing" tone="info" />
        <View style={{ flexGrow: 1 }} />
        <Choice value={view} onChange={setView} options={[{ value: "visual", label: "Canvas" }, { value: "yaml", label: "YAML" }]} />
      </Row>
      <Card style={{ paddingVertical: 10, paddingHorizontal: 14, borderRadius: 12 }}>
        <Row wrap gap={10}>
          {draftBadge}
          <View style={{ flexDirection: "row", alignItems: "center", gap: 4 }}>
            {state === "saved" ? <Icon name="Check" size={12} color={c.statusSuccess} /> : null}
            <T muted size={12} style={{ color: state === "saved" ? c.foregroundMuted : c.statusWarning }}>{stateText}</T>
          </View>
          {problemBadge}
          <View style={{ flexGrow: 1 }} />
          <Btn label="Close editor" icon="X" disabled={state === "saving"} onPress={() => void close()} />
          <Btn label="Discard draft" icon="Trash2" kind="dangerText" onPress={() => setDiscarding(true)} />
          <Btn label="Publish" icon="Rocket" kind="primary" disabled={!canPublish} onPress={() => setPublishing(true)} />
        </Row>
        {/* Why Publish is greyed out. */}
        {publishHint ? <T muted size={12} style={{ textAlign: "right" }}>{publishHint}</T> : null}
      </Card>
      {alerts}
      {view === "visual" ? (
        <>
          <LoopCanvas steps={steps} selected={selected} onSelect={setSelected} errors={errorsByStep} />
          <View style={{ flexDirection: "row", gap: 20, alignItems: "flex-start", flexWrap: "wrap" }}>
            <View style={{ flexGrow: 1, flexShrink: 1, flexBasis: 280, maxWidth: 320, gap: 14 }}>
              <Card style={{ padding: 14, gap: 10, borderRadius: 12 }}>
                <Label>Add a step</Label>
                <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6 }}>
                  {PALETTE.map((p) => <AddChip key={p.kind} kind={p.kind} onPress={() => void add(p.kind)} />)}
                </View>
                <T muted size={12}>{steps.length ? "A new step goes after the selected one." : "No steps yet: add an agent first."}</T>
              </Card>
              {steps.length ? (
                <Card style={{ paddingVertical: 10, paddingHorizontal: 6, borderRadius: 12, gap: 2 }}>
                  <View style={{ paddingHorizontal: 8, paddingBottom: 4 }}>
                    <Label>Steps</Label>
                  </View>
                  {steps.map((s, i) =>
                    removing === i ? (
                      <View key={`${i}-${s.name}`} style={{ padding: 8, gap: 8, borderRadius: 8, backgroundColor: tint(c.statusDanger, "14") }}>
                        <T size={13}>{`Remove ${s.name} from the draft?`}</T>
                        <Row>
                          <Btn label="Yes, remove it" icon="Trash2" kind="danger" onPress={() => remove(i)} />
                          <Btn label="Keep it" onPress={() => setRemoving(null)} />
                        </Row>
                      </View>
                    ) : (
                      <StepRow key={`${i}-${s.name}`} s={s} i={i} last={i === steps.length - 1} on={selected === i} bad={!!errorsByStep[i]?.length} onSelect={() => setSelected(i)} onUp={() => move(i, -1)} onDown={() => move(i, 1)} onRemove={() => setRemoving(i)} />
                    ),
                  )}
                </Card>
              ) : null}
            </View>
            <View style={{ flexGrow: 3, flexShrink: 1, flexBasis: 360, minWidth: 0 }}>
              {sel ? (
                <Properties key={selected} step={sel} steps={steps} i={selected!} errors={errorsByStep[selected!] ?? []} onChange={(patch) => setStep(selected!, patch)} />
              ) : (
                <T muted>Select a step to edit it.</T>
              )}
            </View>
          </View>
        </>
      ) : (
        yamlCard
      )}
    </View>
  );
}

function Label({ children }: { children: React.ReactNode }) {
  return <T muted bold size={11} style={{ textTransform: "uppercase", letterSpacing: 0.6 }}>{children}</T>;
}

/** A red alert box: a refused save, the discard question. */
function Alert({ title, children }: { title: string; children: React.ReactNode }) {
  const c = useColors();
  return (
    <View accessibilityRole="alert" style={{ gap: 10, padding: 14, borderRadius: 12, borderWidth: 1, borderColor: c.statusDanger, backgroundColor: tint(c.statusDanger, "14") }}>
      <T bold>{title}</T>
      {children}
    </View>
  );
}

function ErrBox({ errors }: { errors: string[] }) {
  const c = useColors();
  return (
    <View accessibilityRole="alert" style={{ gap: 4, paddingVertical: 8, paddingHorizontal: 10, borderRadius: 8, backgroundColor: tint(c.statusDanger, "14") }}>
      {errors.map((e) => <IconLine key={e} icon="TriangleAlert" color={c.statusDanger}><T size={13} style={{ color: c.statusDanger }}>{e}</T></IconLine>)}
    </View>
  );
}

function TopBar({ title, sub, back, onBack, more }: { title: string; sub: string; back: string; onBack: () => void; more?: () => void }) {
  const c = useColors();
  return (
    <View style={{ flexDirection: "row", alignItems: "center", minHeight: 52, paddingHorizontal: 4, borderBottomWidth: 1, borderColor: c.border }}>
      <IconBtn icon="ChevronLeft" a11y={back} onPress={onBack} big />
      <View style={{ flex: 1, minWidth: 0 }}>
        <T bold size={15}>{title}</T>
        <T muted size={12}>{sub}</T>
      </View>
      {more ? <IconBtn icon="Ellipsis" a11y="Draft actions: YAML view, discard draft, close editor" onPress={more} big /> : null}
    </View>
  );
}

function Footer({ children }: { children: React.ReactNode }) {
  const c = useColors();
  return <View style={{ paddingTop: 12, paddingHorizontal: 16, paddingBottom: 24, borderTopWidth: 1, borderColor: c.border, backgroundColor: c.surface1, gap: 6 }}>{children}</View>;
}

function IconBtn({ icon, a11y, onPress, disabled, big }: { icon: string; a11y: string; onPress: () => void; disabled?: boolean; big?: boolean }) {
  const c = useColors();
  const size = big ? 44 : 28;
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={a11y} accessibilityState={{ disabled: !!disabled }} disabled={disabled} onPress={onPress} hitSlop={big ? undefined : 8} style={{ width: size, height: size, borderRadius: 6, alignItems: "center", justifyContent: "center", opacity: disabled ? 0.35 : 1 }}>
      <Icon name={icon} size={big ? 20 : 14} color={big ? c.foreground : c.foregroundMuted} />
    </Pressable>
  );
}

/** A dashed palette chip: the kind's icon and name. */
function AddChip({ kind, onPress }: { kind: string; onPress: () => void }) {
  const c = useColors();
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={`Add a ${KIND_LABEL[kind]} step`} onPress={onPress} style={{ minHeight: 32, paddingHorizontal: 10, borderRadius: 8, borderWidth: 1, borderStyle: "dashed", borderColor: c.border, flexDirection: "row", alignItems: "center", gap: 5 }}>
      <KindIcon kind={kind} size={14} />
      <Text style={{ color: c.foreground, fontSize: 12, fontWeight: "500" }}>{KIND_LABEL[kind]}</Text>
    </Pressable>
  );
}

/** One row of the step list: its name selects it; the arrows move it; the cross asks before removing it. */
function StepRow({ s, i, last, on, bad, onSelect, onUp, onDown, onRemove }: { s: Step; i: number; last: boolean; on: boolean; bad: boolean; onSelect: () => void; onUp: () => void; onDown: () => void; onRemove: () => void }) {
  const c = useColors();
  return (
    <View style={{ flexDirection: "row", alignItems: "center", gap: 6, paddingVertical: 4, paddingLeft: 10, paddingRight: 4, borderRadius: 8, backgroundColor: on ? tint(c.accent, "1a") : undefined, borderLeftWidth: 2, borderLeftColor: on ? c.accent : "transparent" }}>
      <View style={{ width: 22, alignItems: "center" }}><KindIcon kind={s.kind} size={14} /></View>
      <Pressable accessibilityRole="button" accessibilityState={{ selected: on }} onPress={onSelect} style={{ flexDirection: "row", alignItems: "center", gap: 6, flex: 1, minWidth: 0, minHeight: 28 }}>
        <Text numberOfLines={1} style={{ color: c.foreground, fontSize: 13, fontWeight: "500", flexShrink: 1 }}>{`${i + 1}. ${s.name}`}</Text>
        {bad ? <View accessibilityLabel="has a problem"><Icon name="TriangleAlert" size={13} color={c.statusDanger} /></View> : null}
        <Text numberOfLines={1} style={{ color: c.foregroundMuted, fontSize: 11, flex: 1, flexShrink: 1 }}>{KIND_LABEL[s.kind] ?? s.kind}</Text>
      </Pressable>
      <IconBtn icon="ArrowUp" a11y={`Move ${s.name} up`} disabled={i === 0} onPress={onUp} />
      <IconBtn icon="ArrowDown" a11y={`Move ${s.name} down`} disabled={last} onPress={onDown} />
      <IconBtn icon="X" a11y={`Remove ${s.name}`} onPress={onRemove} />
    </View>
  );
}

function NumberField({ label, value, onChange, hint, phone }: { label: string; value: number | undefined; onChange: (v: number | undefined) => void; hint?: string; phone?: boolean }) {
  const [text, setText] = useState(value === undefined ? "" : String(value));
  return (
    <Prop label={label} hint={hint} phone={phone}>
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

function Prop({ label, hint, children, phone, bad }: { label: string; hint?: string; children: React.ReactNode; phone?: boolean; bad?: boolean }) {
  const c = useColors();
  return (
    <View style={{ gap: 6 }}>
      <T bold size={phone ? 14 : 13} style={{ fontWeight: "500" }}>{label}</T>
      {children}
      {hint ? <T muted size={12} style={bad ? { color: c.statusDanger } : undefined}>{hint}</T> : null}
    </View>
  );
}

function ListField({ label, value, onChange, hint, placeholder, phone }: { label: string; value: string[] | undefined; onChange: (v: string[] | undefined) => void; hint?: string; placeholder?: string; phone?: boolean }) {
  const [text, setText] = useState((value ?? []).join(", "));
  return (
    <Prop label={label} hint={hint} phone={phone}>
      <Field value={text} onChange={(t) => (setText(t), onChange(t.trim() ? t.split(",").map((x) => x.trim()).filter(Boolean) : undefined))} placeholder={placeholder} mono />
    </Prop>
  );
}

/** The selected step on a desktop: its icon, number, name and kind, its problems, then its fields. */
function Properties({ step, steps, i, errors, onChange }: { step: Step; steps: Step[]; i: number; errors: string[]; onChange: (patch: Partial<Step>) => void }) {
  const c = useColors();
  return (
    <Card tone={errors.length ? "danger" : undefined} style={{ padding: 16, gap: 14, borderRadius: 12 }}>
      <Row wrap>
        <KindIcon kind={step.kind} size={16} />
        <T bold size={15}>{`${i + 1}. ${step.name}`}</T>
        <T muted size={13}>{KIND_LABEL[step.kind] ?? step.kind}</T>
      </Row>
      {errors.length ? <ErrBox errors={errors} /> : null}
      <StepFields step={step} steps={steps} i={i} onChange={onChange} />
    </Card>
  );
}

/** A step's fields, as the loop file has them. */
function StepFields({ step, steps, i, onChange, phone }: { step: Step; steps: Step[]; i: number; onChange: (patch: Partial<Step>) => void; phone?: boolean }) {
  const c = useColors();
  const agents = steps.map((s, n) => ({ s, n })).slice(0, i).filter((x) => x.s.kind === "agent");
  const [name, setName] = useState(step.name);
  const [prompt, setPrompt] = useState(step.prompt ?? "");
  const checkMode = step.scripts === undefined ? "all" : step.scripts.length ? "listed" : "none";
  const gate = step.kind === "review" || step.kind === "human";
  const backLabel = step.kind === "review" ? "On rework, send back to" : "On reject, send back to";
  const backTarget = step.back_to ? steps.findIndex((s) => s.name === step.back_to) : -1;
  const backBad = backTarget >= 0 && steps[backTarget]!.kind !== "agent";
  return (
    <>
      <Prop label="Name" hint={phone ? "Lower case words." : "Lower case words; reviews name the step they send back to."} phone={phone}>
        <Field value={name} onChange={(t) => (setName(t), onChange({ name: t }))} mono />
      </Prop>
      {(step.kind === "agent" && steps.findIndex((x) => x.kind === "agent") === i) || step.kind === "review" ? (
        <ProfilePick value={step.profile} role={step.kind === "agent" ? "builder" : "reviewer"} onChange={(v) => onChange({ profile: v })} phone={phone} />
      ) : null}
      {step.kind === "human" ? (
        <Prop label="What to check before signing off" hint="Shown on the sign-off card." phone={phone}>
          <Field value={prompt} onChange={(t) => (setPrompt(t), onChange({ prompt: t || undefined }))} multiline />
        </Prop>
      ) : null}
      {step.kind === "agent" || step.kind === "review" ? (
        <Prop label={step.kind === "agent" ? "Prompt" : "What the reviewer checks"} hint={step.kind === "agent" ? "The work domain the builder gets on top of the task." : "Besides the task itself."} phone={phone}>
          <Field value={prompt} onChange={(t) => (setPrompt(t), onChange({ prompt: t || undefined }))} multiline />
        </Prop>
      ) : null}
      {step.kind === "check" ? (
        <>
          <Prop label="Scripts" hint="From paseo.json. The task's own checks always run too." phone={phone}>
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
          {checkMode === "listed" ? <ListField key="scripts" label="Script names" value={step.scripts} onChange={(v) => onChange({ scripts: v ?? [] })} placeholder="test, lint" phone={phone} /> : null}
          <ListField label="Only when the change touches" hint="Paths, optional." value={step.paths} onChange={(v) => onChange({ paths: v })} placeholder="src/, package.json" phone={phone} />
        </>
      ) : null}
      {step.kind === "repro" ? (
        <Prop label="Test script" hint="Empty: the task's repro script, else its first check, else test." phone={phone}>
          <Field value={step.script ?? ""} onChange={(t) => onChange({ script: t || undefined })} placeholder="test" mono />
        </Prop>
      ) : null}
      {step.kind === "page" ? (
        <>
          <Prop label="Service" hint="The paseo.json service to start. Empty: the only one." phone={phone}>
            <Field value={step.service ?? ""} onChange={(t) => onChange({ service: t || undefined })} placeholder="web" mono />
          </Prop>
          <Prop label="Page check script" hint="Empty: page-check." phone={phone}>
            <Field value={step.script ?? ""} onChange={(t) => onChange({ script: t || undefined })} placeholder="page-check" mono />
          </Prop>
        </>
      ) : null}
      {["check", "repro", "page"].includes(step.kind) ? (
        <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 12 }}>
          <View style={{ flexGrow: 1, flexBasis: 200 }}>
            <NumberField label="Fix rounds on failure" value={step.max_fix_rounds} onChange={(v) => onChange({ max_fix_rounds: v })} hint="Each round sends the failing output back to the builder. Empty: the project's setting." phone={phone} />
          </View>
          <View style={{ flexGrow: phone ? 1 : 0, flexBasis: 140 }}>
            <NumberField label="Timeout (minutes)" value={step.timeout_minutes} onChange={(v) => onChange({ timeout_minutes: v })} phone={phone} />
          </View>
        </View>
      ) : null}
      {gate && phone ? (
        <>
          <View accessibilityRole="radiogroup" accessibilityLabel={backLabel} style={{ gap: 6 }}>
            <T size={14} style={{ fontWeight: "500" }}>{backLabel}</T>
            {backBad ? <Radio label={`${backTarget + 1}. ${step.back_to}`} note="not an agent" on bad onPress={() => {}} /> : null}
            {agents.map((a) => <Radio key={a.s.name} label={`${a.n + 1}. ${a.s.name}`} note="agent" on={step.back_to === a.s.name} onPress={() => onChange({ back_to: a.s.name })} />)}
            <Radio label="Nowhere, it comes to you" on={!step.back_to} onPress={() => onChange({ back_to: undefined })} />
          </View>
          <NumberField label="Max reworks" value={step.max_reworks} onChange={(v) => onChange({ max_reworks: v })} phone />
        </>
      ) : gate ? (
        <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 12 }}>
          <View style={{ flexGrow: 1, flexShrink: 1, flexBasis: 220 }}>
            <Prop label={backLabel} hint={backBad || !agents.length ? "Only agent steps can take work back." : undefined} bad={backBad}>
              {agents.length ? (
                <Choice value={step.back_to ?? ""} onChange={(v) => onChange({ back_to: v || undefined })} options={[...agents.map((a) => ({ value: a.s.name, label: `${a.n + 1}. ${a.s.name}` })), { value: "", label: "nowhere (comes to you)" }]} />
              ) : (
                <T size={12} style={{ color: c.statusWarning }}>Add an agent step before this one.</T>
              )}
            </Prop>
          </View>
          <View style={{ width: 120 }}>
            <NumberField label="Max reworks" value={step.max_reworks} onChange={(v) => onChange({ max_reworks: v })} />
          </View>
        </View>
      ) : null}
    </>
  );
}

function Radio({ label, note, on, bad, onPress }: { label: string; note?: string; on: boolean; bad?: boolean; onPress: () => void }) {
  const c = useColors();
  const col = bad ? c.statusDanger : c.accent;
  return (
    <Pressable accessibilityRole="radio" accessibilityState={{ checked: on }} onPress={onPress} style={{ flexDirection: "row", alignItems: "center", gap: 10, minHeight: 44, paddingHorizontal: 12, borderRadius: 10, borderWidth: 1, borderColor: bad ? c.statusDanger : c.border, backgroundColor: bad ? tint(c.statusDanger, "14") : undefined }}>
      <View style={{ width: 16, height: 16, borderRadius: 8, borderWidth: 1.5, borderColor: on ? col : c.foregroundMuted, alignItems: "center", justifyContent: "center" }}>
        {on ? <View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: col }} /> : null}
      </View>
      <Text style={{ color: c.foreground, fontSize: 14, flex: 1 }}>{label}</Text>
      {note ? <T muted size={12} style={bad ? { color: c.statusDanger } : undefined}>{note}</T> : null}
    </Pressable>
  );
}

/** A task to tick: a box, its key in mono, and the version it waits on. */
function TaskTick({ k, n, on, onPress }: { k: string; n: number; on: boolean; onPress: () => void }) {
  const c = useColors();
  return (
    <Pressable accessibilityRole="checkbox" accessibilityLabel={k} accessibilityState={{ checked: on }} onPress={onPress} style={{ flexDirection: "row", alignItems: "center", gap: 8, minHeight: 34, paddingHorizontal: 12, borderRadius: 8, borderWidth: 1, borderColor: on ? c.accent : c.border, backgroundColor: on ? tint(c.accent, "1a") : undefined }}>
      <View style={{ width: 14, height: 14, borderRadius: 3, borderWidth: 1.4, borderColor: on ? c.accent : c.foregroundMuted, backgroundColor: on ? c.accent : undefined, alignItems: "center", justifyContent: "center" }}>
        {on ? <Icon name="Check" size={10} color={c.accentForeground} /> : null}
      </View>
      <T mono size={12} style={{ fontWeight: "500" }}>{k}</T>
      <T muted size={12}>{`v${n} · waiting`}</T>
    </Pressable>
  );
}

/**
 * Publish: a note, and which tasks waiting on an older version move to the new one (none by default).
 * A stale draft shows what changed on base and can be rebased onto the latest version.
 */
function Publish({ projectKey, name, base, next, baseRef, waiting, running, onRebase, onDone, onPublished }: { projectKey: string; name: string; base: number | null; next: number; baseRef: string; waiting: { key: string; n: number }[]; running: string[]; onRebase: (v: { id: number; n: number }) => void; onDone: () => void; onPublished: () => void }) {
  const c = useColors();
  const w = useBaseWrite();
  const [note, setNote] = useState("");
  const [move, setMove] = useState<string[]>([]);
  const [stale, setStale] = useState<{ id: number; n: number } | null>(null);
  const [result, setResult] = useState<any>(null);
  const diff = useLoopQuery<{ diff: string }>("loop.diff", { project: projectKey, name, from: base ?? 0, to: stale?.id ?? 0 }, !!stale && !!base, { immutable: true });
  const moved = move.length ? `${andList(move)} moved to it.` : "";
  if (result?.pr)
    return (
      <View accessibilityRole="summary" style={{ gap: 8, padding: 14, borderRadius: 12, borderWidth: 1, borderColor: c.accent, backgroundColor: tint(c.accent, "14") }}>
        <IconLine icon="GitPullRequest" color={c.accent} size={15}><T bold>Opened PR #{result.pr.number}</T></IconLine>
        <T size={13}>The new version is used once the PR merges into {baseRef}{move.length ? `; ${andList(move)} move then` : ""}.</T>
        <Row>
          <Btn label={`Open PR #${result.pr.number}`} icon="GitPullRequest" onPress={() => void Linking.openURL(result.pr.url)} />
          <Btn label="Done" icon="Check" kind="primary" onPress={onPublished} />
        </Row>
      </View>
    );
  if (result)
    return (
      <View accessibilityRole="summary" style={{ gap: 8, padding: 14, borderRadius: 12, borderWidth: 1, borderColor: c.statusSuccess, backgroundColor: tint(c.statusSuccess, "14") }}>
        <IconLine icon="Check" color={c.statusSuccess} size={15}>
          <T bold>Published {name} v{result.version?.n ?? next}</T>
        </IconLine>
        {moved ? <T size={13}>{moved}</T> : null}
        <Row>
          <Btn label="Done" icon="Check" kind="primary" onPress={onPublished} />
        </Row>
      </View>
    );
  if (stale)
    return (
      <View accessibilityRole="alert" style={{ gap: 10, padding: 16, borderRadius: 12, borderWidth: 1, borderColor: c.statusWarning, backgroundColor: tint(c.statusWarning, "14") }}>
        <Row wrap>
          <Icon name="History" size={16} color={c.statusWarning} />
          <T bold style={{ flexGrow: 1, flexShrink: 1 }}>{`${name} changed on base since you started (now v${stale.n})`}</T>
          <T mono size={11} style={{ color: c.statusWarning }}>LOOP_STALE</T>
        </Row>
        <T size={13}>{`Someone published v${stale.n} while you edited. Rebasing keeps your changes on top of it; review the result, then publish again.`}</T>
        {diff.data?.diff ? <DiffLines diff={diff.data.diff} /> : null}
        <View style={{ flexDirection: "row", gap: 8, justifyContent: "flex-end" }}>
          <Btn label="Cancel" onPress={onDone} />
          <Btn label={`Rebase draft on v${stale.n}`} icon="GitBranch" kind="primary" onPress={() => (onRebase(stale), setStale(null), onDone())} />
        </View>
      </View>
    );
  const all = waiting.map((x) => x.key);
  return (
    <Card style={{ padding: 20, gap: 16, borderRadius: 12, borderColor: c.accent }}>
      <Row>
        <Icon name="Rocket" size={17} color={c.accent} />
        <T bold size={17}>
          Publish <T mono bold size={17}>{name}</T> v{next}
        </T>
      </Row>
      <Prop label="What changed" hint="Shown in the history and used as the commit message.">
        <Field value={note} onChange={setNote} placeholder="Two reworks before it comes to me" multiline />
      </Prop>
      {waiting.length ? (
        <View style={{ gap: 8 }}>
          <Row wrap>
            <T size={13} style={{ fontWeight: "500", flexGrow: 1 }}>{`Move waiting tasks to v${next}`}</T>
            <Btn label="Tick all" disabled={move.length === all.length} onPress={() => setMove(all)} />
            <Btn label="Untick all" disabled={!move.length} onPress={() => setMove([])} />
          </Row>
          <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6 }}>
            {waiting.map((x) => <TaskTick key={x.key} k={x.key} n={x.n} on={move.includes(x.key)} onPress={() => setMove(move.includes(x.key) ? move.filter((k) => k !== x.key) : [...move, x.key])} />)}
          </View>
        </View>
      ) : (
        <T muted size={13}>No tasks are waiting on an older version.</T>
      )}
      <T muted size={12}>{`Running tasks finish on the version they started with${running.length ? `: ${running.join(", ")}.` : "."}`}</T>
      {w.confirm}
      <View style={{ flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: 8, borderTopWidth: 1, borderColor: c.border, paddingTop: 14 }}>
        <T muted size={12} style={{ flexGrow: 1, flexShrink: 1, flexBasis: 200 }}>
          Writes <T mono size={12} muted>{`.foundry/loops/${name}.yaml`}</T> to {baseRef}.
        </T>
        <Btn label="Cancel" onPress={onDone} />
        <Btn
          label={`Publish v${next}${move.length ? ` and move ${move.length}` : ""}`}
          icon="Rocket"
          kind="primary"
          disabled={w.pending}
          onPress={() =>
            void w.run("loop.publish", { project: projectKey, name, base_version_id: base, note, move }, setResult, (e) => {
              if (e.code !== "LOOP_STALE") return false;
              const cur = (e.details as any)?.current;
              if (cur) setStale(cur);
              return !!cur;
            })
          }
        />
      </View>
    </Card>
  );
}

/** The Paseo profile a step's agent runs on: the role's own (foundry-builder or foundry-reviewer) by default. */
function ProfilePick({ value, role, onChange, phone }: { value: string | undefined; role: "builder" | "reviewer"; onChange: (v: string | undefined) => void; phone?: boolean }) {
  const s = useFoundry().data;
  const profiles: { id: string; name: string; provider: string; model: string | null }[] = s?.setup?.profiles ?? [];
  const known = !value || profiles.some((p) => p.id === value);
  return (
    <Prop label="Paseo profile" hint={known ? `Executor and model. Empty: foundry-${role}. A task's own profile wins.` : `No Paseo profile "${value}" on this daemon: the step would run on foundry-${role}.`} bad={!known} phone={phone}>
      <Choice value={value ?? ""} onChange={(v) => onChange(v || undefined)} options={[{ value: "", label: `foundry-${role}` }, ...profiles.filter((p) => p.id !== `foundry-${role}`).map((p) => ({ value: p.id, label: `${p.name}${p.model ? ` (${p.model})` : ""}` })), ...(known ? [] : [{ value: value!, label: `${value} (missing)` }])]} />
    </Prop>
  );
}
