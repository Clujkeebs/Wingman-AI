// What a page the brain hosts can keep: tables, and accounts for the people who use it. A page needs no server of its own and an agent writes no
// password code: names, passwords and who may see what are handled here, the same tested way for every site. It lies in a database of its own,
// apart from everything of the owner's, because strangers write into it. What they write is data and never reaches a model unmarked.
import { createHash, randomBytes, scrypt, timingSafeEqual } from "node:crypto";
import { DatabaseSync } from "node:sqlite";
import type { DB } from "./db.js";

export type Who = "everyone" | "people" | "own" | "nobody";
/** read: who sees the entries. add: who may put one in. change: may people change and remove their own. tell: the owner hears of new ones. */
export interface Rule { table: string; read: Who; add: "everyone" | "people" | "nobody"; change: "own" | "nobody"; tell: boolean }
export interface Row { id: number; at: number; mine?: boolean; by?: string; [k: string]: unknown }
export class Refused extends Error { constructor(public status: number, message: string) { super(message); } }
const ROWS = 50_000, PEOPLE = 5000, SIZE = 20_000, TABLES = 20, DAYS = 30, /** What one site may keep, and all of them together. */ MINE = 60 << 20, BIG = 150 << 20, /** One look goes through this much and gives back that much. The page asks for the rest. */ LOOK = 5000, THROUGH = 4 << 20, BACK = 1 << 20, NAME = /^[\p{L}\p{N}][\p{L}\p{N}._@+ -]{1,79}$/u, TABLE = /^[a-z][a-z0-9_-]{0,39}$/;
const sha = (s: string) => createHash("sha256").update(s).digest("hex"), clean = (n: string) => n.normalize("NFKC").trim().toLowerCase();
/** Slow on purpose, and never two dozen at once: that alone would keep the server busy. */
let busy = 0; const hash = async (password: string, salt: string): Promise<Buffer> => { if (busy >= 6) throw new Refused(429, "Too many are signing in right now. Try again in a moment."); busy++; try { return await new Promise((ok, no) => scrypt(password.normalize("NFKC"), salt, 32, { N: 1 << 15, r: 8, p: 1, maxmem: 64 << 20 }, (e, k) => e ? no(e) : ok(k))); } finally { busy--; } };
/** The passwords everybody tries first. */
const COMMON = /^(?:(.)\1+|0?123456789?0?|12345678?|password\d{0,3}!?|passw0rd|qwerty\w*|iloveyou\d?|letmein\d?|welcome\d{0,3}|abc12345?|admin\w{0,4}|11111111|football\d?|baseball\d?|sunshine\d?|princess\d?)$/i;

