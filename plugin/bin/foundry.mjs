#!/usr/bin/env node
// Drive Foundry over Paseo plugin RPC (no side ports). Used by the e2e kit and for poking at a daemon.
//   foundry.mjs state ['{"lean":true,"etag":"…"}'] | setup | act <action> '<json args>'
// FOUNDRY_DAEMON_URL selects the daemon (default ws://127.0.0.1:6767/ws).
import { DaemonClient } from "@getpaseo/client/internal/daemon-client";

const [cmd, action, raw] = process.argv.slice(2);
/** Arguments are JSON; say which argument isn't, rather than a bare SyntaxError. */
const json = (text, what) => {
  try {
    return JSON.parse(text);
  } catch (e) {
    console.error(`foundry.mjs: ${what} must be JSON, got ${JSON.stringify(text)} (${e.message})`);
    process.exit(2);
  }
};
const url = process.env.FOUNDRY_DAEMON_URL ?? "ws://127.0.0.1:6767/ws";
const client = new DaemonClient({ url, clientId: `foundry-cli-${process.pid}`, clientType: "cli", password: process.env.FOUNDRY_DAEMON_PASSWORD });
await client.connect();
try {
  let out;
  if (cmd === "state") out = await client.invokePluginRpc("foundry", "foundry.state", action ? json(action, "the state options") : {});
  else if (cmd === "setup") out = await client.invokePluginRpc("foundry", "foundry.setup", {});
  else if (cmd === "act") out = await client.invokePluginRpc("foundry", "foundry.action", { action, args: raw ? json(raw, `the args of ${action}`) : {} });
  else throw new Error("usage: foundry.mjs state | setup | act <action> '<json>'");
  process.stdout.write(JSON.stringify(out, null, 2) + "\n");
} finally {
  await client.close();
}
