// Other people on this server. Each person gets a Wingman of their own: its own process, its own system user, its own folder
// and database. The process starts with an empty environment, so none of the owner's keys, sign-ins or accounts can reach it,
// and the owner's files are closed to its user. This server only checks who is asking and passes the request on.
// Nobody can join until the owner makes an invitation.
import { createHash, randomBytes } from "node:crypto";
import { spawn, type ChildProcess } from "node:child_process";
import { chmodSync, chownSync, existsSync, mkdirSync, readdirSync, rmSync } from "node:fs";
import { request, type IncomingMessage, type ServerResponse } from "node:http";
import { connect, createServer, type AddressInfo } from "node:net";
import { join } from "node:path";
import type { Duplex } from "node:stream";
import type { DB } from "../core/db.js";
import type { Doors } from "./doors.js";
import { closeWork, endUser, makeCache, shut, TESTS } from "./apart.js";

export interface Person { id: number; name: string; made: number; joined: number | null; last: number | null; blocked: number; /** Requests a day, 0 for as many as they like. */ most?: number }
interface Running { child: ChildProcess; port: number; key: string; ready: Promise<void>; at: number }
export const DAY = 86_400_000, INVITE = 14 * DAY, MOST = 25; const AWAKE = 8;
/** Their system users: 20001 and up. */
export const UID = 20_000 + TESTS;
const hash = (s: string) => createHash("sha256").update(s).digest("hex");
/** What a person's process may know of this machine. Everything else, above all the owner's secrets, stays out. */
const KEEP = ["WINGMAN_TACT", "TACT_MCP_URL", "PATH", "LANG", "LC_ALL", "TMPDIR", "NODE_ENV", "PLAYWRIGHT_BROWSERS_PATH", "NODE_EXTRA_CA_CERTS", "SSL_CERT_FILE"];

/** The owner's own files, closed to every other user of this machine. Each person's folder is opened to that person alone. */
export function lockDown(dir: string) {
  if (process.getuid?.() !== 0) return;
  process.umask(0o077); try { makeCache(0); } catch { /* then nobody else starts, see run() and apart() */ }
  for (const d of readdirSync(dir, { withFileTypes: true })) { if (d.isSymbolicLink() || d.name === "people" || d.name === "work" || d.name === "lost+found") continue; try { chmodSync(join(dir, d.name), d.isDirectory() ? 0o700 : 0o600); } catch { /* gone meanwhile */ } }
  try { closeWork(dir); chmodSync(dir, 0o711); } catch { /* a disk without such rights: then nobody can come in either, see closed() */ }
}
/** Are the owner's files really closed to others? Without that, nobody else may run here. */
export const closed = (dir: string): boolean => process.getuid?.() !== 0 || shut(dir);

export class People {
  private awake = new Map<number, Running>();
  private tries = new Map<string, { n: number; at: number }>();
  constructor(private db: DB, private dir: string, private o: { publicUrl: string; command: string[]; log?: (s: string) => void; doors?: Doors; /** A door opened or closed. */ changed?: () => void }) {
    db.exec("create table if not exists people (id integer primary key autoincrement, name text not null, made integer not null, invite text, token text, joined integer, last integer, blocked integer not null default 0)"); try { db.exec("alter table people add column most integer not null default 0"); } catch { /* it is there */ }
    const t = setInterval(() => this.rest(), 5 * 60_000); t.unref();
  }
  private get(id: number): Person | null { return (this.db.prepare("select id,name,made,joined,last,blocked from people where id=?").get(id) as unknown as Person | undefined) ?? null; }
  list(): (Person & { awake: boolean })[] { return (this.db.prepare("select id,name,made,joined,last,blocked,most from people order by id").all() as unknown as Person[]).map(p => ({ ...p, awake: this.awake.has(p.id) })); }

