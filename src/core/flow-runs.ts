// Keeps the automations, their versions and every run, and moves the runs on. A run is walked from its first step each time: what is written
// down as done is only read back, so a restart, a wait of three days and a failed try are all the same thing to it. What a step does is asked of
// the World. A step whose work lies in this database is done and written down in one transaction; one that reaches further and was cut off in the
// middle is never repeated without their word.
import type { DB } from "./db.js";
import { scan } from "./firewall.js";
import { all, checkFlow, circle, clean, fill, look, reach, sayIf, sayOn, sayStep, sayVal, sum, yes, type EachStep, type FlowSpec, nextTime, type Filled, type IfStep, type LeafStep, type Mark, type Names, type On, type Reach, type Scope, type Step, type Val } from "./flows.js";
import { duration, moment } from "./when.js";

export type RunState = "queued" | "running" | "waiting" | "done" | "failed" | "stopped";
export interface Flow { id: number; title: string; on: boolean; version: number; spec: FlowSpec; made: number; at: number; /** Why it was switched off by itself. */ paused: string; fails: number; runs: number; last: number | null; next: number | null; grants: string[]; /** Its address is a new one each time this goes up. */ gen: number }
export interface FlowRun { id: number; flow: number; version: number; why: string; state: RunState; at: number; end: number | null; error: string; hand: boolean; parent: number | null; depth: number; wake: number | null }
export interface FlowStep { key: string; do: string; name: string; state: "running" | "waiting" | "open" | "done" | "failed"; at: number; end: number | null; tries: number; said: string; error: string; ask: number | null }
export interface Out { v: Record<string, unknown>; mark?: Mark; open?: boolean }
/** It is not done yet: the World says later what came of it. */
export interface Later { later: Record<string, unknown> }
/** An error that says if trying again can help. Any other error may be tried again. */
export class Fail extends Error { constructor(message: string, public again = false) { super(message); } }
export interface Ctx {
  flow: Flow; run: FlowRun; key: string; /** The same for every try of this step in this run, and for nothing else. */ id: string; signal: AbortSignal; scope: Scope; start: Val;
  fill(t: string, how?: "plain" | "url" | "prompt"): Filled; look(path: string): Val;
  /** Throws unless this automation may. What needs their word asks for it once, and it holds from then on. */ may(keys: string[], detail?: string): void;
  /** Their yes for this one time. */ yes(what: string, text: string, detail: string[], does?: string[]): void;
}
export interface World {
  tz(): string; /** Nothing moves now. */ hold(): boolean; names: Names;
  /** Turns names into what they stand for, and throws when something isn't there. `trying`: a mailbox that isn't linked yet is no reason. */ settle(f: FlowSpec, trying?: boolean): FlowSpec;
  /** db: all of it lies in this database, and `act` answers at once. again: may be done twice. ask: not without their word. */ kind(s: LeafStep): "db" | "again" | "ask";
  act(s: LeafStep, c: Ctx): Out | Later | Promise<Out | Later>; look(s: LeafStep, later: Record<string, unknown>, c: Ctx): Out | null;
  /** What it would do, for a test. */ would(s: LeafStep, c: Pick<Ctx, "fill" | "look" | "start">): { say: string; v: Record<string, unknown>; sample?: boolean };
  ask(f: Flow, run: number, key: string, text: string, detail: string[], does: string[]): number; unask(id: number): void;
  tell(f: Flow, kind: "problem", title: string, body: string, key: string): void;
  over(f: Flow, r: FlowRun, said: string): void; changed(): void; log(s: string): void;
}
export const LIMIT: Record<LeafStep["do"], number> = { ask: 90, agent: 7200, mail: 60, doc: 30, call: 30, copy: 10, code: 120, table: 10, get: 30, tell: 10, set: 5, wait: 0, approve: 0, run: 7200 };
const TRIES: Partial<Record<LeafStep["do"], number>> = { ask: 3, call: 3, get: 3, mail: 3 }, PAUSES = [5_000, 30_000, 120_000, 600_000, 1_800_000], DAY = 86_400_000, KEEP = 100, AT_ONCE = 6, OF_ONE = 5, DEEP = 5, ASKS = 7 * DAY;
class Pause { constructor(readonly wake: number | null) {} } class Halt { constructor(readonly state: "failed" | "stopped", readonly why: string, readonly tell = false) {} }
interface Row { id: number; run: number; key: string; do: string; name: string; state: FlowStep["state"]; at: number; end: number | null; tries: number; out: string; said: string; error: string; wait: string; next: number | null }
interface Wait { ask?: number; for?: string; until?: number; said?: "yes" | "no"; got?: string[]; later?: Record<string, unknown>; run?: number; retry?: boolean }
const big = (v: unknown): any => { let c = clean(v); if (JSON.stringify(c)?.length > 200_000) c = clean(v, 2000); return JSON.stringify(c)?.length > 200_000 ? { text: sayVal(c).slice(0, 20_000) } : c; }, first = (e: any) => String(e?.message ?? e).split("\n")[0]!.slice(0, 300);
const itemsOf = (v: unknown): unknown[] => Array.isArray(v) ? v : v && typeof v === "object" ? Array.isArray((v as any).rows) ? (v as any).rows : Array.isArray((v as any).items) ? (v as any).items : [v] : sayVal(v).split("\n").map(l => l.replace(/^\s*(?:[-*•]|\d+[.)])\s+/, "").trim()).filter(Boolean);

export class Flows {
  private live = new Map<number, AbortController>(); private again = new Set<number>(); private timer: NodeJS.Timeout | null = null; private ended = false;
  /** Set in tests. */ now: () => number = Date.now;
  constructor(private db: DB, private w: World) {
    db.exec(`create table if not exists flows (id integer primary key autoincrement, title text not null, active integer not null default 1, version integer not null, made integer not null, at integer not null, paused text not null default '', fails integer not null default 0, runs integer not null default 0, last integer, next integer, grants text not null default '[]', gen integer not null default 1, state text not null default '{}', gone integer);
      create table if not exists flow_versions (flow integer not null, n integer not null, at integer not null, spec text not null, by text not null, note text not null default '', primary key(flow, n));
      create table if not exists flow_runs (id integer primary key autoincrement, flow integer not null, version integer not null, why text not null, key text, state text not null, at integer not null, end integer, day text not null, hand integer not null default 0, parent integer, depth integer not null default 0, wake integer, start text not null, error text not null default '', unique(flow, key));
      create table if not exists flow_steps (id integer primary key, run integer not null, key text not null, do text not null, name text not null, state text not null, at integer not null, end integer, tries integer not null default 0, out text not null default '', said text not null default '', error text not null default '', wait text not null default '{}', next integer, unique(run, key));
      create index if not exists flow_runs_by on flow_runs(flow, id); create index if not exists flow_runs_open on flow_runs(state) where state in ('queued','running','waiting');`);
  }
  end() { this.ended = true; clearTimeout(this.timer ?? undefined); for (const a of this.live.values()) a.abort(); }

