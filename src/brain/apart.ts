// Every agent of the owner works as a system user of its own. Its shell can do anything in its own folder and nothing else:
// not read Wingman's memory, keys and sign-ins, not another agent's folder, not what this server was started with. That is
// how the system works for any two people on one computer, so no clever command gets around it.
// Two rules keep it so. When an agent can't have a user of its own it does not run at all: Wingman's user could read everything.
// And what Wingman does inside an agent's folder it does as that agent: something the agent left running could swap a name for
// a link at any moment, and followed as root that link would lead to the owner's files.
// Only a server that runs as root can do this. A Wingman of someone who was invited runs as one ordinary user, so there its
// agents share that user (docs/AIS.md says what that means). Wingman's own coding session stays with Wingman: it changes
// Wingman's code and its folder is checked in from outside (ship.ts).
import { execFile, spawn, spawnSync } from "node:child_process";
import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import { chmodSync, chownSync, existsSync, lstatSync, mkdirSync, readdirSync, readFileSync, realpathSync, renameSync, rmSync, statSync, type Stats } from "node:fs";
import { once } from "node:events";
import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { Readable } from "node:stream";
import { promisify } from "node:util";
import type { Options } from "@anthropic-ai/claude-agent-sdk";
import type { Agent } from "../core/agents.js";
import type { Wingman } from "./wingman.js";

const sh = promisify(execFile);
/** Wingman runs its own tests on the server it lives on, before a change goes live. Each test file gets users that nobody else has,
 *  because "end everything of this user" would otherwise end an agent or a person that is really there, or another test's. */
export const TESTS = process.env.NODE_TEST_CONTEXT ? 20_000 + (process.pid % 400) * 25 : 0;
/** Agents are 10001 and up, invited people 20001 and up (people.ts). */
const FIRST = 10_000 + TESTS, MOST = 9_999;
/** How anything of Wingman's is started as another user. Whatever runs as that user can read what it was started with, so nothing of
 *  ours goes along, and can also stop it halfway, so it never takes longer than this. */
const asUser = (uid: number, ms = 10_000) => ({ uid, gid: uid, cwd: "/", env: { PATH: process.env.PATH ?? "" }, timeout: ms, killSignal: "SIGKILL" as const });
export async function runAs(uid: number, command: string, args: string[], o: { input?: Buffer; ms?: number; most?: number } = {}): Promise<Buffer> {
  const p = sh(command, args, { ...asUser(uid, o.ms), encoding: "buffer", maxBuffer: o.most ?? 1 << 20 }); p.child.stdin!.on("error", () => {}).end(o.input); return (await p).stdout;
}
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
/** Is everything of the owner's in the data folder closed to other users of this machine? `work` and `people` only let through.
 *  A folder in them that belongs to someone else is theirs to open. It shows nothing of the owner's, so it decides nothing:
 *  else one agent or guest could keep all the others from starting. */
export function shut(dir: string): boolean {
  // What is gone by the time it is looked at is open to nobody.
  const at = (...f: string[]) => lstatSync(join(dir, ...f), { throwIfNoEntry: false }), open = (s: Stats | undefined, through = 0) => !!s && !s.isSymbolicLink() && (s.mode & 0o077 & ~through) !== 0;
  return !readdirSync(dir).some(f => f !== "lost+found" && (f === "work" || f === "people" ? open(at(f), 0o011) || readdirSync(join(dir, f)).some(x => at(f, x)?.uid === 0 && open(at(f, x))) : open(at(f))));
}
/** Downloads are not worth a place on the disk that everything is kept on. A folder here for each user, in one that is Wingman's and
 *  only lets through: nobody can put a link where someone else will write. If the name was taken, what is there goes out of the way. */
export const cacheOf = (uid: number) => join(tmpdir(), "wingman-cache", String(uid));
export function makeCache(uid: number) {
  const mine = cacheOf(uid), all = join(mine, ".."), is = lstatSync(all, { throwIfNoEntry: false });
  if (is && (is.uid !== 0 || !is.isDirectory())) renameSync(all, `${all}-${randomBytes(6).toString("hex")}`);
  if (!existsSync(all)) mkdirSync(all); if (lstatSync(all).uid !== 0) throw new Error("the folder for downloads belongs to someone else"); chmodSync(all, 0o711);
  if (!existsSync(mine)) mkdirSync(mine); chmodSync(mine, 0o700); chownSync(mine, uid, uid);
}
/** Closes what an earlier version or a restored copy left open. */
function close(dir: string) {
  for (const d of readdirSync(dir, { withFileTypes: true })) { if (d.isSymbolicLink() || /^(?:people|work|lost\+found)$/.test(d.name)) continue; try { chmodSync(join(dir, d.name), d.isDirectory() ? 0o700 : 0o600); } catch { /* gone meanwhile */ } }
  closeWork(dir); chmodSync(dir, 0o711);
}