  /** A link that works once and for two weeks. */
  invite(name: string): { id: number; link: string } {
    if (this.list().length >= MOST) throw new Error(`There is room for ${MOST} people on this server. Remove someone first.`);
    const code = randomBytes(18).toString("base64url"), id = Number(this.db.prepare("insert into people(name,made,invite) values(?,?,?)").run(name.trim().slice(0, 40) || "Someone", Date.now(), hash(code)).lastInsertRowid);
    return { id, link: `${this.o.publicUrl}/join/${code}` };
  }
  /** Whose invitation it is, while it still works. */
  invited(code: string): Person | null { const p = this.db.prepare("select id,name,made,joined,last,blocked from people where invite=? and joined is null and blocked=0 and made>?").get(hash(code), Date.now() - INVITE) as unknown as Person | undefined; return p ?? null; }
  /** Uses it up, and gives the key for the app. */
  join(code: string): { token: string; name: string } | null {
    const p = this.invited(code); if (!p) return null;
    const token = randomBytes(32).toString("base64url"); this.db.prepare("update people set invite=null, token=?, joined=? where id=?").run(hash(token), Date.now(), p.id);
    return { token, name: p.name };
  }
  /** At most ten tries in ten minutes from one place. */
  mayTry(from: string): boolean { const t = this.tries.get(from), now = Date.now(); if (this.tries.size > 2000) this.tries.clear(); if (!t || now - t.at > 600_000) { this.tries.set(from, { n: 1, at: now }); return true; } return ++t.n <= 10; }
  /** Who holds this key, or null. */
  who(token: string): Person | null {
    if (token.length < 40) return null;
    const p = this.db.prepare("select id,name,made,joined,last,blocked from people where token=? and blocked=0").get(hash(token)) as unknown as Person | undefined; if (!p) return null;
    if (Date.now() - (p.last ?? 0) > 60_000) this.db.prepare("update people set last=? where id=?").run(Date.now(), p.id);
    return p;
  }
  /** Set by the server: what somebody's own process says about sharing (learning.ts), and that somebody is gone. */
  hears?: (person: number, m: any) => object; left?: (person: number) => void;
  private mostOf(id: number): number { return Number((this.db.prepare("select most from people where id=?").get(id) as any)?.most ?? 0); }
  /** At most so many requests a day. 0: as many as they like. */
  limit(id: number, most: number) { this.db.prepare("update people set most=? where id=?").run(most, id); const c = this.awake.get(id)?.child; if (c?.connected) c.send({ learn: 0, most }, () => {}); }
  block(id: number, on: boolean) { this.db.prepare("update people set blocked=? where id=?").run(on ? 1 : 0, id); if (on) this.stop(id); }
  /** The person and everything of theirs, for good. They stay in the list until their files are really gone, so that nothing of theirs is left without a name on it. */
  async remove(id: number) {
    this.db.prepare("update people set blocked=1, token=null, invite=null where id=?").run(id);
    const c = this.awake.get(id)?.child; this.stop(id);
    if (c && c.exitCode === null && c.signalCode === null) await new Promise<void>(r => { const t = setTimeout(r, 9000); c.once("exit", () => { clearTimeout(t); r(); }); });
    // What their agents started may still run and write. As their own user this reaches only what is theirs; never without that user.
    endUser(UID + id); this.left?.(id);
    rmSync(this.home(id), { recursive: true, force: true, maxRetries: 3, retryDelay: 200 });
    if (existsSync(this.home(id))) throw new Error("Some of their files could not be deleted. Try again.");
    this.o.doors?.close(id); this.db.prepare("delete from people where id=?").run(id);
  }
  /** Who came in through a door of theirs. */
  byId(id: number): Person | null { const p = this.get(id); return p && p.joined && !p.blocked ? p : null; }
  /** What they dictate is written down on this machine. One at a time for each of them and two altogether, so that the owner's own voice is not kept waiting. */
  private hearing = new Set<number>();
  async listen<T>(p: { id: number }, work: () => Promise<T>): Promise<T> {
    if (this.hearing.has(p.id) || this.hearing.size >= 2) throw new Error("Wingman is still listening to something else. Try again in a moment.");
    this.hearing.add(p.id); try { return await work(); } finally { this.hearing.delete(p.id); }
  }

