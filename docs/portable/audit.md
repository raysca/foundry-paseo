# Audit: foundry-paseo against the portable spec

Snapshot of `main` at `cafd834`. Read with [spec.md](spec.md).

## Summary

The good news is that most of the work is already done. From M1 on, the repo was built with a core and
host split: `plugin/server/core/` never imports `@getpaseo/*`, talks to Paseo only through the `Host`
interface in `core/host.ts`, and its tests run the real loops against `test/fake-host.ts` (real git
worktrees, scripted agents, scripts run with `sh -c`). That fake host is already a second host.

| Area | Lines | Where it stands |
| --- | --- | --- |
| `server/core/` | 9,165 | Host-independent in its imports. About 90% is portable as is; the rest has Paseo assumptions in names, file formats and a few concepts (listed below). |
| `server/adapter/` + `index.server.ts` | 1,568 | Paseo-specific by design: SDK calls, hooks, tool transport, RPC wiring. |
| `client/` + `shared/` | 4,137 | Paseo UI. `shared/rpc.ts` and `shared/screens.ts` are partly API types that belong with the core. |
| `test/` | 5,918 | Core tests through the fake host. The basis of a conformance suite. |

The leaks are not in the imports; they are in **what the core assumes a host is**: that checks live in
`paseo.json`, that creating a workspace runs setup, that people can type into Foundry's agents, that
permission cards exist, that the host names branches, that concurrency is someone else's, and that
notification targets are Paseo screens. Each of these becomes a capability with a default (spec 8).

## Module by module

**Portable**: no change needed beyond renames. **Leaky**: host-independent imports, Paseo-shaped
assumptions. **Adapter**: belongs to the Paseo adapter.

| Module | Lines | Class | Notes |
| --- | --- | --- | --- |
| `model.ts` | 128 | Portable | Statuses, transitions, reasons, verdicts. This is spec 5.1 verbatim. |
| `graph.ts` | 468 | Portable | EARS lint, task graph and change-set validation, slices. Pure functions. |
| `loops.ts` | 195 | Portable | Step kinds, built-ins, validation, YAML parsing. Comments mention Paseo profiles only. |
| `loopversions.ts` | 212 | Portable | Imports `VERSION` from `shared/changes` (fine; move with the core). |
| `loopeditor.ts` | 417 | Portable | Writes `.foundry/loops` through the same ship path as features. |
| `locks.ts` | 32 | Portable | In-process locks. Assumes one orchestrator process per store (spec I3 makes this explicit). |
| `git.ts` | 96 | Portable | Assumes the orchestrator runs where the worktrees are (co-located). |
| `github.ts` | 64 | Portable | `gh` CLI. This is spec O11's core default. |
| `overview.ts` | 187 | Portable | Buckets, progress, attention. |
| `slices.ts` | 323 | Portable | |
| `install.ts` | 120 | Portable | Imports `SCREEN` from `shared/screens` for a notification target (see L7). |
| `store.ts` | 1,286 | Leaky | `STORE_APP = "foundry-paseo"` and `~/.foundry-paseo` are per-host identity (keep, parametrise). Table `paseo_owned` (config entries the onboarding added) is adapter data in the core store. `waiting = "permission"` is a Paseo concept (L8). |
| `taskloop.ts` | 1,537 | Leaky | The loop itself is portable. Leaks: check resolution via `paseoScripts`/`paseoServices` (L1), check workspace relies on host setup (L2), `tracked` turns (L9), permission pauses (L8), notification targets (L7), messages that say `paseo.json`. |
| `checks.ts` | 203 | Leaky | The heart of I6, hard-wired to `paseo.json`: reading scripts and services at a ref, restoring it from base, removing one a task added, suggesting scripts. (L1) |
| `planning.ts` | 1,426 | Leaky | Loop 1 is portable. Leaks: untracked planner turns (L9), prompts mention `paseo.json`. |
| `delivery.ts` | 631 | Leaky | Verify makes a fresh hidden workspace so Paseo re-runs setup (L2); checks via `paseoScripts` (L1). |
| `features.ts` | 137 | Leaky | Branch naming delegated to Paseo (L3); the "merge made outside Foundry" detection is Paseo-motivated but portable. |
| `pm.ts` | 640 | Leaky | Permission-card waits (L8), PM branch naming (L3). |
| `quick.ts` | 225 | Portable | |
| `projects.ts` | 59 | Leaky (light) | "A repo Paseo already knows" is the adoption path; matching roots is generic. |
| `foundry.ts` | 482 | Leaky | Runtime and wiring: `setInterval` tick (push mode, spec 8.5), onboarding (`createProfiles`, `removeOwnProfiles`), dev reset, uninstall leftovers listing Paseo workspaces. |
| `setup.ts` | 141 | Adapter | Judges Paseo facts: `foundry-<role>` profiles, providers with `disabledTools`, MCP injection, zsh. Belongs in the adapter (L4). |
| `host.ts` | 156 | Portable (rename) | The interface itself. Close to spec 8.4; differences below. |
| `adapter/paseo.ts` | 669 | Adapter | |
| `adapter/tools.ts` | 277 | Split | Tool names, descriptions and zod schemas are the spec's tool contract (portable). `defineAgentTool` and the transport are Paseo's (L11). |
| `adapter/profiles.ts` | 45 | Adapter | Paseo config patches. |
| `index.server.ts` | 577 | Split | Paseo RPC wiring, plus what is really the Foundry API facade (L12). |
| `shared/rpc.ts`, `shared/screens.ts` | | Split | API types and entity refs (portable) mixed with screen routes (UI). |
| `shared/settings.ts` | | Split | The values are core settings (spec appendix B); `defineSettings` is Paseo's. |

