# Foundry as a portable orchestrator

Foundry is, at its core, an automated workflow orchestrator. It takes an idea or a spec and turns it
into shipped code through a controlled flow: clarify, spec, plan, task graph, then for each task a loop
of build, check, review and sign-off, then verify and ship. Agents do the writing; the orchestrator owns
the state, runs the gates and decides what happens next; a person approves the steps that matter.

None of that depends on Paseo. Paseo is the first environment Foundry runs on, and this repo is that
implementation. These documents define Foundry so it can be implemented against any coding environment
that can drive it: Paseo today, later a Claude Code plugin, a Codex plugin, a headless CI runner.

| Document | What it is |
| --- | --- |
| [spec.md](spec.md) | The portable spec: concepts, state machines, invariants, the agent tool contract and the host capabilities interface, with what each capability is for and what happens without it. Normative. |
| [audit.md](audit.md) | An audit of this repo against the spec: what is already host-independent core, what is Paseo-coupled, and a step-by-step path to extract the core without a rewrite. |

## How to read them

- The spec describes behaviour, not this codebase. Where the code and the older
  Foundry v4 spec (the self-hosted Go design) disagree, the spec follows the code (the code is what has been
  tested end to end).
- "MUST", "SHOULD" and "MAY" are used in their RFC 2119 sense, and only where they matter.
- Error codes in CAPS are the same stable names the code uses. A host adapter, a UI or an agent reacts
  to them, so they are part of the contract.
- The audit is a snapshot of `main` at `cafd834` (2026-11-29).

This is design work only: nothing here changes code.