  // ---- their own process ----
  home(id: number) { return join(this.dir, "people", String(id)); }
  private stop(id: number) { const r = this.awake.get(id); this.awake.delete(id); if (r) { r.child.kill("SIGTERM"); const c = r.child; setTimeout(() => { if (c.exitCode === null) c.kill("SIGKILL"); }, 5000).unref(); } }
  stopAll() { for (const id of [...this.awake.keys()]) this.stop(id); }
  /** Whoever was not here for three days sleeps until the next time. */
  private rest() { for (const [id, r] of this.awake) if (Date.now() - r.at > 3 * DAY) this.stop(id); }
  /** After a restart, the ones who use it: their reminders and agents go on. */
  wake() { for (const p of this.list().filter(p => p.joined && !p.blocked && (p.last ?? 0) > Date.now() - 3 * DAY).sort((a, b) => (b.last ?? 0) - (a.last ?? 0)).slice(0, AWAKE)) void this.run(p.id).catch(e => this.o.log?.(`person ${p.id}: ${e.message}`)); }

  /** `stranger`: someone without a key asks, for a page they published for example. That wakes a Wingman when there is room, but sends nobody else's to sleep and does not keep it up. */
  private async run(id: number, stranger = false, again = false): Promise<Running> {
    const had = this.awake.get(id); if (had) { if (!stranger) had.at = Date.now(); await had.ready; return had; }
    if (stranger && this.awake.size >= AWAKE - 1) throw new Error("no room");
    // No room: the one who was away longest sleeps.
    while (this.awake.size >= AWAKE) this.stop([...this.awake].sort((a, b) => a[1].at - b[1].at)[0]![0]);
    if (!closed(this.dir)) { lockDown(this.dir); if (!closed(this.dir)) throw new Error("the owner's files can't be closed on this disk"); }
    const port = await free(), key = randomBytes(32).toString("base64url"), home = this.home(id), root = process.getuid?.() === 0, uid = UID + id;
    if (this.awake.has(id)) return this.run(id); // someone else started it while a port was looked for
    mkdirSync(join(this.dir, "people"), { recursive: true }); if (root) chmodSync(join(this.dir, "people"), 0o711);
    const fresh = !existsSync(home); mkdirSync(join(home, "home"), { recursive: true });
    if (root && fresh) { chownSync(home, uid, uid); chownSync(join(home, "home"), uid, uid); } if (root) { chmodSync(home, 0o700); makeCache(uid); }
    const env: Record<string, string> = { ...Object.fromEntries(KEEP.flatMap(k => process.env[k] ? [[k, process.env[k]!]] : [])), HOME: join(home, "home"), PORT: String(port), WINGMAN_GUEST: "1", WINGMAN_DATA: home, WINGMAN_TOKEN: key, WINGMAN_PUBLIC_URL: `${this.o.publicUrl}/p/${id}`,
      // The voice and the ears are this server's: one model in memory for everybody.
      WINGMAN_TTS: "off", WINGMAN_STT: "off", WINGMAN_NIGHTLY: "off", WINGMAN_WEEKLY: "off", NODE_OPTIONS: "--max-old-space-size=384" };
    const child = spawn(this.o.command[0]!, this.o.command.slice(1), { cwd: home, env, stdio: ["ignore", "ignore", "ignore", "ipc"], ...(root ? { uid, gid: uid } : {}) });
    const ready = up(child), r: Running = { child, port, key, ready, at: Date.now() }; this.awake.set(id, r);
    // Their computers come in at this server, so their own process asks here. The digits and the number of the question, nothing else.
    child.on("message", (m: any) => { const d = this.o.doors; if (!d || !Number.isSafeInteger(m?.door)) return; const back = (answer: unknown) => { if (child.connected) child.send({ door: m.door, answer }, () => {}); }; if (m.do === "open") { back(d.open(String(m.code).slice(0, 12), id)?.name ?? (d.resting(id) ? "" : null)); this.o.changed?.(); } else if (m.do === "close") { back(d.close(id)); this.o.changed?.(); } else back(d.list(id).map(x => x.name)); });
    // What they chose to share, and how much they use it. Only from the process that is theirs right now.
    child.on("message", (m: any) => { if (!Number.isSafeInteger(m?.learn) || this.awake.get(id) !== r) return; let answer: object | null = null; try { answer = this.hears?.(id, m) ?? null; } catch { this.o.log?.(`person ${id}: could not sync feedback`); } if (child.connected) child.send({ learn: m.learn, answer, most: this.mostOf(id) }, () => {}); });
    child.on("error", () => {}); child.on("exit", code => { if (this.awake.get(id) === r) { this.awake.delete(id); this.o.log?.(`person ${id}: process ended (${code})`); } });
    ready.catch(() => { if (this.awake.get(id) === r) this.stop(id); });
    // The port was free a moment ago. When somebody else took it since, the process ends at once: then another one.
    const began = Date.now(); try { await ready; } catch (e) { if (again || child.exitCode === null || child.exitCode === 0 || Date.now() - began > 20_000) throw e; if (this.awake.get(id) === r) this.awake.delete(id); return this.run(id, stranger, true); } return r;
  }