  // ---------- what there is ----------
  private flow(r: any): Flow { const v = this.db.prepare("select spec from flow_versions where flow=? and n=?").get(r.id, r.version) as any; return { id: Number(r.id), title: r.title, on: !!r.active, version: r.version, spec: JSON.parse(v.spec), made: r.made, at: r.at, paused: r.paused, fails: r.fails, runs: r.runs, last: r.last, next: r.active ? r.next : null, grants: JSON.parse(r.grants), gen: r.gen }; }
  list(): Flow[] { return (this.db.prepare("select * from flows where gone is null order by id").all() as any[]).map(r => this.flow(r)); }
  get(id: number): Flow | null { const r = this.db.prepare("select * from flows where id=? and gone is null").get(id); return r ? this.flow(r) : null; }
  must(id: number): Flow { const f = this.get(id); if (!f) throw new Error("That automation is gone."); return f; }
  /** By its number or its name, however it was said. */
  find(said: string | number): Flow | null { const l = this.list(), k = (s: string) => s.toLowerCase().replace(/\b(?:the|my|automation|flow)\b/g, "").replace(/[^\p{L}\p{N}]+/gu, ""), w = k(String(said)); if (/^\d+$/.test(String(said).trim())) return l.find(f => f.id === Number(said)) ?? null; const near = l.filter(f => w.length > 2 && (k(f.title).includes(w) || w.includes(k(f.title)))); return l.find(f => k(f.title) === w) ?? (near.length === 1 ? near[0]! : null); }
  reach(f: Flow): (Reach & { allowed: boolean })[] { return reach(f.spec, this.w.names).map(r => ({ ...r, allowed: !r.ask || f.grants.includes(r.key) })); }
  /** What a trigger keeps for itself: files seen, whether a number was reached. */
  memo(id: number): any { return JSON.parse((this.db.prepare("select state from flows where id=?").get(id) as any)?.state ?? "{}"); }
  keep(id: number, state: object) { this.db.prepare("update flows set state=? where id=?").run(JSON.stringify(state), id); }

  /** A new one, or a new version of one. `grant`: they switched it on themselves with all it may reach in front of them. */
  save(raw: unknown, o: { id?: number; by?: string; note?: string; grant?: boolean; on?: boolean } = {}): Flow {
    const spec = checkFlow(this.w.settle(checkFlow(raw))), now = this.now(), was = o.id === undefined ? null : this.must(o.id); if (!was && this.list().length >= 100) throw new Error("There are 100 automations already. Remove one first.");
    const id = was?.id ?? Number((this.db.prepare("select coalesce(max(seq),0)+1 n from sqlite_sequence where name='flows'").get() as any)?.n ?? 1), n = (Number((this.db.prepare("select max(n) n from flow_versions where flow=?").get(id) as any).n) || 0) + 1, round = circle(id, spec, this.list().map(f => ({ id: f.id, spec: f.spec })));
    if (round) throw new Error(`That goes round in a circle: ${round.map(x => `“${x === id ? spec.title : this.get(x)?.title ?? x}”`).join(" starts ")} starts “${spec.title}” again.`); this.itself(spec);
    this.db.prepare("insert into flow_versions(flow,n,at,spec,by,note) values(?,?,?,?,?,?)").run(id, n, now, JSON.stringify(spec), o.by ?? "you", (o.note ?? "").slice(0, 200));
    const need = reach(spec).filter(r => r.ask).map(r => r.key), grants = o.grant ? need : (was?.grants ?? []).filter(g => need.includes(g)), on = o.on ?? was?.on ?? true, next = spec.on.kind === "time" ? nextTime(spec.on.at, now, this.w.tz()) : null;
    // What a trigger remembers is only good for the trigger it was about.
    if (was) this.db.prepare("update flows set title=?, version=?, at=?, grants=?, active=?, next=?, fails=0, paused=?, state=? where id=?").run(spec.title, n, now, JSON.stringify(grants), on ? 1 : 0, next, on ? "" : was.paused, JSON.stringify(was.spec.on) === JSON.stringify(spec.on) ? JSON.stringify(this.memo(id)) : "{}", id);
    else this.db.prepare("insert into flows(id,title,active,version,made,at,grants,next) values(?,?,?,?,?,?,?,?)").run(id, spec.title, on ? 1 : 0, n, now, now, JSON.stringify(grants), next);
    this.db.prepare("delete from flow_versions where flow=? and n<=? and n not in (select version from flow_runs where flow=?)").run(id, n - 60, id); this.w.changed(); this.arm(); return this.must(id);
  }
  /** What it adds would start it again, at once and for ever. */
  private itself(f: FlowSpec) { const on = f.on; for (const s of all(f.steps)) if (s.do === "table" && s.way === "add" && s.app && (on.kind === "event" && on.what === "row" && (!on.of || on.of === s.app))) throw new Error(`A new entry in ${this.w.names("app", s.app)} starts it, and it adds one there itself: that would never end.`); }
  set(id: number, on: boolean, grant = false): Flow { const f = this.must(id), next = on && f.spec.on.kind === "time" ? nextTime(f.spec.on.at, this.now(), this.w.tz()) : null; if (on) this.w.settle(f.spec); this.db.prepare("update flows set active=?, next=?, fails=case when ? then 0 else fails end, paused=case when ? then '' else paused end, grants=? where id=?").run(on ? 1 : 0, next, on ? 1 : 0, on ? 1 : 0, JSON.stringify(grant ? reach(f.spec).filter(r => r.ask).map(r => r.key) : f.grants), id); this.w.changed(); this.arm(); return this.must(id); }
  versions(id: number): { n: number; at: number; by: string; note: string; title: string; steps: number; now: boolean }[] { const f = this.must(id); return (this.db.prepare("select * from flow_versions where flow=? order by n desc").all(id) as any[]).map(r => { const s = JSON.parse(r.spec) as FlowSpec; return { n: r.n, at: r.at, by: r.by, note: r.note, title: s.title, steps: all(s.steps).length, now: r.n === f.version }; }); }
  version(id: number, n: number): FlowSpec { const r = this.db.prepare("select spec from flow_versions where flow=? and n=?").get(id, n) as any; if (!r) throw new Error("There is no such version."); return JSON.parse(r.spec); }
  /** An older one is the newest again, as a version of its own. What it may reach is asked for again when that is more than now. */
  restore(id: number, n: number, by = "you"): Flow { return this.save(this.version(id, n), { id, by, note: `Version ${n} again` }); }
  renew(id: number): Flow { this.must(id); this.db.prepare("update flows set gen=gen+1 where id=?").run(id); this.w.changed(); return this.must(id); }
  /** Out of sight for a day, then for good. */
  remove(id: number): Flow { const f = this.must(id); for (const r of this.open(id)) this.stop(r.id, "The automation was removed."); this.db.prepare("update flows set gone=?, active=0 where id=?").run(this.now(), id); this.w.changed(); return f; }
  revive(id: number): Flow { this.db.prepare("update flows set gone=null where id=?").run(id); this.w.changed(); return this.must(id); }

