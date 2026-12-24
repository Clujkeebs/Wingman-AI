import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { Hands, DeviceOffline, same } from "./hands.js";
import { HAND_TOOLS, ToolSpec, ToolOut } from "./tools.js";

export type Gate = (tool: ToolSpec, args: any) => Promise<{ allow: boolean; reason?: string;
  /** The owner answered a card, so time passed and the screen may be another one. */
  asked?: boolean }>;
export const CHANGED = "The screen changed while waiting. Read it again.";
const failed = (text: string) => ({ content: [{ type: "text" as const, text }], isError: true });

export function toMcpContent(out: ToolOut) {
  const content: any[] = [{ type: "text", text: out.text }];
  if (out.image) content.push({ type: "image", data: out.image.data, mimeType: out.image.mime });
  return { content };
}

export async function runTool(hands: Hands, t: ToolSpec, args: any, gate?: Gate) {
  try {
    if (t.name === "tap") {
      const list: any[] = args.targets ?? [], on = list.map(p => typeof p === "number" ? hands.last?.elements.find(e => e.n === p) : hands.elementAt(p));
      // The page may have put another button under the same number, or under the finger after the first tap.
      if (hands.stale) return failed("Something was done since the last screen_read. Read the screen again, then tap.");
      if (list.length > 1 && !on.every(e => e && (e.kind === "Key" || /^(?:[\d*#+a-z]|delete|space)$/i.test(e.text)))) return failed("One tap at a time, except for keys. Tap the first one, then read the screen.");
    }
    // Looking needs no gate. Everything else does: an app, a link or a swipe can also lead somewhere it should not.
    if (gate && (t.mutates || (t.name !== "screen_read" && t.name !== "screenshot"))) {
      const was = hands.last;
      const g = await gate(t, args);
      if (!g.allow) return failed(`blocked: ${g.reason ?? "rule card"}`);
      const picks = t.name === "tap" ? args.targets : [];
      if (g.asked && (t.name === "tap" || t.name === "type")) {
        const now = was && await hands.backTo(was, picks);
        if (!now) return failed(CHANGED);
        if (t.name === "tap") args = { ...args, targets: now };
      } else if (t.name === "tap" && hands.last !== was) {
        // Another read came in between: the numbers belong to the screen that was judged.
        const at = picks.map((p: any) => typeof p === "number" ? was?.elements.find(e => e.n === p) : p);
        if (!was || !hands.last || !same(was, hands.last) || at.includes(undefined)) return failed(CHANGED);
        args = { ...args, targets: at.map((p: any) => ({ x: p.x, y: p.y })) };
      }
    }
    return toMcpContent(await t.run(hands, args));
  }
  catch (e: any) { return failed(e instanceof DeviceOffline ? `${e.message} ${e.sent ? "The step was sent and may have run. Do not repeat it; read the screen or tell the owner to check." : "Nothing was done."}` : `error: ${e.message}`); }
}

export function buildHandsMcp(hands: () => Hands, gate?: Gate): McpServer {
  const server = new McpServer({ name: "wingman-hands", version: "0.1.0" });
  for (const t of HAND_TOOLS) server.tool(t.name, t.description, t.shape, async (args: any) => runTool(hands(), t, args, gate) as any);
  return server;
}
