// The project's first screen: features in Pending, In progress and Completed, each with a progress bar
// computed from its tasks, what waits on you, and a form for a new feature.
import type { PluginScreenProps, ProjectRef } from "@getpaseo/plugin/client";
import { useProject, useProjects, useRpc } from "@getpaseo/plugin/client";
import { Loading, ScrollView, useToast } from "@getpaseo/plugin/client/ui";
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { View } from "react-native";
import { phaseText, Badge, Btn, Card, Choice, ConfirmBtn, Empty, Field, go, LoopPick, Page, Progress, Row, SCREEN, Section, STATUS_TONE, SupervisionBadges, T, Themed, useAct, useColors, useFoundry, useLoops, type State } from "./kit";
import { actionRpc } from "../shared/rpc";
import { PROFILE_ROLES } from "../shared/roles";

export function HomeScreen(props: PluginScreenProps) {
  return (
    <Themed theme={props.theme}>
      {/* A tap on a button with the keyboard up acts at once, not only closing it (BUGS UI12). */}
      <ScrollView keyboardShouldPersistTaps="handled">
        {props.params.project ? <Home projectKey={props.params.project} /> : <Projects hostId={props.host.id} />}
      </ScrollView>
    </Themed>
  );
}

const BUCKETS = [
  ["pending", "Pending"],
  ["in_progress", "In progress"],
  ["completed", "Completed"],
] as const;

function Home({ projectKey }: { projectKey?: string }) {
  const q = useFoundry();
  const [bucket, setBucket] = useState<"all" | (typeof BUCKETS)[number][0]>("all");
  const [status, setStatus] = useState<"active" | "paused" | "cancelled" | "all">("active");
  const [changedOnly, setChangedOnly] = useState(false);
  if (!q.data) return q.error ? <Page><T>Foundry isn't reachable: {String(q.error)}</T></Page> : <Loading />;
  const s = q.data;
  if (s.deleted) return <DataDeleted home={s.deleted} />;
  if (s.safe_mode) return <SafeMode info={s.safe_mode} />;
  const project = s.projects.find((p) => p.key === projectKey);
  if (!project) return <Page crumbs={[{ label: "Foundry", onPress: () => go(SCREEN.home) }]}><T>No Foundry project {projectKey}.</T></Page>;
  const rows = (s.overview.rows as any[]).filter((r) => r.project_id === project.id);
  const live = rows.filter((r) => (status === "all" ? true : r.status === status) && (!changedOnly || r.spec_changed));
  const other = status === "active" && !changedOnly ? rows.filter((r) => r.status !== "active") : [];
  const proposedCards = s.cards.filter((c: any) => c.project_id === project.id && c.status === "proposed").length;
  return (
    <Page crumbs={[{ label: "Foundry", onPress: () => go(SCREEN.home) }, { label: project.name }]}>
      <T muted size={12} mono>{project.key} · {project.repo} · base {project.base_ref}</T>
      <Row wrap>
        <Btn label={proposedCards ? `Project manager (${proposedCards} card${proposedCards === 1 ? "" : "s"})` : "Project manager"} onPress={() => go(SCREEN.chat, { project: project.key })} />
      </Row>
      <Halted halted={!!s.halted} />
      <AutostartPaused paused={s.autostart_paused} />
      <NoChecks project={project} />
      <ShipMode project={project} />
      <DefaultLoop project={project} />
      <WhatsNew ob={s.onboarding} />
      <Setup setup={s.setup} />
      <NewFeature projectKey={project.key} />
      <QuickTasks s={s} project={project} />
      <Row wrap>
        <Choice value={bucket} onChange={setBucket} options={[{ value: "all", label: "All" }, ...BUCKETS.map(([b, name]) => ({ value: b, label: name }))]} />
        <Choice value={status} onChange={setStatus} options={[{ value: "active", label: "Active" }, { value: "paused", label: "Paused" }, { value: "cancelled", label: "Cancelled" }, { value: "all", label: "Any status" }]} />
        <Choice value={changedOnly ? "changed" : "any"} onChange={(v) => setChangedOnly(v === "changed")} options={[{ value: "any", label: "Any spec" }, { value: "changed", label: "Spec changed" }]} />
      </Row>
      {BUCKETS.filter(([b]) => bucket === "all" || bucket === b).map(([b, name]) => {
        const list = live.filter((r) => r.bucket === b);
        return (
          <Section key={b} title={`${name} (${list.length})`}>
            {list.length ? list.map((r) => <FeatureCard key={r.id} r={r} />) : <Empty text={b === "completed" ? "Nothing shipped yet." : "None."} />}
          </Section>
        );
      })}
      {other.length ? (
        <Section title={`Paused or cancelled (${other.length})`}>
          {other.map((r) => (
            <FeatureCard key={r.id} r={r} />
          ))}
        </Section>
      ) : null}
    </Page>
  );
}