/** Run as the agent: a home that is a real folder, that git leaves alone, and with a fresh copy of what is handed to it in `learned`. */
const SETTLE = `cd "$0" || exit 1; if [ -L .home ] || [ ! -d .home ]; then rm -rf .home; mkdir .home || exit 1; fi
chmod 700 .home && cd .home && { [ -f .gitignore ] || echo "*" > .gitignore; } || exit 1
chmod -R u+rwX learned 2>/dev/null; rm -rf learned; [ -z "$1" ] || { mkdir learned && tar -C learned -xf -; }`;
/** How Claude Code names the folder with the sessions of one working folder. */
const sessionsOf = (cwd: string) => cwd.replace(/[^a-zA-Z0-9]/g, "-");
/** The session it had while agents still ran as Wingman's own user. Only one that was held in this very folder: the number comes
 *  from the agent's own process, and must not fetch it somebody else's conversation. */
function before(dir: string, id: string): { from: string; to: string } | null {
  if (!/^[\w-]+$/.test(id)) return null;
  for (const d of [dir, join(dir, "repo")].map(sessionsOf)) { const from = join(process.env.HOME ?? "", ".claude", "projects", d, `${id}.jsonl`); if (existsSync(from)) return { from, to: join(".claude", "projects", d) }; }
  return null;
}

/** Its own user, with its folder ready for it. Null only where agents run as Wingman does on purpose: a server that is not root,
 *  Wingman's own coding session, or WINGMAN_AGENT_USERS=off. When it can't be set up this throws, and the agent does not run. */
export async function apart(w: Wingman, a: Agent): Promise<Apart | null> {
  if (!root() || isSelf(a) || process.env.WINGMAN_AGENT_USERS === "off") return null;
  try {
    const uid = uidOf(a), dir = resolve(w.workdir(`agent-${a.slug}`)), home = join(dir, ".home");
    if (a.id > MOST) throw new Error("there have been too many agents on it");
    process.umask(0o077); if (!shut(w.dataDir)) { close(w.dataDir); if (!shut(w.dataDir)) throw new Error("the disk can't close them"); }
    for (const d of [resolve(w.dataDir), resolve(w.dataDir, "work")]) if ((statSync(d).mode & 0o777) !== 0o711) chmodSync(d, 0o711); // it has to come through to its own folder
    chmodSync(dir, 0o700);
    // Files from before it had a user of its own, or from a time it ran without one. Nothing of the agent's may run meanwhile, and a
    // file with a second name stays as it is: the other name may be one of the owner's files.
    const foreign = [dir, "-ignore_readdir_race", "!", "-uid", String(uid)]; // what it left running may be deleting files right now
    if ((await sh("find", [...foreign, "-print", "-quit"], { timeout: 300_000 })).stdout) { if (!endUser(uid)) throw new Error("something it left running can't be stopped"); await sh("find", [...foreign, "(", "!", "-type", "f", "-o", "-links", "1", ")", "-exec", "chown", "-h", `${uid}:${uid}`, "{}", "+"], { timeout: 300_000 }); }
    // What Wingman learned on the owner's iPad is his: it gets a copy to read.
    const learned = existsSync(w.skillsDir) ? (await sh("sh", ["-c", "find . -type f -print0 | tar --null -T - -cf -"], { cwd: w.skillsDir, encoding: "buffer", maxBuffer: 64 << 20 })).stdout : undefined;
    await runAs(uid, "sh", ["-c", SETTLE, dir, learned ? "learned" : ""], { input: learned, ms: 60_000 }).catch(e => { throw new Error(String(e.stderr ?? "").trim() || "its folder can't be reached"); });
    makeCache(uid);
    const was = a.session_id && !hasSession(home, a.session_id) ? before(dir, a.session_id) : null;
    if (was) await runAs(uid, "sh", ["-c", 'cd "$0" && mkdir -p "$1" && cat > "$1/$2"', home, was.to, `${a.session_id}.jsonl`], { input: readFileSync(was.from), ms: 60_000 }).catch(() => {}); // then what was said goes along as text
    return { uid, home };
  } catch (e: any) { throw refused(w, a.slug, String(e?.message ?? e)); }
}
/** Once at every start, before any agent: does closing things off work on this very server and disk? One line in the log, with the
 *  reason when it does not. Agents check it again for themselves; this is so that nobody finds out in the middle of a job. */
