// Several agents in one thread. The owner says what the group is about, they hand the work to each other by name ("@Echo you're up") and
// call the owner ("@you") when they need a yes. This file only keeps who is in it, what was said and whose turn it is; brain/groups.ts runs it.
import type { DB } from "./db.js";
import { kvGet, kvSet } from "./db.js";
import { slugOf } from "./agents.js";
import { redactPrivate } from "./redact.js";

/** lead: one of them leads and hands out the work. all: everybody answers. named: only who is named with @. */
export type Answers = "lead" | "all" | "named";
export interface Group { id: number; slug: string; name: string; about: string; answers: Answers; /** Who leads, by number. */ lead: number | null; /** How often they woke each other since the owner last wrote. */ hops: number; /** The last message the owner saw. */ seen: number; created: number; at: number }
export interface GroupMsg { id: number; ts: number; who: "owner" | "agent" | "note"; agent: number | null; text: string; /** Who is named in it: agents by number, and "you" for the owner. */ to: (number | "you")[]; /** Its writer had read something that tried to give orders. */ odd: boolean; /** Answers a question offers. */ options: string[] }
export interface Turn { id: number; grp: number; agent: number; /** Who handed it over; null: the owner. */ by: number | null; note: string | null }

/** Who is named with @ in a text, in the order they are named. Names may have spaces; the first word is enough when only one has it. */
export function named(text: string, there: { id: number; name: string; slug: string }[]): (number | "you")[] {
  const out: (number | "you")[] = [], low = text.toLowerCase(), first = (n: string) => n.toLowerCase().split(/\s+/)[0]!, ends = (i: number) => !/[a-z0-9]/.test(low[i] ?? " ");
  for (let i = low.indexOf("@"); i >= 0; i = low.indexOf("@", i + 1)) {
    if (/[a-z0-9.]/.test(low[i - 1] ?? " ")) continue; // an address
    const rest = low.slice(i + 1), hit = there.filter(a => [a.name.toLowerCase(), a.slug].some(n => rest.startsWith(n) && ends(i + 1 + n.length))).sort((a, b) => b.name.length - a.name.length)[0]
      ?? (() => { const l = there.filter(a => rest.startsWith(first(a.name)) && ends(i + 1 + first(a.name).length)); return l.length === 1 ? l[0] : undefined; })();
    const who = hit ? hit.id : /^(?:you|owner)\b/.test(rest) ? "you" as const : null; if (who !== null && !out.includes(who)) out.push(who);
  }
  return out;
}

export class GroupStore {
  constructor(private db: DB) {
    db.exec(`create table if not exists groups (id integer primary key, slug text unique not null, name text not null, about text not null default '', answers text not null default 'lead', lead integer, hops integer not null default 0, seen integer not null default 0, created integer not null, at integer not null);
      create table if not exists group_members (grp integer not null, agent integer not null, read integer not null default 0, primary key(grp, agent));
      create table if not exists group_msgs (id integer primary key, grp integer not null, ts integer not null, who text not null, agent integer, text text not null, tos text not null default '[]', odd integer not null default 0, options text not null default '[]');
      create index if not exists group_msgs_by on group_msgs(grp, id);
      create table if not exists group_turns (id integer primary key, grp integer not null, agent integer not null, by_agent integer, note text, status text not null default 'open');`);
  }
  create(o: { name: string; about: string; answers: Answers; lead: number | null; members: number[] }): Group {
    let slug = slugOf(o.name); for (let i = 2; this.get(slug); i++) slug = `${slugOf(o.name).slice(0, 28)}-${i}`; const now = Date.now();
    // A number is never given twice: what was said in an old group never turns up in a new one.
    const id = Math.max(Number((this.db.prepare("select coalesce(max(id),0) n from groups").get() as any).n), Number(kvGet(this.db, "groups:last") ?? 0)) + 1; kvSet(this.db, "groups:last", String(id));
    this.db.prepare("insert into groups(id,slug,name,about,answers,lead,created,at) values(?,?,?,?,?,?,?,?)").run(id, slug, o.name, o.about, o.answers, o.lead, now, now); this.setMembers(id, o.members); return this.byId(id)!;
  }
  get(slug: string): Group | null { return (this.db.prepare("select * from groups where slug=?").get(slug) as unknown as Group | undefined) ?? null; }
  byId(id: number): Group | null { return (this.db.prepare("select * from groups where id=?").get(id) as unknown as Group | undefined) ?? null; }
  list(): Group[] { return this.db.prepare("select * from groups order by at desc").all() as unknown as Group[]; }
  set(id: number, p: Partial<Pick<Group, "name" | "about" | "answers" | "lead" | "hops" | "seen" | "at">>) { for (const [k, v] of Object.entries(p)) this.db.prepare(`update groups set ${k}=? where id=?`).run(v as any, id); }
  remove(id: number) { for (const t of ["group_members", "group_msgs", "group_turns"]) this.db.prepare(`delete from ${t} where grp=?`).run(id); this.db.prepare("delete from groups where id=?").run(id); }