/** The project's loops: its default, a warning for a loop file that doesn't validate, and the library. */
function DefaultLoop({ project }: { project: any }) {
  const loops = useLoops(project.id);
  const n = loops.data?.loops.length;
  return (
    <View style={{ gap: 4 }}>
      <Row wrap>
        <T muted size={13}>Tasks run on {project.default_loop ?? "backend"} by default{n ? `, out of ${n} loops` : ""}.</T>
        <Btn label="Loops" onPress={() => go(SCREEN.loops, { project: project.key })} />
      </Row>
      {(loops.data?.invalid ?? []).map((x) => (
        <T key={x.name} size={12}>⚠ .foundry/loops/{x.name}.yaml can't be used: {x.errors.join(" ")}</T>
      ))}
    </View>
  );
}

/** How this project ships a finished feature. */
function ShipMode({ project }: { project: any }) {
  const act = useAct();
  return (
    <Row wrap>
      <T muted size={13}>Ship features by:</T>
      <Choice
        value={project.ship_mode}
        onChange={(mode) => void act.run("project.set_ship_mode", { id: project.id, mode })}
        options={[
          { value: "pr", label: "GitHub pull request (gh, when the repo has a remote)" },
          { value: "local_merge", label: "Local merge into base" },
        ]}
      />
    </Row>
  );
}

function FeatureCard({ r }: { r: any }) {
  const base = r.delivery_label ?? r.planning_label ?? (r.progress.percent != null ? `${r.progress.percent}% · ${r.progress.done} of ${r.progress.total} tasks done` : r.stage);
  const label = r.slices?.total > 1 && r.slices.front ? `Slice ${r.slices.front} of ${r.slices.total} · ${base}` : base;
  return (
    <Card onPress={() => go(SCREEN.feature, { id: String(r.id) })}>
      <Row wrap>
        <T bold>{r.title}</T>
        {r.spec_changed ? <Badge label="spec changed" tone="warning" /> : null}
        {r.waiting_on_you ? <Badge label={`${r.waiting_on_you} waiting on you`} tone="info" /> : null}
        {r.planning_error ? <Badge label="planning failed" tone="danger" /> : null}
        {r.status !== "active" ? <Badge label={r.status} /> : null}
      </Row>
      <T muted size={13}>
        {label}
        {r.coverage.total ? ` · ${r.coverage.covered} of ${r.coverage.total} requirements covered` : ""}
      </T>
      {r.phase?.state === "drafting" ? <T size={12}>{phaseText(r.phase)}</T> : null}
      <Progress split={r.progress.split} total={r.progress.total} />
    </Card>
  );
}

/** What the setup check found to fix, other than missing profiles (the welcome guide sets those up). */
function SetupFindings({ setup }: { setup: any }) {
  const bad = (setup?.findings ?? []).filter((f: any) => (f.level === "error" || f.level === "warn") && f.code !== "PROFILE_MISSING");
  return (
    <>
      {bad.map((f: any) => (
        <T key={f.code} size={13}>
          {f.message}
          {f.fix ? ` ${f.fix}` : ""}
        </T>
      ))}
    </>
  );
}

/** The one setup card, on every screen that needs it (BUGS UX11). Missing profiles open the agents step. */
function Setup({ setup }: { setup: any }) {
  const bad = (setup?.findings ?? []).filter((f: any) => f.level === "error" || f.level === "warn");
  if (!bad.length) return null;
  const missing = bad.some((f: any) => f.code === "PROFILE_MISSING");
  return (
    <Card>
      <T bold>Setup needs attention</T>
      {missing ? (
        <>
          <T size={13}>Foundry's agent profiles aren't all set up, so no agent can start.</T>
          <Row>
            {/* Foundry's home shows the welcome guide's agents step while a profile is missing (BUGS UX3). */}
            <Btn label="Set up Foundry's agents" kind="primary" onPress={() => go(SCREEN.home)} />
          </Row>
        </>
      ) : null}
      <SetupFindings setup={setup} />
      <T muted size={12}>Settings → Foundry runs the check again.</T>
    </Card>
  );
}