export async function rehearse(w: Wingman): Promise<string> {
  if (!root()) return "agents share Wingman's user: this server is not root"; if (process.env.WINGMAN_AGENT_USERS === "off") return "agents share Wingman's user: WINGMAN_AGENT_USERS=off";
  const uid = FIRST + MOST, dir = join(w.dataDir, "work", ".rehearsal"), secret = join(w.dataDir, "wingman.db");
  try {
    if (!shut(w.dataDir)) { close(w.dataDir); if (!shut(w.dataDir)) throw new Error("the disk can't close the folders"); }
    mkdirSync(dir, { recursive: true }); chmodSync(join(w.dataDir, "work"), 0o711); chmodSync(dir, 0o700); chownSync(dir, uid, uid); if (statSync(w.dataDir).mode & 0o066 || !(statSync(w.dataDir).mode & 0o001)) chmodSync(w.dataDir, 0o711);
    const said = (await runAs(uid, "sh", ["-c", 'cd "$0" && echo mine > a && [ "$(cat a)" = mine ] || { echo "its own folder is closed to it"; exit; }; if cat "$1" >/dev/null 2>&1 || ls "$2" >/dev/null 2>&1; then echo "it can read what is not its own"; else echo fine; fi', dir, secret, w.dataDir])).toString().trim();
    if (said !== "fine") throw new Error(said || "no answer"); return "agents: each has its own system user, and the owner's data is closed to them";
  } catch (e: any) { return `!! AGENTS WILL NOT START: ${String(e?.message ?? e).split("\n")[0]}`; } finally { rmSync(dir, { recursive: true, force: true }); }
}
/** Said to the owner as the reason why it stopped, and written down. */
function refused(w: Wingman, who: string, detail: string): Error {
  const why = /ENOSPC|no space/i.test(detail) ? "the server's disk is full" : detail.split("\n")[0]!.slice(0, 160);
  w.log(`!! ${who} did not start: ${why}`); w.audit.log("wingman", "agent.refused", who, why);
  return new Error(`this server could not close your keys and files to me, so I did not start (${why})`);
}
export const hasSession = (home: string, id: string): boolean => { const all = join(home, ".claude", "projects"); return existsSync(all) && readdirSync(all).some(d => existsSync(join(all, d, `${id}.jsonl`))); };
/** It has no rights on the system, so what it installs goes into its own home, and works from there. */
export const envOf = (uid: number, home: string): Record<string, string> => { const cache = cacheOf(uid); return { HOME: home, GH_CONFIG_DIR: join(home, ".config", "gh"), npm_config_cache: join(cache, "npm"), PLAYWRIGHT_BROWSERS_PATH: join(cache, "browsers"), PIP_CACHE_DIR: join(cache, "pip"), npm_config_prefix: join(home, ".local"), PIP_BREAK_SYSTEM_PACKAGES: "1", PATH: `${join(home, ".local", "bin")}:${process.env.PATH ?? ""}` }; };
/** Whose folder this is, for the commands Wingman runs in it: a repository can bring programs of its own along. The folder right in
 *  `work` decides, because only Wingman can change what stands there. Anything further in can be a link by the time it is used. */