  // ---------- runs ----------
  private run_ = (r: any): FlowRun => ({ id: Number(r.id), flow: r.flow, version: r.version, why: r.why, state: r.state, at: r.at, end: r.end, error: r.error, hand: !!r.hand, parent: r.parent, depth: r.depth, wake: r.wake });
  run(id: number): FlowRun | null { const r = this.db.prepare("select * from flow_runs where id=?").get(id); return r ? this.run_(r) : null; }
  runs(flow: number, n = 30): FlowRun[] { return (this.db.prepare("select * from flow_runs where flow=? order by id desc limit ?").all(flow, n) as any[]).map(this.run_); }
  private open(flow: number): FlowRun[] { return (this.db.prepare("select * from flow_runs where flow=? and state in ('queued','running','waiting') order by id").all(flow) as any[]).map(this.run_); }
  steps(run: number): FlowStep[] { return (this.db.prepare("select * from flow_steps where run=? order by id").all(run) as unknown as Row[]).map(r => ({ key: r.key, do: r.do, name: r.name, state: r.state, at: r.at, end: r.end, tries: r.tries, said: r.said, error: r.error, ask: (JSON.parse(r.wait) as Wait).ask ?? null })); }
  startOf(run: number): Val { return JSON.parse((this.db.prepare("select start from flow_runs where id=?").get(run) as any)?.start ?? "{}"); }
  /** What the last run left that went well. */
  private before(flow: number, id = Infinity): Val { const r = this.db.prepare("select id from flow_runs where flow=? and state='done' and id<? order by id desc limit 1").get(flow, Number.isFinite(id) ? id : 9e15) as any, v: Record<string, unknown> = {}; let mark: Mark = 0; if (r) for (const s of this.db.prepare("select name, out from flow_steps where run=? and state='done' and out<>'' order by id").all(r.id) as any[]) { const o = JSON.parse(s.out) as Val; v[s.name] = o.v; mark = Math.max(mark, o.mark) as Mark; } return { v, mark }; }
  private day(at = this.now()) { return new Intl.DateTimeFormat("en-CA", { timeZone: this.w.tz() }).format(at); }

  /** Something happened. The same `key` starts one run only, however often it comes. */
  begin(id: number, o: { why: string; start?: Record<string, unknown>; mark?: Mark; key?: string; hand?: boolean; parent?: number; depth?: number }): { run: number | null; fresh: boolean; said: string } {
    const f = this.must(id), no = (said: string) => ({ run: null, fresh: false, said }), now = this.now(); if (!f.on && !o.hand) return no(`“${f.title}” is switched off.`);
    if (o.key) { const had = this.db.prepare("select id from flow_runs where flow=? and key=?").get(id, o.key) as any; if (had) return { run: Number(had.id), fresh: false, said: "That one was started already." }; }
    if ((o.depth ?? 0) > DEEP) { this.w.log(`flow ${id}: too deep`); return no("One automation started the next too many times in a row, so I stopped there."); }
    const day = this.day(now), today = Number((this.db.prepare("select count(*) n from flow_runs where flow=? and day=? and hand=0").get(id, day) as any).n), busy = this.open(id);
    if (!o.hand && today >= f.spec.most) { this.w.tell(f, "problem", `“${f.title}” has run ${today} times today`, "That is the most it may in a day, so it rests until tomorrow. You can raise the number on its page.", `most:${day}`); return no("It has run as often as it may today."); }
    if (!this.several(f) && busy.length && !o.hand && !o.parent && /^(?:time|number)$/.test(f.spec.on.kind)) return no("The last run is still going on."); if (busy.length >= 100) return no("Too many are waiting already.");
    const start = big({ ...o.start, how: o.why }), odd = o.mark ? scan(sayAll(start)).flagged : false, val: Val = { v: start, mark: odd ? 2 : o.mark ?? 0, ...(o.start && Object.keys(o.start).length ? {} : { open: true }) };
    const run = Number(this.db.prepare("insert into flow_runs(flow,version,why,key,state,at,day,hand,parent,depth,start) values(?,?,?,?,'queued',?,?,?,?,?,?)").run(id, f.version, clean(o.why).slice(0, 160), o.key ?? null, now, day, o.hand ? 1 : 0, o.parent ?? null, o.depth ?? 0, JSON.stringify(val)).lastInsertRowid);
    this.db.prepare("update flows set runs=runs+1, last=? where id=?").run(now, id); this.w.changed(); this.soon(); return { run, fresh: true, said: "It runs." };
  }
  private several(f: Flow): boolean { return f.spec.several ?? !/^(?:time|number)$/.test(f.spec.on.kind); }
  private due = false;
  private soon() { if (this.due || this.ended) return; this.due = true; setImmediate(() => { this.due = false; if (!this.ended) this.pump(); }); }
  /** Whatever can go on now does. Also what a restart cut off: it is written down as running, and nobody works on it. */
  private pump() {
    if (this.w.hold()) return; const now = this.now();
    for (const r of this.db.prepare("select id, flow, state from flow_runs where state in ('queued','running') or state='waiting' and wake<=? order by id").all(now) as any[]) {
      if (this.live.has(r.id)) continue; if (this.live.size >= AT_ONCE) break; const f = this.get(r.flow); if (!f) { this.db.prepare("update flow_runs set state='stopped', end=?, error='The automation is gone.' where id=?").run(now, r.id); continue; }
      if (r.state === "queued") { const on = Number((this.db.prepare("select count(*) n from flow_runs where flow=? and state in ('running','waiting')").get(r.flow) as any).n); if (on >= (this.several(f) ? OF_ONE : 1)) continue; }
      this.db.prepare("update flow_runs set state='running', wake=null where id=?").run(r.id); void this.advance(Number(r.id));
    }
    this.arm();
  }
  private arm() { if (this.ended) return; clearTimeout(this.timer ?? undefined); const n = (this.db.prepare("select min(w) w from (select min(wake) w from flow_runs where state='waiting' union all select min(next) from flows where active=1 and gone is null)").get() as any)?.w; if (n == null) return; this.timer = setTimeout(() => this.tick(), Math.min(300_000, Math.max(20, n - this.now()))); this.timer.unref(); }
  /** Heartbeat: what is due by the clock, and what waited. */
  tick(now = this.now()) {
    if (this.ended || this.w.hold()) return;
    for (const r of this.db.prepare("select id, next from flows where active=1 and gone is null and next<=?").all(now) as any[]) {
      const f = this.must(r.id); if (f.spec.on.kind !== "time") { this.db.prepare("update flows set next=null where id=?").run(r.id); continue; }
      // However long it was away: one run, not one for each time that was missed.
      this.db.prepare("update flows set next=? where id=?").run(nextTime(f.spec.on.at, now, this.w.tz()), r.id); this.begin(r.id, { why: sayOn(f.spec.on, this.w.names), start: { at: new Date(r.next).toISOString(), late: Math.round((now - r.next) / 60_000) }, key: `time:${r.next}` });
    }
    this.pump(); for (const r of this.db.prepare("select id from flows where gone<?").all(now - DAY) as any[]) this.erase(r.id);
  }
  private erase(id: number) { for (const q of ["delete from flow_steps where run in (select id from flow_runs where flow=?)", "delete from flow_runs where flow=?", "delete from flow_versions where flow=?", "delete from flows where id=?"]) this.db.prepare(q).run(id); }
  /** Something a run waits for may be there. */
  poke(run: number) { if (this.ended) return; if (this.live.has(run)) { this.again.add(run); return; } if (this.db.prepare("update flow_runs set wake=? where id=? and state='waiting'").run(this.now(), run).changes) this.soon(); }
  /** Their answer to a question of a step. False: none of these asked it. */
  answered(ask: number, ok: boolean): boolean {
    const r = this.db.prepare("select * from flow_steps where state='waiting' and json_extract(wait,'$.ask')=?").get(ask) as unknown as Row | undefined; if (!r) return false;
    const w = JSON.parse(r.wait) as Wait; this.db.prepare("update flow_steps set wait=? where id=?").run(JSON.stringify({ ...w, said: ok ? "yes" : "no" }), r.id); this.poke(r.run); return true;
  }
  stop(run: number, why = "You stopped it.") {
    const r = this.run(run); if (!r || !/^(?:queued|running|waiting)$/.test(r.state)) return; for (const s of this.db.prepare("select wait from flow_steps where run=? and state='waiting'").all(run) as any[]) { const w = JSON.parse(s.wait) as Wait; if (w.ask && !w.said) this.w.unask(w.ask); if (w.run) this.stop(w.run, why); }
    this.db.prepare("update flow_steps set state='failed', end=?, error=? where run=? and state in ('waiting','running')").run(this.now(), why, run); this.db.prepare("update flow_runs set state='stopped', end=?, error=?, wake=null where id=?").run(this.now(), why, run); this.live.get(run)?.abort(); this.w.changed(); if (r.parent) this.poke(r.parent); this.soon();
  }
  /** From the step that went wrong on. What was done before it stays done. */
  retry(run: number) { const r = this.run(run); if (!r || r.state !== "failed") throw new Error("Only a run that went wrong can go on again."); this.db.prepare("delete from flow_steps where run=? and state='failed'").run(run); this.db.prepare("update flow_runs set state='queued', end=null, error='', hand=1 where id=?").run(run); this.w.changed(); this.soon(); }
  /** For tests: until nothing moves any more. */
  async idle(ms = 10_000) { const t = Date.now(); for (;;) { await new Promise(r => setTimeout(r, 2)); if (!this.live.size && !this.due && !this.db.prepare("select 1 from flow_runs where state in ('queued','running') or state='waiting' and wake<=?").get(this.now())) return; if (Date.now() - t > ms) throw new Error("the automations don't come to rest"); } }

