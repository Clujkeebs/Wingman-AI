// The owner's agents: named workers that keep running when nobody is looking. Each has one job, its own memory, folder and
// conversation, and carries on where it stopped. A coding session is an agent with a repository. The owner makes, tells and
// stops them by talking to Wingman; this file only keeps what they are and what was said. team.ts runs them.
import { DB, kvGet, kvSet } from "./db.js";
import type { EffectKind } from "./effects.js";
import { redactPrivate } from "./redact.js";

const messageLimit = 16_000;
const storedMessage = (text: string) => redactPrivate(text, false).slice(0, messageLimit);

/** An attached request needs its complete instruction, file paths and data boundary. */
export function attachmentIssue(message: string, reserved = 0) {
  if (message.length + reserved > messageLimit) return "shorten";
  if (storedMessage(message) !== message) return "protectedFile";
}

export type AgentKind = "agent" | "code";
/** idle: nothing to do. working. waiting: it asked something. paused: the owner stopped it. */
export type AgentStatus = "idle" | "working" | "waiting" | "paused";
export interface Agent { id: number; slug: string; name: string; kind: AgentKind; role: string; repo: string | null; branch: string | null; base: string | null;
  schedule: string | null; task: string | null; may: EffectKind[]; status: AgentStatus; session_id: string | null; note: string | null; /** One of the owner's own AIs that it runs on. */ ai?: number | null; /** Which of them made the session, 0 or nothing for Wingman's usual model. Another service can't read it. */ session_by?: number | null; active: number; created: number; last_at: number | null; origin: string | null }
export interface AgentMsg { id: number; agent: number; ts: number; who: "owner" | "agent" | "note"; text: string; taken: number; seen: number; /** How it reached the agent, when a quiet step had put it in order. */ told?: string | null }
export interface Ask { id: number; agent: number | null; ts: number; key: string; text: string; does: EffectKind[]; status: "open" | "yes" | "no" | "used"; /** The site, the app or the tool it is about. */ place: string | null; /** The group it was working for, by number. */ grp: number | null }

export const slugOf = (name: string) => name.toLowerCase().normalize("NFKD").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 32) || "agent";
const words = (s: string) => new Set((s.toLowerCase().match(/[a-z0-9]{3,}/g) ?? []).filter(w => !/^(?:the|and|for|my|agent|bot|session|one|that|this|does|with)$/.test(w)));