export function ownerOf(dir: string): { uid?: number; gid?: number; env?: Record<string, string> } {
  if (!root()) return {};
  const top = (d: string) => d.match(/^.*?\/work\/agent-[^/]+/)?.[0]; let at = top(dir), uid = 0;
  try { at ??= top(realpathSync(dir)); if (at) uid = lstatSync(at).uid; } catch { /* not there */ }
  return at && uid > FIRST && uid <= FIRST + MOST ? { uid, gid: uid, env: envOf(uid, join(at, ".home")) } : {};
}
/** Whose user that is. */
export const agentAt = (w: Wingman, uid: number) => w.agents.byId(uid - FIRST);
/** What Claude Code is started with, so that it and everything it starts belong to this agent. */
export function options(w: Wingman, me: Apart): Partial<Options> {
  const learned = join(me.home, "learned");
  // Nothing in its own folder may switch off the questions: settings it could write itself are not read.
  return { settingSources: [], plugins: existsSync(learned) ? [{ type: "local", path: learned, skipMcpDiscovery: true }] : [],
    spawnClaudeCodeProcess: o => {
      // Programs in a place only root may enter: then it does not run.
      if (!reach(o.command, me.uid) || !o.args.every(x => !/^\/.+\.(?:js|mjs|cjs)$/.test(x) || reach(x, me.uid))) throw refused(w, String(me.uid), "the program that runs agents is closed to them");
      const child = spawn(o.command, o.args, { cwd: o.cwd, env: { ...o.env, HOME: me.home } as NodeJS.ProcessEnv, signal: o.signal, stdio: ["pipe", "pipe", "ignore"], windowsHide: true, uid: me.uid, gid: me.uid });
      return child as any;
    } };
}
/** Only a yes is kept: a no may be over by the next run. */
const reached = new Set<string>();
const reach = (file: string, uid: number): boolean => { if (!reached.has(file) && spawnSync("sh", ["-c", 'case "$0" in *.js|*.mjs|*.cjs) test -r "$0";; */*) test -x "$0";; *) command -v "$0" >/dev/null;; esac', file], { ...asUser(uid), stdio: "ignore" }).status === 0) reached.add(file); return reached.has(file); };
/** Nothing it started goes on after the agent is gone. */
export function endAll(a: Pick<Agent, "id" | "slug" | "origin">) { if (root() && !isSelf(a) && a.id <= MOST && process.env.WINGMAN_AGENT_USERS !== "off") endUser(uidOf(a)); }
/** Removes the downloaded packages from an agent's folder, and says which. */
export const dropPackages = (uid: number, dir: string): string[] => String(spawnSync("find", [dir, "-maxdepth", "5", "-name", ".git", "-prune", "-o", "-type", "d", "-name", "node_modules", "-prune", "-print", "-exec", "rm", "-rf", "{}", "+"], { ...asUser(uid, 60_000), stdio: ["ignore", "pipe", "ignore"] }).stdout ?? "").split("\n").filter(Boolean);
/** Ends everything of an agent's or an invited person's user. It is done as that user, so it can reach nothing else. False when what it
 *  ends was quicker each time. */
export function endUser(uid: number): boolean {
  if (!root() || uid <= FIRST) return false;
  for (let i = 0; i < 5; i++) if (spawnSync("sh", ["-c", "kill -9 -1"], { ...asUser(uid, 3000), stdio: "ignore" }).status !== null) return true; return false;
}

// ---------- keys that stay here ----------
export interface Lent { env: Record<string, string>; end: () => void }
/** A small server on this machine that does one thing with a key. The caller holds only a word that works here, for this run. */
abstract class Door<T> {
  private server: Server | null = null;
  private open = new Map<string, T>();
  protected abstract pass(q: IncomingMessage, r: ServerResponse, to: T): Promise<void>;
  protected abstract no(r: ServerResponse, code: number, why: string): void;
  private async port(): Promise<number> {
    if (!this.server) {
      const s = this.server = createServer((q, r) => { const to = this.who(q); void (to ? this.pass(q, r, to) : Promise.resolve(this.no(r, 401, "not known here"))).catch(e => { if (r.headersSent) r.destroy(); else this.no(r, 502, String(e?.message ?? e).slice(0, 200)); }); });
      await new Promise<void>((ok, no) => { s.once("error", no); s.listen(0, "127.0.0.1", () => ok()); }); s.unref();
    } else if (!this.server.listening) await once(this.server, "listening");
    return (this.server.address() as AddressInfo).port;
  }
  private who(q: IncomingMessage): T | null {
    const said = createHash("sha256").update(String(q.headers["x-api-key"] ?? "") || String(q.headers.authorization ?? "").replace(/^Bearer /i, "")).digest();
    for (const [word, to] of this.open) if (timingSafeEqual(said, createHash("sha256").update(word).digest())) return to; return null;
  }
  protected async give(to: T, env: (at: string, word: string) => Record<string, string>): Promise<Lent> {
    const at = `http://127.0.0.1:${await this.port()}`, word = randomBytes(32).toString("base64url"), none = [process.env.NO_PROXY ?? process.env.no_proxy, "127.0.0.1"].filter(Boolean).join(",");
    this.open.set(word, to); return { env: { ...env(at, word), NO_PROXY: none, no_proxy: none }, end: () => { this.open.delete(word); } };
  }
  /** What the caller said, without what belongs to this connection or names a key. */
  protected headers(q: IncomingMessage): Record<string, string> { return Object.fromEntries(Object.entries(q.headers).filter((e): e is [string, string] => typeof e[1] === "string" && !/^(?:host|connection|content-length|transfer-encoding|authorization|x-api-key|accept-encoding|expect|cookie|proxy-.*)$/.test(e[0]))); }
  protected async back(back: Response, r: ServerResponse) {
    r.writeHead(back.status, Object.fromEntries([...back.headers].filter(([k]) => !/^(?:content-encoding|content-length|transfer-encoding|connection|set-cookie)$/.test(k))));
    if (!back.body) return void r.end(); await new Promise<void>(done => { const s = Readable.fromWeb(back.body as any); s.on("error", () => { r.destroy(); done(); }); r.on("close", done); s.pipe(r); });
  }
  stop() { this.server?.close(); this.server?.closeAllConnections(); this.server = null; this.open.clear(); }
}

