#!/usr/bin/env node
// wingman-hands over stdio, for any Claude Code session:
//   claude mcp add wingman-hands -e WINGMAN_RUNNER=<ipad-ip>:8200 -- npx tsx src/hands/stdio.ts
//   npx tsx src/hands/stdio.ts pair      # one-time: approve the prompt on the iPad
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { HttpTransport } from "../ictrl/client.js";
import { Hands } from "./hands.js";
import { buildHandsMcp } from "./mcp.js";
import { loadKey, saveKey, keyPath } from "./keystore.js";

const host = process.env.WINGMAN_RUNNER ?? "127.0.0.1:8200";
const hands = new Hands(new HttpTransport(host), loadKey());

if (process.argv[2] === "pair") {
  const who = await hands.client.whoami().catch(() => null);
  console.error(who ? `runner ${who.device_id} at ${host}` : `no runner answering at ${host}`);
  const rec = await hands.client.pair(process.argv[3] ?? "wingman-hands", fp => console.error(`key fingerprint ${fp} — tap Allow on the iPad if it matches`));
  saveKey({ ...rec, device_id: who?.device_id });
  console.error(`paired; key saved to ${keyPath()}`);
} else if (process.argv[2] === "check") {
  const { screen } = await hands.read();
  console.log(`app ${screen.app}\n${screen.text}`);
} else {
  await buildHandsMcp(() => hands).connect(new StdioServerTransport());
}