  private async advance(id: number) {
    const ac = new AbortController(); this.live.set(id, ac); let end: { state: "done" | "failed" | "stopped"; why: string; tell: boolean } | null = null, wake: number | null | undefined;
    const r = this.run(id)!, f = this.get(r.flow)!;
    try {
      const spec = this.version(f.id, r.version), at = new Date(r.at), tz = this.w.tz(), say = (o: Intl.DateTimeFormatOptions) => at.toLocaleString("en-US", { timeZone: tz, ...o }), scope: Scope = new Map<string, Val>([["start", this.startOf(id)], ["flow", { v: { title: spec.title, run: id }, mark: 0, open: true }], ["before", this.before(f.id, id)], ["today", { v: todayOf(this.day(r.at), say), mark: 0, open: true }]]);
      await this.walk({ f: { ...f, spec }, r, ac, tz }, spec.steps, scope, ""); end = { state: "done", why: "", tell: false };
    } catch (e: any) { if (e instanceof Pause) wake = e.wake; else if (e instanceof Halt) end = { state: e.state, why: e.why, tell: e.tell }; else { this.w.log(`flow ${r.flow} run ${id}: ${e?.stack ?? e}`); end = { state: "failed", why: first(e), tell: false }; } }
    this.live.delete(id); if (this.ended) return; const now = this.run(id); if (!now || now.state === "stopped") { this.again.delete(id); return this.soon(); }
    if (!end) { this.db.prepare("update flow_runs set state='waiting', wake=? where id=?").run(this.again.delete(id) ? this.now() : wake ?? null, id); this.w.changed(); return this.soon(); }
    this.again.delete(id); this.over(f, r, end);
  }
  private over(f: Flow, r: FlowRun, e: { state: "done" | "failed" | "stopped"; why: string; tell: boolean }) {
    f = this.get(f.id) ? { ...this.get(f.id)!, spec: f.spec } : f; const now = this.now(), why = clean(e.why).slice(0, 400); this.db.prepare("update flow_runs set state=?, end=?, error=?, wake=null where id=?").run(e.state, now, why, r.id);
    if (e.state === "done") this.db.prepare("update flows set fails=0 where id=?").run(f.id);
    if (e.state === "failed") {
      const n = f.fails + 1; this.db.prepare("update flows set fails=? where id=?").run(n, f.id);
      if (n >= f.spec.stops && f.on && !r.hand) { this.db.prepare("update flows set active=0, next=null, paused=? where id=?").run(`${n === 1 ? "It went wrong" : `It went wrong ${n} times in a row`}. ${why}`, f.id); this.w.tell(f, "problem", `Paused: ${f.title}`, `It went wrong ${n === 1 ? "" : `${n} times in a row`}. ${why} ${hint(why)}Then switch it on again.`.replace(/ {2,}/g, " ").replace(" .", "."), `paused:${f.version}:${r.id}`); }
      else if (e.tell) this.w.tell(f, "problem", `“${f.title}” went wrong`, `${why} ${hint(why)}`.trim(), `run:${r.id}`);
    }
    this.w.over(f, { ...r, state: e.state, end: now, error: why }, e.state === "failed" ? why : this.gave(r.id));
    if (r.parent) this.poke(r.parent); this.db.prepare("delete from flow_steps where run in (select id from flow_runs where flow=? and end is not null and id not in (select id from flow_runs where flow=? order by id desc limit ?))").run(f.id, f.id, KEEP); this.db.prepare("update flow_runs set start='{}' where flow=? and end is not null and start<>'{}' and id not in (select id from flow_runs where flow=? order by id desc limit ?)").run(f.id, f.id, KEEP);
    this.db.prepare("delete from flow_runs where flow=? and end<?").run(f.id, now - 180 * DAY); this.w.changed(); this.soon();
  }

