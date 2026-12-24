import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { Hands, DeviceOffline } from "./hands.js";
import { HAND_TOOLS, ToolSpec, ToolOut } from "./tools.js";

export type Gate = (tool: ToolSpec, args: any) => Promise<{ allow: boolean; reason?: string }>;

export function toMcpContent(out: ToolOut) {
  const content: any[] = [{ type: "text", text: out.text }];
  if (out.image) content.push({ type: "image", data: out.image.data, mimeType: out.image.mime });
  return { content };
}

export async function runTool(hands: Hands, t: ToolSpec, args: any, gate?: Gate) {
  if (gate && t.mutates) {
    const g = await gate(t, args);
    if (!g.allow) return { content: [{ type: "text" as const, text: `blocked: ${g.reason ?? "rule card"}` }], isError: true };
  }
  try { return toMcpContent(await t.run(hands, args)); }
  catch (e: any) { return { content: [{ type: "text" as const, text: e instanceof DeviceOffline ? `${e.message} ${e.sent ? "The step was sent and may have run. Do not repeat it; read the screen or tell the owner to check." : "Nothing was done."}` : `error: ${e.message}` }], isError: true }; }
}

export function buildHandsMcp(hands: () => Hands, gate?: Gate): McpServer {
  const server = new McpServer({ name: "wingman-hands", version: "0.1.0" });
  for (const t of HAND_TOOLS) server.tool(t.name, t.description, t.shape, async (args: any) => runTool(hands(), t, args, gate) as any);
  return server;
}
