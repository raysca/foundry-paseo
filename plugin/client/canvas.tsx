// The loop canvas (after LoopForge's): the loop's steps as nodes in run order, with the edges that go back
// drawn underneath: a review's rework to the step it sends back to, a check, repro or page step's fix rounds
// to the agent before it. Laid out automatically, because a Foundry loop is a line with back edges.
import { Icon } from "@getpaseo/plugin/client/ui";
import { Pressable, ScrollView, Text, View } from "react-native";
import { useColors } from "./kit";

export interface Step {
  kind: string;
  name: string;
  prompt?: string;
  scripts?: string[];
  paths?: string[];
  script?: string;
  service?: string;
  back_to?: string;
  max_reworks?: number;
  max_fix_rounds?: number;
  timeout_minutes?: number;
  profile?: string;
}

export const KIND_LABEL: Record<string, string> = { agent: "Agent", check: "Checks", repro: "Repro", page: "Page check", review: "Review", human: "Human gate" };
/** Each kind's lucide icon, the same everywhere a step is shown. */
export const KIND_ICON: Record<string, string> = { agent: "Sparkles", check: "SquareTerminal", repro: "RotateCcw", page: "Eye", review: "Check", human: "UserRound" };

// ponytail: Paseo's theme has no info blue, so the checks' blue is the design's own.
const BLUE = "#6aa7ff";

/** Each kind's colour, as on the canvas. */
export const kindTone = (c: { accent: string; statusSuccess: string; statusWarning: string }): Record<string, string> => ({ agent: c.accent, check: BLUE, repro: c.statusWarning, page: BLUE, review: c.statusSuccess, human: c.statusWarning });

/** A step kind's icon in its colour. */
export function KindIcon({ kind, size = 12 }: { kind: string; size?: number }) {
  const c = useColors();
  return <Icon name={KIND_ICON[kind] ?? "Circle"} size={size} color={kindTone(c)[kind] ?? c.foreground} />;
}

/** One line under a step's name: what it runs or what it's told. */
export function stepSummary(s: Step) {
  if (s.kind === "agent" || s.kind === "review" || s.kind === "human") return [s.profile ? `profile ${s.profile}` : "", s.prompt ? s.prompt.split("\n")[0]! : ""].filter(Boolean).join(" · ") || (s.kind === "agent" ? "the builder's turn" : s.kind === "review" ? "the reviewer's verdict" : "your sign-off");
  if (s.kind === "check") return s.scripts ? (s.scripts.length ? s.scripts.join(", ") : "only the task's own checks") : "every paseo.json script";
  if (s.kind === "repro") return `${s.script ?? "the test script"} without and with the fix`;
  if (s.kind === "page") return `${s.script ?? "page-check"} against ${s.service ?? "the service"}`;
  return "";
}

/** The edges that go back: review rework, and fix rounds of a check, repro or page step. */
export function backEdges(steps: Step[]) {
  const out: { from: number; to: number; label: string }[] = [];
  steps.forEach((s, i) => {
    if ((s.kind === "review" || s.kind === "human") && s.back_to) {
      const to = steps.findIndex((x) => x.name === s.back_to);
      if (to >= 0 && to < i) out.push({ from: i, to, label: s.kind === "review" ? `on rework${s.max_reworks !== undefined ? ` · up to ${s.max_reworks}` : ""}` : "on reject" });
    }
    if (["check", "repro", "page"].includes(s.kind)) {
      let to = -1;
      for (let j = i - 1; j >= 0; j--) if (steps[j]!.kind === "agent") (to = j), (j = -1);
      if (to >= 0 && s.max_fix_rounds !== 0) out.push({ from: i, to, label: `on failure${s.max_fix_rounds !== undefined ? ` · ${s.max_fix_rounds} fix round${s.max_fix_rounds === 1 ? "" : "s"}` : ""}` });
    }
  });
  return out;
}

const W = 168;
const H = 70;
const GAP = 44;
const PAD = 12;
const LANE = 26;

/**
 * Where an attempt got to, for the replay: steps before `index` are done, the step at `index` is the one it
 * is on (or stopped at, once it ended without passing). A passed attempt has every step done.
 */
export interface Progress {
  index: number;
  ended: boolean;
  outcome?: string | null;
}

export function stepState(i: number, p?: Progress): "done" | "current" | "stopped" | "pending" | null {
  if (!p) return null;
  if (p.ended && p.outcome === "passed") return "done";
  if (i < p.index) return "done";
  if (i === p.index) return p.ended ? "stopped" : "current";
  return "pending";
}

/**
 * Back edges drawn under the steps. Edges that go back to the same step for the same reason share one
 * line, and lines that don't overlap share a lane, so a loop with many checks stays short (BUGS U12).
 */