function NewFeature({ projectKey }: { projectKey: string }) {
  const act = useAct();
  const [open, setOpen] = useState(false);
  const [idea, setIdea] = useState("");
  const [grill, setGrill] = useState<"none" | "light" | "normal">("light");
  const [flow, setFlow] = useState<"standard" | "quick">("standard");
  if (!open) return <Row><Btn label="New feature" kind="primary" onPress={() => setOpen(true)} /></Row>;
  return (
    <Card>
      <T bold>New feature</T>
      <T muted size={13}>The first line is the title. The project manager can ask you Clarify questions before it writes the spec.</T>
      <Field value={idea} onChange={setIdea} placeholder={"Shout mode\nLet the CLI print its input in upper case."} multiline />
      <Row wrap>
        <T muted size={13}>Flow:</T>
        <Choice value={flow} onChange={setFlow} options={[{ value: "standard", label: "Standard (approve spec, plan, tasks)" }, { value: "quick", label: "Quick (one approval)" }]} />
      </Row>
      <Row wrap>
        <T muted size={13}>Questions:</T>
        <Choice value={grill} onChange={setGrill} options={[{ value: "none", label: "None" }, { value: "light", label: "One round" }, ...(flow === "quick" ? [] : [{ value: "normal" as const, label: "Up to two rounds" }])]} />
      </Row>
      <Row>
        <Btn
          label={act.pending ? "Creating" : "Create"}
          kind="primary"
          disabled={!idea.trim() || act.pending}
          onPress={async () => {
            const r = await act.run("feature.create", { project: projectKey, idea, grill: flow === "quick" && grill === "normal" ? "light" : grill, flow });
            if (r?.id) {
              setIdea("");
              setOpen(false);
              go(SCREEN.feature, { id: String(r.id) });
            }
          }}
        />
        <Btn label="Cancel" onPress={() => setOpen(false)} />
      </Row>
    </Card>
  );
}

/** Foundry's first screen: the git projects registered in Paseo, as cards. One already used with Foundry
 * opens its features; any other starts with one tap (key, name and base branch come from the repo). */
function Projects({ hostId }: { hostId: string }) {
  const q = useFoundry();
  const refs = useProjects({ hosts: [hostId], where: (p) => p.kind === "git", orderBy: "displayName" });
  if (!q.data) return q.error ? <Page><T>Foundry isn't reachable: {String(q.error)}</T></Page> : <Loading />;
  const s = q.data;
  if (s.deleted) return <DataDeleted home={s.deleted} />;
  if (s.safe_mode) return <SafeMode info={s.safe_mode} />;
  const ob = s.onboarding;
  const profilesMissing = (s.setup?.findings ?? []).some((f: any) => f.code === "PROFILE_MISSING");
  // The guide stays until the agents are set up, even if it was skipped: nothing runs without them (BUGS UX1).
  const wizard = ob && (profilesMissing || (!ob.welcome_dismissed && (!s.projects.length || !s.features.length)));
  const cards = refs.length ? (
    <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 12 }}>
      {refs.map((ref) => (
        <ProjectCard key={ref.id} projectRef={ref} s={s} />
      ))}
    </View>
  ) : (
    <Card>
      <T>Paseo has no git projects yet.</T>
      <T muted size={13}>Add one with "Add project" in Paseo's sidebar, then come back here.</T>
    </Card>
  );
  if (wizard) return <Welcome s={s} cards={cards} profilesMissing={profilesMissing} />;
  return (
    <Page crumbs={[{ label: "Foundry" }]}>
      <WhatsNew ob={ob} />
      <Setup setup={s.setup} />
      <T muted size={13}>Your Paseo projects. Pick one to plan and build features in it.</T>
      {cards}
      <Orphans s={s} hostId={hostId} />
    </Page>
  );
}

