// Shared pieces for Foundry's screens: state polling, actions with their error codes, navigation and
// a few plain building blocks drawn in Paseo's theme.
import type { PluginOpenScreenInput } from "@getpaseo/plugin/client";
import type { PluginTheme } from "@getpaseo/plugin";
import { useRpc } from "@getpaseo/plugin/client";
import { Icon, TextInput, useToast } from "@getpaseo/plugin/client/ui";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { createContext, useContext, useEffect, useState, type ReactNode } from "react";
import { AppState, Pressable, Text, View, type TextStyle, type ViewStyle } from "react-native";
import { actionRpc, stateRpc } from "../shared/rpc";

// ---------- navigation ----------
let opener: ((input: PluginOpenScreenInput) => void) | null = null;
export const setOpener = (fn: (input: PluginOpenScreenInput) => void) => (opener = fn);
import { SCREEN } from "../shared/screens";
export { SCREEN };
export const go = (screenId: string, params: Record<string, string> = {}) => opener?.({ screenId, params });

// ---------- theme ----------
export const ThemeCtx = createContext<PluginTheme["colors"] | null>(null);
const FALLBACK: PluginTheme["colors"] = {
  surface0: "#fff", surface1: "#f6f6f6", surface2: "#eee", border: "#ddd", foreground: "#111", foregroundMuted: "#666",
  accent: "#2563eb", accentForeground: "#fff", statusSuccess: "#16a34a", statusWarning: "#d97706", statusDanger: "#dc2626",
};
export const useColors = () => useContext(ThemeCtx) ?? FALLBACK;
/** A colour at low opacity, for tinted backgrounds; theme colours are #rrggbb. */
export const tint = (color: string, alpha = "1f") => (/^#[0-9a-f]{6}$/i.test(color) ? color + alpha : "transparent");
export function Themed({ theme, children }: { theme: PluginTheme; children: ReactNode }) {
  return <ThemeCtx.Provider value={theme.colors}>{children}</ThemeCtx.Provider>;
}

// ---------- data ----------
export type State = Record<string, any> & {
  projects: any[];
  overview: { buckets: Record<string, number>; rows: any[] } | any;
  features: any[];
  issues: any[];
  attempts: any[];
  docs: any[];
  requirements: any[];
  proposals: any[];
  slices: any[];
  questions: any[];
  verifications: any[];
  chat: any[];
  cards: any[];
  ships: { key: string; value: string }[];
  holds?: { key: string; value: string; head?: string | null }[];
  events: any[];
};

export function useFoundry() {
  const state = useRpc(stateRpc);
  const qc = useQueryClient();
  // Back in front (a phone unlocked): fetch at once, which also restarts the 2 s poll.
  useEffect(() => {
    const sub = AppState.addEventListener("change", (st) => {
      if (st === "active") void qc.invalidateQueries({ queryKey: ["foundry-state"] });
    });
    return () => sub.remove();
  }, [qc]);
  return useQuery({
    queryKey: ["foundry-state"],
    queryFn: async () => {
      // Send the etag of what we have: an unchanged state comes back as a few bytes, and we keep ours.
      const prev = qc.getQueryData<State & { etag?: string }>(["foundry-state"]);
      const r = (await state({ lean: true, ...(prev?.etag ? { etag: prev.etag } : {}) })) as (State & { etag?: string }) | { unchanged: true; etag: string };
      return "unchanged" in r && r.unchanged && prev ? prev : (r as State);
    },
    // Every 2 s while Paseo is in front; not at all in the background (a phone catches up when it wakes).
    refetchInterval: () => (AppState.currentState === "active" ? 2000 : false),
    refetchOnReconnect: true,
  });
}

/**
 * The state when a screen can use it. Otherwise `blocked` is what to show instead: Foundry isn't
 * reachable, its data was deleted, or it is in safe mode (the state then has no attempts, projects or
 * features). Both null while it loads. Every screen but home checks this first (BUGS UI9).
 */
export function usable(q: ReturnType<typeof useFoundry>): { s: State | null; blocked: ReactNode | null } {
  const d = q.data;
  if (!d) return { s: null, blocked: q.error ? <Blocked text={`Foundry isn't reachable: ${String((q.error as any)?.message ?? q.error)}`} onRetry={() => void q.refetch()} /> : null };
  if (d.deleted) return { s: null, blocked: <Blocked text={`Foundry's data was deleted (${d.deleted}).`} /> };
  if (d.safe_mode) return { s: null, blocked: <Blocked text={`Foundry is in safe mode: ${d.safe_mode.message ?? d.safe_mode.code}`} /> };
  if (!Array.isArray(d.projects) || !Array.isArray(d.features) || !Array.isArray(d.issues)) return { s: null, blocked: <Blocked text="Foundry sent a state this screen can't read." onRetry={() => void q.refetch()} /> };
  return { s: d, blocked: null };
}

function Blocked({ text, onRetry }: { text: string; onRetry?: () => void }) {
  return (
    <Page crumbs={[{ label: "Foundry", onPress: () => go(SCREEN.home) }]}>
      <Card tone="warning">
        <T>{text}</T>
        <Row wrap>
          {onRetry ? <Btn label="Retry" onPress={onRetry} /> : null}
          <Btn label="Open Foundry's home" onPress={() => go(SCREEN.home)} />
        </Row>
      </Card>
    </Page>
  );
}

export interface ActError {
  code: string;
  message: string;
  details?: unknown;
}

/** Run one Foundry action. Refusals come back as `{error:{code,message}}` and are shown as a toast. */
export function useAct() {
  const action = useRpc(actionRpc);
  const qc = useQueryClient();
  const toast = useToast();
  const m = useMutation({
    mutationFn: async ({ name, args }: { name: string; args: Record<string, unknown> }) => {
      const r = (await action({ action: name, args })) as any;
      if (r && typeof r === "object" && r.error) throw Object.assign(new Error(r.error.message), { code: r.error.code, details: r.error.detail });
      return r;
    },
    onSettled: () => void qc.invalidateQueries({ queryKey: ["foundry-state"] }),
  });
  const running = m.isPending ? m.variables?.name ?? null : null;
  return {
    /** Any action of this screen part is running: other buttons wait, so two actions never race. */
    pending: m.isPending,
    /** This action is the one running, for the button that started it to say so (BUGS U9). */
    busy: (name: string) => running === name,
    /** Like run, but hands a refusal back instead of showing it. */
    attempt: async (name: string, args: Record<string, unknown> = {}): Promise<{ result?: any; error?: ActError }> => {
      try {
        return { result: await m.mutateAsync({ name, args }) };
      } catch (e: any) {
        return { error: { code: e?.code ?? "ERROR", message: String(e?.message ?? e), details: e?.details } };
      }
    },
    /** Resolves to the result, or null after showing the refusal. */
    run: async (name: string, args: Record<string, unknown> = {}, done?: string): Promise<any | null> => {
      try {
        const r = await m.mutateAsync({ name, args });
        if (done) toast.show(done);
        return r;
      } catch (e: any) {
        // What happened first; the code (a stable name agents and the docs use) after it.
        toast.error(e?.code ? `${e.message} · ${e.code}` : String(e?.message ?? e));
        // A refusal that names where to fix it (a gate's Got it on Foundry's home) takes you there.
        if (e?.details?.open?.screenId) go(e.details.open.screenId, e.details.open.params ?? {});
        return null;
      }
    },
  };
}

/**
 * Milliseconds since the epoch for a time Foundry stores: SQLite's "YYYY-MM-DD HH:MM:SS" (UTC, no zone) or
 * an ISO string. Mixed formats compare wrongly as strings, so sort by this (BUGS U2). NaN if unreadable.
 */
export function epoch(ts: string | null | undefined): number {
  if (!ts) return NaN;
  const iso = /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}(:\d{2})?$/.test(ts) ? `${ts.replace(" ", "T")}Z` : ts;
  return Date.parse(iso);
}