export function backLanes(edges: { from: number; to: number; label: string }[]) {
  const groups = new Map<string, { to: number; froms: number[]; labels: string[]; failure: boolean }>();
  for (const e of edges) {
    const failure = e.label.startsWith("on failure");
    const k = `${e.to}:${failure ? "f" : e.label.split(" ")[1]}`;
    const g = groups.get(k) ?? { to: e.to, froms: [], labels: [], failure };
    g.froms.push(e.from);
    if (!g.labels.includes(e.label)) g.labels.push(e.label);
    groups.set(k, g);
  }
  const list = [...groups.values()]
    .map((g) => ({ ...g, from: Math.max(...g.froms), label: g.labels.length === 1 ? g.labels[0]! : g.labels[0]!.split(" · ")[0]! }))
    .sort((a, b) => a.from - a.to - (b.from - b.to) || a.to - b.to);
  const lanes: { to: number; from: number }[][] = [];
  const out: ((typeof list)[number] & { lane: number })[] = [];
  for (const g of list) {
    // Two lines share a lane only if their spans don't meet, not even at one step.
    let lane = lanes.findIndex((l) => l.every((o) => g.from < o.to || o.from < g.to));
    if (lane < 0) lane = lanes.push([]) - 1;
    lanes[lane]!.push(g);
    out.push({ ...g, lane });
  }
  return { lanes: lanes.length, edges: out };
}

export function LoopCanvas({ steps, selected, onSelect, active, errors = {}, progress, counts = {} }: { steps: Step[]; selected?: number | null; onSelect?: (i: number) => void; active?: string | null; errors?: Record<number, string[]>; progress?: Progress; counts?: Record<number, string> }) {
  const c = useColors();
  const { lanes, edges } = backLanes(backEdges(steps));
  const width = PAD * 2 + steps.length * W + Math.max(0, steps.length - 1) * GAP;
  const height = PAD * 2 + H + (lanes ? 18 + lanes * LANE : 0);
  const x = (i: number) => PAD + i * (W + GAP);
  const line = (style: object, color = c.foregroundMuted) => <View style={{ position: "absolute", backgroundColor: color, ...style }} />;
  return (
    <ScrollView horizontal style={{ backgroundColor: c.surface0, borderColor: c.border, borderWidth: 1, borderRadius: 8 }}>
      <View style={{ width, height }}>
        {steps.map((_, i) =>
          i ? (
            <View key={`f${i}`}>
              {line({ left: x(i - 1) + W, top: PAD + H / 2, width: GAP - 6, height: 1.5 })}
              <View style={{ position: "absolute", left: x(i) - 10, top: PAD + H / 2 - 6 }}><Icon name="ChevronRight" size={12} color={c.foregroundMuted} /></View>
            </View>
          ) : null,
        )}
        {edges.map((e, n) => {
          const y = PAD + H + 18 + e.lane * LANE;
          const fx = x(e.from) + W / 2 + 8;
          const tx = x(e.to) + W / 2 - 8;
          const color = e.failure ? c.statusWarning : c.statusDanger;
          return (
            <View key={`b${n}`}>
              {e.froms.map((f) => <View key={f}>{line({ left: x(f) + W / 2 + 8, top: PAD + H, width: 1.5, height: y - PAD - H }, color)}</View>)}
              {line({ left: tx, top: y, width: fx - tx, height: 1.5 }, color)}
              {line({ left: tx, top: PAD + H + 8, width: 1.5, height: y - PAD - H - 8 }, color)}
              <View style={{ position: "absolute", left: tx - 5, top: PAD + H - 1 }}><Icon name="ChevronUp" size={12} color={color} /></View>
              <Text style={{ position: "absolute", left: tx + 8, top: y - 15, color, fontSize: 11 }}>{e.label}</Text>
            </View>
          );
        })}
        {steps.map((s, i) => {
          const sel = selected === i;
          const err = errors[i]?.length;
          const st = stepState(i, progress);
          const on = active === s.name || st === "current";
          const border = err || st === "stopped" ? c.statusDanger : sel || st === "current" ? c.accent : st === "done" ? c.statusSuccess : c.border;
          const node = (
            <View
              style={{
                width: W,
                height: H,
                borderRadius: 8,
                borderWidth: sel || st === "current" || st === "stopped" ? 2 : 1,
                borderColor: border,
                backgroundColor: on ? c.surface2 : c.surface1,
                opacity: st === "pending" ? 0.6 : 1,
                padding: 8,
                gap: 2,
              }}
            >
              <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
                <KindIcon kind={s.kind} size={13} />
                <Text numberOfLines={1} style={{ color: c.foreground, fontSize: 13, fontWeight: "600", flexShrink: 1 }}>
                  {i + 1}. {s.name}
                </Text>
                {err ? <View accessibilityLabel="has a problem"><Icon name="TriangleAlert" size={12} color={c.statusDanger} /></View> : null}
                {st === "done" ? <View accessibilityLabel="done"><Icon name="Check" size={12} color={c.statusSuccess} /></View> : null}
                {st === "stopped" ? <View accessibilityLabel="stopped here"><Icon name="X" size={12} color={c.statusDanger} /></View> : null}
              </View>
              <Text style={{ color: c.foregroundMuted, fontSize: 11 }}>{KIND_LABEL[s.kind] ?? s.kind}{on ? " · running" : st === "stopped" ? " · stopped here" : ""}{counts[i] ? ` · ${counts[i]}` : ""}</Text>
              <Text numberOfLines={1} style={{ color: c.foregroundMuted, fontSize: 11, fontFamily: "monospace" }}>
                {stepSummary(s)}
              </Text>
            </View>
          );
          return (
            <View key={`n${i}`} style={{ position: "absolute", left: x(i), top: PAD }}>
              {onSelect ? (
                <Pressable accessibilityRole="button" accessibilityLabel={`Step ${i + 1}: ${s.name}`} onPress={() => onSelect(i)}>
                  {node}
                </Pressable>
              ) : (
                node
              )}
            </View>
          );
        })}
      </View>
    </ScrollView>
  );
}