export class Hosted {
  readonly db: DB;
  constructor(file: string) {
    this.db = new DatabaseSync(file);
    this.db.exec(`pragma journal_mode=wal; pragma busy_timeout=3000;
      create table if not exists rules (site text not null, tbl text not null, v text not null, primary key(site, tbl));
      create table if not exists people (id integer primary key autoincrement, site text not null, name text not null, shown text not null, salt text not null, hash text not null, at integer not null, seen integer, fresh integer not null default 0, unique(site, name));
      create table if not exists sessions (key text primary key, site text not null, person integer not null, until integer not null);
      create table if not exists rows (id integer primary key autoincrement, site text not null, tbl text not null, person integer, at integer not null, changed integer, v text not null);
      create table if not exists sizes (site text primary key, n integer not null, bytes integer not null);`);
    // The first version gave the number of somebody who left to the next one who came. A number is given once now.
    for (const t of ["people", "rows"]) { const made = String((this.db.prepare("select sql from sqlite_master where type='table' and name=?").get(t) as any).sql); if (/autoincrement/i.test(made)) continue; this.db.exec(`begin; alter table ${t} rename to old_${t}; ${made.replace(/integer primary key/i, "integer primary key autoincrement")}; insert into ${t} select * from old_${t}; drop table old_${t}; commit;`); }
    const more = "insert into sizes(site,n,bytes) values(new.site,1,length(cast(new.v as blob))+100) on conflict(site) do update set n=n+1, bytes=bytes+excluded.bytes";
    this.db.exec(`create index if not exists rows_by on rows(site, tbl, id); create index if not exists rows_of on rows(site, tbl, person, id); create index if not exists sessions_of on sessions(person);
      delete from sessions where person not in (select id from people); delete from sizes; insert into sizes select site, count(*), sum(length(cast(v as blob))+100) from rows group by site;
      create trigger if not exists rows_in after insert on rows begin ${more}; end; create trigger if not exists rows_out after delete on rows begin update sizes set n=n-1, bytes=bytes-length(cast(old.v as blob))-100 where site=old.site; end;
      create trigger if not exists rows_new after update of v on rows begin update sizes set bytes=bytes+length(cast(new.v as blob))-length(cast(old.v as blob)) where site=new.site; end;`);
  }
  /** Is there room for this much more on this site, and on this server? */
  private room(site: string, more: number, entries = 0) { const s = this.db.prepare("select n, bytes from sizes where site=?").get(site) as any, one = (p: string) => Number(Object.values(this.db.prepare(`pragma ${p}`).get() as any)[0]); if (Number(s?.n ?? 0) + entries > ROWS || Number(s?.bytes ?? 0) + more > MINE) throw new Refused(507, "This site is full."); if ((one("page_count") - one("freelist_count")) * one("page_size") + more > BIG) throw new Refused(507, "This server is full."); }
  /** The newest first, until there are enough or it was a lot of work. `next`: go on before this one. */
  private walk(q: string, args: (string | number)[], n: number, good: (v: any) => boolean = () => true): { rows: { x: any; v: any }[]; next?: number } {
    const rows: { x: any; v: any }[] = []; let seen = 0, through = 0, back = 0; for (const x of this.db.prepare(q).iterate(...args) as Iterable<any>) { const size = x.v.length; seen++; through += size; const v = JSON.parse(x.v); if (good(v)) { rows.push({ x, v }); back += size; } if (rows.length >= n || seen >= LOOK || through >= THROUGH || back >= BACK) return { rows, next: Number(x.id) }; } return { rows };
  }
  // ---- for the owner and their agents ----
  rules(site: string): Rule[] { return (this.db.prepare("select v from rules where site=? order by tbl").all(site) as any[]).map(r => JSON.parse(r.v)); }
  rule(site: string, table: string): Rule | null { const r = this.db.prepare("select v from rules where site=? and tbl=?").get(site, table) as any; return r ? JSON.parse(r.v) : null; }
  /** Opens a table for a site, or changes who may do what. Without it the site has no database at all. */
  open(site: string, r: Partial<Rule> & { table: string }): Rule {
    const table = r.table.trim().toLowerCase().replace(/\s+/g, "_"); if (!TABLE.test(table)) throw new Error("Call the table something short, in small letters."); const had = this.rule(site, table); if (!had && this.rules(site).length >= TABLES) throw new Error(`There are ${TABLES} tables already.`);
    const v: Rule = { table, read: r.read ?? had?.read ?? "own", add: r.add ?? had?.add ?? "people", change: r.change ?? had?.change ?? "own", tell: r.tell ?? had?.tell ?? false }; this.db.prepare("insert into rules(site,tbl,v) values(?,?,?) on conflict(site,tbl) do update set v=excluded.v").run(site, table, JSON.stringify(v)); return v;
  }
  has(site: string): boolean { return !!this.db.prepare("select 1 from rules where site=? limit 1").get(site); }
  count(site: string): { people: number; rows: number } { const n = (q: string) => Number((this.db.prepare(q).get(site) as any).n); return { people: n("select count(*) n from people where site=?"), rows: n("select count(*) n from rows where site=?") }; }
  /** All of it, for the owner's side. */
  all(site: string, table: string, n = 100): { total: number; rows: Row[] } { return { total: Number((this.db.prepare("select count(*) n from rows where site=? and tbl=?").get(site, table) as any).n), rows: this.walk("select r.*, p.shown from rows r left join people p on p.id=r.person where r.site=? and r.tbl=? order by r.id desc", [site, table], Math.min(5000, n)).rows.map(({ x, v }) => ({ ...v, id: Number(x.id), at: Number(x.at), ...(x.shown ? { by: x.shown } : {}) })) }; }
  /** The owner's side puts something in, like the things a shop sells. */
  fill(site: string, table: string, rows: Record<string, unknown>[]): number { if (!this.rule(site, table)) throw new Error(`There is no table ${table} on this site. Open it first.`); if (rows.length > 2000) throw new Error("At most 2000 at once."); for (const v of rows) this.put(site, table, null, v); return this.all(site, table, 1).total; }
  drop(site: string, id: number): boolean { return !!this.db.prepare("delete from rows where site=? and id=?").run(site, id).changes; }
  people(site: string, n = 200): { name: string; at: number; seen: number | null }[] { return (this.db.prepare("select shown, at, seen from people where site=? order by id desc limit ?").all(site, n) as any[]).map(p => ({ name: p.shown, at: Number(p.at), seen: p.seen == null ? null : Number(p.seen) })); }
  /** Somebody forgot their password: a new one to pass on, once. They choose their own with it. */
  async reset(site: string, name: string): Promise<string> { const p = this.db.prepare("select id from people where site=? and name=?").get(site, clean(name)) as any; if (!p) throw new Error("Nobody by that name has an account there."); const pass = randomBytes(9).toString("base64url"), salt = randomBytes(16).toString("hex"), h = (await hash(pass, salt)).toString("hex"); if (!this.db.prepare("update people set salt=?, hash=?, fresh=1 where id=?").run(salt, h, p.id).changes) throw new Error("Their account was deleted just now."); this.db.prepare("delete from sessions where person=?").run(p.id); return pass; }
  forget(site: string, name: string): boolean { const p = this.db.prepare("select id from people where site=? and name=?").get(site, clean(name)) as any; if (!p) return false; this.gone(Number(p.id)); return true; }
  private gone(id: number) { for (const t of ["sessions", "rows"]) this.db.prepare(`delete from ${t} where person=?`).run(id); this.db.prepare("delete from people where id=?").run(id); }
  /** The site is offline: so is all of this. */
  remove(site: string) { for (const t of ["rules", "people", "sessions", "rows"]) this.db.prepare(`delete from ${t} where site=?`).run(site); }