/** First open: set up the agents (required), pick a project, start a first feature. */
function Welcome({ s, cards, profilesMissing }: { s: State; cards: React.ReactNode; profilesMissing: boolean }) {
  const act = useAct();
  return (
    <Page crumbs={[{ label: "Foundry" }]}>
      <T bold size={18}>Welcome to Foundry</T>
      {/* A pending gate refuses actions the wizard leads to, so it shows here too (BUGS S13). */}
      {s.onboarding?.gates?.length ? (
        <Card>
          <GateList ob={s.onboarding} />
        </Card>
      ) : null}
      <T muted size={13}>Three steps: choose the agents Foundry works with, pick a project, and start a first feature.</T>
      <Step n={1} title="Set up your agents" done={!profilesMissing}>
        {profilesMissing ? <AgentsStep setup={s.setup} /> : <T size={13}>Foundry's agent profiles are set up. Change their models any time in Paseo's settings.</T>}
        <SetupFindings setup={s.setup} />
      </Step>
      <Step n={2} title="Pick a project" done={s.projects.length > 0} locked={profilesMissing}>
        {profilesMissing ? <T muted size={13}>Finish step 1 first.</T> : cards}
      </Step>
      <Step n={3} title="Start a first feature" done={s.features.length > 0} locked={profilesMissing || !s.projects.length}>
        {s.projects.length && !profilesMissing ? (
          <>
            <T size={13}>Open your project and press New feature. Foundry clarifies the idea with you, writes a spec and a plan for your approval, then builds it task by task.</T>
            <Row wrap>
              {s.projects.map((p: any) => (
                <Btn key={p.key} label={`Open ${p.name}`} kind="primary" onPress={() => go(SCREEN.home, { project: p.key })} />
              ))}
            </Row>
          </>
        ) : (
          <T muted size={13}>After you pick a project.</T>
        )}
      </Step>
      {/* No skipping step 1: without the agents nothing in Foundry can run (BUGS UX2). */}
      {profilesMissing ? null : (
        <Row>
          <Btn label="Skip the guide" onPress={() => void act.run("onboarding.dismiss_welcome")} />
        </Row>
      )}
    </Page>
  );
}

function Step({ n, title, done, locked, children }: { n: number; title: string; done: boolean; locked?: boolean; children: React.ReactNode }) {
  const c = useColors();
  return (
    <Card style={{ opacity: locked ? 0.6 : 1 }}>
      <Row>
        <T bold style={{ color: done ? c.statusSuccess : c.foreground }}>{done ? "✓" : `${n}.`} {title}</T>
        {n === 1 && !done ? <Badge label="required" tone="warning" /> : null}
      </Row>
      {children}
    </Card>
  );
}

type Harness = { id: string; label: string; status: string; models: { id: string; label: string; isDefault?: boolean }[] };

