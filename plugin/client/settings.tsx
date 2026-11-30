// Settings → Foundry: the setup check first (one line when healthy, else what to fix), then Foundry's few
// settings with the rarely changed ones folded, then the development reset and uninstall.
import type { PluginSurfaceProps } from "@getpaseo/plugin/client";
import { useRpc, useSettings } from "@getpaseo/plugin/client";
import { Icon, SettingsInput, SettingsRow, SettingsSection } from "@getpaseo/plugin/client/ui";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { View } from "react-native";
import { actionRpc, setupRpc, stateRpc } from "../shared/rpc";
import { foundrySettings } from "../shared/settings";
import { ActionRow, BeforeUninstall, leading } from "./uninstall";
import { plural, Themed, useColors } from "./kit";

type Finding = { level: "ok" | "info" | "warn" | "error"; code: string; message: string; fix?: string };
const MARK: Record<Finding["level"], string> = { ok: "OK", info: "Note", warn: "Check", error: "Fix" };
const MARK_ICON: Record<Finding["level"], string> = { ok: "Check", info: "Info", warn: "Eye", error: "TriangleAlert" };

// Themed so the kit's buttons and icons take the app's colours.
export function FoundrySettingsScreen(props: PluginSurfaceProps) {
  return (
    <Themed theme={props.theme}>
      <Settings />
    </Themed>
  );
}

