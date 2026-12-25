// What lies online for the owner: pages at /s/<name>/, and with them a database and accounts when an agent opens some. A page calls its own
// address (/s/<name>/api/...), from a sandbox, so nothing here knows the owner's sign-in or answers to it. Everything has a limit, because anybody can call.
import { existsSync, rmSync, statSync } from "node:fs";
import type { IncomingMessage, ServerResponse } from "node:http";
import { join } from "node:path";
import { z } from "zod";
import { kvGet, kvSet } from "../core/db.js";
import { CLIENT, Hosted, Refused, type Rule } from "../core/hosted.js";
import { listSites, siteName } from "./sites.js";
import type { Wingman } from "./wingman.js";

export interface OnlineView { slug: string; name: string; url: string; at: number; by: string | null; data: boolean; people: number; rows: number }
const OPEN = { "access-control-allow-origin": "*", "access-control-allow-headers": "authorization, content-type", "access-control-allow-methods": "GET, POST, PATCH, DELETE, OPTIONS", "access-control-max-age": "86400", "cache-control": "no-store", "x-content-type-options": "nosniff" };
const Sign = z.object({ name: z.string().max(200), password: z.string().max(400) });

export class Online {
  private h: Hosted | null = null; private fresh = new Map<string, { n: number; timer: NodeJS.Timeout }>();
  constructor(private w: Wingman) {}
  /** Strangers write into it, so it is a file of its own. Opened when the first page needs it. */
  get store(): Hosted { return this.h ??= new Hosted(join(this.w.dataDir, "hosted.db")); }
  private get used() { return !!this.h || existsSync(join(this.w.dataDir, "hosted.db")); }
  private meta(slug: string): { by: number | null; at: number; name: string } | null { try { return JSON.parse(kvGet(this.w.db, `site:${slug}`) ?? "null"); } catch { return null; } }
  /** An agent never puts its page over somebody else's. */
  mine(slug: string, scope: string) { if (!scope.startsWith("agent-") || !existsSync(join(this.w.dataDir, "sites", slug))) return; const a = this.w.agents.get(scope.slice(6)), by = this.meta(slug)?.by; if (by != null && by !== a?.id && this.w.agents.byId(by)?.active) throw new Error(`There is a page called ${slug} already, and it is ${this.w.agents.byId(by)!.name}'s. Take another name.`); }
  published(name: string, scope: string) { const slug = siteName(name), had = this.meta(slug), a = scope.startsWith("agent-") ? this.w.agents.get(scope.slice(6)) : null; kvSet(this.w.db, `site:${slug}`, JSON.stringify({ by: a?.id ?? had?.by ?? null, at: Date.now(), name: name.trim().slice(0, 60) })); this.w.emit({ type: "hosted" }); }
  list(): OnlineView[] {
    return listSites(this.w.dataDir).filter(s => !s.startsWith("test-")).map(slug => { const m = this.meta(slug), data = this.used && this.store.has(slug), c = data ? this.store.count(slug) : { people: 0, rows: 0 }; let at = m?.at ?? 0; if (!at) try { at = statSync(join(this.w.dataDir, "sites", slug)).mtimeMs; } catch { /* gone this moment */ }
      return { slug, name: (m?.name || slug.replace(/-/g, " ")).replace(/^./, c => c.toUpperCase()), url: `${this.w.publicUrl}/s/${slug}/`, at: Math.round(at), by: m?.by == null ? null : this.w.agents.byId(m.by)?.slug ?? null, data, ...c }; }).sort((a, b) => b.at - a.at);
  }
  /** Gone for everybody, with its database and the accounts on it. */
  offline(slug: string): boolean { if (!listSites(this.w.dataDir).includes(slug)) return false; rmSync(join(this.w.dataDir, "sites", slug), { recursive: true, force: true }); if (this.used) this.store.remove(slug); this.w.db.prepare("delete from kv where k=?").run(`site:${slug}`); this.w.audit.log("owner", "site.offline", slug); this.w.emit({ type: "hosted" }); return true; }
  /** Opens a table for a page that is online. */
  open(site: string, r: Partial<Rule> & { table: string }, scope: string): Rule { const slug = siteName(site); if (!listSites(this.w.dataDir).includes(slug)) throw new Error(`There is no page called ${slug} online. Publish it first.`); this.mine(slug, scope); const v = this.store.open(slug, r); this.w.audit.log(scope, "site.table", `${slug}/${v.table}`, `read ${v.read}, add ${v.add}, change ${v.change}`); this.w.emit({ type: "hosted" }); return v; }
  backup(day: string, dir: string) { if (!this.used) return; const file = join(dir, `hosted-${day}.db`); rmSync(file, { force: true }); this.store.db.exec(`VACUUM INTO '${file.replace(/'/g, "''")}'`); }
  /** New entries come in heaps. They hear of a heap once. */
  private tell(slug: string, table: string) {
    const k = `${slug}/${table}`, f = this.fresh.get(k); if (f) { f.n++; return; }
    const say = (n: number) => { const l = this.list().find(x => x.slug === slug); if (!l) return; this.w.notices.add({ kind: "done", title: `${n === 1 ? "One new entry" : `${n} new entries`} on ${l.name}`, body: `In ${table}. Ask me what it says.`, ...(l.by ? { agent: l.by } : {}), key: `site:${k}` }); };
    say(1); const timer = setTimeout(() => { const n = this.fresh.get(k)?.n ?? 0; this.fresh.delete(k); if (n) say(n); }, 20 * 60_000); timer.unref(); this.fresh.set(k, { n: 0, timer });
  }
  close() { for (const f of this.fresh.values()) clearTimeout(f.timer); this.fresh.clear(); this.h?.db.close(); this.h = null; }