/** Each missing profile gets a harness and a model from what Paseo has here. Nothing is written until Continue. */
function AgentsStep({ setup }: { setup: any }) {
  const action = useRpc(actionRpc);
  const act = useAct();
  const h = useQuery({
    queryKey: ["foundry-harnesses"],
    queryFn: async () => {
      const r = (await action({ action: "setup.harnesses", args: {} })) as any;
      if (r?.error) throw new Error(r.error.message);
      return r as Harness[];
    },
  });
  const missing = new Set(
    (setup?.findings ?? [])
      .filter((f: any) => f.code === "PROFILE_MISSING")
      .map((f: any) => /"(foundry-[a-z]+)"/.exec(f.message)?.[1])
      .filter(Boolean),
  );
  const [picked, setPicked] = useState<Record<string, { harness?: string; model?: string }>>({});
  if (h.isLoading) return <T muted size={13}>Asking Paseo which agents are available…</T>;
  if (h.error) return <T size={13}>Couldn't read Paseo's agents: {String(h.error)}</T>;
  const ready = (h.data ?? []).filter((x) => x.status === "ready");
  if (!ready.length)
    return (
      <>
        <T size={13}>Paseo reports no ready agent harness on this machine. Install or enable one (Claude Code, Codex, OpenCode or another) in Paseo's settings, then refresh.</T>
        <Row>
          <Btn label="Refresh" onPress={() => void h.refetch()} />
        </Row>
      </>
    );
  const choiceFor = (id: string) => {
    const p = picked[id] ?? {};
    const harness = ready.find((x) => x.id === p.harness) ?? ready[0]!;
    const model = harness.models.find((m) => m.id === p.model) ?? harness.models.find((m) => m.isDefault) ?? harness.models[0];
    return { harness, model };
  };
  const roles = PROFILE_ROLES.filter((r) => missing.has(r.id));
  const complete = roles.every((r) => choiceFor(r.id).model);
  return (
    <>
      <T size={13}>Foundry runs four kinds of agent, each as a Paseo agent profile. Choose the harness and model for each. Foundry suggests the harness's default model; models change often, so check it.</T>
      {PROFILE_ROLES.map((r) => {
        if (!missing.has(r.id))
          return (
            <View key={r.id} style={{ gap: 2 }}>
              <T bold size={13}>{r.name} ✓</T>
              <T muted size={12}>{r.does} Already set up as {r.id}; change it in Paseo's settings.</T>
            </View>
          );
        const { harness, model } = choiceFor(r.id);
        return (
          <View key={r.id} style={{ gap: 4, paddingVertical: 4 }}>
            <T bold size={13}>{r.name}</T>
            <T muted size={12}>{r.does}</T>
            <Choice value={harness.id} options={ready.map((x) => ({ value: x.id, label: x.label }))} onChange={(v) => setPicked((o) => ({ ...o, [r.id]: { harness: v } }))} />
            {harness.models.length ? (
              <Choice
                value={model?.id ?? ""}
                options={harness.models.map((m) => ({ value: m.id, label: m.label }))}
                onChange={(v) => setPicked((o) => ({ ...o, [r.id]: { harness: harness.id, model: v } }))}
              />
            ) : (
              <T muted size={12}>Paseo lists no models for {harness.label}.</T>
            )}
          </View>
        );
      })}
      <T muted size={12}>Continue adds only these profiles to Paseo's settings, plus a foundry-&lt;harness&gt; provider that hides Paseo's own agent tools from Foundry's agents. Profiles you already have are never changed.</T>
      <Row>
        <Btn
          label={act.pending ? "Saving…" : "Continue"}
          kind="primary"
          disabled={!complete || act.pending}
          onPress={() =>
            void act.run("setup.create_profiles", {
              choices: roles.map((r) => {
                const { harness, model } = choiceFor(r.id);
                return { role: r.role, harness: harness.id, model: model!.id };
              }),
            })
          }
        />
      </Row>
    </>
  );
}

/** Changes you must acknowledge before the actions they cover run again. */
function GateList({ ob }: { ob: any }) {
  const act = useAct();
  return (
    <>
      {(ob?.gates ?? []).map((g: any) => (
        <View key={g.id} style={{ gap: 4 }}>
          <Badge label="changes how Foundry acts on your code" tone="warning" />
          <T size={13}>{g.text}</T>
          <Row>
            <Btn label="Got it" kind="primary" onPress={() => void act.run("onboarding.ack_gate", { id: g.id })} />
          </Row>
        </View>
      ))}
    </>
  );
}

/** After an update: what changed since you last looked, and any change you must acknowledge. */
function WhatsNew({ ob }: { ob: any }) {
  const act = useAct();
  if (!ob || (!ob.whats_new?.length && !ob.gates?.length)) return null;
  return (
    <Card>
      <T bold>What's new in Foundry {ob.version}</T>
      {(ob.whats_new ?? []).map((c: any) => (
        <View key={c.version} style={{ gap: 2 }}>
          {ob.whats_new.length > 1 ? <T muted size={12}>{c.version}</T> : null}
          {c.notes.map((n: string, i: number) => (
            <T key={i} size={13}>• {n}</T>
          ))}
        </View>
      ))}
      <GateList ob={ob} />
      {ob.whats_new?.length ? (
        <Row>
          <Btn label="Dismiss" onPress={() => void act.run("onboarding.ack_whats_new")} />
        </Row>
      ) : null}
    </Card>
  );
}

function DataDeleted({ home }: { home: string }) {
  return (
    <Page crumbs={[{ label: "Foundry" }]}>
      <Card>
        <T bold>Foundry's data was deleted.</T>
        <T size={13}>{home} is gone. Uninstall Foundry in Paseo's plugin settings, or reload it there to start fresh.</T>
      </Card>
    </Page>
  );
}

