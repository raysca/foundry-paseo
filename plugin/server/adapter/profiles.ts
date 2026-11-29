// Onboarding: the Paseo config patches that add Foundry's agent profiles and providers, and that take
// them away again. Pure, so they are tested directly. Paseo merges `providers` by key but replaces
// `agentProfiles` as a whole, so a patch carries every existing profile untouched. Nothing existing is
// changed: a profile or provider that is already there is left as it is.
import PASEO_TOOLS_OFF from "./paseo-tools.json";
import type { ProfileChoice } from "../core/host";
import { profileId } from "../core/setup";

type Config = { providers?: Record<string, unknown> | null; agentProfiles?: readonly { id: string }[] | null };
export type Created = { kind: "profile" | "provider"; id: string; value: unknown };

export const providerFor = (harness: string) => `foundry-${harness}`;

// ponytail: Paseo's built-in harness ids, copied (the protocol doesn't export them). A provider may extend
// only these (or acp), so a plugin's provider (antigravity, goose, ...) can't be wrapped. Upstream ask.
const EXTENDABLE = ["claude", "codex", "copilot", "opencode", "pi", "omp"];

/** Foundry's wrapper of a harness: the same harness with Paseo's orchestration tools off, or null if Paseo can't derive one. */
export const wrapperFor = (harness: string) =>
  EXTENDABLE.includes(harness) ? { extends: harness, label: `Foundry ${harness}`, paseoTools: { disabledTools: [...PASEO_TOOLS_OFF] } } : null;

/** Adds the wrapper for each harness named that has none. Existing providers are left as they are. */
export function wrapPatch(config: Config, harnesses: readonly string[]): { patch: Record<string, unknown>; created: { kind: "provider"; id: string; value: unknown }[] } {
  const providers: Record<string, unknown> = {};
  for (const h of harnesses) {
    const id = providerFor(h);
    const value = wrapperFor(h);
    if (value && !(config.providers ?? {})[id] && !providers[id]) providers[id] = value;
  }
  const created = Object.entries(providers).map(([id, value]) => ({ kind: "provider" as const, id, value }));
  return { patch: created.length ? { providers } : {}, created };
}

export function profilesPatch(config: Config, choices: readonly ProfileChoice[]): { patch: Record<string, unknown>; added: string[]; created: Created[] } {
  const created: Created[] = [];
  const providers: Record<string, unknown> = {};
  const existing = [...(config.agentProfiles ?? [])];
  const fresh: { id: string; name: string; provider: string; model: string }[] = [];
  for (const c of choices) {
    const id = profileId(c.role);
    if (existing.some((p) => p.id === id) || fresh.some((p) => p.id === id)) continue;
    // Paseo's own orchestration tools off, so Foundry's agents can't start agents or answer permissions.
    // A harness Paseo can't wrap runs bare, and the setup check says so.
    const wrapper = wrapperFor(c.harness);
    const provider = wrapper ? providerFor(c.harness) : c.harness;
    if (wrapper && !(config.providers ?? {})[provider] && !providers[provider]) {
      providers[provider] = wrapper;
      created.push({ kind: "provider", id: provider, value: wrapper });
    }
    const profile = { id, name: `Foundry ${c.role}`, provider, model: c.model };
    fresh.push(profile);
    created.push({ kind: "profile", id, value: profile });
  }
  const patch: Record<string, unknown> = {};
  if (Object.keys(providers).length) patch.providers = providers;
  if (fresh.length) patch.agentProfiles = [...existing, ...fresh];
  const added = created.map((c) => (c.kind === "provider" ? `provider ${c.id}` : `${c.id} (${(c.value as { model: string }).model})`));
  return { patch, added, created };
}

/** Removes the named profiles, keeping every other profile untouched. (Paseo can't delete a provider entry
 *  through a patch; Foundry's providers stay and are reused. Upstream ask.) */
export function removeProfilesPatch(config: Config, ids: readonly string[]): { patch: Record<string, unknown>; removed: string[] } {
  const existing = [...(config.agentProfiles ?? [])];
  const removed = existing.filter((p) => ids.includes(p.id)).map((p) => p.id);
  return removed.length ? { patch: { agentProfiles: existing.filter((p) => !ids.includes(p.id)) }, removed } : { patch: {}, removed };
}