function Settings() {
  const c = useColors();
  const setup = useRpc(setupRpc);
  const action = useRpc(actionRpc);
  const state = useRpc(stateRpc);
  const dev = useQuery({ queryKey: ["foundry-dev"], queryFn: async () => Boolean(((await state({})) as any)?.dev) });
  const [reset, setReset] = useState<"idle" | "planning" | "running" | string | { token: string; workspaces: number; profiles: string[]; kept: string[] }>("idle");
  const qc = useQueryClient();
  const check = useQuery({ queryKey: ["foundry-setup"], queryFn: () => setup({}) as Promise<{ findings: Finding[] }> });
  const st = useSettings(foundrySettings);
  const [draft, setDraft] = useState<Record<string, unknown>>({});
  // A healthy check is one line; only what needs a look is listed.
  const findings = (check.data?.findings ?? []).filter((f) => f.level !== "ok");
  const [advanced, setAdvanced] = useState(false);
  const [digest, setDigest] = useState<string | null>(null);
  return (
    <View>
      <SettingsSection title="Setup check" info="Plugin settings. Agents, providers and notifications stay in Paseo's own settings.">
        {/* Paseo's rows, so the check reads in the app's theme. */}
        {findings.map((f) => (
          <SettingsRow
            key={f.code}
            label={`${MARK[f.level]} · ${f.message}`}
            {...leading(<Icon name={MARK_ICON[f.level]} size={16} color={{ ok: c.statusSuccess, info: c.foregroundMuted, warn: c.statusWarning, error: c.statusDanger }[f.level]} />)}
            hint={f.fix ?? (f.code === "PROFILE_MISSING" ? "To add the missing profiles, open Foundry in the sidebar and finish creating agent profiles. Until then no Foundry agent can start." : undefined)}
          />
        ))}
        <ActionRow
          label={check.isFetching ? "Checking…" : !check.data ? "Not checked yet" : findings.some((f) => f.level === "warn" || f.level === "error") ? plural(findings.filter((f) => f.level === "warn" || f.level === "error").length, "thing") + " to fix" : "Ready to run work"}
          lead={check.data && !check.isFetching && !findings.some((f) => f.level === "warn" || f.level === "error") ? <Icon name="CircleCheck" size={16} color={c.statusSuccess} /> : undefined}
          actionLabel="Check again"
          icon="RefreshCw"
          onPress={() => void qc.invalidateQueries({ queryKey: ["foundry-setup"] })}
        />
      </SettingsSection>
      {st.status === "ready" ? (
        <SettingsSection title="Task loop">
          <SettingsInput
            label="Stop a silent agent turn after"
            hint="Minutes with no output. 0 = never."
            initialValue={String(st.values.idleMinutes)}
            onChangeText={(t) => setDraft((d) => ({ ...d, idleMinutes: Number(t) }))}
          />
          <SettingsInput
            label="Automatic retries before a task is Blocked"
            initialValue={String(st.values.retries)}
            onChangeText={(t) => setDraft((d) => ({ ...d, retries: Number(t) }))}
          />
          <ActionRow
            label="Advanced"
            hint="Fix rounds, the live question window, the longest turn and the first retry delay."
            actionLabel={advanced ? "Hide" : "Show"}
            icon={advanced ? "ChevronUp" : "ChevronDown"}
            onPress={() => setAdvanced(!advanced)}
          />
          {advanced ? (
          <>
          <SettingsInput
            label="Fix rounds per check step"
            hint="Default when a loop doesn't set max_fix_rounds."
            initialValue={String(st.values.maxFixRounds)}
            onChangeText={(t) => setDraft((d) => ({ ...d, maxFixRounds: Number(t) }))}
          />
          <SettingsInput
            label="Live question window"
            hint="Seconds an agent waits for your answer before it carries on."
            initialValue={String(st.values.questionWindowSeconds)}
            onChangeText={(t) => setDraft((d) => ({ ...d, questionWindowSeconds: Number(t) }))}
          />
          <SettingsInput
            label="Stop an agent turn running longer than"
            hint="Minutes. 0 = never."
            initialValue={String(st.values.turnMinutes)}
            onChangeText={(t) => setDraft((d) => ({ ...d, turnMinutes: Number(t) }))}
          />
          <SettingsInput
            label="First retry after"
            hint="Seconds; doubles each time."
            initialValue={String(st.values.retryBackoffSeconds)}
            onChangeText={(t) => setDraft((d) => ({ ...d, retryBackoffSeconds: Number(t) }))}
          />
          </>
          ) : null}
          <ActionRow
            label={st.saveError ?? "Applies to new attempts. Running ones keep their settings."}
            actionLabel={st.saving ? "Saving" : "Save"}
            kind="primary"
            disabled={st.saving}
            onPress={() => void st.save({ ...st.values, ...draft } as never, st.revision).then((ok) => ok && setDraft({}))}
          />
        </SettingsSection>
      ) : null}
      {st.status === "ready" ? (
        <SettingsSection title="Daily digest" info="What waits on you across projects, most unblocking first, as a note in each project manager chat and one push.">
          <SettingsInput
            label="Send it at"
            hint="Local time, HH:MM (24-hour). Empty = no digest."
            initialValue={String(st.values.digestTime ?? "")}
            onChangeText={(t) => setDraft((d) => ({ ...d, digestTime: t.trim() }))}
          />
          <SettingsInput
            label="Nudge when something has waited"
            hint="Hours, once per item. 0 = never."
            initialValue={String(st.values.stallHours ?? 24)}
            onChangeText={(t) => setDraft((d) => ({ ...d, stallHours: Number(t) }))}
          />
          <ActionRow
            label={st.saveError ?? (digest ? digest : "Save applies from the next check, within a minute.")}
            actionLabel={st.saving ? "Saving" : "Save"}
            kind="primary"
            disabled={st.saving}
            onPress={() => void st.save({ ...st.values, ...draft } as never, st.revision).then((ok) => ok && setDraft({}))}
          />
          <ActionRow
            label="Send today's digest now, whatever the time."
            actionLabel="Send now"
            icon="Send"
            onPress={() =>
              void (action({ action: "digest.send", args: {} }) as Promise<any>)
                .then((r) => setDigest(r?.error ? `${r.error.code}: ${r.error.message}` : r.waiting ? `Sent: ${plural(r.waiting, "thing")} waiting on you.` : "Sent: nothing waits on you."))
                .catch((e) => setDigest(String(e?.message ?? e)))
            }
          />
        </SettingsSection>
      ) : null}
      {dev.data ? (
        <SettingsSection title="Development">
          <ActionRow
            label={
              reset === "idle"
                ? "Reset Foundry to a fresh install: archive its workspaces, remove the profiles Foundry made, back up and empty its data, reload."
                : reset === "planning"
                  ? "Reading what a reset would remove…"
                  : typeof reset === "object"
                    ? `Press again to reset. This archives ${plural(reset.workspaces, "workspace")} and removes ${reset.profiles.length ? reset.profiles.join(", ") : "no profiles"}${reset.kept.length ? ` (keeps ${reset.kept.join(", ")}, edited)` : ""}. The data is copied to /tmp first.`
                    : reset === "running"
                      ? "Resetting…"
                      : reset
            }
            actionLabel={typeof reset === "object" ? "Really reset" : "Reset Foundry"}
            icon="RotateCcw"
            kind={typeof reset === "object" ? "danger" : undefined}
            lead={typeof reset === "object" ? <Icon name="TriangleAlert" size={16} color={c.statusDanger} /> : undefined}
            disabled={reset === "running" || reset === "planning"}
            onPress={() => {
              if (typeof reset !== "object") {
                setReset("planning");
                void (action({ action: "dev.reset_plan", args: {} }) as Promise<any>)
                  .then((r) =>
                    setReset(r?.error ? `${r.error.code}: ${r.error.message}` : { token: r.token, workspaces: r.workspaces.length, profiles: r.profiles, kept: r.kept_profiles ?? [] }),
                  )
                  .catch((e) => setReset(String(e?.message ?? e)));
                return;
              }
              const token = reset.token;
              setReset("running");
              void (action({ action: "dev.reset", args: { token } }) as Promise<any>)
                .then((r) => setReset(r?.error ? `${r.error.code}: ${r.error.message}` : `Reset. Backup: ${r.backup}. Foundry is reloading.`))
                .catch((e) => setReset(String(e?.message ?? e)));
            }}
          />
        </SettingsSection>
      ) : null}
      <BeforeUninstall />
    </View>
  );
}