  /** One request of theirs, passed on with the key of their own process in place of the one they hold. */
  async pass(p: { id: number }, req: IncomingMessage, res: ServerResponse, path = req.url ?? "/", body?: Buffer, stranger = false): Promise<void> {
    let r: Running; try { r = await this.run(p.id, stranger); } catch { res.writeHead(503, { "content-type": "application/json" }); return void res.end(JSON.stringify({ error: "Your Wingman is starting. Try again in a moment." })); }
    await new Promise<void>(done => {
      const up = request({ host: "127.0.0.1", port: r.port, method: req.method, path: clean(path), headers: headers(req, r, body) }, back => { res.writeHead(back.statusCode ?? 502, back.headers); back.pipe(res); back.on("end", done); back.on("error", () => { res.destroy(); done(); }); });
      up.on("error", () => { if (!res.headersSent) { res.writeHead(502, { "content-type": "application/json" }); res.end(JSON.stringify({ error: "Your Wingman didn't answer. Try again." })); } else res.destroy(); done(); });
      res.on("close", () => { up.destroy(); done(); });
      if (body) up.end(body); else req.pipe(up);
    });
  }
  /** Their app's open connection. */
  async tunnel(p: { id: number }, req: IncomingMessage, socket: Duplex, head: Buffer): Promise<void> {
    const no = () => { socket.write("HTTP/1.1 503 Service Unavailable\r\n\r\n"); socket.destroy(); };
    let r: Running; try { r = await this.run(p.id); } catch { return no(); }
    const to = connect(r.port, "127.0.0.1", () => {
      const h = headers(req, r); to.write(`GET ${clean(req.url ?? "/")} HTTP/1.1\r\n${Object.entries(h).flatMap(([k, v]) => (Array.isArray(v) ? v : [v]).map(x => `${k}: ${x}`)).join("\r\n")}\r\n\r\n`); if (head.length) to.write(head);
      socket.pipe(to); to.pipe(socket);
    });
    const beat = setInterval(() => { r.at = Date.now(); }, 60_000); beat.unref();
    const over = () => { clearInterval(beat); to.destroy(); socket.destroy(); }; to.on("error", over); socket.on("error", over); to.on("close", over); socket.on("close", over);
  }
}
/** Their own key never goes further than this server. */
function clean(path: string): string { const u = new URL(path, "http://x"); u.searchParams.delete("token"); return u.pathname + u.search; }
function headers(req: IncomingMessage, r: Running, body?: Buffer): Record<string, string | string[]> {
  const out: Record<string, string | string[]> = {}; for (const [k, v] of Object.entries(req.headers)) if (v !== undefined && !/^(?:authorization|host|cookie|x-forwarded-.*)$/.test(k)) out[k] = v;
  if (body) { out["content-length"] = String(body.length); delete out["transfer-encoding"]; }
  return { ...out, host: "127.0.0.1", authorization: `Bearer ${r.key}` };
}
function free(): Promise<number> { return new Promise((resolve, reject) => { const s = createServer(); s.once("error", reject); s.listen(0, "127.0.0.1", () => { const { port } = s.address() as AddressInfo; s.close(() => resolve(port)); }); }); }
/** Resolves when the process itself says that it listens. That something answers on the port proves nothing: it may be another program. */
function up(child: ChildProcess): Promise<void> {
  return new Promise((yes, no) => {
    const over = (e?: Error) => { clearTimeout(late); child.off("message", said); child.off("exit", ended); child.off("error", ended); if (e) no(e); else yes(); };
    const said = (m: any) => { if (m?.up === true) over(); }, ended = () => over(new Error("it stopped while starting")), late = setTimeout(() => over(new Error("it did not start in time")), 60_000);
    child.on("message", said); child.on("exit", ended); child.on("error", ended);
  });
}

