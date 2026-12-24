// Every agent of the owner works as a system user of its own. Its shell can do anything in its own folder and nothing else:
// not read Wingman's memory, keys and sign-ins, not another agent's folder, not what this server was started with. That is
// how the system works for any two people on one computer, so no clever command gets around it.
// Only a server that runs as root can do this. A Wingman of someone who was invited runs as one ordinary user, so there its
// agents share that user (docs/AIS.md says what that means). Wingman's own coding session stays with Wingman: it changes
// Wingman's code and its folder is checked in from outside (ship.ts).
import { execFile, spawn, spawnSync } from "node:child_process";
import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import { chmodSync, chownSync, cpSync, existsSync, lstatSync, mkdirSync, readdirSync, rmSync, statSync } from "node:fs";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { Readable } from "node:stream";
import { promisify } from "node:util";
import type { Options } from "@anthropic-ai/claude-agent-sdk";
import type { Agent } from "../core/agents.js";
import type { Wingman } from "./wingman.js";

const sh = promisify(execFile);
/** Agents are 10001 and up, invited people 20001 and up (people.ts). */
const FIRST = 10_000, MOST = 9_999;
export interface Apart { uid: number; /** Its own settings, sessions and caches. */ home: string }
export const uidOf = (a: Pick<Agent, "id">) => FIRST + a.id;
const root = () => process.getuid?.() === 0;
/** Wingman's own coding session. The one that looks ahead is not: it reads mail and pages like any other. */
export const isSelf = (a: Pick<Agent, "slug" | "origin">) => a.origin === "wingman" && a.slug === "wingman";

/** The folder that all work folders are in lets everyone through and shows nobody what is there. Each one inside is closed. */
export function closeWork(dir: string) {
  const work = join(dir, "work"); if (!existsSync(work)) return; chmodSync(work, 0o711);
  for (const d of readdirSync(work, { withFileTypes: true })) try { if (!d.isSymbolicLink()) chmodSync(join(work, d.name), d.isDirectory() ? 0o700 : 0o600); } catch { /* gone meanwhile */ }
}
/** Is everything of the owner's in the data folder closed to other users of this machine? `work` and `people` only let through. */
export function shut(dir: string): boolean {
  const bits = (f: string) => { try { return lstatSync(f).mode & 0o077; } catch { return 0; } };
  return readdirSync(dir).every(f => f === "lost+found" || lstatSync(join(dir, f)).isSymbolicLink() || (f === "work" || f === "people" ? (bits(join(dir, f)) & ~0o011) === 0 && readdirSync(join(dir, f)).every(x => bits(join(dir, f, x)) === 0) : bits(join(dir, f)) === 0));
}
/** Closes what an earlier version or a restored copy left open. */
function close(dir: string) {
  for (const d of readdirSync(dir, { withFileTypes: true })) { if (d.isSymbolicLink() || /^(?:people|work|lost\+found)$/.test(d.name)) continue; try { chmodSync(join(dir, d.name), d.isDirectory() ? 0o700 : 0o600); } catch { /* gone meanwhile */ } }
  closeWork(dir); chmodSync(dir, 0o711);
}