  /** What the last step of a run left. */
  gave(run: number): string { const l = this.db.prepare("select out from flow_steps where run=? and state='done' and out<>'' and do not in ('if','wait','approve') order by id desc limit 1").get(run) as any; return l ? sayVal((JSON.parse(l.out) as Val).v) : ""; }
  // ---------- one after the other ----------
  private row(run: number, key: string): Row | undefined { return this.db.prepare("select * from flow_steps where run=? and key=?").get(run, key) as unknown as Row | undefined; }
  private async walk(x: Live, steps: Step[], scope: Scope, at: string): Promise<void> {
    for (const [i, s] of steps.entries()) {
      const key = `${at}${i + 1}`; if (x.ac.signal.aborted || this.ended) throw new Halt("stopped", "You stopped it."); if (this.w.hold()) throw new Pause(this.now());
      if (s.do === "if") await this.either(x, s, scope, key); else if (s.do === "each") await this.eachOf(x, s, scope, key); else await this.leaf(x, s, scope, key);
    }
  }
  private put(x: Live, s: Step, key: string, state: Row["state"]): Row { this.db.prepare("insert into flow_steps(run,key,do,name,state,at) values(?,?,?,?,?,?)").run(x.r.id, key, s.do, s.name!, state, this.now()); return this.row(x.r.id, key)!; }
  private finish(row: Row, val: Val, said = sayVal(val.v)) { this.db.prepare("update flow_steps set state='done', end=?, out=?, said=?, error='', wait='{}', next=null where id=?").run(this.now(), JSON.stringify(val), clean(said.replace(/\s+\n/g, "\n").trim().slice(0, 4000), 1200), row.id); }
  private async either(x: Live, s: IfStep, scope: Scope, key: string) {
    let row = this.row(x.r.id, key); if (!row) { let r; try { r = sum(s.if).run(scope, this.day()); } catch (e) { row = this.put(x, s, key, "running"); return this.broke(row, s, e, scope); } row = this.put(x, s, key, "running"); this.finish(row, { v: { yes: yes(r.v) }, mark: r.mark, open: r.open }, yes(r.v) ? "Yes" : "No"); row = this.row(x.r.id, key)!; }
    if (row.state === "failed") return this.broke(row, s, new Fail(row.error), scope); const val = JSON.parse(row.out) as Val; scope.set(s.name!, val); await this.walk(x, (val.v as any).yes ? s.then : s.else ?? [], scope, `${key}${(val.v as any).yes ? "." : ".else."}`);
  }
  private async eachOf(x: Live, s: EachStep, scope: Scope, key: string) {
    let row = this.row(x.r.id, key);
    if (!row) { const v = look(scope, s.of), l = itemsOf(v.v).slice(0, s.most ?? 20); row = this.put(x, s, key, "open"); this.db.prepare("update flow_steps set out=? where id=?").run(JSON.stringify({ v: big(l), mark: v.mark, open: v.open }), row.id); row = this.row(x.r.id, key)!; }
    const list = JSON.parse(row.state === "done" ? (JSON.parse(row.wait) as any).list ?? row.out : row.out) as Val, texts: string[] = [], lastOf = s.steps.at(-1)!;
    for (const [n, item] of (list.v as unknown[]).entries()) { const own: Scope = new Map(scope); own.set("item", { ...list, v: item && typeof item === "object" ? { ...item, text: sayVal([item]), n: n + 1 } : { text: sayVal(item), n: n + 1 } }); await this.walk(x, s.steps, own, `${key}.${n + 1}.`); texts.push(sayVal(own.get(lastOf.name!)?.v)); list.mark = Math.max(list.mark, own.get(lastOf.name!)?.mark ?? 0) as Mark; list.open &&= own.get(lastOf.name!)?.open; }
    const val: Val = { v: { text: texts.filter(Boolean).join("\n"), count: texts.length }, mark: list.mark, open: list.open }; if (row.state !== "done") { this.finish(row, val, `${texts.length} of them`); this.db.prepare("update flow_steps set wait=? where id=?").run(JSON.stringify({ list: row.out }), row.id); } scope.set(s.name!, val);
  }
  /** It did not work. What follows is as the step says. */
  private broke(row: Row, s: Step, e: any, scope: Scope): void {
    const why = clean(first(e)).slice(0, 300); this.db.prepare("update flow_steps set state='failed', end=?, error=?, wait='{}', next=null where id=?").run(this.now(), why, row.id);
    if (s.fail === "go on") { scope.set(s.name!, { v: { text: "", error: why }, mark: 1 }); return; } throw new Halt("failed", `Step ${row.key} (${sayStep(s, this.w.names).replace(/: “.*$/, "").toLowerCase()}): ${why}${/[.!?]$/.test(why) ? "" : "."}`, s.fail === "tell");
  }
  private ask(x: Live, row: Row, w: Wait, what: string, text: string, detail: string[], does: string[], until = this.now() + ASKS): never {
    this.tx(() => { const ask = this.w.ask(x.f, x.r.id, row.key, text, detail, does); this.db.prepare("update flow_steps set state='waiting', tries=max(0,tries-1), wait=?, next=? where id=?").run(JSON.stringify({ got: w.got ?? [], ask, for: what, until } satisfies Wait), until, row.id); }); this.w.changed(); throw new Pause(until);
  }
  /** All of it or nothing. A question that came up is kept: only what a mistake left behind goes. */
  private tx<T>(f: () => T): T { this.db.exec("savepoint flow"); try { const r = f(); this.db.exec("release flow"); return r; } catch (e) { if (!(e instanceof Pause)) this.db.exec("rollback to flow"); this.db.exec("release flow"); throw e; } }

