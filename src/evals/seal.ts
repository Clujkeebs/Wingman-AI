// Test agents must never reach the accounts of whoever runs the test: only Wingman's own tools, no plugins, no connectors.
import { query } from "@anthropic-ai/claude-agent-sdk";
export const SEALED = { settingSources: [] as [], strictMcpConfig: true };
export function sealEnv() { process.env.ENABLE_CLAUDEAI_MCP_SERVERS = "false"; process.env.WINGMAN_SEALED = "1"; for (const k of ["CLAUDE_CODE_SYNC_PLUGINS", "CLAUDE_CODE_SYNC_SKILLS", "GH_TOKEN", "GITHUB_TOKEN"]) delete process.env[k]; }
/** The servers and tools an agent built with these options really gets. */
export async function reach(options: any): Promise<{ servers: string[]; tools: string[] }> {
  const q = query({ prompt: "Reply with ok.", options: { ...options, maxTurns: 1 } });
  for await (const m of q as any) if (m.type === "system" && m.subtype === "init") { q.close(); return { servers: m.mcp_servers.map((s: any) => s.name), tools: m.tools }; }
  return { servers: [], tools: [] };
}