/** The one way a time is shown: "time" (14:05), "date" (28 Nov) or "full" (28 Nov, 14:05), in local time. */
export function when(ts: string | null | undefined, style: "time" | "date" | "full" = "full"): string {
  const ms = epoch(ts);
  if (Number.isNaN(ms)) return ts ?? "";
  const d = new Date(ms);
  const time = d.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
  const date = d.toLocaleDateString([], { day: "numeric", month: "short", ...(d.getFullYear() !== new Date().getFullYear() ? { year: "numeric" } : {}) });
  return style === "time" ? time : style === "date" ? date : `${date}, ${time}`;
}

/** "1 task", "3 tasks". */
/** One line for a feature's phase from the server (BUGS UX12), or null when nothing is happening. */
export function phaseText(phase: { state: string; doc: string | null; since: string } | null | undefined): string | null {
  if (!phase) return null;
  const doc = phase.doc ? `${phase.doc}.md` : "the docs";
  if (phase.state === "drafting") return `The project manager is writing ${doc}, since ${when(phase.since, "time")}`;
  if (phase.state === "failed") return `The last planning turn on ${doc} failed`;
  if (phase.state === "awaiting_you") return phase.doc ? `${doc} is waiting for your review` : "Waiting on you";
  return null;
}

export const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

export const parseJson = <T,>(v: unknown, fallback: T): T => {
  if (typeof v !== "string") return (v as T) ?? fallback;
  try {
    return JSON.parse(v) as T;
  } catch {
    return fallback;
  }
};
export const short = (sha?: string | null) => (sha ? sha.slice(0, 7) : "none");

