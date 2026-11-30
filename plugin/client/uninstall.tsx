// Settings → Foundry → Before you uninstall: what Foundry left behind, each with its own action. Paseo
// doesn't tell a plugin it is being uninstalled, so nothing here happens by itself.
import { useRpc } from "@getpaseo/plugin/client";
import { copyText, Icon, SettingsInput, SettingsRow, SettingsSection } from "@getpaseo/plugin/client/ui";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useState, type ReactNode } from "react";
import { Text, View } from "react-native";
import { actionRpc } from "../shared/rpc";
import { Btn, plural, useColors } from "./kit";

// ponytail: Paseo's SettingsRow draws a `leading` node but doesn't type it; upstream ask: add `leading`
// to SettingsRowProps. If it goes away the icon just isn't drawn.
export const leading = (node: ReactNode) => ({ leading: node }) as {};

/** SettingsAction with an icon on its button: Paseo's own row, the kit's button (SettingsAction takes no icon). */
export function ActionRow({ label, hint, actionLabel, icon, kind, onPress, disabled, lead }: { label: string; hint?: string; actionLabel: string; icon?: string; kind?: "primary" | "danger"; onPress: () => void; disabled?: boolean; lead?: ReactNode }) {
  return (
    <SettingsRow label={label} hint={hint} {...leading(lead)}>
      <Btn label={actionLabel} icon={icon} kind={kind} onPress={onPress} disabled={disabled} />
    </SettingsRow>
  );
}

type Leftovers = {
  workspaces: string[];
  profiles: { id: string; state: "unedited" | "edited" | "gone"; model: string | null }[];
  providers: string[];
  branches: { project: string; repo: string; branches: string[] }[];
  data: { home: string; files: { name: string; bytes: number; own?: boolean }[] };
};

const size = (b: number) => (b > 1e6 ? `${(b / 1e6).toFixed(1)} MB` : `${Math.ceil(b / 1e3)} KB`);
const folderName = (home: string) => home.split(/[\\/]/).filter(Boolean).pop() ?? home;