/** Its own user, with its folder ready for it, or null when it runs as Wingman does. */
export async function apart(w: Wingman, a: Agent): Promise<Apart | null> {
  if (!root() || isSelf(a) || process.env.WINGMAN_AGENT_USERS === "off" || a.id > MOST) return null;
  const uid = uidOf(a), dir = resolve(w.workdir(`agent-${a.slug}`)), home = join(dir, ".home"), why = (s: string) => { w.log(`!! ${a.name} runs as Wingman's own user: ${s}`); w.audit.log("wingman", "agent.shared", a.slug, s.slice(0, 160)); return null; };
  try {
    process.umask(0o077); if (!shut(w.dataDir)) { close(w.dataDir); if (!shut(w.dataDir)) return why("the data folder can't be closed on this disk"); }
    for (const d of [resolve(w.dataDir), resolve(w.dataDir, "work")]) if ((statSync(d).mode & 0o777) !== 0o711) chmodSync(d, 0o711); // it has to come through to its own folder
    mkdirSync(home, { recursive: true });
    // Files from before it had a user of its own. A link is changed itself, never what it points to.
    if (statSync(dir).uid !== uid || statSync(home).uid !== uid) await sh("chown", ["-Rh", `${uid}:${uid}`, dir], { timeout: 300_000 }); chmodSync(dir, 0o700);
    // What Wingman learned on the owner's iPad is his: it gets a copy to read.
    const learned = join(home, "learned"); rmSync(learned, { recursive: true, force: true });
    if (existsSync(w.skillsDir)) { cpSync(w.skillsDir, learned, { recursive: true, filter: f => !lstatSync(f).isSymbolicLink() }); await sh("chown", ["-Rh", `${uid}:${uid}`, learned]); }
    // Downloads are not worth a place on the disk that everything is kept on.
    const caches = join(tmpdir(), "wingman-cache"), mine = join(caches, String(uid)); mkdirSync(caches, { recursive: true }); if (lstatSync(caches).uid !== 0) return why("the folder for downloads belongs to someone else"); chmodSync(caches, 0o711); if (!existsSync(mine)) mkdirSync(mine); chownSync(mine, uid, uid);
    if (spawnSync("sh", ["-c", 'test -w "$0" && test -x "$0"', dir], { uid, gid: uid, cwd: "/", stdio: "ignore" }).status !== 0) return why("its folder can't be reached");
    return { uid, home };
  } catch (e: any) { return why(String(e?.message ?? e).split("\n")[0]!); }
}
export const hasSession = (home: string, id: string): boolean => { const all = join(home, ".claude", "projects"); return existsSync(all) && readdirSync(all).some(d => existsSync(join(all, d, `${id}.jsonl`))); };
/** It has no rights on the system, so what it installs goes into its own home, and works from there. */
export const envOf = (uid: number, home: string): Record<string, string> => { const cache = join(tmpdir(), "wingman-cache", String(uid)); return { HOME: home, npm_config_cache: join(cache, "npm"), PIP_CACHE_DIR: join(cache, "pip"), npm_config_prefix: join(home, ".local"), PIP_BREAK_SYSTEM_PACKAGES: "1", PATH: `${join(home, ".local", "bin")}:${process.env.PATH ?? ""}` }; };
/** Whose folder this is, for the commands Wingman runs in it: a repository can bring programs of its own along. */
export function ownerOf(dir: string): { uid?: number; gid?: number; env?: Record<string, string> } {
  if (!root()) return {}; let uid = 0; try { uid = statSync(dir).uid; } catch { /* not there */ }
  if (uid <= FIRST || uid > FIRST + MOST) return {}; const i = dir.indexOf(`${"/"}work${"/"}agent-`), top = i < 0 ? dir : dir.slice(0, dir.indexOf("/", i + 6) < 0 ? dir.length : dir.indexOf("/", i + 6));
  return { uid, gid: uid, env: envOf(uid, join(top, ".home")) };
}
/** What Claude Code is started with, so that it and everything it starts belong to this agent. */
export function options(w: Wingman, me: Apart): Partial<Options> {
  const learned = join(me.home, "learned");
  // Nothing in its own folder may switch off the questions: settings it could write itself are not read.
  return { settingSources: [], plugins: existsSync(learned) ? [{ type: "local", path: learned, skipMcpDiscovery: true }] : [],
    spawnClaudeCodeProcess: o => {
      // Programs in a place only root may enter: then as before, and it is written down.
      const ok = reach(o.command, me.uid) && o.args.every(x => !/^\/.+\.(?:js|mjs|cjs)$/.test(x) || reach(x, me.uid)); if (!ok) { w.log(`!! an agent runs as Wingman's own user: ${o.command} is closed to others`); w.audit.log("wingman", "agent.shared", String(me.uid), "the program is closed to others"); }
      const child = spawn(o.command, o.args, { cwd: o.cwd, env: { ...o.env, HOME: me.home } as NodeJS.ProcessEnv, signal: o.signal, stdio: ["pipe", "pipe", "ignore"], windowsHide: true, ...(ok ? { uid: me.uid, gid: me.uid } : {}) });
      return child as any;
    } };
}
const reached = new Map<string, boolean>();
const reach = (file: string, uid: number): boolean => { let ok = reached.get(file); if (ok === undefined) { ok = spawnSync("sh", ["-c", 'case "$0" in */*) test -r "$0";; *) command -v "$0" >/dev/null;; esac', file], { uid, gid: uid, cwd: "/", stdio: "ignore" }).status === 0; reached.set(file, ok); } return ok; };
/** Nothing it started goes on after the agent is gone. */
export function endAll(a: Pick<Agent, "id" | "slug" | "origin">) { if (root() && !isSelf(a) && a.id <= MOST && process.env.WINGMAN_AGENT_USERS !== "off") spawnSync("sh", ["-c", "kill -9 -1"], { uid: uidOf(a), gid: uidOf(a), cwd: "/", stdio: "ignore" }); }