// ---------- building blocks ----------
export function Page({ children, crumbs }: { children: ReactNode; crumbs?: { label: string; onPress?: () => void }[] }) {
  return (
    <View style={{ padding: 16, gap: 16, maxWidth: 1100, width: "100%", alignSelf: "center" }}>
      {crumbs?.length ? <Crumbs items={crumbs} /> : null}
      {children}
    </View>
  );
}

export function Crumbs({ items }: { items: { label: string; onPress?: () => void }[] }) {
  const c = useColors();
  return (
    <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6 }}>
      {items.map((x, i) => (
        <View key={i} style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
          {i ? <Text style={{ color: c.foregroundMuted }}>›</Text> : null}
          {x.onPress ? (
            // A tap target a finger can hit: 44px tall with the slop (BUGS UI5).
            <Pressable accessibilityRole="link" onPress={x.onPress} hitSlop={{ top: 12, bottom: 12, left: 4, right: 4 }} style={{ minHeight: 24, justifyContent: "center" }}>
              <Text style={{ color: c.accent }}>{x.label}</Text>
            </Pressable>
          ) : (
            <Text style={{ color: c.foregroundMuted }}>{x.label}</Text>
          )}
        </View>
      ))}
    </View>
  );
}

export function Section({ title, trailing, children }: { title: string; trailing?: ReactNode; children: ReactNode }) {
  const c = useColors();
  return (
    <View style={{ gap: 8 }}>
      <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 8 }}>
        {title ? <Text style={{ color: c.foreground, fontSize: 15, fontWeight: "600" }}>{title}</Text> : null}
        {trailing}
      </View>
      {children}
    </View>
  );
}

/** A card; `tone` borders it in the theme's colour for a warning or a failure (no fixed colours: BUGS U11). */
export function Card({ children, onPress, style, tone }: { children: ReactNode; onPress?: () => void; style?: ViewStyle; tone?: "warning" | "danger" }) {
  const c = useColors();
  const border = tone === "danger" ? c.statusDanger : tone === "warning" ? c.statusWarning : c.border;
  const box: ViewStyle = { backgroundColor: c.surface1, borderColor: border, borderWidth: 1, borderRadius: 8, padding: 12, gap: 6, ...style };
  return onPress ? (
    <Pressable onPress={onPress} style={box}>
      {children}
    </Pressable>
  ) : (
    <View style={box}>{children}</View>
  );
}

export function T({ children, muted, bold, size, mono, style }: { children: ReactNode; muted?: boolean; bold?: boolean; size?: number; mono?: boolean; style?: TextStyle }) {
  const c = useColors();
  return (
    <Text
      selectable
      style={{ color: muted ? c.foregroundMuted : c.foreground, fontWeight: bold ? "600" : "400", fontSize: size ?? 14, fontFamily: mono ? "monospace" : undefined, ...style }}
    >
      {children}
    </Text>
  );
}