export function BeforeUninstall() {
  const action = useRpc(actionRpc);
  const qc = useQueryClient();
  const call = async (name: string, args: Record<string, unknown> = {}) => {
    const r = (await action({ action: name, args })) as any;
    if (r?.error) throw new Error(`${r.error.code}: ${r.error.message}`);
    return r;
  };
  const q = useQuery({ queryKey: ["foundry-leftovers"], queryFn: () => call("uninstall.leftovers") as Promise<Leftovers> });
  const [msg, setMsg] = useState<Record<string, string>>({});
  const [typed, setTyped] = useState("");
  const [keepBackup, setKeepBackup] = useState(true);
  // One tap archives every Foundry workspace and stops Foundry: it asks first (BUGS UI2).
  const [confirmStop, setConfirmStop] = useState(false);
  const c = useColors();
  const run = (key: string, name: string, args: Record<string, unknown>, done: (r: any) => string) => {
    setMsg((m) => ({ ...m, [key]: "Working…" }));
    void call(name, args)
      .then((r) => setMsg((m) => ({ ...m, [key]: done(r) })))
      .catch((e) => setMsg((m) => ({ ...m, [key]: String(e?.message ?? e) })))
      .finally(() => void qc.invalidateQueries({ queryKey: ["foundry-leftovers"] }));
  };
  const l = q.data;
  if (!l) return <SettingsSection title="Before you uninstall">{q.error ? <View style={{ flexDirection: "row", gap: 8, alignItems: "center" }}><Icon name="TriangleAlert" size={16} color={c.statusDanger} /><Text style={{ color: c.foreground }}>{String(q.error)}</Text></View> : <Text>Looking at what Foundry left behind…</Text>}</SettingsSection>;
  const removable = l.profiles.filter((p) => p.state === "unedited");
  const edited = l.profiles.filter((p) => p.state === "edited");
  // Only Foundry's own files are deleted; anything else in the folder stays (BUGS IN2).
  const own = l.data.files.filter((f) => f.own !== false);
  const others = l.data.files.length - own.length;
  const total = own.reduce((n, f) => n + f.bytes, 0);
  const name = folderName(l.data.home);
  return (
    <SettingsSection title="Before you uninstall" info="Uninstalling the plugin deletes nothing by itself, so reinstalling picks up where you left off. Do these in order, or skip any you want to keep.">
      {confirmStop ? (
        <>
          <ActionRow
            label={`Archive ${plural(l.workspaces.length, "Foundry workspace")}, running builders and feature branches' worktrees included? Foundry then stops starting and supervising work until you resume it on Foundry's home or reload it.`}
            actionLabel="Yes, stop everything"
            icon="Square"
            kind="primary"
            disabled={msg.stop === "Working…"}
            onPress={() => {
              setConfirmStop(false);
              run("stop", "uninstall.stop_work", {}, (r) => `Archived ${plural(r.archived.length, "workspace")}${r.failed.length ? `; ${r.failed.length} couldn't be archived` : ""}. Foundry is stopped until you resume it on its home.`);
            }}
          />
          <ActionRow label="Nothing is archived until you confirm." actionLabel="Don't stop" onPress={() => setConfirmStop(false)} />
        </>
      ) : (
        <ActionRow
          label="1. Stop all Foundry work"
          hint={msg.stop ?? (l.workspaces.length ? `${plural(l.workspaces.length, "Paseo workspace")} made by Foundry ${l.workspaces.length === 1 ? "is" : "are"} open. Stopping archives them (Paseo removes their worktrees; their branches stay) and stops Foundry until you resume it.` : "No Foundry workspaces.")}
          actionLabel="Stop all work"
          icon="Square"
          disabled={!l.workspaces.length || msg.stop === "Working…"}
          onPress={() => setConfirmStop(true)}
        />
      )}
      <ActionRow
        label="2. Remove Foundry's profiles"
        hint={
          msg.profiles ??
          (removable.length
            ? `Profiles Foundry added and nobody changed: ${removable.map((p) => p.id).join(", ")}.${edited.length ? ` Changed since, so kept: ${edited.map((p) => p.id).join(", ")}.` : ""}`
            : edited.length
              ? `Foundry's profiles were changed since it added them, so they stay: ${edited.map((p) => p.id).join(", ")}.`
              : "No profiles added by Foundry.")
        }
        actionLabel={removable.length ? `Remove ${plural(removable.length, "profile")}` : "Nothing to remove"}
        icon={removable.length ? "Trash2" : undefined}
        disabled={!removable.length}
        onPress={() => run("profiles", "uninstall.remove_profiles", { ids: removable.map((p) => p.id) }, (r) => `Removed ${r.removed.join(", ") || "nothing"}.`)}
      />
      <SettingsRow
        label="3. Providers"
        hint={`A plugin can't remove providers.${l.providers.length ? ` Foundry added ${l.providers.join(", ")}.` : ""} If you added one for Foundry, remove it in Paseo → Settings → Providers.`}
      />
      <SettingsRow label="4. Branches are yours" hint={l.branches.length ? "Foundry never deletes branches. To remove them, run in each project:" : "Foundry never deletes branches. It made none."} />
      {l.branches.map((b) => {
        const cmd = `git -C ${b.repo} branch -D ${b.branches.join(" ")}`;
        return (
          <ActionRow
            key={b.project}
            label={b.project}
            hint={msg[`copy:${b.project}`] ?? cmd}
            actionLabel="Copy"
            icon="Copy"
            onPress={() => void copyText(cmd).then(() => setMsg((m) => ({ ...m, [`copy:${b.project}`]: `Copied: ${cmd}` })), () => setMsg((m) => ({ ...m, [`copy:${b.project}`]: `Couldn't copy. ${cmd}` })))}
          />
        );
      })}
      <ActionRow
        label="5. Delete Foundry's data"
        hint={keepBackup ? "A final copy of the database is kept beside the folder." : "No final copy will be kept."}
        actionLabel={keepBackup ? "Don't keep a copy" : "Keep a final copy"}
        onPress={() => setKeepBackup((k) => !k)}
      />
      <SettingsInput label={`Type ${name} to confirm deleting Foundry's data`} placeholder={name} onChangeText={setTyped} />
      <ActionRow
        label={msg.data ?? `Foundry's data: ${l.data.home} (${plural(own.length, "file")}, ${size(total)}).${others ? ` ${plural(others, "other file")} in that folder ${others === 1 ? "isn't" : "aren't"} Foundry's and ${others === 1 ? "stays" : "stay"}.` : ""}`}
        actionLabel="Delete Foundry's data"
        icon="Trash2"
        kind="danger"
        disabled={typed !== name}
        onPress={() => run("data", "uninstall.delete_data", { confirm: typed, keepBackup }, (r) => `Deleted.${r.backup ? ` Final copy: ${r.backup}.` : ""}${r.kept?.length ? ` Kept what wasn't Foundry's: ${r.kept.join(", ")}.` : ""} Now uninstall Foundry in Paseo's plugin settings.`)}
      />
    </SettingsSection>
  );
}