export class Agents {
  // In-flight requests may outlive a name. Only creation/revival can give a slug
  // to another agent, and no in-flight request survives a server restart.
  private assignments = new Map<string, number>();
  assignment(slug: string) { return this.assignments.get(slug) ?? 0; }
  private assigned(slug: string) { this.assignments.set(slug, this.assignment(slug) + 1); }
  constructor(private db: DB) {
    db.exec(`create table if not exists agents (id integer primary key, slug text unique not null, name text not null, kind text not null default 'agent', role text not null, repo text, branch text, base text, schedule text, task text, may text not null default '[]', status text not null default 'idle', session_id text, note text, active integer not null default 1, created integer not null, last_at integer, origin text);
      create table if not exists agent_msgs (id integer primary key, agent integer not null, ts integer not null, who text not null, text text not null, taken integer not null default 0, seen integer not null default 0);
      create index if not exists agent_msgs_by on agent_msgs(agent, id);
      create table if not exists asks (id integer primary key, agent integer, ts integer not null, key text not null, text text not null, does text not null default '[]', status text not null default 'open');`);
    try { db.exec("alter table agent_msgs add column told text"); } catch { /* it is there */ }
    if (!(db.prepare("pragma table_info(asks)").all() as any[]).some(c => c.name === "place")) db.exec("alter table asks add column place text");
    if (!(db.prepare("pragma table_info(asks)").all() as any[]).some(c => c.name === "grp")) db.exec("alter table asks add column grp integer");
    if (!(db.prepare("pragma table_info(agents)").all() as any[]).some(c => c.name === "session_by")) db.exec("alter table agents add column session_by integer");
  }
  private row(r: any): Agent | null { return r ? { ...r, may: JSON.parse(r.may ?? "[]").filter((k: string) => k !== "buy") } : null; }
  create(a: { name: string; role: string; kind?: AgentKind; repo?: string; branch?: string; base?: string; schedule?: string; task?: string; may?: EffectKind[]; origin?: string }): Agent {
    let slug = slugOf(a.name);
    for (let i = 2; this.get(slug); i++) slug = `${slugOf(a.name).slice(0, 28)}-${i}`;
    // A number is never given twice, also not after a fresh start: it is the agent's system user, and an old folder may still belong to it.
    const id = Math.max(Number((this.db.prepare("select coalesce(max(id),0) n from agents").get() as any).n), Number(kvGet(this.db, "agents:last") ?? 0)) + 1; kvSet(this.db, "agents:last", String(id));
    this.db.prepare("insert into agents(id,slug,name,kind,role,repo,branch,base,schedule,task,may,created,origin) values(?,?,?,?,?,?,?,?,?,?,?,?,?)")
      .run(id, slug, a.name.trim().slice(0, 40), a.kind ?? "agent", a.role.trim().slice(0, 4000), a.repo ?? null, a.branch ?? null, a.base ?? null, a.schedule ?? null, a.task ?? null, JSON.stringify(a.may ?? []), Date.now(), a.origin ?? "owner");
    this.assigned(slug);
    return this.get(slug)!;
  }
  get(slug: string): Agent | null { return this.row(this.db.prepare("select * from agents where slug=? and active=1").get(slug)); }
  byId(id: number): Agent | null { return this.row(this.db.prepare("select * from agents where id=?").get(id)); }
  list(): Agent[] { return (this.db.prepare("select * from agents where active=1 order by case status when 'waiting' then 0 when 'working' then 1 else 2 end, coalesce(last_at,created) desc").all() as any[]).map(r => this.row(r)!); }
  /** The one he means: its name, however speech wrote it, else the words of its job, when only one fits. */
  find(said: string): Agent | null {
    const all = this.list(), flat = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, ""), k = flat(said.replace(/\b(?:the|my|agent|bot|session)\b/gi, ""));
    const exact = all.filter(a => flat(a.name) === k || a.slug === slugOf(said) || flat(a.slug) === k);
    if (exact.length === 1) return exact[0]!;
    if (k.length >= 3) { const near = all.filter(a => flat(a.name).includes(k) || k.includes(flat(a.name))); if (near.length === 1) return near[0]!; }
    const want = words(said), score = all.map(a => { const h = words(`${a.name} ${a.role} ${a.repo ?? ""}`); return { a, n: [...want].filter(w => h.has(w)).length }; }).filter(x => x.n).sort((x, y) => y.n - x.n);
    return score.length && (score.length === 1 || score[0]!.n > score[1]!.n) ? score[0]!.a : null;
  }
  set(id: number, p: Partial<Pick<Agent, "name" | "role" | "repo" | "branch" | "base" | "schedule" | "task" | "may" | "ai" | "status" | "session_id" | "session_by" | "note" | "last_at">>) {
    for (const [k, v] of Object.entries(p)) this.db.prepare(`update agents set ${k}=? where id=?`).run(k === "may" ? JSON.stringify(v) : v as any, id);
  }
  /** Back in the list, under its old address when nobody else has it now. */
  revive(id: number, slug: string): boolean { let s = slug; for (let i = 2; this.get(s); i++) s = `${slug.slice(0, 28)}-${i}`; const changed = this.db.prepare("update agents set active=1, slug=? where id=? and active=0").run(s, id).changes > 0;
    if (changed) this.assigned(s);
    return changed; }
  /** Read and done with: nobody has to act on it any more. */
  read(msg: number) { this.db.prepare("update agent_msgs set taken=1, seen=1 where id=?").run(msg); }
  readAll(id: number) { this.db.prepare("update agent_msgs set taken=1 where agent=? and taken=0").run(id); }
  /** Gone from the list. What it wrote stays in its folder. */
  remove(id: number) { this.setFree(id, []); this.db.prepare("update agents set active=0, status='idle', slug=slug||'~'||id where id=?").run(id); this.db.prepare("update asks set status='no' where agent=? and status='open'").run(id); }

  say(id: number, who: AgentMsg["who"], text: string): number {
    // A stale Take back must never match a new instruction, including after
    // the latest message was removed. Choose and insert the next ID together.
    const m = Number(this.db.prepare(`insert into agent_msgs(id,agent,ts,who,text,taken,seen)
      values(1 + max(coalesce((select max(id) from agent_msgs),0),
        coalesce((select cast(v as integer) from kv where k='agents:retired-message'),0)),?,?,?,?,?,?)`)
      .run(id, Date.now(), who, storedMessage(text), who === "agent" ? 1 : 0, who === "agent" ? 0 : 1).lastInsertRowid);
    this.set(id, { last_at: Date.now() });
    return m;
  }
  /** What the agent has not read yet, as one message. Taking it means it was given. */
  take(id: number): string | null {
    const rows = this.db.prepare("select id, who, text from agent_msgs where agent=? and taken=0 order by id").all(id) as any[];
    if (!rows.length) return null;
    this.db.prepare(`update agent_msgs set taken=1 where id in (${rows.map(() => "?").join(",")})`).run(...rows.map(r => r.id));
    return rows.map(r => r.who === "owner" ? r.text : `[Wingman] ${r.text}`).join("\n\n");
  }
  /** What it has not read yet, by number. */
  unread(id: number): number[] { return (this.db.prepare("select id from agent_msgs where agent=? and taken=0 order by id").all(id) as any[]).map(r => Number(r.id)); }
  /** It could not start on these: exactly they count as unread again, also one that is older than what the agent said last. */
  giveBack(ids: number[]) { for (const id of ids) this.db.prepare("update agent_msgs set taken=0 where id=? and who<>'agent'").run(id); }
  hasNew(id: number): boolean { return !!this.db.prepare("select 1 from agent_msgs where agent=? and taken=0 limit 1").get(id); }
  /** Exactly this is waiting to be read already. */
  waitsFor(id: number, text: string): boolean { return !!this.db.prepare("select 1 from agent_msgs where agent=? and taken=0 and text=? limit 1").get(id, storedMessage(text)); }
  messages(id: number, n = 60): AgentMsg[] { return (this.db.prepare("select * from agent_msgs where agent=? order by id desc limit ?").all(id, n) as unknown as AgentMsg[]).reverse(); }
  unseen(id: number): number { return Number((this.db.prepare("select count(*) n from agent_msgs where agent=? and who='agent' and seen=0").get(id) as any).n); }
  see(id: number) { this.db.prepare("update agent_msgs set seen=1 where agent=?").run(id); }

  /** Preserve only a number before removing rows, including pre-upgrade
   * messages. An interruption may leave a gap but cannot recycle the number. */
  retireMessageIds(through = Number(this.db.prepare("select coalesce(max(id),0) n from agent_msgs").get()!.n)) {
    if (!through) return;
    this.db.prepare(`insert into kv(k,v) values('agents:retired-message',?)
      on conflict(k) do update set v=excluded.v where cast(kv.v as integer)<cast(excluded.v as integer)`)
      .run(String(through));
  }
  /** Taken back before the agent read it. */
  unsay(id: number, agent: number): string | null {
    const waiting = "id=? and agent=? and who='owner' and taken=0";
    if (!this.db.prepare("select 1 from agent_msgs where "+waiting).get(id,agent)) return null;
    this.retireMessageIds(id);
    const row=this.db.prepare("delete from agent_msgs where "+waiting+" returning text").get(id,agent);
    return row ? String(row.text) : null;
  }
  /** How the owner's newest words reached the agent, once a quiet step had put them in order. */
  told(agent: number, text: string) { this.db.prepare("update agent_msgs set told=? where id=(select id from agent_msgs where agent=? and who='owner' and taken=1 order by id desc limit 1)").run(redactPrivate(text, false).slice(0, 12_000), agent); }

  // ---------- questions that wait for hours: an agent goes on with other work and is told the answer ----------
  /** Set by Wingman: the group an agent is working for right now. */
  inGroup: (agent: number) => number | null = () => null;
  /** A yes covers exactly the action it was asked for, once. */
  ask(agent: number | null, key: string, text: string, does: EffectKind[], place = ""): Ask {
    const same = this.db.prepare("select * from asks where agent is ? and key=? and status='open'").get(agent, key) as any;
    if (same) return { ...same, does: JSON.parse(same.does) };
    const id = Number(this.db.prepare("insert into asks(agent,ts,key,text,does,place,grp) values(?,?,?,?,?,?,?)").run(agent, Date.now(), key, text.slice(0, 600), JSON.stringify(does), place, agent == null ? null : this.inGroup(agent)).lastInsertRowid);
    return this.asked(id)!;
  }
  asked(id: number): Ask | null { const r = this.db.prepare("select * from asks where id=?").get(id) as any; return r ? { ...r, does: JSON.parse(r.does) } : null; }
  openAsks(): Ask[] { return (this.db.prepare("select * from asks where status='open' order by id desc").all() as any[]).map(r => ({ ...r, does: JSON.parse(r.does) })); }
  /** Questions that no longer make sense, by the start of their key. Returns what was closed. */
  close(agent: number, key: string): number[] {
    const ids = (this.db.prepare("select id from asks where agent=? and status='open' and substr(key,1,?)=?").all(agent, key.length, key) as any[]).map(r => Number(r.id));
    for (const id of ids) this.db.prepare("update asks set status='used' where id=?").run(id);
    return ids;
  }
  answer(id: number, yes: boolean): Ask | null {
    if (!this.db.prepare("update asks set status=? where id=? and status='open'").run(yes ? "yes" : "no", id).changes) return null;
    return this.asked(id);
  }
  /** What the owner allowed for good: one kind of thing at one place, never everywhere. */
  free(agent: number): { kind: EffectKind; place: string }[] { try { return JSON.parse(kvGet(this.db, `agent:free:${agent}`) ?? "[]"); } catch { return []; } }
  setFree(agent: number, all: { kind: EffectKind; place: string }[]) { if (all.length) kvSet(this.db, `agent:free:${agent}`, JSON.stringify(all.slice(-60))); else this.db.prepare("delete from kv where k=?").run(`agent:free:${agent}`); }
  /** Was exactly this approved, and not used yet? Uses it up. A yes is good for a day. */
  approved(agent: number | null, key: string): boolean {
    return !!this.db.prepare("update asks set status='used' where id=(select id from asks where agent is ? and key=? and status='yes' and ts>? order by id desc limit 1)").run(agent, key, Date.now() - 86_400_000).changes;
  }
}