export function Row({ children, gap = 8, wrap }: { children: ReactNode; gap?: number; wrap?: boolean }) {
  // A wrapping row shrinks to its parent, so one nested in another row still wraps on a phone.
  return <View style={{ flexDirection: "row", alignItems: "center", gap, flexWrap: wrap ? "wrap" : "nowrap", ...(wrap ? { flexShrink: 1, maxWidth: "100%" } : {}) }}>{children}</View>;
}

type Tone = "muted" | "success" | "warning" | "danger" | "info";
export function Badge({ label, tone = "muted" }: { label: string; tone?: Tone }) {
  const c = useColors();
  const color = { muted: c.foregroundMuted, success: c.statusSuccess, warning: c.statusWarning, danger: c.statusDanger, info: c.accent }[tone];
  return (
    <View style={{ borderColor: color, borderWidth: 1, borderRadius: 10, paddingHorizontal: 8, paddingVertical: 1 }}>
      <Text style={{ color, fontSize: 12 }}>{label}</Text>
    </View>
  );
}

type BtnKind = "primary" | "secondary" | "danger" | "dangerText" | "text";
/** A button. With an `icon` (a Lucide export name, such as "Plus": Paseo looks it up by that) and an empty label it is a square icon button: give it an a11yLabel. */
export function Btn({ label, onPress, kind = "secondary", disabled, a11yLabel, icon }: { label: string; onPress: () => void; kind?: BtnKind; disabled?: boolean; a11yLabel?: string; icon?: string }) {
  const c = useColors();
  // dangerText: a plain button in the danger colour, for a destructive step that asks before it acts.
  // text: a quiet plain button beside a stronger one (Drop next to Start it).
  const bg = kind === "primary" ? c.accent : kind === "danger" ? c.statusDanger : kind === "text" ? "transparent" : c.surface2;
  const fg = kind === "secondary" ? c.foreground : kind === "dangerText" ? c.statusDanger : kind === "text" ? c.foregroundMuted : c.accentForeground;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={a11yLabel}
      accessibilityState={{ disabled: !!disabled }}
      onPress={disabled ? undefined : onPress}
      // 36px drawn, 44px to touch (BUGS UI5): wrapped rows of buttons stay compact on a desktop.
      hitSlop={{ top: 4, bottom: 4 }}
      style={{ backgroundColor: bg, opacity: disabled ? 0.5 : 1, borderRadius: 6, paddingHorizontal: label ? 12 : 0, paddingVertical: label ? 8 : 0, minHeight: 36, minWidth: label ? undefined : 36, flexDirection: "row", gap: 6, justifyContent: "center", alignItems: "center" }}
    >
      {icon ? <Icon name={icon} size={label ? 14 : 16} color={fg} /> : null}
      {label ? <Text style={{ color: fg, fontSize: 13, fontWeight: "500" }}>{label}</Text> : null}
    </Pressable>
  );
}

/**
 * A button for something you can't take back: the first tap asks, in place, with what it does; only
 * the second does it (BUGS UI6).
 */
export function ConfirmBtn({ label, question, confirmLabel, kind = "danger", disabled, onConfirm, a11yLabel, icon }: { label: string; question: string; confirmLabel: string; kind?: BtnKind; disabled?: boolean; onConfirm: () => void | Promise<unknown>; a11yLabel?: string; icon?: string }) {
  const [asking, setAsking] = useState(false);
  if (!asking) return <Btn label={label} kind={kind} disabled={disabled} a11yLabel={a11yLabel} icon={icon} onPress={() => setAsking(true)} />;
  return (
    <Card tone="danger">
      <T size={13}>{question}</T>
      <Row wrap>
        <Btn
          label={confirmLabel}
          kind="danger"
          disabled={disabled}
          onPress={() => {
            setAsking(false);
            void onConfirm();
          }}
        />
        <Btn label="Keep it" onPress={() => setAsking(false)} />
      </Row>
    </Card>
  );
}