  // ---- for the page, from anywhere ----
  private put(site: string, table: string, person: number | null, v: unknown): number {
    if (!v || typeof v !== "object" || Array.isArray(v)) throw new Refused(400, "Send one entry as an object."); const out: Record<string, unknown> = {}; for (const [k, x] of Object.entries(v)) if (!/^(?:id|at|mine|by|__proto__|constructor|prototype)$/.test(k) && /^[\w -]{1,60}$/.test(k)) out[k] = x; const s = JSON.stringify(out); if (s === "{}") throw new Refused(400, "There is nothing in that."); if (s.length > SIZE) throw new Refused(413, "That is too long.");
    this.room(site, Buffer.byteLength(s) + 100, 1); return Number(this.db.prepare("insert into rows(site,tbl,person,at,v) values(?,?,?,?,?)").run(site, table, person, Date.now(), s).lastInsertRowid);
  }
  /** Who is asking, by the key their page has. */
  who(site: string, key: string | undefined): { id: number; name: string } | null { if (!key || key.length > 100) return null; const s = this.db.prepare("select s.person, s.until, p.shown from sessions s join people p on p.id=s.person where s.key=? and s.site=?").get(sha(key), site) as any; if (!s || Number(s.until) < Date.now()) return null; return { id: Number(s.person), name: s.shown }; }
  /** Working out a password takes a moment, and in that moment they can leave or change it. So the account has to be the one that was looked at. */
  private session(site: string, person: number, h: string): string { const key = randomBytes(24).toString("base64url"), now = Date.now(); this.db.prepare("delete from sessions where until<?").run(now); if (!this.db.prepare("insert into sessions(key,site,person,until) select ?,?,id,? from people where id=? and site=? and hash=?").run(sha(key), site, now + DAYS * 86_400_000, person, site, h).changes) throw new Refused(401, "The name or the password isn't right."); this.db.prepare("delete from sessions where person=? and key not in (select key from sessions where person=? order by until desc limit 10)").run(person, person); this.db.prepare("update people set seen=? where id=?").run(now, person); return key; }
  private good(password: string, name: string) { if (password.length < 8) throw new Refused(400, "The password needs at least 8 characters."); if (password.length > 200) throw new Refused(400, "That password is too long."); if (COMMON.test(password) || clean(password) === clean(name)) throw new Refused(400, "That password is easy to guess. Take another one."); }
  async join(site: string, name: string, password: string): Promise<{ key: string; name: string }> {
    const shown = name.normalize("NFKC").trim(); if (!NAME.test(shown)) throw new Refused(400, "Choose a name with letters and numbers, at least two."); this.good(password, shown); if (Number((this.db.prepare("select count(*) n from people where site=?").get(site) as any).n) >= PEOPLE) throw new Refused(507, "This site takes no new accounts.");
    const salt = randomBytes(16).toString("hex"), h = (await hash(password, salt)).toString("hex"); let id = 0; try { id = Number(this.db.prepare("insert into people(site,name,shown,salt,hash,at) values(?,?,?,?,?,?)").run(site, clean(shown), shown, salt, h, Date.now()).lastInsertRowid); } catch { throw new Refused(409, "That name is taken."); } return { key: this.session(site, id, h), name: shown };
  }
  /** Takes as long for a name that isn't there, and says the same. */
  async enter(site: string, name: string, password: string): Promise<{ key: string; name: string; fresh?: boolean }> {
    const p = this.db.prepare("select * from people where site=? and name=?").get(site, clean(name)) as any, h = await hash(password.slice(0, 200), p?.salt ?? "nobody"); if (!p || !timingSafeEqual(h, Buffer.from(p.hash, "hex"))) throw new Refused(401, "The name or the password isn't right."); return { key: this.session(site, Number(p.id), p.hash), name: p.shown, ...(p.fresh ? { fresh: true } : {}) };
  }
  leave(key: string | undefined) { if (key) this.db.prepare("delete from sessions where key=?").run(sha(key)); }
  async change(site: string, key: string | undefined, old: string, password: string): Promise<{ key: string }> { const me = this.must(site, key), p = this.db.prepare("select * from people where id=?").get(me.id) as any; if (!timingSafeEqual(await hash(old.slice(0, 200), p.salt), Buffer.from(p.hash, "hex"))) throw new Refused(401, "The old password isn't right."); this.good(password, p.shown); const salt = randomBytes(16).toString("hex"), h = (await hash(password, salt)).toString("hex"); if (!this.db.prepare("update people set salt=?, hash=?, fresh=0 where id=? and hash=?").run(salt, h, me.id, p.hash).changes) throw new Refused(409, "Your password was changed just now, somewhere else. Sign in again."); this.db.prepare("delete from sessions where person=?").run(me.id); return { key: this.session(site, me.id, h) }; }
  /** Their account and everything they put in, at once and for good. */
  async end(site: string, key: string | undefined, password: string) { const me = this.must(site, key), p = this.db.prepare("select * from people where id=?").get(me.id) as any; if (!timingSafeEqual(await hash(password.slice(0, 200), p.salt), Buffer.from(p.hash, "hex"))) throw new Refused(401, "The password isn't right."); if ((this.db.prepare("select hash from people where id=?").get(me.id) as any)?.hash !== p.hash) throw new Refused(409, "Your password was changed just now, somewhere else. Sign in again."); this.gone(me.id); }
  private must(site: string, key: string | undefined) { const me = this.who(site, key); if (!me) throw new Refused(401, "Sign in first."); return me; }
  private at(site: string, table: string): Rule { const r = this.rule(site, table); if (!r) throw new Refused(404, "There is no such table."); return r; }
  read(site: string, table: string, key: string | undefined, o: { n?: number; before?: number; where?: [string, string] } = {}): { rows: Row[]; next?: number } {
    const r = this.at(site, table), me = this.who(site, key); if (r.read === "nobody") throw new Refused(403, "That is only for the owner."); if (r.read !== "everyone" && !me) throw new Refused(401, "Sign in first."); const n = Math.min(500, Math.max(1, o.n ?? 100)), own = r.read === "own"; if (o.where && !/^[\w -]{1,60}$/.test(o.where[0])) throw new Refused(400, "That can't be looked for.");
    const got = this.walk(`select r.*, p.shown from rows r left join people p on p.id=r.person where r.site=? and r.tbl=? ${own ? "and r.person=?" : ""} and r.id<? order by r.id desc`, [site, table, ...(own ? [me!.id] : []), Math.min(Number.MAX_SAFE_INTEGER, Math.max(0, Math.floor(o.before ?? Number.MAX_SAFE_INTEGER)))], n, o.where ? v => { const x = v[o.where![0]]; return x != null && (typeof x === "object" ? JSON.stringify(x) : String(x)) === o.where![1]; } : undefined);
    return { rows: got.rows.map(({ x, v }) => ({ ...v, id: Number(x.id), at: Number(x.at), mine: !!me && Number(x.person) === me.id, ...(x.shown ? { by: x.shown } : {}) })), ...(got.next ? { next: got.next } : {}) };
  }
  add(site: string, table: string, key: string | undefined, v: unknown): { id: number; tell: boolean } { const r = this.at(site, table), me = this.who(site, key); if (r.add === "nobody") throw new Refused(403, "Nobody can add to that."); if (r.add === "people" && !me) throw new Refused(401, "Sign in first."); return { id: this.put(site, table, me?.id ?? null, v), tell: r.tell }; }
  private mine(site: string, table: string, key: string | undefined, id: number) { const r = this.at(site, table), me = this.must(site, key); if (r.change !== "own") throw new Refused(403, "That can't be changed."); const x = this.db.prepare("select * from rows where id=? and site=? and tbl=? and person=?").get(id, site, table, me.id) as any; if (!x) throw new Refused(404, "That isn't yours, or it is gone."); return x; }
  set(site: string, table: string, key: string | undefined, id: number, v: unknown) { const x = this.mine(site, table, key, id); if (!v || typeof v !== "object" || Array.isArray(v)) throw new Refused(400, "Send what changes as an object."); const now = { ...JSON.parse(x.v) }; for (const [k, y] of Object.entries(v)) if (!/^(?:id|at|mine|by|__proto__|constructor|prototype)$/.test(k) && /^[\w -]{1,60}$/.test(k)) now[k] = y; const s = JSON.stringify(now); if (s.length > SIZE) throw new Refused(413, "That is too long."); const more = Buffer.byteLength(s) - Buffer.byteLength(x.v); if (more > 0) this.room(site, more); this.db.prepare("update rows set v=?, changed=? where id=?").run(s, Date.now(), id); }
  unset(site: string, table: string, key: string | undefined, id: number) { this.mine(site, table, key, id); this.db.prepare("delete from rows where id=?").run(id); }
}

