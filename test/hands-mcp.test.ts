import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { FakeRunner } from "../src/ictrl/fake-runner.ts";

test("wingman-hands stdio MCP server: an MCP client (as Claude Code would) lists tools and taps", async () => {
  const runner = new FakeRunner();
  const host = await runner.listen();
  const data = mkdtempSync(join(tmpdir(), "wm-"));
  const env = { ...process.env, WINGMAN_RUNNER: host, WINGMAN_DATA: data } as Record<string, string>;
  try {
    await promisify(execFile)("npx", ["tsx", "src/hands/stdio.ts", "pair", "ci"], { env });
    const client = new Client({ name: "test", version: "1" });
    await client.connect(new StdioClientTransport({ command: "npx", args: ["tsx", "src/hands/stdio.ts"], env }));
    const tools = (await client.listTools()).tools.map(t => t.name).sort();
    assert.deepEqual(tools, ["home", "open_app", "open_url", "run_shortcut", "screen_read", "screenshot", "swipe", "tap", "type"]);
    await client.callTool({ name: "open_app", arguments: { app: "Calculator" } });
    const read: any = await client.callTool({ name: "screen_read", arguments: {} });
    assert.match(read.content[0].text, /app: com.apple.calculator/);
    const seven = read.content[0].text.split("\n").find((l: string) => l.includes('Key "7"')).split(" ")[0];
    await client.callTool({ name: "tap", arguments: { targets: [Number(seven)] } });
    const after: any = await client.callTool({ name: "screen_read", arguments: {} });
    assert.match(after.content[0].text, /Result = 7/);
    await client.close();
  } finally { await runner.close(); }
});