/** Foundry couldn't open its database; nothing was changed. */
function SafeMode({ info }: { info: any }) {
  return (
    <Page crumbs={[{ label: "Foundry" }]}>
      <Card>
        <Badge label="safe mode" tone="danger" />
        <T bold>Foundry couldn't open its data, so it changed nothing and is paused.</T>
        <T size={13}>{info.message}</T>
        <T size={13}>Your data is untouched in {info.home}.</T>
        {info.backup ? <T size={13}>The copy taken before the last upgrade is {info.backup}.</T> : null}
        <T muted size={12}>
          {info.code === "STORE_TOO_NEW"
            ? "A newer Foundry wrote this data. Install that version again to use it."
            : info.partial
              ? "Part of the upgrade was applied, so the previous Foundry version won't open this data as it is. To go back to that version, restore the copy named above (the message says how). Or report the message above."
              : "Reinstall the previous Foundry version to keep working, or report the message above."}
        </T>
      </Card>
    </Page>
  );
}

const projectStats = (s: State, id: number) => {
  const rows = (s.overview.rows as any[]).filter((r) => r.project_id === id && r.status === "active");
  return {
    inProgress: rows.filter((r) => r.bucket === "in_progress").length,
    pending: rows.filter((r) => r.bucket === "pending").length,
    done: rows.filter((r) => r.bucket === "completed").length,
    waiting: rows.reduce((n, r) => n + (r.waiting_on_you ?? 0), 0),
  };
};

function ProjectCard({ projectRef, s }: { projectRef: ProjectRef; s: State }) {
  const p = useProject(projectRef);
  const act = useAct();
  const [confirming, setConfirming] = useState(false);
  const match = useRootMatch(p ? [p.rootPath] : [], s);
  if (!p) return null;
  const id = match?.[p.rootPath];
  const f = s.projects.find((x: any) => (id !== undefined ? x.id === id : x.repo === p.rootPath));
  const adopt = async () => {
    const r = await act.run("project.adopt", { repo: p.rootPath, name: p.displayName, acknowledged: true });
    if (r?.key) go(SCREEN.home, { project: r.key });
  };
  const st = f ? projectStats(s, f.id) : null;
  return (
    <Card onPress={confirming ? undefined : () => (f ? go(SCREEN.home, { project: f.key }) : setConfirming(true))} style={{ width: 300 }}>
      <Row wrap>
        <T bold>{p.displayName}</T>
        {f ? <Badge label={f.key} tone="info" /> : null}
      </Row>
      <T muted size={12} mono>{p.rootPath}</T>
      {st ? (
        <Row wrap>
          <T size={13}>{st.inProgress} in progress · {st.pending} pending · {st.done} done</T>
          {st.waiting ? <Badge label={`${st.waiting} waiting on you`} tone="warning" /> : null}
        </Row>
      ) : confirming ? (
        <>
          <T size={13}>
            Foundry's agents will work in this repo in their own Paseo workspaces, each on its own branch: one per feature, one per task, and
            one for the project manager. Your checkout and your base branch are left as they are.
          </T>
          <T size={13}>
            Nothing is pushed until you ship a feature. Then Foundry opens a GitHub pull request when the repo has a remote, or merges into
            your base branch locally once you say so. You can change how each project ships on its page.
          </T>
          <Row wrap>
            <Btn label={act.pending ? "Setting up…" : "Start using Foundry here"} kind="primary" disabled={act.pending} onPress={() => void adopt()} />
            <Btn label="Cancel" onPress={() => setConfirming(false)} />
          </Row>
        </>
      ) : (
        <T muted size={13}>Not used with Foundry yet. Tap to start.</T>
      )}
    </Card>
  );
}

/** Which Foundry project each Paseo root path is, compared by realpath on the server. */
function useRootMatch(roots: string[], s: State): Record<string, number | null> | undefined {
  const action = useRpc(actionRpc);
  const key = [...roots].sort();
  return useQuery({
    queryKey: ["foundry-root-match", key, s.projects.map((p: any) => `${p.id}:${p.repo}`).join(",")],
    enabled: roots.length > 0,
    staleTime: 30_000,
    queryFn: () => action({ action: "project.match_roots", args: { roots: key } }) as Promise<Record<string, number | null>>,
  }).data;
}