/** What a page loads with <script src="api/wingman.js">. A hosted page runs in a sandbox without storage of its own, so the key of who is signed in
 *  stays with this tab, in its name: that survives a reload, not a closed tab, and browsers clear it when the tab goes to another site. */
export const CLIENT = `(() => {
  const base = new URL("./", document.currentScript.src).href; const MARK = "wingman:" + base + ":"; let key = window.name.startsWith(MARK) ? window.name.slice(MARK.length) : null, me = null; const keep = k => { key = k || null; window.name = key ? MARK + key : "" };
  const call = async (method, path, body) => { const r = await fetch(base + path, { method, headers: { ...(body === undefined ? {} : { "content-type": "application/json" }), ...(key ? { authorization: "Bearer " + key } : {}) }, body: body === undefined ? undefined : JSON.stringify(body) }), j = await r.json().catch(() => ({})); if (!r.ok) { if (r.status === 401 && key && !/^people/.test(path)) keep(null); throw Object.assign(new Error(j.error || "That didn't work. Try again."), { status: r.status }) } return j };
  const at = t => "data/" + encodeURIComponent(t);
  window.wingman = {
    people: { join: async (name, password) => { const r = await call("POST", "people/join", { name, password }); keep(r.key); return me = { name: r.name } }, signIn: async (name, password) => { const r = await call("POST", "people/in", { name, password }); keep(r.key); return me = { name: r.name, mustChange: !!r.fresh } }, signOut: async () => { try { await call("POST", "people/out", {}) } finally { keep(null); me = null } }, me: async () => key ? (me = (await call("GET", "people/me")).me || (keep(null), null)) : null, changePassword: async (old, password) => { keep((await call("POST", "people/password", { old, password })).key) }, deleteAccount: async password => { await call("POST", "people/end", { password }); keep(null); me = null } },
    table: t => ({ list: async (o = {}) => { const n = Math.min(500, Math.max(1, o.n || 100)), out = []; let before = o.before; for (let i = 0; i < 12 && out.length < n; i++) { const r = await call("GET", at(t) + "?" + new URLSearchParams({ n: n - out.length, ...(before ? { before } : {}), ...(o.where ? { where: Object.entries(o.where)[0].join(":") } : {}) })); out.push(...r.rows); if (!r.next) break; before = r.next } return out }, add: async v => (await call("POST", at(t), v)).id, change: (id, v) => call("PATCH", at(t) + "/" + id, v).then(() => {}), remove: id => call("DELETE", at(t) + "/" + id).then(() => {}) }) };
})();`;