export function Field({ value, onChange, placeholder, multiline, mono }: { value: string; onChange: (t: string) => void; placeholder?: string; multiline?: boolean; mono?: boolean }) {
  const c = useColors();
  return (
    <TextInput
      value={value}
      onChangeText={onChange}
      placeholder={placeholder}
      placeholderTextColor={c.foregroundMuted}
      multiline={multiline}
      style={{
        color: c.foreground,
        backgroundColor: c.surface0,
        borderColor: c.border,
        borderWidth: 1,
        borderRadius: 6,
        padding: 8,
        minHeight: multiline ? 80 : undefined,
        fontFamily: mono ? "monospace" : undefined,
        textAlignVertical: multiline ? "top" : undefined,
      }}
    />
  );
}

/** A choice between a few labelled options, as a row of toggles. */
export function Choice<V extends string>({ value, options, onChange }: { value: V; options: { value: V; label: string }[]; onChange: (v: V) => void }) {
  const c = useColors();
  return (
    <Row wrap>
      {options.map((o) => (
        <Pressable
          key={o.value}
          accessibilityRole="button"
          accessibilityState={{ selected: o.value === value }}
          onPress={() => onChange(o.value)}
          hitSlop={{ top: 4, bottom: 4 }}
          style={{ borderRadius: 6, paddingHorizontal: 10, paddingVertical: 6, minHeight: 36, justifyContent: "center", borderWidth: 1, borderColor: o.value === value ? c.accent : c.border, backgroundColor: o.value === value ? c.surface2 : "transparent" }}
        >
          <Text style={{ color: o.value === value ? c.accent : c.foreground, fontSize: 13 }}>{o.label}</Text>
        </Pressable>
      ))}
    </Row>
  );
}

/**
 * One pick from a longer list, as a field that opens its options in place. Use it where Choice's toggles
 * would wrap into several lines (a harness's models). `label` names it for screen readers.
 */
export function Pick<V extends string>({ label, value, options, onChange, placeholder = "Choose", width }: { label: string; value: V | undefined; options: { value: V; label: string }[]; onChange: (v: V) => void; placeholder?: string; width?: number }) {
  const c = useColors();
  const [open, setOpen] = useState(false);
  const current = options.find((o) => o.value === value);
  return (
    <View style={{ gap: 4, minWidth: 0, ...(width ? { width } : { flexGrow: 1, flexBasis: 160 }) }}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`${label}: ${current?.label ?? placeholder}`}
        accessibilityState={{ expanded: open }}
        onPress={() => setOpen((o) => !o)}
        hitSlop={{ top: 4, bottom: 4 }}
        style={{ flexDirection: "row", alignItems: "center", gap: 8, minHeight: 36, paddingHorizontal: 10, borderRadius: 6, borderWidth: 1, borderColor: open ? c.accent : c.border, backgroundColor: c.surface0 }}
      >
        <Text numberOfLines={1} style={{ flex: 1, color: current ? c.foreground : c.foregroundMuted, fontSize: 13 }}>{current?.label ?? placeholder}</Text>
        <Text style={{ color: c.foregroundMuted, fontSize: 11 }}>{open ? "▲" : "▼"}</Text>
      </Pressable>
      {open ? (
        <View accessibilityRole="list" style={{ borderRadius: 6, borderWidth: 1, borderColor: c.border, backgroundColor: c.surface2, overflow: "hidden" }}>
          {options.map((o) => (
            <Pressable
              key={o.value}
              accessibilityRole="button"
              accessibilityState={{ selected: o.value === value }}
              onPress={() => {
                onChange(o.value);
                setOpen(false);
              }}
              style={{ minHeight: 40, paddingHorizontal: 10, justifyContent: "center", backgroundColor: o.value === value ? c.surface1 : "transparent" }}
            >
              <Text style={{ color: o.value === value ? c.accent : c.foreground, fontSize: 13 }}>{o.label}</Text>
            </Pressable>
          ))}
        </View>
      ) : null}
    </View>
  );
}