/** Foundry projects whose repo isn't (or is no longer) a Paseo project, so they stay reachable. */
function Orphans({ s, hostId }: { s: State; hostId: string }) {
  // Grouping by root path is the way to read every project's path from one hook.
  const rootList = useProjects({ hosts: [hostId], groupBy: (p) => p.rootPath }).map((g) => g.key);
  const match = useRootMatch(rootList, s);
  // Until the server has compared real paths, fall back to the spelling (BUGS U8).
  const used = match ? new Set(Object.values(match).filter((x): x is number => x != null)) : null;
  const roots = new Set(rootList);
  const orphans = s.projects.filter((p: any) => (used ? !used.has(p.id) : !roots.has(p.repo)));
  if (!orphans.length) return null;
  return (
    <Section title="Other Foundry projects">
      {orphans.map((p: any) => (
        <Card key={p.key} onPress={() => go(SCREEN.home, { project: p.key })}>
          <Row wrap>
            <T bold>{p.name}</T>
            <Badge label={p.key} tone="info" />
          </Row>
          <T muted size={12} mono>{p.repo} (not a Paseo project)</T>
        </Card>
      ))}
    </Section>
  );
}

/**
 * A project whose paseo.json on base has no check scripts runs no gates in any check step. Say so, and
 * offer the scripts Foundry would suggest for its toolchain as a quick task that adds them.
 */
function NoChecks({ project }: { project: any }) {
  const action = useRpc(actionRpc);
  const act = useAct();
  const q = useQuery({
    queryKey: ["foundry-checks", project.key],
    staleTime: 60_000,
    queryFn: () => action({ action: "project.checks", args: { project: project.key } }) as Promise<any>,
  });
  const d = q.data;
  if (!d || d.error || d.scripts?.length) return null;
  return (
    <Card tone="warning">
      <T bold>No checks run in this project</T>
      <T size={13}>
        paseo.json on {project.base_ref} has no scripts of type "script", so every check step is skipped: nothing runs the build, lint or tests before a task reaches review.
      </T>
      {d.task ? (
        <Row wrap>
          <T size={13}>{d.task.key} is adding them ({d.task.status.replace("_", " ")}).</T>
          <Btn label="Open it" onPress={() => go(SCREEN.issue, { key: d.task.key })} />
        </Row>
      ) : d.suggested?.length ? (
        <>
          <T size={13}>Found {d.detected.join(", ")}. These would run on every task:</T>
          {d.suggested.map((x: any) => (
            <T key={x.name} mono size={12}>{x.name}: {x.command}</T>
          ))}
          <Row wrap>
            <Btn
              label={act.busy("project.add_checks") ? "Creating…" : "Create a task to add them"}
              kind="primary"
              disabled={act.pending}
              onPress={async () => {
                const r = await act.run("project.add_checks", { project: project.key }, "Quick task created");
                if (r) void q.refetch();
              }}
            />
          </Row>
          <T muted size={12}>Or add your own scripts to paseo.json on {project.base_ref}. Checks start running once it is there.</T>
        </>
      ) : (
        <T size={13}>Add scripts of type "script" to paseo.json on {project.base_ref} that run your build, lint and tests.</T>
      )}
    </Card>
  );
}

/** Auto-start paused after repeated infrastructure failures: say why, and resume it once Paseo is fixed. */
/** "Stop all Foundry work" was used: nothing starts, is supervised or followed until you resume (BUGS UI2). */
function Halted({ halted }: { halted: boolean }) {
  const act = useAct();
  if (!halted) return null;
  return (
    <Card tone="danger">
      <Row wrap>
        <Badge label="stopped" tone="danger" />
        <T size={13}>All Foundry work was stopped from Settings. Nothing starts, no running work is supervised and PRs aren't followed until you resume (or reload Foundry).</T>
      </Row>
      <Row>
        <Btn label="Resume Foundry" kind="primary" disabled={act.pending} onPress={() => void act.run("foundry.resume", {})} />
      </Row>
    </Card>
  );
}

function AutostartPaused({ paused }: { paused: { at: string; why: string } | null }) {
  const act = useAct();
  if (!paused) return null;
  return (
    <Card>
      <Row wrap>
        <Badge label="auto-start paused" tone="danger" />
        <T size={13}>{paused.why}. Foundry isn't starting tasks or retries on its own until you resume. Check Paseo's workspaces and harnesses first.</T>
      </Row>
      <Row>
        <Btn label="Resume auto-start" kind="primary" disabled={act.pending} onPress={() => void act.run("autostart.resume", {})} />
      </Row>
    </Card>
  );
}