/** Passes an agent's requests on to the service it runs on, with the real key or the owner's plan sign-in. */
export class Relay extends Door<{ base: string; key: string; header: "bearer" | "x-api-key" }> {
  constructor(private fetcher: typeof fetch = fetch) { super(); }
  protected no(r: ServerResponse, code: number, why: string) { r.writeHead(code, { "content-type": "application/json" }); r.end(JSON.stringify({ type: "error", error: { type: code === 401 ? "authentication_error" : "api_error", message: why } })); }
  protected async pass(q: IncomingMessage, r: ServerResponse, to: { base: string; key: string; header: "bearer" | "x-api-key" }) {
    const path = q.url ?? "/"; if (!/^\/v1\/(?:messages|models)(?:[/?]|$)/.test(path) || path.includes("..")) { r.writeHead(404); return void r.end(); }
    const headers = { ...this.headers(q), ...(!to.key ? {} : to.header === "bearer" ? { authorization: `Bearer ${to.key}` } : { "x-api-key": to.key }) };
    const parts: Buffer[] = []; for await (const c of q) parts.push(c); const gone = new AbortController(); r.on("close", () => gone.abort());
    await this.back(await this.fetcher(to.base + path, { method: q.method, headers, ...(parts.length ? { body: Buffer.concat(parts) } : {}), redirect: "error", signal: gone.signal }), r);
  }
  /** The environment for one run, from the one with the real key. The plan's sign-in is replaced where Claude Code looks for it, so
   *  that it goes on working as it does on the plan. */
  lend(env: Record<string, string>): Promise<Lent> {
    const plan = env.CLAUDE_CODE_OAUTH_TOKEN, bearer = plan || env.ANTHROPIC_AUTH_TOKEN;
    return this.give({ base: (env.ANTHROPIC_BASE_URL || "https://api.anthropic.com").replace(/\/+$/, ""), key: bearer || env.ANTHROPIC_API_KEY || "", header: bearer ? "bearer" : "x-api-key" },
      (at, word) => ({ ...env, ANTHROPIC_BASE_URL: at, ANTHROPIC_API_KEY: "", ...(plan ? { CLAUDE_CODE_OAUTH_TOKEN: word, ANTHROPIC_AUTH_TOKEN: "" } : { ANTHROPIC_AUTH_TOKEN: word }) }));
  }
}

const pkt = (s: string) => `${(Buffer.byteLength(s) + 4).toString(16).padStart(4, "0")}${s}`;
/** Git's way to GitHub for an agent with a repository. It adds the owner's sign-in for that one repository, and lets a push through
 *  only to the agent's own branch, whatever its shell was talked into. Anything else goes on as from a stranger. */