  /** One call from a page. False: this site has no database, so the address is a file of it like any other. */
  async serve(req: IncomingMessage, res: ServerResponse, url: URL, from: string, tries: (what: string, most: number) => boolean, read: (most: number) => Promise<string>): Promise<boolean> {
    const m = url.pathname.match(/^\/s\/([a-z0-9-]{1,48})\/api\/(.{1,200})$/); if (!m || !this.used || !this.store.has(m[1]!) || !existsSync(join(this.w.dataDir, "sites", m[1]!))) return false;
    const site = m[1]!, path = m[2]!, s = this.store, way = req.method ?? "GET", out = (code: number, o: unknown) => { res.writeHead(code, { ...OPEN, "content-type": "application/json" }); res.end(JSON.stringify(o)); }, key = String(req.headers.authorization ?? "").match(/^Bearer ([\w-]{20,60})$/)?.[1];
    if (way === "OPTIONS") { res.writeHead(204, OPEN); res.end(); return true; }
    if (path === "wingman.js" && way === "GET") { res.writeHead(200, { ...OPEN, "cache-control": "public, max-age=300", "content-type": "text/javascript; charset=utf-8" }); res.end(CLIENT); return true; }
    try {
      const slow = (what: string, most: number) => { if (!tries(`${site} ${what} ${from}`, most)) throw new Refused(429, "That was a lot in a short time. Wait ten minutes."); }, got = async () => { try { return JSON.parse((await read(30_000)) || "{}"); } catch (e: any) { throw new Refused(e instanceof SyntaxError ? 400 : 413, e instanceof SyntaxError ? "That can't be read." : "That is too long."); } };
      if (way === "GET") slow("reads", 1200); else slow("writes", 300); if (!tries(`${site} all`, 20_000)) throw new Refused(429, "A lot is going on here right now. Try again in ten minutes.");
      const p = path.match(/^people\/(join|in|out|me|password|end)$/);
      if (p) {
        if (p[1] === "me") { const me = s.who(site, key); out(200, { me: me ? { name: me.name } : null }); return true; } if (way !== "POST") throw new Refused(405, "Not that way."); const b = await got(); if (p[1] === "out") { s.leave(key); out(200, { ok: true }); return true; }
        // Guessing gets nowhere: few tries from one place, and not many for one name from everywhere together.
        if (p[1] === "password") { slow("secret", 12); const c = z.object({ old: z.string().max(400), password: z.string().max(400) }).safeParse(b); if (!c.success) throw new Refused(400, "The old and the new password, please."); out(200, await s.change(site, key, c.data.old, c.data.password)); return true; } if (p[1] === "end") { slow("secret", 12); await s.end(site, key, String(b.password ?? "")); this.w.emit({ type: "hosted" }); out(200, { ok: true }); return true; }
        const c = Sign.safeParse(b); if (!c.success) throw new Refused(400, "A name and a password, please."); if (p[1] === "join") { slow("join", 8); out(200, await s.join(site, c.data.name, c.data.password)); this.w.emit({ type: "hosted" }); return true; }
        slow("secret", 12); if (!tries(`${site} name ${c.data.name.trim().toLowerCase().slice(0, 80)}`, 40)) throw new Refused(429, "Too many tries for that name. Wait ten minutes."); const r = await s.enter(site, c.data.name, c.data.password); out(200, r); return true;
      }
      const d = path.match(/^data\/([^/]{1,60})(?:\/(\d{1,15}))?$/); if (!d) throw new Refused(404, "There is no such thing here."); const table = decodeURIComponent(d[1]!), id = Number(d[2]);
      if (way === "GET" && !d[2]) { const q = url.searchParams, w = q.get("where"), i = w?.indexOf(":") ?? -1; out(200, s.read(site, table, key, { n: Number(q.get("n")) || undefined, before: Number(q.get("before")) || undefined, ...(w && i > 0 ? { where: [w.slice(0, i), w.slice(i + 1)] as [string, string] } : {}) })); return true; }
      if (way === "POST" && !d[2]) { const r = s.add(site, table, key, await got()); if (r.tell) this.tell(site, table); this.w.flows.entry(site, table, r.id); this.w.emit({ type: "hosted" }); out(200, { id: r.id }); return true; }
      if (way === "PATCH" && d[2]) { s.set(site, table, key, id, await got()); out(200, { ok: true }); return true; } if (way === "DELETE" && d[2]) { s.unset(site, table, key, id); out(200, { ok: true }); return true; } throw new Refused(405, "Not that way.");
    } catch (e: any) { if (!(e instanceof Refused)) this.w.log(`hosted ${site}: ${e.message}`); if (!res.headersSent) out(e instanceof Refused ? e.status : 500, { error: e instanceof Refused ? e.message : "That didn't work. Try again." }); return true; }
  }
}