  private async leaf(x: Live, s: LeafStep, scope: Scope, key: string): Promise<void> {
    let row = this.row(x.r.id, key); const now = this.now(), limit = (s.limit ?? LIMIT[s.do]) * 1000, keep = (o: Out) => { const val: Val = { v: big(o.v), mark: o.mark ?? 0, open: o.open }; this.finish(row!, val); scope.set(s.name!, val); }, wait = (w: Wait, next: number) => this.db.prepare("update flow_steps set state='waiting', wait=?, next=? where id=?").run(JSON.stringify(w), next, row!.id);
    if (row?.state === "done") return void scope.set(s.name!, JSON.parse(row.out)); if (row?.state === "failed") return this.broke(row, s, new Fail(row.error), scope);
    const cut = row?.state === "running"; let w: Wait = row ? JSON.parse(row.wait) : {}; row ??= this.put(x, s, key, "running");
    // ----- what it waits for -----
    if (s.do === "wait") { if (row.next === null) { let at = now + (s.for ? duration(s.for)! : 0); if (s.until) { const t = this.words(s.until, scope, x).text.trim(), d = this.dayAt(t); if (!d) return this.broke(row, s, new Fail(`“${t.slice(0, 60)}” is no day.`), scope); if (d - now > 400 * DAY) return this.broke(row, s, new Fail("That day is more than a year away."), scope); at = Math.max(now, d - (s.early ? duration(s.early)! : 0)); } wait({}, at); if (at <= now) return keep({ v: { at: new Date(now).toISOString() }, open: true }); throw new Pause(at); } if (now < row.next) throw new Pause(row.next); return keep({ v: { at: new Date(now).toISOString() }, open: true }); }
    if (s.do === "approve") {
      if (!w.ask) { const until = now + duration(s.within)!, t = this.words(s.ask, scope, x), d = s.text ? this.words(s.text, scope, x) : null; this.ask(x, row, w, "approve", t.text.replace(/\s+/g, " ").slice(0, 300), d?.text ? [d.text] : [], [], until); }
      if (!w.said && now < w.until!) throw new Pause(w.until!); if (!w.said) this.w.unask(w.ask!); const how = w.said ?? "late"; keep({ v: { yes: how === "yes", how }, open: true }); if (how !== "yes" && s.no === "stop") throw new Halt("stopped", how === "no" ? "You said no." : "Nobody answered in time."); return;
    }
    if (w.retry && row.next !== null && now < row.next) throw new Pause(row.next);
    if (w.ask) {
      if (!w.said && now < w.until!) throw new Pause(w.until!); if (!w.said) this.w.unask(w.ask);
      if (w.said !== "yes") { if (w.for === "again" && w.said === "no") return keep({ v: { text: "" }, open: true }); this.db.prepare("update flow_steps set state='failed', end=?, error=?, wait='{}' where id=?").run(now, w.said ? "You said no." : "Nobody answered in time.", row.id); if (s.fail === "go on") return void scope.set(s.name!, { v: { text: "", error: "You said no." }, mark: 0 }); throw new Halt("stopped", w.said ? "You said no." : "Nobody answered in time."); }
      if (w.for!.startsWith("may:")) { const f = this.must(x.f.id), more = [...new Set([...f.grants, ...w.for!.slice(4).split("\n")])]; this.db.prepare("update flows set grants=? where id=?").run(JSON.stringify(more), f.id); x.f.grants = more; } else w = { got: [...w.got ?? [], w.for!] };
      this.db.prepare("update flow_steps set state='running', wait=?, next=null where id=?").run(JSON.stringify({ got: w.got ?? [] }), row.id);
    } else if (cut && this.w.kind(s) === "ask" && row.tries > 0) this.ask(x, row, w, "again", `Do this again: ${sayStep(s, this.w.names).replace(/^./, c => c.toLowerCase())}?`, ["Wingman restarted in the middle of it, so I can't tell if it was done. No leaves it as it is and goes on."], []);
    if (s.do === "run") return this.child(x, s, scope, row, w, keep, wait, limit);
    const ctx = this.ctx(x, scope, row, w); if (row.state === "waiting" && w.later) { try { const o = this.w.look(s, w.later, ctx); if (o) return keep(o); } catch (e) { return this.broke(row, s, e, scope); } if (now >= row.at + limit) return this.broke(row, s, new Fail(`It took longer than ${sayMs(limit)}.`), scope); throw new Pause(row.at + limit); }
    // ----- and now it does it -----
    this.db.prepare("update flow_steps set state='running', tries=tries+1, wait=?, next=null where id=?").run(JSON.stringify({ got: w.got ?? [] }), row.id); this.w.changed(); const tries = row.tries + 1;
    try {
      if (s.do === "set") { let mark: Mark = 0, open = true; const v: Record<string, unknown> = { ...(scope.get("set")?.v as object | undefined) }; for (const [k, t] of Object.entries(s.values)) if (typeof t === "string" && t.startsWith("=")) { const r = sum(t.slice(1)).run(scope, this.day()); v[k] = r.v; mark = Math.max(mark, r.mark) as Mark; open &&= r.open; } else if (typeof t === "string") { const r = fill(t, scope, "plain", x.tz); v[k] = r.text; mark = Math.max(mark, r.mark) as Mark; open &&= r.open; } else v[k] = t; const val: Val = { v: big(v), mark: Math.max(mark, scope.get("set")?.mark ?? 0) as Mark, open: open && (scope.get("set")?.open ?? true) }; this.finish(row, val, Object.keys(s.values).map(k => `${k}: ${sayVal(v[k])}`).join("\n")); scope.set("set", val); return; }
      if (this.w.kind(s) === "db") { this.tx(() => { const o = this.w.act(s, ctx); if (o instanceof Promise) throw new Error("that step has to answer at once"); if ("later" in o) wait({ got: w.got, later: o.later }, row!.at + limit); else keep(o); }); if (this.row(x.r.id, key)!.state === "waiting") throw new Pause(row.at + limit); return; }
      let timer: NodeJS.Timeout | undefined; const over = new AbortController(), signal = AbortSignal.any([x.ac.signal, over.signal]); ctx.signal = signal;
      const o = await Promise.race([Promise.resolve(this.w.act(s, ctx)), new Promise<never>((_, no) => { x.ac.signal.addEventListener("abort", () => no(new Halt("stopped", "You stopped it.")), { once: true }); timer = setTimeout(() => { over.abort(); no(this.w.kind(s) === "ask" ? new Fail(`It didn't answer in ${sayMs(limit)}, and may have been done all the same. Look before you run it again.`) : new Error(`It took longer than ${sayMs(limit)}.`)); }, limit); })]).finally(() => clearTimeout(timer));
      if ("later" in o) { wait({ got: w.got, later: o.later }, row.at + limit); throw new Pause(row.at + limit); } return keep(o);
    } catch (e: any) {
      if (e instanceof Pause || e instanceof Halt) throw e; const most = s.tries ?? TRIES[s.do] ?? 1; if ((e instanceof Fail && !e.again) || tries >= most) return this.broke(this.row(x.r.id, key)!, s, e, scope);
      const at = this.now() + PAUSES[Math.min(tries - 1, PAUSES.length - 1)]!; this.db.prepare("update flow_steps set state='waiting', wait=?, next=?, error=? where id=?").run(JSON.stringify({ got: w.got ?? [], retry: true }), at, clean(first(e)), row.id); throw new Pause(at);
    }
  }
  private child(x: Live, s: Extract<LeafStep, { do: "run" }>, scope: Scope, row: Row, w: Wait, keep: (o: Out) => void, wait: (w: Wait, next: number) => void, limit: number): void {
    if (!w.run) {
      const f = this.get(Number(s.flow)); if (!f) return this.broke(row, s, new Fail("That automation is gone."), scope); let mark: Mark = 0; const start: Record<string, unknown> = {}; for (const [k, t] of Object.entries(s.with ?? {})) { const r = fill(String(t), scope, "plain", x.tz); start[k] = typeof t === "string" ? r.text : t; mark = Math.max(mark, r.mark) as Mark; }
      const said = this.tx(() => { const r = this.begin(f.id, { why: `“${x.f.title}” started it`, start, mark, key: `run:${x.r.id}:${row.key}`, parent: x.r.id, depth: x.r.depth + 1 }); if (r.run) wait({ run: r.run }, row.at + limit); return r; }); if (!said.run) return this.broke(row, s, new Fail(said.said), scope); throw new Pause(row.at + limit);
    }
    const c = this.run(w.run); if (c && /^(?:queued|running|waiting)$/.test(c.state)) { if (this.now() < row.at + limit) throw new Pause(row.at + limit); this.stop(c.id, "It took too long."); return this.broke(row, s, new Fail(`It took longer than ${sayMs(limit)}.`), scope); }
    if (c?.state !== "done") return this.broke(row, s, new Fail(c ? `“${this.w.names("flow", s.flow)}” ${c.state === "stopped" ? "was stopped" : "went wrong"}: ${c.error}` : "That run is gone."), scope); const last = this.db.prepare("select out from flow_steps where run=? and state='done' and out<>'' order by id desc limit 1").get(c.id) as any, o = last ? JSON.parse(last.out) as Val : null; keep({ v: { text: o ? sayVal(o.v) : "", state: c.state }, mark: o?.mark, open: o?.open });
  }
  /** A day is meant at nine in the morning, a moment is what it says. */
  private dayAt(t: string): number | null { const d = t.match(/^(\d{4})-(\d\d)-(\d\d)$/); if (d) return moment(+d[1]!, +d[2]!, +d[3]!, 9, 0, this.w.tz()); if (/^\d{4}-\d\d-\d\dT/.test(t)) return Date.parse(t) || null; const n = Date.parse(`${t} UTC`); if (!Number.isFinite(n) || !/\d/.test(t) || !/[a-z]{3}|\d[./]\d/i.test(t)) return null; const x = new Date(n); return moment(x.getUTCFullYear(), x.getUTCMonth() + 1, x.getUTCDate(), 9, 0, this.w.tz()); }
  private words(t: string, scope: Scope, x: Live): Filled { return fill(t, scope, "plain", x.tz); }
  private ctx(x: Live, scope: Scope, row: Row, w: Wait): Ctx {
    return { flow: x.f, run: x.r, key: row.key, id: `flow-${x.f.id}-${x.r.id}-${row.key}`, signal: x.ac.signal, scope, start: scope.get("start")!, fill: (t, how) => fill(t, scope, how, x.tz), look: p => look(scope, p),
      may: (keys, detail) => { const l = reach(x.f.spec, this.w.names), hit = keys.map(k => l.find(r => r.key === k)); if (hit.some(r => !r)) throw new Fail("This automation may not do that."); const open = hit.filter(r => r!.ask && !x.f.grants.includes(r!.key)); if (open.length) this.ask(x, row, w, `may:${open.map(r => r!.key).join("\n")}`, `May “${x.f.title}” do this from now on? ${open.map(r => r!.say).join(". ")}.`, detail ? [detail] : [], []); },
      yes: (what, text, detail, does = []) => { if (!w.got?.includes(what)) this.ask(x, row, w, what, text, detail, does); } };
  }