/**
 * Quick tasks (one task, no feature, shipped on its own) and discovered work (found by an agent outside
 * its task, waiting in Backlog for you): create one, start or drop what's waiting, open any to review it.
 */
function QuickTasks({ s, project }: { s: any; project: any }) {
  const act = useAct();
  const [open, setOpen] = useState(false);
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [loop, setLoop] = useState<string | null>(null);
  const mine = (s.issues as any[]).filter((i) => i.project_id === project.id && !i.feature_id);
  const discovered = mine.filter((i) => i.origin === "discovered" && i.status === "Backlog");
  const quick = mine.filter((i) => !(i.origin === "discovered" && i.status === "Backlog") && i.status !== "Cancelled").slice(-12).reverse();
  return (
    <Section title="Quick tasks" trailing={!open ? <Btn label="New quick task" onPress={() => setOpen(true)} /> : undefined}>
      {open ? (
        <Card>
          <T muted size={13}>One task, no spec: it builds on its own branch from {project.base_ref}, you review it, and it ships on its own ({project.ship_mode === "pr" ? "as its own PR" : "merged into base"}).</T>
          <Field value={title} onChange={setTitle} placeholder="Fix the typo in --help" />
          <Field value={description} onChange={setDescription} placeholder="What to change, and how you'll know it's right (optional)" multiline />
          <Row wrap>
            <T muted size={13}>Loop:</T>
            <LoopPick projectId={project.id} value={loop} onChange={setLoop} />
          </Row>
          <Row>
            <Btn
              label={act.pending ? "Starting" : "Create and start"}
              kind="primary"
              disabled={!title.trim() || act.pending}
              onPress={async () => {
                const r = await act.run("issue.create_quick", { project: project.key, title, description, loop });
                if (r?.key) {
                  setTitle("");
                  setDescription("");
                  setOpen(false);
                }
              }}
            />
            <Btn label="Cancel" onPress={() => setOpen(false)} />
          </Row>
        </Card>
      ) : null}
      {discovered.map((i) => (
        <Card key={i.key}>
          <Row wrap>
            <Badge label="discovered" tone="warning" />
            <T bold>{i.key}</T>
            <T>{i.title}</T>
            {i.found_in ? <T muted size={12}>found in {i.found_in}</T> : null}
          </Row>
          <T muted size={13}>{i.description.split("\n")[0]}</T>
          {i.waits_on?.length ? <T size={13}>Waits on {i.waits_on.join(", ")}: it can start once {i.waits_on.length === 1 ? "that is" : "those are"} done.</T> : null}
          <Row wrap>
            {!i.waits_on?.length ? <Btn label="Start it" kind="primary" disabled={act.pending} onPress={() => void act.run("issue.start", { key: i.key })} /> : null}
            <Btn label="Open" onPress={() => go(SCREEN.issue, { key: i.key })} />
            <ConfirmBtn label="Drop it" question={`Drop ${i.key}? It is cancelled and can't be started again.`} confirmLabel="Yes, drop it" disabled={act.pending} onConfirm={() => act.run("issue.cancel", { key: i.key })} />
          </Row>
        </Card>
      ))}
      {quick.map((i) => (
        <Card key={i.key} onPress={() => go(SCREEN.issue, { key: i.key })}>
          <Row wrap>
            <T bold>{i.key}</T>
            <T>{i.title}</T>
            <Badge label={i.status.replace("_", " ")} tone={STATUS_TONE[i.status]} />
            {(s.ships ?? []).some((x: any) => x.key === `ship:issue:${i.key}`) ? <Badge label="PR open" tone="info" /> : null}
            {i.status === "In_Review" ? <Badge label="review it" tone="info" /> : null}
            <SupervisionBadges issue={i} attempt={(s.attempts as any[]).find((a) => a.issue_key === i.key)} />
            {i.status === "Backlog" && i.waits_on?.length ? <T muted size={12}>waits on {i.waits_on.join(", ")}</T> : null}
            {i.status === "Backlog" && !i.waits_on?.length ? <Btn label="Start" disabled={act.pending} onPress={() => void act.run("issue.start", { key: i.key })} /> : null}
          </Row>
        </Card>
      ))}
      {!open && !discovered.length && !quick.length ? <T muted size={13}>No quick tasks yet.</T> : null}
    </Section>
  );
}