// ---------- agents on one of the owner's own AIs ----------
/** Passes an agent's requests on to that service with the real key. The agent only holds a word that works here, for this run. */
export class Relay {
  private server: Server | null = null;
  private open = new Map<string, { base: string; key: string; header: "bearer" | "x-api-key" }>();
  constructor(private fetcher: typeof fetch = fetch) {}
  private async start(): Promise<number> {
    if (!this.server) { const s = this.server = createServer((q, r) => void this.pass(q, r).catch(e => { if (!r.headersSent) r.writeHead(502, { "content-type": "application/json" }); r.end(JSON.stringify({ type: "error", error: { type: "api_error", message: String(e?.message ?? e).slice(0, 200) } })); })); await new Promise<void>((ok, no) => { s.once("error", no); s.listen(0, "127.0.0.1", () => ok()); }); s.unref(); }
    return (this.server.address() as AddressInfo).port;
  }
  private who(q: { headers: NodeJS.Dict<string | string[]> }) {
    const said = createHash("sha256").update(String(q.headers["x-api-key"] ?? "") || String(q.headers.authorization ?? "").replace(/^Bearer /i, "")).digest();
    for (const [word, to] of this.open) if (timingSafeEqual(said, createHash("sha256").update(word).digest())) return to; return null;
  }
  private async pass(q: import("node:http").IncomingMessage, r: import("node:http").ServerResponse) {
    const to = this.who(q); if (!to) { r.writeHead(401, { "content-type": "application/json" }); return void r.end('{"type":"error","error":{"type":"authentication_error","message":"not known here"}}'); }
    const path = q.url ?? "/"; if (!/^\/v1\/(?:messages|models)(?:[/?]|$)/.test(path) || path.includes("..")) { r.writeHead(404); return void r.end(); }
    const headers: Record<string, string> = {}; for (const [k, v] of Object.entries(q.headers)) if (typeof v === "string" && !/^(?:host|connection|content-length|transfer-encoding|authorization|x-api-key|accept-encoding|cookie|proxy-.*)$/.test(k)) headers[k] = v;
    if (to.header === "bearer") headers.authorization = `Bearer ${to.key}`; else headers["x-api-key"] = to.key;
    const parts: Buffer[] = []; for await (const c of q) parts.push(c); const gone = new AbortController(); r.on("close", () => gone.abort());
    const back = await this.fetcher(to.base + path, { method: q.method, headers, ...(parts.length ? { body: Buffer.concat(parts) } : {}), redirect: "error", signal: gone.signal });
    r.writeHead(back.status, Object.fromEntries([...back.headers].filter(([k]) => !/^(?:content-encoding|content-length|transfer-encoding|connection|set-cookie)$/.test(k))));
    if (!back.body) return void r.end(); await new Promise<void>(done => { const s = Readable.fromWeb(back.body as any); s.on("error", () => { r.destroy(); done(); }); r.on("close", done); s.pipe(r); });
  }
  /** The environment for one run, from the one with the real key. */
  async lend(env: Record<string, string>): Promise<{ env: Record<string, string>; end: () => void }> {
    const port = await this.start(), word = randomBytes(32).toString("base64url");
    this.open.set(word, { base: (env.ANTHROPIC_BASE_URL || "https://api.anthropic.com").replace(/\/+$/, ""), key: env.ANTHROPIC_AUTH_TOKEN || env.ANTHROPIC_API_KEY || "", header: env.ANTHROPIC_AUTH_TOKEN ? "bearer" : "x-api-key" });
    const none = [process.env.NO_PROXY ?? process.env.no_proxy, "127.0.0.1"].filter(Boolean).join(",");
    return { env: { ...env, ANTHROPIC_BASE_URL: `http://127.0.0.1:${port}`, ANTHROPIC_AUTH_TOKEN: word, ANTHROPIC_API_KEY: "", NO_PROXY: none, no_proxy: none }, end: () => { this.open.delete(word); } };
  }
  stop() { this.server?.close(); this.server?.closeAllConnections(); this.server = null; this.open.clear(); }
}