  // ---------- trying it, watching it ----------
  /** Goes through all of it with an example and says what would happen. Nothing is written, sent, asked or started. */
  test(raw: unknown, o: { id?: number; start?: Record<string, unknown> } = {}): { start: Record<string, unknown>; steps: { key: string; do: string; name: string; say: string; gives: string }[] } {
    const spec = checkFlow(this.w.settle(checkFlow(raw), true)), tz = this.w.tz(), now = this.now(), start = clean({ ...sampleOf(spec.on), ...o.start }), out: { key: string; do: string; name: string; say: string; gives: string }[] = [], say = (x: Intl.DateTimeFormatOptions) => new Date(now).toLocaleString("en-US", { timeZone: tz, ...x });
    const scope: Scope = new Map<string, Val>([["start", { v: { ...start, how: "a test" }, mark: 1 }], ["flow", { v: { title: spec.title, run: 0 }, mark: 0, open: true }], ["before", o.id ? this.before(o.id) : { v: {}, mark: 0 }], ["today", { v: todayOf(this.day(now), say), mark: 0, open: true }]]);
    const go = (steps: Step[], scope: Scope, at: string) => steps.forEach((s, i) => {
      const key = `${at}${i + 1}`, add = (say: string, gives = "") => { out.push({ key, do: s.do, name: s.name!, say, gives: short(clean(gives), 400) }); }; if (out.length > 200) return;
      switch (s.do) {
        case "if": { const r = sum(s.if).run(scope, this.day()), y = yes(r.v); scope.set(s.name!, { v: { yes: y }, mark: 0, open: true, sample: r.sample }); if (r.sample) { add(`If ${sayIf(s.if)}: that depends on what comes back, so here are both ways.`); go(s.then, scope, `${key}.`); go(s.else ?? [], scope, `${key}.else.`); } else { add(`If ${sayIf(s.if)}: ${y ? "yes" : "no"}.`); go(y ? s.then : s.else ?? [], scope, `${key}${y ? "." : ".else."}`); } return; }
        case "each": { const v = look(scope, s.of), l = itemsOf(v.v), some = l.slice(0, Math.min(2, s.most ?? 20)); add(`For each of ${s.of}: ${l.length === 1 ? "one here" : `${l.length} here`}${l.length > some.length ? `, ${some.length} shown` : ""}.`); some.forEach((x, n) => { const own = new Map(scope); own.set("item", { ...v, v: x && typeof x === "object" ? { ...x, text: sayVal([x]), n: n + 1 } : { text: sayVal(x), n: n + 1 } }); go(s.steps, own, `${key}.${n + 1}.`); }); scope.set(s.name!, { v: { text: "(what each of them gives)", count: l.length }, mark: 1, sample: true }); return; }
        case "wait": add(s.for ? `Would wait ${s.for}.` : `Would wait until ${s.early ? `${s.early} before ` : ""}${fill(s.until!, scope, "plain", tz).text}.`); scope.set(s.name!, { v: { at: new Date(now + (s.for ? duration(s.for)! : DAY)).toISOString() }, mark: 0, open: true }); return;
        case "approve": add(`Would ask you: “${fill(s.ask, scope, "plain", tz).text}”, and wait up to ${s.within}. Here you say yes.`, s.text ? fill(s.text, scope, "plain", tz).text : ""); scope.set(s.name!, { v: { yes: true, how: "yes" }, mark: 0, open: true }); return;
        case "run": add(`Would start “${this.w.names("flow", s.flow)}” and wait for it.`); scope.set(s.name!, { v: { text: "(what it gives)", state: "done" }, mark: 1, sample: true }); return;
        case "set": { const v: Record<string, unknown> = { ...(scope.get("set")?.v as object | undefined) }; let sample = !!scope.get("set")?.sample; for (const [k, t] of Object.entries(s.values)) { const r = typeof t === "string" ? t.startsWith("=") ? sum(t.slice(1)).run(scope, this.day()) : fill(t, scope, "plain", tz) : { v: t, sample: false }; v[k] = "text" in r ? r.text : r.v; sample ||= r.sample; } scope.set("set", { v, mark: 1, sample }); add(`Keeps ${Object.keys(s.values).join(", ")}.`, Object.keys(s.values).map(k => `${k}: ${sayVal(v[k])}`).join("\n")); return; }
        default: { const r = this.w.would(s, { fill: (t, how) => fill(t, scope, how, tz), look: p => look(scope, p), start: scope.get("start")! }); add(r.say, sayVal(r.v)); scope.set(s.name!, { v: r.v, mark: 1, sample: r.sample ?? true }); }
      }
    });
    go(spec.steps, scope, ""); return { start, steps: out };
  }
  /** Why a run ended as it did, in words, and what can be done. */
  explain(run: number): string { const r = this.run(run); if (!r) return "That run is gone."; if (r.state === "done") return "It went well."; if (r.state === "waiting" || r.state === "running" || r.state === "queued") { const s = this.steps(run).find(s => s.state === "waiting"); return s?.ask ? "It waits for your yes or no." : s?.error ? `Step ${s.key} didn't work yet: ${s.error.replace(/\.?$/, ".")} It tries again by itself.` : r.state === "queued" ? "It waits for its turn." : `It is at step ${s?.key ?? this.steps(run).at(-1)?.key ?? "1"}.`; } return `${r.error} ${r.state === "failed" ? hint(r.error) : ""}`.trim(); }
  stats(now = this.now()) {
    const n = (q: string, ...a: (string | number)[]) => Number((this.db.prepare(q).get(...a) as any)?.n ?? 0), l = this.list(), since = (d: number) => ({ runs: n("select count(*) n from flow_runs where at>?", now - d), done: n("select count(*) n from flow_runs where at>? and state='done'", now - d), failed: n("select count(*) n from flow_runs where at>? and state='failed'", now - d) }), next = l.filter(f => f.next).sort((a, b) => a.next! - b.next!)[0];
    return { flows: l.length, on: l.filter(f => f.on).length, paused: l.filter(f => !f.on && f.paused).length, day: since(DAY), week: since(7 * DAY), now: n("select count(*) n from flow_runs where state in ('running','queued')"), waiting: n("select count(distinct s.run) n from flow_steps s join flow_runs r on r.id=s.run where s.state='waiting' and r.state='waiting' and json_extract(s.wait,'$.ask') is not null"), took: Math.round(n("select avg(end-at) n from flow_runs where state='done' and at>?", now - 7 * DAY)), next: next ? { at: next.next!, title: next.title } : null };
  }
  waits(flow: number): number[] { return (this.db.prepare("select json_extract(s.wait,'$.ask') a from flow_steps s join flow_runs r on r.id=s.run where r.flow=? and r.state in ('waiting','running') and s.state='waiting' and json_extract(s.wait,'$.ask') is not null and json_extract(s.wait,'$.said') is null").all(flow) as any[]).map(r => Number(r.a)); }
}
interface Live { f: Flow; r: FlowRun; ac: AbortController; tz: string }
const short = (s: string, n: number) => s.length > n ? `${s.slice(0, n)}…` : s, sayMs = (ms: number) => ms < 90_000 ? `${Math.round(ms / 1000)} seconds` : ms < 5_400_000 ? `${Math.round(ms / 60_000)} minutes` : `${Math.round(ms / 3_600_000)} hours`;
const sayAll = (v: unknown, d = 0): string => typeof v === "string" ? v : v && typeof v === "object" && d < 8 ? Object.values(v).map(x => sayAll(x, d + 1)).join("\n") : "";
const todayOf = (date: string, say: (o: Intl.DateTimeFormatOptions) => string) => { const d = new Date(`${date}T12:00:00Z`), th = new Date(+d + (4 - (d.getUTCDay() || 7)) * DAY); return { date, day: say({ weekday: "long" }), time: say({ hour: "numeric", minute: "2-digit" }), month: say({ month: "long" }), week: Math.ceil(((+th - Date.UTC(th.getUTCFullYear(), 0, 1)) / DAY + 1) / 7) }; };
/** What they can do about it, from what went wrong. */
export function hint(why: string): string {
  return /no AI|not signed in|free AI/i.test(why) ? "Connect an AI under Settings, AIs. " : /mail is not linked|mailbox|app password/i.test(why) ? "Connect your mail under Settings, Apps and accounts. " : /\b(?:401|403)\b|no key|key called/i.test(why) ? "The key is missing or isn't right: look under Settings, Logins. " : /\b(?:404|410)\b/.test(why) ? "The address isn't there any more: look at the step. " : /longer than|didn't answer|no answer|\b5\d\d\b|\b429\b/i.test(why) ? "The other side was slow or away: run it again, or give the step more time. " : /\bis gone|there is no\b/i.test(why) ? "Something it used isn't there any more: open it and pick another. " : "Open it to see the step, or ask me to put it right. ";
}
/** An example of what starts it, for a test before anything real came. */
export function sampleOf(on: On): Record<string, unknown> {
  const now = Date.now(); switch (on.kind) {
    case "time": return { at: new Date(now).toISOString(), late: 0 }; case "webhook": return { body: { name: "Kim Example", email: "kim@example.com", message: "Do you still have it?" }, text: "name=Kim Example&email=kim@example.com&message=Do you still have it?" }; case "mail": return { from: "Kim Example <kim@example.com>", name: "Kim Example", address: "kim@example.com", subject: "A question about my order", text: "Hello, when does my order arrive? Thank you, Kim", thread: "sample", id: "sample", at: new Date(now).toISOString() };
    case "meeting": return { title: "Call with Kim", start: new Date(now + on.minutes * 60_000).toISOString(), place: "", minutes: on.minutes, text: "Call with Kim" }; case "file": return { id: 0, name: on.name?.includes("*") ? on.name.replace("*", "example") : "example.txt", size: 1200, from: "", text: "The words of the file.", path: "example.txt" }; case "number": return { app: on.app, text: "Total: 520", totals: { Total: 520 } }; case "agent": return { agent: on.agent, name: on.agent, text: "Found three that fit." };
    case "flow": return { title: String(on.flow), state: on.how === "failed" ? "failed" : "done", text: "It is done." }; case "event": return on.what === "notes" ? { id: "sample", title: "Meeting with Kim", text: "Kim sends the plan by Friday.", tasks: [{ what: "Send the plan", who: "Kim", due: "Friday" }] } : { page: on.of ?? "my-page", app: on.of ?? "my-app", id: 0, entry: { name: "Kim Example", email: "kim@example.com", message: "Do you still have it?" }, text: "name: Kim Example, email: kim@example.com, message: Do you still have it?" }; case "hand": return Object.fromEntries((on.asks ?? []).map(a => [a.name, `(${a.label})`]));
  }
}
