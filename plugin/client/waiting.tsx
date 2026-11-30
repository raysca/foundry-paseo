// Waiting on you across projects (M3.6) on Foundry's home: every item that needs you, most unblocking
// first, then oldest. Tapping one opens it (the task, the feature or the project manager's card).
import { Pressable, View } from "react-native";
import { Badge, Card, epoch, go, KindTile, plural, Row, SCREEN, Section, T, useColors, type State } from "./kit";

const KIND_LABEL: Record<string, string> = {
  review: "review",
  question: "question",
  signoff: "sign-off",
  discovered: "discovered",
  doc: "doc",
  clarify: "clarify",
  planning_failed: "planning failed",
  delivery: "verify / ship",
  card: "card",
};

/** Each kind's icon and colour, as on the project home's Waiting on you. */
function kindTile(kind: string, c: ReturnType<typeof useColors>) {
  const m: Record<string, [string, string]> = {
    review: ["Eye", c.accent],
    question: ["MessageCircleQuestion", c.statusWarning],
    signoff: ["ShieldCheck", c.statusWarning],
    discovered: ["Sparkles", c.foregroundMuted],
    doc: ["FileText", c.statusWarning],
    clarify: ["MessageCircleQuestion", c.statusWarning],
    planning_failed: ["TriangleAlert", c.statusDanger],
    delivery: ["Rocket", c.accent],
    card: ["Layers", c.accent],
  };
  const [icon, color] = m[kind] ?? ["CircleDot", c.foregroundMuted];
  return { icon, color };
}

/** How long it has waited, roughly: "3 h", "2 d". */
export function waited(since: string, now = Date.now()) {
  const h = Math.max(0, Math.floor((now - epoch(since)) / 3_600_000));
  return h < 1 ? "just now" : h < 48 ? `${h} h` : `${Math.floor(h / 24)} d`;
}

export function openItem(i: any) {
  const o = i.open;
  if (o.screen === "issue") go(SCREEN.issue, { key: o.key });
  else if (o.screen === "feature") go(SCREEN.feature, { id: String(o.id) });
  else if (o.screen === "chat") go(SCREEN.chat, { project: o.project, ...(o.thread ? { thread: o.thread } : {}) });
  else go(SCREEN.home, o.project ? { project: o.project } : {});
}

export function WaitingEverywhere({ s }: { s: State }) {
  const c = useColors();
  const items = ((s as any).waiting as any[] | undefined) ?? [];
  if (!items.length) return null;
  const many = new Set(items.map((i) => i.project_id)).size > 1;
  return (
    <Section title={`Waiting on you (${items.length})`}>
      <T muted size={12}>Most unblocking first: answering the top one lets the most work move.</T>
      <Card style={{ padding: 0, gap: 0 }}>
        {items.map((i) => (
          <Pressable
            key={i.id}
            accessibilityRole="link"
            onPress={() => openItem(i)}
            style={{ flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: 10, padding: 12, borderTopWidth: 1, borderColor: c.border, marginTop: -1 }}
          >
            <KindTile {...kindTile(i.kind, c)} />
            <View style={{ flexGrow: 1, flexShrink: 1, flexBasis: 220, minWidth: 0, gap: 2 }}>
              <Row wrap>
                {many ? <T mono muted size={12}>{i.project_key}</T> : null}
                {i.key ? <T mono muted size={12}>{i.key}</T> : null}
                <T bold>{i.title}</T>
                <Badge label={KIND_LABEL[i.kind] ?? i.kind} tone={i.kind === "planning_failed" ? "danger" : "muted"} />
              </Row>
              <T muted size={12}>{i.detail} · waiting {waited(i.since)}</T>
            </View>
            {i.unblocks ? <Badge label={`unblocks ${plural(i.unblocks, "task")}`} tone="warning" /> : null}
          </Pressable>
        ))}
      </Card>
    </Section>
  );
}