  members(id: number): number[] { return (this.db.prepare("select agent from group_members where grp=? order by rowid").all(id) as any[]).map(r => Number(r.agent)); }
  of(agent: number): Group[] { return this.db.prepare("select g.* from groups g join group_members m on m.grp=g.id where m.agent=? order by g.at desc").all(agent) as unknown as Group[]; }
  /** Who is new reads the last few messages with its first turn. */
  setMembers(id: number, all: number[]) {
    const had = this.members(id), from = Number((this.db.prepare("select coalesce(min(id),1)-1 n from (select id from group_msgs where grp=? order by id desc limit 12)").get(id) as any).n);
    for (const a of had) if (!all.includes(a)) { this.db.prepare("delete from group_members where grp=? and agent=?").run(id, a); this.db.prepare("delete from group_turns where grp=? and agent=?").run(id, a); }
    for (const a of all) if (!had.includes(a)) this.db.prepare("insert into group_members(grp,agent,read) values(?,?,?)").run(id, a, from);
  }
  /** An agent that is gone for good. */
  forget(agent: number) { for (const t of ["group_members", "group_turns"]) this.db.prepare(`delete from ${t} where agent=?`).run(agent); }

  say(id: number, m: { who: GroupMsg["who"]; agent?: number; text: string; to?: GroupMsg["to"]; odd?: boolean; options?: string[] }): number {
    const n = Number(this.db.prepare("insert into group_msgs(grp,ts,who,agent,text,tos,odd,options) values(?,?,?,?,?,?,?,?)").run(id, Date.now(), m.who, m.agent ?? null, redactPrivate(m.text, false).slice(0, 8000), JSON.stringify(m.to ?? []), m.odd ? 1 : 0, JSON.stringify(m.options ?? [])).lastInsertRowid);
    this.set(id, { at: Date.now(), ...(m.who === "owner" ? { hops: 0, seen: n } : {}) }); return n;
  }
  private msg = (r: any): GroupMsg => ({ id: r.id, ts: r.ts, who: r.who, agent: r.agent, text: r.text, to: JSON.parse(r.tos), odd: !!r.odd, options: JSON.parse(r.options) });
  messages(id: number, n = 60): GroupMsg[] { return (this.db.prepare("select * from group_msgs where grp=? order by id desc limit ?").all(id, n) as any[]).reverse().map(this.msg); }
  said(g: Group): number { return Number((this.db.prepare("select count(*) n from group_msgs where grp=? and who<>'note'").get(g.id) as any).n); }
  unseen(g: Group): number { return Number((this.db.prepare("select count(*) n from group_msgs where grp=? and who='agent' and id>?").get(g.id, g.seen) as any).n); }
  /** What it has not read yet, without its own words. Reading it moves the mark. */
  unread(id: number, agent: number): GroupMsg[] {
    const from = Number((this.db.prepare("select read from group_members where grp=? and agent=?").get(id, agent) as any)?.read ?? 0), all = (this.db.prepare("select * from group_msgs where grp=? and id>? order by id").all(id, from) as any[]).map(this.msg);
    if (all.length) this.db.prepare("update group_members set read=? where grp=? and agent=?").run(all.at(-1)!.id, id, agent); return all.filter(m => m.agent !== agent).slice(-40);
  }
  /** It could not start: it reads all of that again the next time. */
  unreadAgain(id: number, agent: number, from: number) { this.db.prepare("update group_members set read=min(read,?) where grp=? and agent=?").run(from, id, agent); }
  readTo(id: number, agent: number): number { return Number((this.db.prepare("select read from group_members where grp=? and agent=?").get(id, agent) as any)?.read ?? 0); }

  // ---------- whose turn it is ----------
  turn(grp: number, agent: number, by: number | null, note: string | null = null) {
    const open = this.db.prepare("select id, note from group_turns where grp=? and agent=? and status='open'").get(grp, agent) as any;
    if (open) { if (note) this.db.prepare("update group_turns set note=? where id=?").run(open.note ? `${open.note}\n\n${note}` : note, open.id); return; }
    this.db.prepare("insert into group_turns(grp,agent,by_agent,note) values(?,?,?,?)").run(grp, agent, by, note);
  }
  waits(grp: number, agent: number): boolean { return !!this.db.prepare("select 1 from group_turns where grp=? and agent=? and status='open'").get(grp, agent); }
  /** Groups in which it is this agent's turn. */
  waiting(agent: number): number[] { return (this.db.prepare("select grp from group_turns where agent=? and status='open' order by id").all(agent) as any[]).map(r => Number(r.grp)); }
  take(grp: number, agent: number): Turn | null {
    const r = this.db.prepare("select id, grp, agent, by_agent, note from group_turns where grp=? and agent=? and status='open'").get(grp, agent) as any; if (!r) return null;
    this.db.prepare("delete from group_turns where grp=? and agent=? and status<>'open'").run(grp, agent); this.db.prepare("update group_turns set status='taken' where id=?").run(r.id); return { id: r.id, grp, agent, by: r.by_agent, note: r.note };
  }
  /** The one it is working on. */
  taken(grp: number, agent: number): Turn | null { const r = this.db.prepare("select id, by_agent, note from group_turns where grp=? and agent=? and status='taken' order by id desc limit 1").get(grp, agent) as any; return r ? { id: r.id, grp, agent, by: r.by_agent, note: r.note } : null; }
  done(grp: number, agent: number) { this.db.prepare("delete from group_turns where grp=? and agent=? and status='taken'").run(grp, agent); }
  again(grp: number, agent: number) { this.db.prepare("update group_turns set status='open' where grp=? and agent=? and status='taken'").run(grp, agent); }
  open(grp: number): number[] { return (this.db.prepare("select distinct agent from group_turns where grp=?").all(grp) as any[]).map(r => Number(r.agent)); }
  clear(grp: number) { this.db.prepare("delete from group_turns where grp=?").run(grp); }
}
