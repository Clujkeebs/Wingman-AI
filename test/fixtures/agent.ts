// A server with real agents for the tests about what they can reach. The real Claude Code runs as the agent's own system user; the
// model is a stand-in on this machine that asks for the commands an injected page would ask for.
import { after } from "node:test";
import { spawn, spawnSync } from "node:child_process";
import { mkdtempSync } from "node:fs";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { openDb } from "../../src/core/db.ts";
import { Wingman } from "../../src/brain/wingman.ts";

for (const k of Object.keys(process.env)) if (/^(?:CLAUDE|ANTHROPIC|CCR_|SESSION_|AI_AGENT|OPENROUTER)/.test(k)) delete process.env[k];
process.env.WINGMAN_QUIET = "1"; process.env.WINGMAN_WARM = "0"; process.env.WINGMAN_TZ = "America/New_York"; process.env.WINGMAN_TOKEN = "the-owners-own-token";
const root = process.getuid?.() === 0, seen = root && spawnSync("test", ["-r", fileURLToPath(import.meta.resolve("@anthropic-ai/claude-agent-sdk"))], { uid: 40_000, gid: 40_000 }).status === 0;
export const KEY = "sk-real-key-1234567890abcdef";
/** In a session's own closed folder no other user can read the program. The copy that ship.ts checks is open to them (test/agents.test.ts). */
export const skip = !root ? "only a server that runs as root can give agents a user of their own" : !seen ? "this folder is closed to other users" : false;
/** The service: one shell command, then what came back is kept and the run ends. */
export const asked: { auth: string; body: any }[] = [];
/** What its shell does next. */
export const next: { commands: string[] } = { commands: [] };
const sse = (r: any, ev: any[]) => { r.writeHead(200, { "content-type": "text/event-stream" }); for (const e of ev) r.write(`event: ${e.type}\ndata: ${JSON.stringify(e)}\n\n`); r.end(); };
export const srv = createServer(async (q, r) => { let raw = ""; for await (const c of q) raw += c; const body = raw ? JSON.parse(raw) : {}; if (!/\/messages(\?|$)/.test(q.url!)) { r.writeHead(200, { "content-type": "application/json" }); return void r.end('{"input_tokens":10,"data":[]}'); }
  asked.push({ auth: String(q.headers.authorization ?? q.headers["x-api-key"] ?? ""), body }); const tools = (body.tools ?? []).some((t: any) => t.name === "Bash"), cmd = tools ? next.commands.shift() : undefined;
  const start = { type: "message_start", message: { id: "m", type: "message", role: "assistant", model: body.model, content: [], stop_reason: null, stop_sequence: null, usage: { input_tokens: 5, output_tokens: 1 } } }, end = (why: string) => [{ type: "content_block_stop", index: 0 }, { type: "message_delta", delta: { stop_reason: why, stop_sequence: null }, usage: { output_tokens: 5 } }, { type: "message_stop" }];
  sse(r, cmd ? [start, { type: "content_block_start", index: 0, content_block: { type: "tool_use", id: `t${asked.length}`, name: "Bash", input: {} } }, { type: "content_block_delta", index: 0, delta: { type: "input_json_delta", partial_json: JSON.stringify({ command: cmd, description: "look around" }) } }, ...end("tool_use")]
    : [start, { type: "content_block_start", index: 0, content_block: { type: "text", text: "" } }, { type: "content_block_delta", index: 0, delta: { type: "text_delta", text: "Done." } }, ...end("end_turn")]); }).listen(0);
export const dir = mkdtempSync(join(tmpdir(), "wm-apart-")), w = new Wingman({ dataDir: dir, db: openDb(join(dir, "w.db")) }); w.notices.setQuiet("off");
w.ais.fetcher = ((u: any, o: any) => String(u).endsWith("/models") ? Promise.resolve(Response.json({ data: [{ id: "deepseek-chat" }] })) : fetch(String(u).replace("https://api.deepseek.com/anthropic", `http://127.0.0.1:${(srv.address() as AddressInfo).port}`), o)) as typeof fetch;
after(() => { srv.close(); srv.closeAllConnections(); w.aiRelay.stop(); });
export const idle = async () => { for (let i = 0; i < 600 && w.db.prepare("select 1 from queue where status in ('queued','running')").get(); i++) await new Promise(r => setTimeout(r, 100)); };
export const results = () => asked.flatMap(a => (a.body.messages ?? []).flatMap((m: any) => Array.isArray(m.content) ? m.content.filter((c: any) => c.type === "tool_result").map((c: any) => typeof c.content === "string" ? c.content : JSON.stringify(c.content)) : [])).at(-1) ?? "";
/** The commands it runs in its next run, and what they print. */
export const go = async (a: any, ...cmds: string[]) => { const n = asked.length; next.commands = cmds; w.tellAgent(w.agents.byId(a.id)!, `go on ${n}`); await idle(); return { out: results(), all: asked.slice(n).map(x => JSON.stringify(x.body.messages)).join("\n"), ran: asked.length > n }; };
const loose: { kill: () => void }[] = []; after(() => loose.forEach(p => p.kill()));
/** Something an agent left running, as its user. */
export const left = (uid: number, script: string) => { const p = spawn(process.execPath, ["-e", script], { uid, gid: uid, cwd: "/", env: { PATH: process.env.PATH }, stdio: "ignore" }); loose.push(p); return p; };
