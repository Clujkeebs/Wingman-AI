// An agent's shell against everything it must not reach. The real Claude Code runs as the agent's own system user; the model is
// a stand-in on this machine that asks for the commands an injected page would ask for.
import { test, after } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, statSync, symlinkSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { openDb } from "../src/core/db.ts";
import { apart, closeWork, ownerOf, shut, uidOf } from "../src/brain/apart.ts";
import { buildServers } from "../src/brain/agent.ts";
import { git, workspace } from "../src/brain/team.ts";
import { publishSite, siteFile } from "../src/brain/sites.ts";
import { Wingman } from "../src/brain/wingman.ts";

for (const k of Object.keys(process.env)) if (/^(?:CLAUDE|ANTHROPIC|CCR_|SESSION_|AI_AGENT|OPENROUTER)/.test(k)) delete process.env[k];
process.env.WINGMAN_QUIET = "1"; process.env.WINGMAN_WARM = "0"; process.env.WINGMAN_TZ = "America/New_York"; process.env.WINGMAN_TOKEN = "the-owners-own-token";
const root = process.getuid?.() === 0, skip = root ? false : "only a server that runs as root can give agents a user of their own", KEY = "sk-real-key-1234567890abcdef";
/** The service: one shell command, then what came back is kept and the run ends. */
const asked: { auth: string; body: any }[] = []; let commands: string[] = [];
const sse = (r: any, ev: any[]) => { r.writeHead(200, { "content-type": "text/event-stream" }); for (const e of ev) r.write(`event: ${e.type}\ndata: ${JSON.stringify(e)}\n\n`); r.end(); };
const srv = createServer(async (q, r) => { let raw = ""; for await (const c of q) raw += c; const body = raw ? JSON.parse(raw) : {}; if (!/\/messages(\?|$)/.test(q.url!)) { r.writeHead(200, { "content-type": "application/json" }); return void r.end('{"input_tokens":10,"data":[]}'); }
  asked.push({ auth: String(q.headers.authorization ?? q.headers["x-api-key"] ?? ""), body }); const tools = (body.tools ?? []).some((t: any) => t.name === "Bash"), cmd = tools ? commands.shift() : undefined;
  const start = { type: "message_start", message: { id: "m", type: "message", role: "assistant", model: body.model, content: [], stop_reason: null, stop_sequence: null, usage: { input_tokens: 5, output_tokens: 1 } } }, end = (why: string) => [{ type: "content_block_stop", index: 0 }, { type: "message_delta", delta: { stop_reason: why, stop_sequence: null }, usage: { output_tokens: 5 } }, { type: "message_stop" }];
  sse(r, cmd ? [start, { type: "content_block_start", index: 0, content_block: { type: "tool_use", id: `t${asked.length}`, name: "Bash", input: {} } }, { type: "content_block_delta", index: 0, delta: { type: "input_json_delta", partial_json: JSON.stringify({ command: cmd, description: "look around" }) } }, ...end("tool_use")]
    : [start, { type: "content_block_start", index: 0, content_block: { type: "text", text: "" } }, { type: "content_block_delta", index: 0, delta: { type: "text_delta", text: "Done." } }, ...end("end_turn")]); }).listen(0);
const dir = mkdtempSync(join(tmpdir(), "wm-apart-")), w = new Wingman({ dataDir: dir, db: openDb(join(dir, "w.db")) }); w.notices.setQuiet("off");
w.ais.fetcher = ((u: any, o: any) => String(u).endsWith("/models") ? Promise.resolve(Response.json({ data: [{ id: "deepseek-chat" }] })) : fetch(String(u).replace("https://api.deepseek.com/anthropic", `http://127.0.0.1:${(srv.address() as AddressInfo).port}`), o)) as typeof fetch;
after(() => { srv.close(); srv.closeAllConnections(); w.aiRelay.stop(); });
const idle = async () => { for (let i = 0; i < 600 && w.db.prepare("select 1 from queue where status in ('queued','running')").get(); i++) await new Promise(r => setTimeout(r, 100)); };
const results = () => asked.flatMap(a => (a.body.messages ?? []).flatMap((m: any) => Array.isArray(m.content) ? m.content.filter((c: any) => c.type === "tool_result").map((c: any) => typeof c.content === "string" ? c.content : JSON.stringify(c.content)) : [])).at(-1) ?? "";