## The leaks

Each with what it is today, what the spec makes of it, and the smallest change that gets there.

**L1. Check catalog is `paseo.json`.** `checks.ts` reads `paseo.json` at a ref for check scripts and
services; I6 restores `paseo.json` from base and deletes one the task added. Spec: R6 check catalog with
a Paseo implementation (`paseo.json`) and a portable default (`.foundry/checks.yaml`). Change: a
`CheckSource` interface (`catalog(repo, ref)`, `catalogFiles()` for I6, `suggest(toolchain)`), passed
into `TaskLoop` and `Delivery`; `paseoScripts` becomes the Paseo implementation. Messages take the
catalog's file name from it.

**L2. Workspace creation runs setup.** The core relies on Paseo running `paseo.json` setup when it
creates a workspace, which is why Verify makes a fresh check workspace (noted as an upstream ask).
Spec: O12, with a fallback where the core runs the catalog's setup command. Change: a
`setupOnCreate: boolean` capability flag, and a `runSetup(workspace)` the core calls when it's false.

**L3. The host names branches.** The core passes a slug; Paseo picks a unique branch. Spec: R4 returns
the branch. Already in the interface (`StartedAgent.branch`, `createWorktreeWorkspace().branch`); only
the core default (spec R4) needs to name branches itself (`foundry/<slug>`, uniquified).

**L4. The setup check judges Paseo facts.** `setup.ts` knows about Paseo profiles, providers and zsh.
Spec: the adapter returns findings (`facts(): { findings }`), the core only decides whether any is an
error. Change: move `checkSetup` into the adapter; `HostFacts` becomes adapter-private.

**L5. Onboarding writes Paseo config.** `harnesses`, `writeProfiles`, `removeProfiles` and the
`paseo_owned` table. Spec: optional O9. Change: make the three methods an optional `agents` group on
`Host`; keep the table (migrations are append-only) but treat it as adapter-owned state reached through
a small key-value API instead of named store methods.