const esc = (s: string) => s.replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
/** The page behind an invitation. Looking at it uses nothing up; the button does. */
export function joinPage(name: string | null, publicUrl: string): string {
  const css = "body{margin:0;min-height:100vh;display:grid;place-items:center;background:#121317;color:#f3f4f7;font:17px/1.5 -apple-system,system-ui,sans-serif}main{max-width:26rem;padding:2rem;text-align:center}h1{font-size:1.9rem;line-height:1.2;margin:1.5rem 0 .5rem}p{color:#a4a9b5}i{display:block;width:72px;height:72px;margin:auto;border-radius:50%;background:radial-gradient(circle at 35% 30%,#ff9c73,#f0582b)}button,a.b{display:block;width:100%;box-sizing:border-box;border:0;border-radius:99px;padding:.9rem;margin-top:1rem;background:#cc4218;color:#fff;font:600 17px -apple-system,system-ui,sans-serif;text-decoration:none}a.q{color:#ff8a62}";
  const page = (inner: string) => `<!doctype html><html lang=en><meta charset=utf-8><meta name=viewport content="width=device-width,initial-scale=1"><meta name=robots content=noindex><title>Wingman</title><style>${css}</style><main><i></i>${inner}</main></html>`;
  if (!name) return page("<h1>This invitation is over</h1><p>It was used already or is older than two weeks. Ask for a new one.</p>");
  return page(`<h1>Hi ${esc(name)}, meet your Wingman</h1><p>An assistant you talk to. It answers, remembers, works for you in the background and helps you lock in.</p><p>Install the app on your iPad or iPhone first, then connect it here.</p><button id=go>Connect Wingman</button><p id=s></p><script>
const s=document.getElementById('s'),b=document.getElementById('go');b.onclick=async()=>{b.disabled=true;s.textContent='One moment';try{const r=await fetch(location.pathname,{method:'POST'}),j=await r.json();if(!r.ok)throw new Error(j.error);
const l='wingman://connect?url='+encodeURIComponent(${JSON.stringify(publicUrl)})+'&token='+encodeURIComponent(j.token);const a=document.createElement('a');a.className='b';a.href=l;a.textContent='Open Wingman';b.replaceWith(a);s.textContent='Keep this page open until the app is connected. The link works only here.';location.href=l}catch(e){s.textContent=e.message;b.disabled=false}}</script>`);
}
export const JOIN_CSP = "default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; connect-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'";
