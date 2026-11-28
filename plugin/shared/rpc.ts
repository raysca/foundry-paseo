// Foundry's plugin RPC. The client screens, the e2e kit and Foundry itself (loopback bootstrap) all
// drive Foundry through these; the plugin opens no port of its own.
import { defineRpc } from "@getpaseo/plugin";
import { z } from "zod";

const anyJson = z.any();

/** Foundry calls this on itself at start so the handler hands it the plugin SDK (scorecard: SDK outside handlers). */
export const bootstrapRpc = defineRpc({ name: "foundry.bootstrap", input: z.object({}), output: anyJson });
/** Run the setup check now and return its findings. */
export const setupRpc = defineRpc({ name: "foundry.setup", input: z.object({}), output: anyJson });
/** A snapshot of Foundry's state, for screens and tests. */
/**
 * Foundry's state. `lean` leaves out what the screens don't read (the raw runs; a task's runs come with its
 * review). `etag` is the one the last answer carried: when nothing changed the answer is just
 * `{unchanged: true}`, so a phone polling over Paseo's relay moves almost nothing while it's quiet.
 */
export const stateRpc = defineRpc({ name: "foundry.state", input: z.object({ lean: z.boolean().optional(), etag: z.string().optional() }), output: anyJson });
/** One named action with arguments. Every action re-checks its own rules. */
export const actionRpc = defineRpc({
  name: "foundry.action",
  input: z.object({ action: z.string(), args: z.record(z.string(), z.any()) }),
  output: anyJson,
});