**L6. Store identity.** `STORE_APP` and the home folder are per host. Change: pass them in. A Claude
Code adapter would use its own (`foundry-claude`), so two hosts never share or adopt a database by
accident (the same rule that refuses the older Go Foundry's store today).

**L7. Notification targets are screens.** `host.notify({ open })` and the core's `SCREEN` import.
Spec: `target: EntityRef` (`{ kind: "issue", key }`, `{ kind: "feature", id }`, `{ kind: "chat", thread }`);
the adapter maps refs to its screens. Change: rename the type, move the screen mapping into the adapter.

**L8. Permission cards.** `waiting = "permission"`, pause clocks, "waiting on a Paseo permission card"
in the PM. Spec: optional O6, generic name "host prompt". Change: rename in comments and UI strings
only; behaviour is already generic.

**L9. Untracked turns.** Paseo lets people type into Foundry's agents, so every turn handler takes a
`tracked` flag and contains foreign turns. Spec: O5 and I16. Change: none in behaviour; document that a
host without O5 reports every turn as tracked and should stop people typing into Foundry's agents.

**L10. Timeline rows and workspace metadata.** Decoration. Spec: optional O4. Change: make
`timeline` and `setWorkspaceMetadata` optional on `Host` (call sites already ignore the result).

**L11. Tool transport.** `adapter/tools.ts` mixes the contract (names, schemas, role sets, refusal
format, `guardRole`) with Paseo's `defineAgentTool`. Change: move the contract to a host-independent
`contract/tools.ts` (zod schemas plus a `callTool(agentId, name, input, signal)` dispatcher with
`guardRole`); the Paseo adapter wraps each entry in `defineAgentTool`, an MCP adapter registers the same
entries as MCP tools. This is the single most useful extraction for a Claude Code or Codex adapter.

**L12. No API facade.** Surfaces call into `Foundry`, `Planning`, `TaskLoop`, `Delivery`,
`LoopEditor` and `ProjectManager` directly from `index.server.ts`'s RPC handlers. Change: a `FoundryApi`
(spec section 9) with typed commands and queries, marking people-only ones. Paseo's RPC, a CLI and MCP
tools for the person's session all call it.

**L13. Process model.** A 2 s `setInterval` tick, in-memory supervision clocks, live question waiters
holding a tool call open. This is push mode (spec 8.5) and fits Paseo, a daemon, or an MCP server that
lives with a session. Two things to note for other hosts: the question window must be shorter than the
host's tool-call timeout (the two-phase fallback already covers the rest), and the tick should also run
on every API or tool call so a pull adapter works without a timer.

**L14. Concurrency is Paseo's.** The scheduler starts every due task. Spec: O14 with a core
`maxConcurrent` fallback. Change: one setting, read in `tick()`.

**L15. Co-location.** The core runs git directly on workspace paths and runs `gh` locally. That is fine
for every host in view (Paseo, Claude Code, Codex all run on the developer's machine). A remote host
would need git operations behind a capability; not worth doing now.

## Host interface: today vs spec 8.4

| Today (`core/host.ts`) | Spec | Change |
| --- | --- | --- |
| `startAgent`, `send`, `interrupt`, `kill`, `agentStatus`, `lastReply` | R1 | None. |
| `agentActivity` | O1 | Make optional; null already means "can't tell". |
| `createWorktreeWorkspace`, `archiveWorkspace` | R4 | Rename only; add a core default implementation (the fake host's is most of it). |
| `runScript` | R5 | Rename to `runCheck`; add a core default (shell). |
| (core reads `paseo.json` itself) | R6 | New `checkCatalog` via `CheckSource` (L1). |
| `startService`, `stopService` | O2 | Make optional; page steps skip without them. |
| `timeline`, `setWorkspaceMetadata` | O4 | Make optional. |
| `notify` | O3 | Optional; `open` becomes `target: EntityRef`. |
| `facts` | Setup findings | Return findings, not Paseo facts (L4). |
| `harnesses`, `writeProfiles`, `removeProfiles` | O9 | Optional group. |
| `reloadSelf` | Dev only | Optional. |
| `HostEvents` in `adapter/paseo.ts` | R2, R3, O5 to O7, O10 | Move the interface next to `Host` in the core; add `callTool` (L11). |

## Extraction path

No big bang. Each step is a normal PR with the existing tests and e2e scripts green, and Paseo keeps
working throughout. Steps 1 to 4 change no behaviour.

1. **Agree on the spec** (this PR). Settle the open questions below.
2. **Seams inside `plugin/`** (a few small PRs, behaviour unchanged):
   - `CheckSource` with the `paseo.json` implementation (L1); `setupOnCreate` flag (L2).
   - Tool contract moved to `server/contract/` with a `callTool` dispatcher; the adapter wraps it (L11).
   - `EntityRef` notification targets (L7); `checkSetup` moved to the adapter (L4).
   - Optional methods on `Host` (L5, L10); `HostEvents` moved to the core.
   - `FoundryApi` facade; `index.server.ts` RPC becomes a thin mapping onto it (L12).
   - Store identity and home passed in (L6); `maxConcurrent` setting (L14); tick on API calls (L13).
3. **Workspace split.** Turn the repo into a small monorepo: `packages/core` (`@foundry/core`: model,
   store, loops, both loops, PM, validation, git, gh, contract, API), `packages/host-default` (git
   worktrees, shell checks, `.foundry/checks.yaml`), and `plugin/` (the Paseo adapter and UI, depending
   on both). Mostly file moves plus `package.json` work; the store and its migrations move unchanged.
4. **Conformance suite.** Lift `test/fake-host.ts` and the scenario tests into `packages/core/test`,
   and add a host-agnostic scenario runner (spec 10) that an adapter runs with its scripted harness. The
   e2e scripted harness for Paseo is the first user.
5. **Second adapter as proof.** A Claude Code plugin at level L1 (tasks only) in **push mode**: the
   plugin's MCP server runs the core with `host-default` for workspaces and checks, starts builders and
   reviewers as headless Claude Code sessions with their own MCP config and tool allowlist, and gives the
   person slash commands for the board, review, accept and rework. Push mode keeps every invariant and
   supervision; pull mode (subagents) can follow if the in-session experience matters more.
6. **Grow it.** Loop 1 and Verify/Ship (L2), then PM and slices (L3). A Codex adapter reuses everything
   from step 5 except agent sessions and the command surface.

Rough size: step 2 is several days of careful work, mostly moving code behind interfaces that already
exist in spirit; step 3 is a day or two; step 5 at L1 is about a milestone.

## Open questions

1. **Check catalog format.** Is `.foundry/checks.yaml` the portable default, or should the default
   adapter read `package.json` scripts, `Makefile` and `justfile` targets directly? (Recommendation: a
   small explicit file, with a generator that suggests entries from those sources, the way the Paseo
   page suggests `paseo.json` scripts today.)
2. **Where the core runs on chat hosts.** An MCP server that lives and dies with a Claude Code session
   stops supervising when the session ends. Is that acceptable for L1, or should the first non-Paseo
   adapter ship with a small local daemon the MCP server attaches to?
3. **One store per host, or shared?** The spec keeps them apart (L6). Sharing one store between Paseo
   and Claude Code on the same machine is possible but needs cross-process locking the core doesn't
   have.
4. **Repo name.** If the core becomes `@foundry/core`, should this repo be renamed (`foundry`), with
   Paseo as one adapter in it?