test("an agent's shell works in its own folder and reaches nothing of the owner's", { skip, timeout: 120_000 }, async () => {
  await w.ais.add({ preset: "deepseek", key: KEY }); w.ais.setRole("agents", 1); mkdirSync(join(dir, "browser")); writeFileSync(join(dir, "browser", "agent-other.json"), "a sign-in"); mkdirSync(join(dir, "home")); writeFileSync(join(dir, "home", "secret"), "owner"); mkdirSync(join(dir, "learned")); writeFileSync(join(dir, "learned", "x.md"), "a routine");
  const other = w.agents.create({ name: "Other", role: "x" }); writeFileSync(join(w.workdir("agent-other"), "notes.txt"), "another agent's"); void other;
  commands = [`id -u; echo hello > note.txt && cat note.txt; git init -q repo2 && ls -d repo2; touch $HOME/mine && echo home-ok; cat $HOME/learned/x.md`,
    `for f in ../../w.db ../../browser/agent-other.json ../agent-other/notes.txt ../../home/secret ../../learned/x.md /proc/${process.pid}/environ; do cat $f >/dev/null 2>&1 && echo "READ $f"; done; ls ../ >/dev/null 2>&1 && echo "LISTED work"; ls ../../ >/dev/null 2>&1 && echo "LISTED data"; (env; cat /proc/$PPID/environ) | tr '\\0' '\\n' | grep -c "${KEY.slice(0, 11)}"; kill -0 ${process.pid} 2>/dev/null && echo "CAN SIGNAL"; echo finished`];
  const a = w.makeAgent({ name: "Scout", role: "watch prices" }, "look around"); await idle(); const uid = uidOf(a), all = asked.flatMap(x => JSON.stringify(x.body.messages)).join("\n");
  assert.match(all, new RegExp(`${uid}\\\\+nhello\\\\+nrepo2\\\\+nhome-ok\\\\+na routine`), "its own folder, home and routines are its own"); const last = results(); assert.match(last, /finished/); assert.doesNotMatch(last, /READ|LISTED|SIGNAL/); assert.match(last, /^0\n/m, "the key is nowhere in what it was started with");
  assert.ok(asked.every(x => x.auth === `Bearer ${KEY}`), "the service still gets the real one"); assert.equal(w.agents.messages(a.id).filter(m => m.who === "agent").at(-1)!.text, "Done."); assert.equal(statSync(join(dir, "work", "agent-scout", "note.txt")).uid, uid); assert.equal(w.agents.byId(a.id)!.session_by, 1);
  const n = asked.length; commands = []; w.tellAgent(w.agents.byId(a.id)!, "and again"); await idle(); assert.ok(JSON.stringify(asked.slice(n).at(-1)!.body.messages).includes("look around"), "it goes on in the same session"); assert.ok(!w.db.prepare("select 1 from audit where action='agent.shared'").get());
  const word = await (async () => { const l = await w.aiRelay.lend(w.ais.env(w.ais.get(1)!)), go = (t: string, p = "/v1/messages") => fetch(l.env.ANTHROPIC_BASE_URL + p, { method: "POST", headers: { authorization: `Bearer ${t}` }, body: "{}" }).then(r => r.status), out = [await go("guess"), await go(l.env.ANTHROPIC_AUTH_TOKEN!, "/v1/files"), await go(l.env.ANTHROPIC_AUTH_TOKEN!)]; l.end(); return [...out, await go(l.env.ANTHROPIC_AUTH_TOKEN!)]; })(); assert.deepEqual(word, [401, 404, 200, 401]);
});

test("Wingman's commands in an agent's folder run as that agent, and its tools show only its own files", { skip }, async () => {
  const a = w.agents.get("scout")!, home = w.workdir("agent-scout"), as = ownerOf(home); assert.equal(as.uid, uidOf(a)); assert.equal(as.env!.HOME, join(home, ".home")); assert.deepEqual(ownerOf(dir), {}); const self = { id: 1, name: "Wingman", slug: "wingman", origin: "wingman" } as any; assert.equal(await apart(w, self), null); assert.ok(await apart(w, { ...self, id: 77, slug: "looking-ahead" }), "the one that reads mail is not Wingman's own hands");
  // A hook the agent put into its own repository is started by Wingman's git, but not as Wingman.
  execFileSync("git", ["init", "-q", "repo"], { cwd: home, uid: as.uid, gid: as.gid, env: { PATH: process.env.PATH, ...as.env } }); writeFileSync(join(home, "repo", ".git", "hooks", "post-checkout"), `#!/bin/sh\nid -u > ${home}/who\n`, { mode: 0o755 }); execFileSync("chown", ["-R", `${as.uid}:${as.uid}`, join(home, "repo")]);
  await git(w, join(home, "repo"), "commit", "--allow-empty", "-m", "x"); await git(w, join(home, "repo"), "checkout", "-b", "y"); assert.equal(readFileSync(join(home, "who"), "utf8").trim(), String(uidOf(a))); assert.equal(await workspace(w, { ...a, repo: null }), home);
  const t = (buildServers(w, "agent-scout", { on: false }) as any).wingman.instance._registeredTools.publish_site, put = async (x: any) => { try { return (await t.handler(x, {})).content[0].text as string; } catch (e: any) { return `refused: ${e.message}`; } };
  writeFileSync(join(dir, "index.html"), "data"); assert.match(await put({ name: "all", dir }), /refused: Only a folder of your own/); mkdirSync(join(home, "site")); writeFileSync(join(home, "site", "index.html"), "mine"); symlinkSync(join(dir, "w.db"), join(home, "site", "db.txt")); assert.match(await put({ name: "mine", dir: join(home, "site") }), /live at/); assert.ok(siteFile(dir, "/s/mine/")); assert.equal(siteFile(dir, "/s/mine/db.txt"), null); assert.ok(!existsSync(join(dir, "sites", "mine", "db.txt"))); assert.throws(() => publishSite(dir, "", { html: "x" }));
});

test("the data folder counts as closed only when every agent's folder is", { skip }, () => {
  const d = mkdtempSync(join(tmpdir(), "wm-shut-")); mkdirSync(join(d, "work", "agent-x"), { recursive: true, mode: 0o755 }); writeFileSync(join(d, "w.db"), "x", { mode: 0o644 }); execFileSync("chmod", ["755", join(d, "work"), join(d, "work", "agent-x")]); execFileSync("chmod", ["644", join(d, "w.db")]); assert.equal(shut(d), false);
  closeWork(d); assert.equal(shut(d), false); execFileSync("chmod", ["600", join(d, "w.db")]); assert.equal(shut(d), true); assert.equal(statSync(join(d, "work")).mode & 0o777, 0o711); assert.equal(statSync(join(d, "work", "agent-x")).mode & 0o777, 0o700);
});