/** A picked choice and free text, kept apart so typing never rewrites the pick (U4). */
export type Answer = { pick?: string; text?: string };
/** What gets sent: the text when there is any, otherwise the picked choice. */
export const answerText = (a: Answer | undefined) => (a?.text ?? "").trim() || a?.pick || "";

export function AnswerInput({ choices, value, onChange, placeholder }: { choices: string[]; value: Answer | undefined; onChange: (a: Answer) => void; placeholder?: string }) {
  const a = value ?? {};
  return (
    <View style={{ gap: 6 }}>
      {choices.length ? (
        <>
          <T muted size={12}>Pick one</T>
          <Choice value={a.pick ?? ""} onChange={(v) => onChange({ ...a, pick: v === a.pick ? undefined : v })} options={choices.map((c) => ({ value: c, label: c }))} />
          <T muted size={12}>Or say more{a.pick ? " (your text is sent instead of the pick)" : ""}</T>
        </>
      ) : null}
      <Field value={a.text ?? ""} onChange={(t) => onChange({ ...a, text: t })} placeholder={placeholder ?? "Your answer"} multiline />
    </View>
  );
}

/** A horizontal bar split by task status. */
export function Progress({ split, total }: { split: Record<string, number>; total: number }) {
  const c = useColors();
  if (!total) return null;
  const parts: [string, number][] = [
    [c.statusSuccess, split.done ?? 0],
    [c.accent, (split.in_review ?? 0) + (split.in_progress ?? 0)],
    [c.statusWarning, split.waiting ?? 0],
    [c.statusDanger, split.failed_or_blocked ?? 0],
    [c.surface2, split.not_started ?? 0],
  ];
  return (
    <View style={{ flexDirection: "row", height: 6, borderRadius: 3, overflow: "hidden", backgroundColor: c.surface2 }}>
      {parts.map(([color, n], i) => (n ? <View key={i} style={{ flex: n, backgroundColor: color }} /> : null))}
    </View>
  );
}

export function useDraft<T>(initial: T) {
  return useState<T>(initial);
}

export const STATUS_TONE: Record<string, Tone> = {
  Done: "success",
  In_Review: "info",
  In_Progress: "info",
  Awaiting_Human: "warning",
  Failed: "danger",
  Blocked: "danger",
  Cancelled: "muted",
  Ready: "muted",
  Backlog: "muted",
};

export function Empty({ text }: { text: string }) {
  return <T muted>{text}</T>;
}

/** A query's failure: thrown, or returned as { error } by an action. */
export const queryError = (q: { error: unknown; data?: any }): unknown => q.error ?? (q.data && typeof q.data === "object" ? q.data.error : null) ?? null;

/** A fetch that failed: what went wrong and a way to try again (U10). */
export function Failed({ error, onRetry, what }: { error: unknown; onRetry?: () => void; what?: string }) {
  const e = error as any;
  const msg = typeof error === "string" ? error : `${e?.code ? `${e.code}: ` : ""}${e?.message ?? String(error)}`;
  return (
    <Card tone="danger">
      <T bold>{what ? `Could not load ${what}` : "Could not load this"}</T>
      <T muted size={12}>{msg}</T>
      {onRetry ? (
        <Row>
          <Btn label="Retry" onPress={onRetry} />
        </Row>
      ) : null}
    </Card>
  );
}

/** A unified diff, coloured line by line. */
export function DiffLines({ diff, max = 4000 }: { diff: string; max?: number }) {
  const c = useColors();
  const lines = diff.split("\n");
  const cut = lines.length - max;
  return (
    <View style={{ backgroundColor: c.surface0, borderColor: c.border, borderWidth: 1, borderRadius: 6, padding: 8 }}>
      {lines.slice(0, max).map((line, n) => {
        const color = line.startsWith("+") && !line.startsWith("+++") ? c.statusSuccess : line.startsWith("-") && !line.startsWith("---") ? c.statusDanger : line.startsWith("@@") ? c.accent : line.startsWith("diff ") ? c.foreground : c.foregroundMuted;
        return (
          <Text key={n} selectable style={{ color, fontFamily: "monospace", fontSize: 12, fontWeight: line.startsWith("diff ") ? "600" : "400" }}>
            {line || " "}
          </Text>
        );
      })}
      {/* A long diff is cut; say so instead of ending mid-file as if that were all (BUGS U6). */}
      {cut > 0 ? <Text style={{ color: c.statusWarning, fontSize: 12, fontStyle: "italic", marginTop: 4 }}>… {plural(cut, "more line")} not shown. Open the branch in Paseo for the whole diff.</Text> : null}
    </View>
  );
}