export class GitRelay extends Door<{ agent: number; /** Its new name, when it was renamed on GitHub. */ moved?: string }> {
  constructor(private byId: (id: number) => Agent | null, private token: () => string, private fetcher: typeof fetch = fetch) { super(); }
  protected no(r: ServerResponse, code: number, why: string) { r.writeHead(code, { "content-type": "text/plain" }); r.end(`${why}\n`); }
  protected async pass(q: IncomingMessage, r: ServerResponse, to: { agent: number; moved?: string }) {
    const m = (q.url ?? "").match(/^\/([\w.-]+\/[\w.-]+?)(?:\.git)?\/(info\/refs\?service=git-(?:upload|receive)-pack|git-(?:upload|receive)-pack)$/), a = this.byId(to.agent); if (!m || !a?.repo || /(?:^|\/)\.\.?(?:\/|$)/.test(m[1]!)) return this.no(r, 404, "Only git goes through here.");
    const own = m[1]!.toLowerCase() === a.repo.toLowerCase(), push = m[2]!.includes("receive"), key = own ? this.token() : "", branch = branchOf(a);
    if (push && !own) return this.no(r, 403, `You can push only to ${a.repo}.`);
    const headers = { ...this.headers(q), ...(key ? { authorization: `Basic ${Buffer.from(`x-access-token:${key}`).toString("base64")}` } : {}) }, gone = new AbortController(); r.on("close", () => gone.abort());
    let body: Buffer | ReadableStream | undefined;
    if (q.method === "POST") {
      const it = q[Symbol.asyncIterator](); let head = Buffer.alloc(0), refs: string[] | null = [];
      if (push) {
        // The first part of a push names every branch it wants to change.
        for (refs = null; !refs && head.length < 1 << 20;) { const c = await it.next(); if (c.done) break; head = Buffer.concat([head, c.value]); refs = pushed(head); }
        const bad = refs?.filter(x => x !== `refs/heads/${branch}`);
        if (!refs || q.headers["content-encoding"]) return this.no(r, 400, "This push could not be read.");
        if (bad!.length) { while (!(await it.next()).done); const say = pkt("unpack ok\n") + refs.map(x => pkt(`ng ${x} only your own branch ${branch} can be pushed from here\n`)).join("") + "0000"; r.writeHead(200, { "content-type": "application/x-git-receive-pack-result", "cache-control": "no-cache" }); return void r.end(/\0[^\n]*side-band-64k/.test(head.toString("latin1")) ? `${pkt(`\x01${say}`)}0000` : say); }
      }
      if (Number(q.headers["content-length"] ?? Infinity) <= 8 << 20) { const parts = [head]; for (let c; !(c = await it.next()).done;) parts.push(c.value); body = Buffer.concat(parts); }
      else body = Readable.toWeb(Readable.from((async function* () { if (head.length) yield head; for (let c; !(c = await it.next()).done;) yield c.value; })())) as ReadableStream;
    } else if (q.method !== "GET") return this.no(r, 405, "Only git goes through here.");
    const go = (repo: string) => this.fetcher(`https://github.com/${repo}.git/${m[2]}`, { method: q.method, headers, body, redirect: "manual", signal: gone.signal, ...(body && !Buffer.isBuffer(body) ? { duplex: "half" } : {}) } as RequestInit);
    let back = await go(own && to.moved || m[1]!);
    // A renamed repository answers with its new address.
    const next = own && !body && back.status > 300 && back.status < 309 ? (back.headers.get("location") ?? "").match(/^https:\/\/github\.com\/([\w.-]+\/[\w.-]+?)(?:\.git)?\/info\/refs/)?.[1] : null;
    if (next) { to.moved = next; back = await go(next); }
    await this.back(back, r);
  }
  /** Null when there is nothing to lend: no repository, no GitHub sign-in, or Wingman's own session, whose commits go live through ship.ts. */
  async lend(a: Agent | null): Promise<Lent | null> {
    if (!a?.repo || isSelf(a) || !this.token()) return null;
    return this.give({ agent: a.id }, (at, word) => ({ GIT_CONFIG_COUNT: "2", GIT_CONFIG_KEY_0: `url.${at}/${a.repo}.insteadOf`, GIT_CONFIG_VALUE_0: `https://github.com/${a.repo}`, GIT_CONFIG_KEY_1: `http.${at}/.extraHeader`, GIT_CONFIG_VALUE_1: `Authorization: Bearer ${word}` }));
  }
}
export const branchOf = (a: Pick<Agent, "branch" | "slug">) => a.branch ?? `wingman/${a.slug}`;
/** The branches in the first part of a push, or null while it is not all there. A line that is not understood counts as a branch of that name. */
function pushed(b: Buffer): string[] | null {
  const out: string[] = [];
  for (let i = 0; i + 4 <= b.length;) {
    const n = parseInt(b.toString("latin1", i, i + 4), 16); if (n === 0) return out; if (!(n > 4)) return ["?"]; if (i + n > b.length) return null;
    const line = b.toString("utf8", i + 4, i + n).split("\0")[0]!.trimEnd(); if (!/^shallow [0-9a-f]+$/.test(line)) out.push(line.match(/^[0-9a-f]{40,64} [0-9a-f]{40,64} (.+)$/)?.[1] ?? "?"); i += n;
  }
  return null;
}