/** The loops a project can use (built-ins and its own .foundry/loops on base), with invalid loop files. */
export function useLoops(projectId: number | undefined) {
  const action = useRpc(actionRpc);
  return useQuery({
    queryKey: ["foundry-loops", projectId],
    enabled: projectId !== undefined,
    queryFn: () => action({ action: "project.loops", args: { id: projectId } }) as Promise<{ default: string; loops: { name: string; source: string; steps: { kind: string; name: string }[] }[]; invalid: { name: string; errors: string[] }[] }>,
  });
}

/** Pick a loop: the project's default (empty value) or a named one. */
export function LoopPick({ projectId, value, onChange }: { projectId: number; value: string | null | undefined; onChange: (loop: string | null) => void }) {
  const loops = useLoops(projectId);
  if (!loops.data?.loops) return null;
  return (
    <Choice
      value={value ?? ""}
      onChange={(v) => onChange(v || null)}
      options={[{ value: "", label: `default (${loops.data.default})` }, ...loops.data.loops.map((l) => ({ value: l.name, label: l.source === "project" ? `${l.name} (project)` : l.name }))]}
    />
  );
}

/**
 * What supervision is doing with a task: its agent waiting on a Paseo permission card (answer it in
 * Paseo), or an automatic retry scheduled after a timeout or a failure.
 */
export function SupervisionBadges({ issue, attempt }: { issue: any; attempt?: any }) {
  const out: ReactNode[] = [];
  if (attempt && !attempt.ended_at && attempt.waiting === "permission") out.push(<Badge key="perm" label="waiting on permission in Paseo" tone="warning" />);
  if (attempt && !attempt.ended_at && attempt.waiting === "signoff") out.push(<Badge key="gate" label="waiting on your sign-off" tone="warning" />);
  if (issue.retry_at) {
    out.push(<Badge key="retry" label={`retry ${issue.retries + 1} at ${when(issue.retry_at, "time")}`} tone="info" />);
  }
  return out.length ? <>{out}</> : null;
}

/** A rounded square with an icon in a tinted colour: what kind of thing a row is. */
export function KindTile({ icon, color, size = 28 }: { icon: string; color: string; size?: number }) {
  return (
    <View style={{ width: size, height: size, borderRadius: 8, alignItems: "center", justifyContent: "center", backgroundColor: tint(color, "26") }}>
      <Icon name={icon} size={16} color={color} />
    </View>
  );
}

/** A task's status as a small mark: a dashed ring not started, a half-filled ring under way, a check done. */
export function StatusMark({ status }: { status: string }) {
  const c = useColors();
  const label = status.replace("_", " ");
  if (status === "Done")
    return (
      <View accessibilityLabel={label} style={{ width: 14, height: 14, borderRadius: 7, backgroundColor: c.statusSuccess, alignItems: "center", justifyContent: "center" }}>
        <Icon name="Check" size={10} color={c.surface0} />
      </View>
    );
  if (status === "Backlog") return <View accessibilityLabel={label} style={{ width: 14, height: 14, borderRadius: 7, borderWidth: 2, borderColor: c.foregroundMuted, borderStyle: "dashed" }} />;
  const color = { success: c.statusSuccess, warning: c.statusWarning, danger: c.statusDanger, info: c.accent, muted: c.foregroundMuted }[STATUS_TONE[status] ?? "muted"];
  return (
    <View accessibilityLabel={label} style={{ width: 14, height: 14, borderRadius: 7, borderWidth: 2, borderColor: color, overflow: "hidden" }}>
      <View style={{ position: "absolute", right: 0, top: 0, bottom: 0, width: "50%", backgroundColor: color }} />
    </View>
  );
}
