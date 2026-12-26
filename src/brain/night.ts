// The night shift. There is one list for tonight: what they put on it, by voice, on the page or in the talk with an agent. It begins when they
// say good night, at their hour, or at once; each entry goes on round after round (goals.ts) until it is done and can show it, and tries
// another way when it is stuck. Nothing rings meanwhile, and what needs a yes waits. In the morning there is one report, put together here from
// what the run log and this list say, and from nothing else. All of it lies in the database, so a restart in the night changes nothing.
import { randomBytes } from "node:crypto";
import type { IncomingMessage, ServerResponse } from "node:http";
import { z } from "zod";
import type { Agent } from "../core/agents.js";
import { kvGet, kvSet, type DB } from "../core/db.js";
import { scan } from "../core/firewall.js";
import { BACK, HOURS, KINDS, PIECES, TAKES, badHours, budget, clockAfter, clockBefore, endOf, fits, inNight, needsYes, nightHere, nightWords, placeOf, tellReport, whichOf, type Did, type Hours, type Missed, type NightAsk, type NightCtx, type PieceKind, type PieceOut, type Place, type Plan, type Report, type Waits } from "../core/night.js";
import { redact } from "../core/redact.js";
import type { Outcome } from "../core/runs.js";
import { nextRun } from "../core/schedule.js";
import { nudge } from "./team.js";
import type { Brief, DayEvent } from "./brief.js";
import { nameFrom, plan } from "./hire.js";
import { think } from "./think.js";
import type { Wingman } from "./wingman.js";

/** listed: for the next night. next: the night is on, and it is not its turn yet. on: an agent is at it. asks: all that goes without them is
 *  done, and the rest needs a yes or an answer. done, stuck, over (its time or rounds were up), left (never begun), dropped (they took it off). */
type State = "listed" | "next" | "on" | "asks" | "done" | "stuck" | "over" | "left" | "dropped";
/** Why nothing goes on with it right now. */
type Hold = "unmeasured" | "computer" | "limit" | "trouble" | "busy" | "paused" | null;
interface Item { id: number; at: number; what: string; words: string; agent: number | null; place: Place; long: number; src: "owner" | "offer"; night: number | null; state: State; hold: Hold; began: number | null; ended: number | null; tries: number; rounds: number; still: number; open: number; kicks: number; /** Rounds in a row that broke off with an error, and when the next one may begin. */ fails: number; wait: number; run0: number; said: string; proof: string; why: string; odd: number; tokens: number; files: string }
interface Shift { id: number; began: number; ended: number | null; how: string; tz: string; share: number; plan: string | null; after: string | null; rang: number | null; seen: number | null; full: number | null; note: string }
interface PieceRow { id: number; key: string; at: number; kind: PieceKind; args: string; device: string | null; given: number | null; tries: number; done: number | null; got: number | null; ok: number; value: string | null; error: string | null; until: number; agent: number | null }

const MIN = 60_000, HOUR = 60 * MIN, DAY = 24 * HOUR, /** At once; the others follow as places get free. */ MOST = 4, /** On one list. */ LIST = 12, ROUNDS = 12, LONG = 30, /** Ways it is tried. */ WAYS = 3, /** It ends then in any case, if nobody gets up. */ LATEST = 5 * HOUR, /** So long after the last word they count as awake. */ UP = 45 * MIN, /** After a round that broke off: a site or a line that is down for an hour must not cost the night. */ REST = [1, 5, 15, 45, 90].map(m => m * MIN);
const OVER: State[] = ["done", "stuck", "over", "left", "dropped"], safe = (s: string | null | undefined): any => { try { return JSON.parse(s ?? "null"); } catch { return null; } };
const line = (s: string, n: number) => { const t = s.replace(/\*\*|^#+ /gm, "").replace(/\s+/g, " ").trim(); return t.length > n ? `${t.slice(0, n).replace(/\s+\S*$/, "")}…` : t; }, dot = (s: string) => /[.!?…]$/.test(s) ? s : `${s}.`, low = (s: string) => /^[A-Z][a-z]/.test(s) ? s[0]!.toLowerCase() + s.slice(1) : s, many = (k: number, one: string, more = `${one}s`) => `${k} ${k === 1 ? one : more}`;
const LINK = /https?:\/\/[^\s<>"'`\\)\]}]+/gi, words = ["No", "One", "Two", "Three", "Four", "Five", "Six", "Seven", "Eight", "Nine"];
/** What an agent is told when it begins. The rules about yes and no are the same as by day; this says how to live with them at night. */
const BEGIN = "This is for tonight: they are asleep and read it in the morning. Nobody answers before then, so decide what you can and say what you assumed. What needs their yes (paying, sending, posting, deleting, giving access) you prepare whole and try as always: the question waits for the morning, and you go on with everything that goes without it. Don't call say or tell_owner. Put the parts on my_list with how you will know each is done. When all of it is done, my_goal done with what shows it: a link you opened, a file you handed over with give_file, a number you checked.";

export class Night {
  /** Set in tests. */
  think: typeof think = think;
  /** When they last said or touched something. Zero after a good night. */
  private touched = 0; /** The list was talked about. */ private just = 0; private offeredAt = 0; private asking = 0; private busy = false;
  private stays = new Map<number, { awake: boolean; plugged: boolean; until: number; at: number }>();
  constructor(private w: Wingman) {
    this.db.exec(`create table if not exists nights (id integer primary key, began integer not null, ended integer, how text not null default '', tz text not null default '', share integer not null default 50, plan text, after text, rang integer, seen integer, "full" integer, note text not null default '');
      create table if not exists night_items (id integer primary key, at integer not null, what text not null, words text not null, agent integer, place text not null default 'here', long integer not null default 0, src text not null default 'owner', night integer, state text not null default 'listed', hold text, began integer, ended integer, tries integer not null default 0, rounds integer not null default 0, still integer not null default 0, open integer not null default 0, kicks integer not null default 0, fails integer not null default 0, wait integer not null default 0, run0 integer not null default 0, said text not null default '', proof text not null default '', why text not null default '', odd integer not null default 0, tokens integer not null default 0, files text not null default '[]');
      create table if not exists night_log (id integer primary key, night integer not null, at integer not null, who text not null, text text not null);
      create table if not exists night_pieces (id integer primary key, key text not null unique, at integer not null, kind text not null, args text not null, device text, given integer, tries integer not null default 0, done integer, got integer, ok integer not null default 0, value text, error text, until integer not null, agent integer);`);
  }
  private get db(): DB { return this.w.db; }
  private get tz() { return this.w.ownerZone() ?? "America/New_York"; }

  // ---------- how it is set ----------
  get hours(): Hours { const h = safe(kvGet(this.db, "night:hours")); return h?.from && h?.to ? h : HOURS; }
  setHours(p: Partial<Hours>) { const h = { ...this.hours, ...(p.from ? { from: p.from } : {}), ...(p.to ? { to: p.to } : {}) }, bad = badHours(h); if (bad) throw new Error(bad); kvSet(this.db, "night:hours", JSON.stringify(h)); this.w.audit.log("owner", "night.hours", `${h.from}-${h.to}`); this.changed(); }
  /** How much of the AI plan the night may use, in percent. 100: as much as it needs. */
  get share(): number { const n = Number(kvGet(this.db, "night:share") ?? 50); return n >= 5 && n <= 100 ? n : 50; }
  setShare(n: number) { if (!(n >= 5 && n <= 100)) throw new Error("Between 5 and 100 percent."); kvSet(this.db, "night:share", String(Math.round(n))); const s = this.shift; if (s) this.db.prepare("update nights set share=? where id=?").run(Math.round(n), s.id); this.w.audit.log("owner", "night.share", String(n)); this.changed(); }
  /** Computers that may stay awake for it. Off until they allow it, for each one. */
  private get allowed(): number[] { const l = safe(kvGet(this.db, "night:awake")); return Array.isArray(l) ? l.filter(Number.isInteger) : []; }
  setAwake(door: number, on: boolean) { kvSet(this.db, "night:awake", JSON.stringify([...this.allowed.filter(d => d !== door), ...(on ? [door] : [])])); this.w.audit.log("owner", "night.awake", String(door), on ? "on" : "off"); if (!on) this.sleepNow(door); else this.stay(); this.changed(); }
  private changed() { this.w.emit({ type: "night" }); }

  // ---------- what there is ----------
  /** The night that is on. */
  private get shift(): Shift | null { return (this.db.prepare("select * from nights where ended is null order by id desc limit 1").get() as unknown as Shift | undefined) ?? null; }
  get on(): boolean { return !!this.shift; }
  private items(where: string, ...a: (string | number | null)[]): Item[] { return this.db.prepare(`select * from night_items where ${where} order by id`).all(...a) as unknown as Item[]; }
  private item(id: number): Item | null { return this.items("id=?", id)[0] ?? null; }
  private set(id: number, p: Partial<Item>) { for (const [k, v] of Object.entries(p)) this.db.prepare(`update night_items set ${k}=? where id=?`).run(v as string | number | null, id); }
  private log(night: number, who: string, text: string, now = Date.now()) { const last = this.db.prepare("select text from night_log where night=? and who=? order by id desc limit 1").get(night, who) as { text: string } | undefined; if (last?.text !== text) this.db.prepare("insert into night_log(night,at,who,text) values(?,?,?,?)").run(night, now, who, redact(text).slice(0, 200)); }
  /** What an agent is working on for the night, also one that finishes after they got up. */
  private of(agent: number): Item | null { return this.items("agent=? and state in ('on','asks')", agent).at(-1) ?? null; }
  private running(agent: number): boolean { return !!this.db.prepare("select 1 from queue where lane='agent' and status='running' and json_extract(task,'$.agent')=?").get(agent); }
  private name(it: Item): string { return it.agent ? this.w.agents.byId(it.agent)?.name ?? "An agent that is gone" : "A new agent"; }
  private ends(s: Shift) { return endOf(this.hours, s.began, this.tz); }
  /** Asleep, as far as anybody can tell: the night is on and nothing was said or touched for a while. */
  asleep(now = Date.now()): boolean { return this.on && now - this.touched > UP; }
  private clock(at: number) { return new Date(at).toLocaleTimeString("en-US", { timeZone: this.tz, hour: "numeric", minute: "2-digit" }).replace(":00", "").replace(/\s/g, " "); }
  private oclock(t: string) { const [h, m] = t.split(":").map(Number); return h === 12 && !m ? "noon" : !h && !m ? "midnight" : `${h! % 12 || 12}${m ? `:${String(m).padStart(2, "0")}` : ""} ${h! < 12 ? "AM" : "PM"}`; }

  // ---------- the list ----------
  add(o: { what: string; words?: string; agent?: Agent | null; fresh?: boolean; place?: Place; long?: boolean; src?: "owner" | "offer" }): Item {
    const what = redact(o.what).replace(/\s+/g, " ").trim().slice(0, 600), s = this.shift; if (what.length < 4) throw new Error("Say what should get done tonight.");
    const now = this.items(s ? "state='listed' or night=? and state in ('next','on','asks')" : "state='listed'", ...(s ? [s.id] : [])); if (now.some(i => i.what.toLowerCase() === what.toLowerCase())) throw new Error("That is on the list already."); if (now.length >= LIST) throw new Error(`There are ${LIST} things on the list already. Take one off first.`);
    const a = o.agent ?? (o.fresh ? null : (x => x ? this.w.agents.get(x) : null)(fits(what, this.w.crew.mine().filter(x => x.status !== "paused"))));
    const id = Number(this.db.prepare("insert into night_items(at,what,words,agent,place,long,src,night,state) values(?,?,?,?,?,?,?,?,?)").run(Date.now(), what, redact(o.words ?? o.what).trim().slice(0, 1200), a?.id ?? null, o.place ?? placeOf(what), o.long ? 1 : 0, o.src ?? "owner", s?.id ?? null, s ? "next" : "listed").lastInsertRowid);
    this.w.audit.log("owner", "night.add", a?.slug ?? "new", what.slice(0, 160)); this.just = Date.now(); this.changed(); if (s) void this.work(); return this.item(id)!;
  }
  /** Off the list. One that is being worked on stops; what it has so far stays. */
  drop(id: number): Item {
    const it = this.item(id); if (!it || OVER.includes(it.state)) throw new Error("That is not on the list any more."); const a = it.agent ? this.w.agents.byId(it.agent) : null; this.close(it, "dropped", { why: "You took it off." }); if (a && (it.state === "on" || it.state === "asks")) this.w.stopAgent(a); this.w.audit.log("owner", "night.drop", String(id)); this.just = Date.now(); this.changed(); return it;
  }
  /** Somebody else does it. */
  give(id: number, slug: string | null) { const it = this.item(id); if (!it || it.state !== "listed" && it.state !== "next") throw new Error("It has begun already."); const a = slug ? this.w.agents.get(slug) : null; if (slug && !a) throw new Error("That agent is gone."); this.set(id, { agent: a?.id ?? null }); this.changed(); }
  /** What came to nothing is on for the next night too, when they say so. */
  again(id: number): Item { const it = this.item(id); if (!it) throw new Error("That is gone."); const a = it.agent ? this.w.agents.byId(it.agent) : null; return this.add({ what: it.what, words: it.words, agent: a?.active ? a : null, fresh: !a?.active, place: it.place, long: !!it.long, src: it.src }); }

  // ---------- it begins, and ends ----------
  /** `hour`: by itself. Then a pause of theirs holds, and nothing starts. */
  start(how: "words" | "hour", now = Date.now()): boolean {
    if (this.shift) return true; const l = this.items("state='listed'"); if (!l.length) return false; const ends = endOf(this.hours, now, this.tz), row = (note: string, ended: number | null) => Number(this.db.prepare("insert into nights(began,ended,how,tz,share,plan,after,note) values(?,?,?,?,?,?,?,?)").run(now, ended, how, this.tz, this.share, JSON.stringify(this.w.auto.now()), null, note).lastInsertRowid); kvSet(this.db, "night:free", String(ends));
    if (how === "hour" && this.w.paused) { row("Nothing ran last night: everything was paused.", now); this.changed(); return false; }
    if (this.w.paused) this.w.goAhead(); const id = row("", null); this.db.prepare("update night_items set state='over', why='It still waited for your answer.' where state in ('on','asks')").run(); for (const it of l) this.set(it.id, { night: id, state: "next", hold: null }); this.stays.clear(); this.w.audit.log(how === "hour" ? "wingman" : "owner", "night.start", many(l.length, "thing")); this.changed(); this.stay(); void this.work(now); return true;
  }
  /** `up`: a first word or touch after the hour. `words`: they said so. `time`: nobody came. */
  end(how: "up" | "words" | "time", now = Date.now(), still = false) {
    const s = this.shift; if (!s) return; this.db.prepare("update nights set ended=?, after=? where id=?").run(now, JSON.stringify(this.w.auto.now()), s.id); this.w.audit.log(how === "time" ? "wingman" : "owner", "night.end", how);
    for (const it of this.items("night=? and state in ('next','on','asks')", s.id)) {
      const a = it.agent ? this.w.agents.byId(it.agent) : null; if (it.state === "next") { this.close(it, "left", { why: this.held_(it, s) || "There was no time left for it." }); continue; }
      if (it.state === "asks") { if (a) this.w.goals.longer(a.id, now + 36 * HOUR, 4); continue; } // after their yes it finishes
      // In the middle of a round: that one is finished and is the last. What only waited for its next round is over.
      if (a && this.running(a.id)) { this.w.goals.longer(a.id, now); this.w.agents.say(a.id, "note", "They are up. Finish what you have in hand, then say what is done and what is still open."); nudge(a.id); }
      else { if (a) this.halt(a); this.close(it, "over", { why: this.held_(it, s) || this.openOf(it) || "The night was over before it was done." }); }
    }
    for (const d of [...this.stays.keys()]) this.sleepNow(d, s); if (!s.rang) this.ring({ ...s, ended: now }, "", now, still); else this.hush(s); this.asking = 0; this.changed();
  }
  /** Its rounds stop here. What it has so far, its list and its talk stay. */
  private halt(a: Agent) { this.w.goals.drop(a.id); for (const q of this.rows(a.id)) this.w.cancelQueued(q.id); }
  private rows(agent: number): { id: number; status: string }[] { return this.db.prepare("select id, status from queue where lane='agent' and status in ('queued','running') and json_extract(task,'$.agent')=? and json_extract(task,'$.why')='goal'").all(agent) as any[]; }
  /** Something was said. The first word after the hour ends the night; before it they are only awake. */
  word(said: string, now = Date.now()) { if (this.w.testing) return; const x = this.on ? nightWords(said, { on: true, news: true, fresh: true }) : null; this.touch(now, x?.do === "told" || x?.do === "end"); }
  touch(now = Date.now(), still = false) { this.touched = now; const s = this.shift; if (s && now >= this.ends(s)) this.end("up", now, still); }

  /** The heartbeat. `may`: there is somebody to work for. */
  tick(now = Date.now(), may = true) {
    const beat = Number(kvGet(this.db, "night:beat") ?? 0), s = this.shift; kvSet(this.db, "night:beat", String(now));
    if (!s) {
      const quiet = this.db.prepare("select * from nights where rang is null and note<>'' and began>? order by id desc limit 1").get(now - DAY) as unknown as Shift | undefined; if (quiet && now >= this.ends(quiet) && !this.withBrief(this.ends(quiet), now)) this.ring(quiet, "", now);
      const l = this.items("state='listed'"); if (!may || !l.length || now < Number(kvGet(this.db, "night:free") ?? 0)) return; const slot = inNight(this.hours, now, this.tz); if (slot) { this.start("hour", now); return; }
      // The whole night went by without this server: that is said, and nobody works through the day instead.
      const to = clockBefore(this.hours.to, now, this.tz), from = clockBefore(this.hours.from, to, this.tz); if (beat && beat < from && l.some(i => i.at < from) && now - to < 12 * HOUR) { kvSet(this.db, "night:free", String(to)); const id = Number(this.db.prepare("insert into nights(began,ended,how,tz,share,note) values(?,?,'hour',?,?,?)").run(from, now, this.tz, this.share, `Nothing ran last night: the server was off from ${this.clock(beat)} to ${this.clock(now)}.`).lastInsertRowid); this.ring(this.row(id)!, "", now); this.changed(); }
      return;
    }
    const ends = this.ends(s); if (now >= ends + LATEST) return this.end("time", now); if (now >= ends && !s.rang && !this.withBrief(ends, now)) this.ring(s, "", now);
    if (this.w.paused) return; this.keep(s, now); this.stay(); void this.work(now); this.clean(now);
  }
  private row(id: number): Shift | null { return (this.db.prepare("select * from nights where id=?").get(id) as unknown as Shift | undefined) ?? null; }
  private clean(now: number) { const old = now - 60 * DAY; for (const t of [`night_log where at<${old}`, `night_pieces where at<${old}`, `night_items where ended<${old}`, `nights where ended<${old}`]) this.db.prepare(`delete from ${t}`).run(); }

  // ---------- how much of the AI there is for it ----------
  private room(s: Shift, now = Date.now()) { return budget(this.w.auto.now(), safe(s.plan) as Plan | null, { share: s.share, at: now, ends: this.ends(s) }); }
  /** The night's share is used up, so this one should go on with another AI, or wait. */
  spent(a: Agent): boolean { const s = this.shift; return !!s && !!this.items("night=? and agent=? and state in ('on','asks')", s.id, a.id).length && !this.room(s).ok; }
  private missing(it: Item): boolean { return it.place !== "here" && !this.w.computers.near(it.place); }
  private holdOf(it: Item, s: Shift): Hold {
    const a = it.agent ? this.w.agents.byId(it.agent) : null;
    if (this.missing(it)) return "computer";
    if (it.wait > Date.now()) return "trouble";
    if (a?.status === "paused" && it.state === "on") return "paused";
    const room = this.room(s);
    if (!room.known && s.share < 100 && this.w.meteredNight(a)) return "unmeasured";
    return !room.ok && !(a && this.w.nightAlternative(a, it.what)) ? "limit" : null;
  }
  /** Agents whose next round has to wait: their computer is away, the share is used up, or the last round broke off just now. A word of the owner to them never waits. */
  held(): number[] { const s = this.shift; return s ? this.items("night=? and state='on'", s.id).filter(it => it.agent && /^(?:computer|limit|trouble|unmeasured)$/.test(this.holdOf(it, s) ?? "")).map(it => it.agent!) : []; }
  private held_(it: Item, s: Shift): string { const pc = it.place === "mac" ? "Mac" : it.place === "pc" ? "PC" : "computer"; return it.hold === "unmeasured" ? "I couldn’t verify the plan share for a paid API key, so I waited." : it.hold === "computer" ? `Your ${pc} wasn't there: it was off, asleep or offline.` : it.hold === "limit" ? `The night's share of your AI plan was used up${s.full ? ` at ${this.clock(s.full)}` : ""}.${this.w.auto.on ? "" : " With Auto on, another AI could have gone on."}` : it.hold === "trouble" ? `It broke off ${it.fails === 1 ? "once" : `${it.fails} times`}${it.why ? `: ${it.why}` : "."}` : it.hold === "busy" ? `${this.name(it)} was still on something else.` : it.hold === "paused" ? `${this.name(it)} was paused.` : this.w.paused ? "Everything was paused." : ""; }
  private openOf(it: Item): string { const l = it.agent ? this.w.runs.items(it.agent) : []; return l.length ? `${l.length === 1 ? "One thing is" : `${words[l.length] ?? l.length} things are`} still open on its list: ${line(l[0]!.what, 80)}.` : ""; }

  // ---------- the work ----------
  /** The next ones begin, as many as there is room for. */
  private async work(now = Date.now()) {
    if (this.busy) return; this.busy = true;
    try {
      for (let s = this.shift; s && !this.w.paused && now < this.ends(s) + LATEST; s = this.shift) {
        const all = this.items("night=?", s.id), at = all.filter(i => i.state === "on"); if (at.filter(i => !i.hold).length >= MOST) return; const taken = new Set(all.filter(i => i.state === "on" || i.state === "asks").map(i => i.agent)); let next: Item | null = null;
        for (const it of all.filter(i => i.state === "next")) { const a = it.agent ? this.w.agents.byId(it.agent) : null, own = a ? this.w.goals.on(a.id) : null, hold: Hold = a && (taken.has(a.id) || own && own.what !== it.what) ? "busy" : this.holdOf(it, s); if (hold) { if (hold !== it.hold) { this.set(it.id, { hold }); this.changed(); } if (hold === "limit") this.full(s, now); continue; } next = it; break; }
        if (!next) return; await this.begin(s, next);
      }
    } catch (e: any) { this.w.log(`night: ${e.message}`); } finally { this.busy = false; }
  }
  private full(s: Shift, now = Date.now()) { if (!s.full) { this.db.prepare('update nights set "full"=? where id=? and "full" is null').run(now, s.id); s.full = now; } }
  private async begin(s: Shift, it: Item) {
    this.set(it.id, { state: "on", hold: null, began: Date.now() }); let a = it.agent ? this.w.agents.byId(it.agent) : null; if (!a?.active) a = null;
    try {
      a ??= await this.hire(it); const now = this.item(it.id); if (now?.state !== "on" || !this.shift) { if (!it.agent) this.w.removeAgent(a); return; } // taken off, or they got up, while it was thought about
      this.set(it.id, { agent: a.id, run0: Number((this.db.prepare("select coalesce(max(id),0) n from agent_runs where agent=?").get(a.id) as any).n) }); if (a.status === "paused") { this.w.pauseAgent(a, false); a = this.w.agents.byId(a.id)!; }
      const goal = this.w.goals.on(a.id), until = this.ends(s) + LATEST, most = it.long ? LONG : ROUNDS;
      if (goal?.what === it.what) this.w.goals.longer(a.id, until, Math.max(0, most - (goal.most - goal.runs))); else this.w.goals.start(a, it.what, { until, most, now: false });
      // Their own words stand in its talk as theirs: what they allow (their computer, a site) is read there.
      if (it.src === "owner") this.w.agents.say(a.id, "owner", it.words); this.w.agents.say(a.id, "note", `${BEGIN}${it.src === "offer" ? ` They said yes to this for tonight: ${it.what}` : ""}${it.long ? " They said all night: when your list is done and there is time, look for what makes it better next, and go on." : ""}${it.place !== "here" ? " It is about their own computer: reach it with owner_computer." : ""}`);
      this.w.startAgent(a, "goal"); this.changed();
    } catch (e: any) { this.close(this.item(it.id)!, "over", { why: dot(line(String(e.message ?? e), 200)) }); }
  }
  /** A new agent for it, from their words. When no model answers, it is called by them and gets them as its job. */
  private async hire(it: Item): Promise<Agent> {
    const p = await plan(this.w, it.words, this.think).catch(() => null), make = (repo?: string) => this.w.makeAgent({ name: p?.name ?? nameFrom(it.what), role: p?.job ?? it.what, kind: p?.code ? "code" : "agent", ...(repo ? { repo } : {}) });
    try { return make(p?.code ? p.repo : undefined); } catch (e: any) { this.w.log(`night: ${e.message}`); return make(); }
  }
  /** A run is over (wingman.ts). True: it was for the night, and the next step is taken care of here. */
  after(a: Agent, outcome: Outcome, steps: number, answer: string): boolean {
    const it = this.of(a.id); if (!it) return false; const s = this.row(it.night!), on = !!s && !s.ended, last = this.w.runs.list(a.id, 1)[0], odd = !!last?.odd;
    if (outcome === "failed" && on && it.fails < REST.length && this.w.goals.on(a.id)) { // an error, and no answer: the same once more, later
      this.set(it.id, { state: "on", rounds: it.rounds + 1, kicks: 0, fails: it.fails + 1, wait: Date.now() + REST[it.fails]!, hold: "trouble", why: dot(line(last?.error || "it didn't say why", 160)) });
      if (!this.w.agents.hasNew(a.id)) this.w.agents.say(a.id, "note", "The last round broke off with an error. Look at what is there already, then go on. If the same thing breaks again, take another way."); this.w.startAgent(a, "goal"); this.changed(); void this.work(); return true;
    }
    this.w.goals.after(a, outcome, steps, answer, on); const g = this.w.goals.get(a.id), now: Partial<Item> = { rounds: it.rounds + 1, kicks: 0, fails: outcome === "failed" ? it.fails + 1 : 0, wait: 0, odd: odd || it.odd ? 1 : 0, ...(answer && last?.result ? { said: last.result.slice(0, 2000) } : {}) }; this.set(it.id, now); Object.assign(it, now);
    if (!g) this.close(it, "dropped", { why: "You stopped it." });
    else if (g.state === "on") { if (outcome === "asked") this.rest(it, a, g, steps, answer, on); else if (it.state === "asks") this.set(it.id, { state: "on" }); }
    else if (g.state === "done") this.finish(it, g.said, outcome === "partial" ? answer : "");
    else {
      const left = (it.long ? LONG : ROUNDS) - it.rounds, until = s ? this.ends(s) + LATEST : 0, lost = this.missing(it), turn = outcome !== "failed" && (g.state === "stuck" || /went wrong|Nothing moved/.test(g.said));
      if (on && turn && !odd && left > 0 && until - Date.now() > 20 * MIN && (lost || it.tries < WAYS - 1)) {
        this.w.goals.start(a, it.what, { until, most: left, now: false }); this.set(it.id, { tries: it.tries + (lost ? 0 : 1), state: "on" });
        this.w.agents.say(a.id, "note", lost ? "Their computer went away in the middle. You are started again when it is back: look first at what is done already." : `That way didn't work: “${line(g.said, 300)}” Go about it in another way: another source, another tool, a smaller part first. What you have stays. When you see no other way at all, my_goal stuck at once, with what they would have to do.`); this.w.startAgent(a, "goal");
      } else this.close(it, g.state === "stuck" ? "stuck" : "over", { why: outcome === "failed" ? `It broke off again and again: ${dot(line(last?.error || "it didn't say why", 160))}` : g.state === "over" ? this.openOf(it) || dot(g.said) : dot(line(g.said, 300)) });
    }
    this.changed(); return true;
  }
  /** It asked for a yes. Everything that goes without it goes on, as long as something moves. */
  private rest(it: Item, a: Agent, g: { runs: number; most: number }, steps: number, answer: string, on: boolean) {
    const open = this.w.runs.items(a.id).length, moved = open < it.open || !it.open, still = moved ? 0 : it.still + 1; this.set(it.id, { open, still });
    if (!on || !open || !answer || steps < 2 || still >= 2 || g.runs >= g.most) { this.set(it.id, { state: "asks" }); void this.work(); return; }
    this.set(it.id, { state: "on" }); this.go(a, "What needs their yes waits for the morning. Go on with what is open on your list and goes without it. When nothing is left that does, answer exactly NOTHING NEW.");
  }
  /** Done, with what shows it. When its own last sentence says that it couldn't, that counts and not the tick. */
  private finish(it: Item, proof: string, fell = "") { if (fell) this.close(it, "over", { why: dot(line(fell, 300)) }); else this.close(it, "done", { proof }); }
  private go(a: Agent, note: string) { if (!this.w.agents.hasNew(a.id)) this.w.agents.say(a.id, "note", note); this.w.startAgent(a, "goal"); }
  private close(it: Item, state: State, p: Partial<Item>) {
    const runs = it.agent && it.began ? this.w.db.prepare("select coalesce(sum(tokens),0) t from agent_runs where agent=? and id>?").get(it.agent, it.run0) as { t: number } : { t: 0 }, files = it.agent && it.began ? this.made(it) : []; this.set(it.id, { ...p, state, hold: null, ended: Date.now(), tokens: Number(runs.t), files: JSON.stringify(files) }); this.changed();
    if (this.on) setImmediate(() => { this.stay(); void this.work(); });
  }
  private made(it: Item): Did["files"] { return (this.db.prepare("select id, name, size from files where src='agent' and agent=? and path<>'' and ts>=? order by id").all(it.agent, it.began) as any[]).map(f => ({ id: Number(f.id), name: String(f.name), size: Number(f.size) })).slice(-12); }
  /** Whoever stands still although there is something to do goes on: after a restart, when a computer is back, when there is room again. */
  private keep(s: Shift, now: number) {
    const room = this.room(s, now); if (!room.ok) this.full(s, now);
    for (const it of this.items("night=? and state in ('on','asks')", s.id)) {
      const a = it.agent ? this.w.agents.byId(it.agent) : null; if (!it.agent) { if (!this.busy) this.set(it.id, { state: "next" }); continue; } // cut off while it was being made
      if (!a?.active) { this.close(it, "dropped", { why: "Its agent is gone." }); continue; } const busy = this.w.agentBusy(a.id); const g = this.w.goals.get(a.id);
      if (g?.state !== "on" && !busy) { if (g?.state === "done") this.finish(it, g.said); else this.close(it, g ? g.state === "stuck" ? "stuck" : "over" : "dropped", { why: g ? dot(line(g.said, 300)) : "You stopped it." }); continue; } // it had ended just before a restart
      const hold = this.holdOf(it, s); if (hold !== it.hold) { this.set(it.id, { hold }); this.changed(); } if (it.state === "asks") continue; if (it.hold && !hold && busy && !this.running(a.id)) { this.w.startAgent(a, "goal"); continue; } // it stands in the queue, and now it may
      // Far past its share in the middle of a round: it stops there, and carries on where it stopped when there is room.
      if (room.over >= 5 && !(a.session_by ?? 0) && this.running(a.id)) { for (const q of this.rows(a.id)) if (q.status === "running") this.w.cancelQueued(q.id); continue; }
      if (hold || busy) continue; if (it.kicks >= 3) { const r = this.w.runs.list(a.id, 1)[0]; this.close(it, "over", { why: dot(line(r?.error || "It stopped again and again without saying why", 200)) }); continue; }
      this.set(it.id, { kicks: it.kicks + 1 }); this.go(a, "Go on where you stopped. Look at what is there already, then at your list.");
    }
  }

  // ---------- their computers ----------
  /** Awake while the night is on, there is something to do, and they allowed it. */
  private stay(again = false) {
    const s = this.shift, open = s && this.items("night=? and state in ('next','on')", s.id).length > 0; if (!s || !open) { for (const d of [...this.stays.keys()]) this.sleepNow(d, s); return; }
    const until = this.ends(s) + LATEST; for (const c of this.w.computers.nights()) { const had = this.stays.get(c.door); if (!c.can || !this.allowed.includes(c.door) || had && !again && (had.awake || Date.now() - had.at < 5 * MIN) && had.until === until) continue;
      this.stays.set(c.door, { awake: had?.awake ?? false, plugged: had?.plugged ?? false, until, at: Date.now() }); void this.w.computers.awake(c.door, until).then(r => { this.power(c.door, r.awake, r.plugged); }, e => this.w.log(`awake: ${e.message}`)); }
  }
  private sleepNow(door: number, s: Shift | null = this.shift) { const had = this.stays.get(door), c = this.w.computers.nights().find(x => x.door === door); this.stays.delete(door); if (had?.awake && c && s) this.log(s.id, c.name, `Could sleep again from ${this.clock(Date.now())}`); if (had && c) void this.w.computers.awake(door, null).catch(() => {}); }
  /** The program there says whether it holds it awake, also when somebody pulls the plug. */
  power(door: number, awake: boolean, plugged: boolean) {
    const s = this.shift, had = this.stays.get(door), name = this.w.computers.nights().find(c => c.door === door)?.name; if (!s || !had || !name) return; const was = { ...had }; Object.assign(had, { awake, plugged });
    if (awake && !was.awake && !/^Stayed awake/.test((this.db.prepare("select text from night_log where night=? and who=? order by id desc limit 1").get(s.id, name) as any)?.text ?? "")) this.log(s.id, name, `Stayed awake from ${this.clock(Date.now())}, plugged in`); else if (!awake && was.awake) this.log(s.id, name, plugged ? `Could sleep from ${this.clock(Date.now())}` : `Was unplugged at ${this.clock(Date.now())}, so it could sleep`); else if (!awake && !plugged) this.log(s.id, name, "Wasn't plugged in, so it wasn't kept awake"); this.changed();
  }
  arrived(door: number, name: string) { const s = this.shift; if (!s) return; if (this.db.prepare("select 1 from night_log where night=? and who=? and text like 'Went away%'").get(s.id, name)) this.log(s.id, name, `Was back at ${this.clock(Date.now())}`); this.stays.delete(door); setTimeout(() => { if (this.on) { this.stay(true); this.keep(this.shift!, Date.now()); void this.work(); } }, 1500).unref(); this.changed(); }
  parted(door: number, name: string) { this.stays.delete(door); const s = this.shift; if (!s) return; this.log(s.id, name, `Went away at ${this.clock(Date.now())}: off, asleep or offline`); this.changed(); }

  // ---------- what rings ----------
  /** News that waits for the morning: all of tonight's agents, and everything while they sleep. What they set themselves rings as always. */
  later(n: { kind: string; agent?: string | null; key?: string | null }): boolean {
    const s = this.shift; if (!s || n.kind === "remind" || n.kind === "brief" || n.key?.startsWith("when:")) return false; const a = n.agent ? this.w.agents.get(n.agent) : null; return !!a && !!this.items("night=? and agent=?", s.id, a.id).length || this.asleep();
  }
  /** The report says it, so it doesn't ring once more. */
  private hush(s: Shift) { const l = this.items("night=?", s.id).map(i => i.agent && this.w.agents.byId(i.agent)?.slug).filter(Boolean) as string[]; this.db.prepare(`update notices set sent=1 where sent=0 and ts>=? and (approval is not null${l.length ? ` or agent in (${l.map(() => "?").join(",")})` : ""})`).run(s.began, ...l); }
  private ring(s: Shift, extra: string, now: number, still = false) {
    this.hush(s); const r = this.report(s.id); if (!r) return; this.db.prepare("update nights set rang=? where id=?").run(now, s.id);
    this.w.notices.add({ kind: "brief", title: "While you slept", body: [r.short, extra].filter(Boolean).join("\n"), key: `night:${s.id}`, urgent: true, still });
  }
  /** Their morning brief is about to come: then there is one notification and not two. */
  private withBrief(ends: number, now: number): boolean { if (!this.w.briefOn("morning")) return false; const at = nextRun(this.w.briefAt("morning"), ends - 10 * MIN, this.tz); return at <= ends + HOUR && now < at + 3 * MIN; }
  takes(b: Brief, now = Date.now()): boolean {
    const s = this.shift ?? (this.db.prepare("select * from nights where rang is null and ended>? order by id desc limit 1").get(now - 12 * HOUR) as unknown as Shift | undefined); if (!s || s.rang || !s.ended && now < this.ends(s) - 10 * MIN) return false; this.ring(s, b.items.length ? `Today: ${b.items.map(i => i.text).join(". ")}` : "", now); return true;
  }

  // ---------- the morning ----------
  report(id?: number): Report | null {
    const s = (id ? this.row(id) : this.shift ?? this.db.prepare("select * from nights order by id desc limit 1").get()) as Shift | null | undefined; if (!s) return null; const all = this.items("night=?", s.id), to = s.ended ?? Date.now(), slug = (it: Item) => (a => a?.active ? a.slug : null)(it.agent ? this.w.agents.byId(it.agent) : null), ODD = "It read something that tried to give it orders, so its words are left out here. Look at its page before you use what it did.";
    const did = (it: Item): Did => ({ id: it.id, what: it.what, agent: slug(it), name: this.name(it), said: it.odd ? ODD : it.said, proof: it.odd ? "" : it.proof, links: it.odd ? [] : [...new Set([...`${it.said} ${it.proof}`.matchAll(LINK)].map(m => m[0].replace(/[).,;:!?]+$/, "")))].slice(0, 6), files: (safe(it.files) as Did["files"] | null) ?? [], at: it.ended, rounds: it.rounds });
    const sofar = (agent: number | null) => { const i = all.find(x => x.agent === agent && x.state === "asks"); return i ? { job: i.what, ...(i.said && !i.odd ? { said: i.said } : {}) } : {}; }, ours = new Set(all.map(i => i.agent)), since = s.began, waits: Waits[] = this.w.pendingApprovals().flatMap(c => { const k = /^a(\d+)$/.exec(c.id), x = k ? this.w.agents.asked(Number(k[1])) : null; return x && x.status === "open" && x.ts >= since && (!s.ended || x.ts <= to + 10 * MIN || ours.has(x.agent)) ? [{ id: c.id, text: c.text.replace(`${(c as any).from}: `, ""), more: c.because, agent: (c as any).agent ?? null, name: (c as any).from ?? "Wingman", ...((c as any).always ? { always: (c as any).always } : {}), ...sofar(x.agent) }] : []; });
    for (const it of all) { const a = it.agent ? this.w.agents.byId(it.agent) : null, q = a?.active && a.status === "waiting" ? safe(kvGet(this.db, `agent:options:${a.id}`)) : null; if (q?.q && !waits.some(w => w.text === q.q)) waits.push({ id: null, text: String(q.q), more: [], agent: a!.slug, name: a!.name, options: Array.isArray(q.options) ? q.options : [], ...sofar(it.agent) }); }
    const missed: Missed[] = all.filter(i => ["stuck", "over", "left", "on", "next"].includes(i.state) || i.state === "asks" && !waits.some(w => w.agent === slug(i))).map(i => ({ id: i.id, what: i.what, agent: slug(i), name: this.name(i), why: i.state === "on" || i.state === "next" || i.state === "asks" ? this.held_(i, s) || (s.ended ? "It is finishing its last round." : i.state === "next" ? "It hasn't been its turn yet." : `Round ${i.rounds + 1}.`) : i.why, ...(i.state === "on" || i.state === "next" || i.state === "asks" ? { still: true } : {}), ...(i.said && !i.odd && i.state !== "next" ? { said: i.said } : {}) }));
    const was = safe(s.plan) as Plan | null, now = (s.ended ? safe(s.after) : this.w.auto.now()) as Plan | null, pair = (a?: { used: number } | null, b?: { used: number } | null): [number, number] | null => a && b ? [a.used, b.used] : null, live = (i: Item) => OVER.includes(i.state) || !i.agent ? i.tokens : Number((this.db.prepare("select coalesce(sum(tokens),0) t from agent_runs where agent=? and id>?").get(i.agent, i.run0) as any).t);
    const base = { id: s.id, from: s.began, to, over: !!s.ended, none: s.note || (all.length && !all.some(i => i.state !== "dropped") ? "Nothing ran last night: you took everything off the list." : ""), done: all.filter(i => i.state === "done").map(did), waits, missed, usage: { week: pair(was?.week, now?.week), day: pair(was?.day, now?.day), tokens: all.reduce((n, i) => n + live(i), 0), rounds: all.reduce((n, i) => n + i.rounds, 0), full: s.full }, devices: this.devices(s, all, to), day: this.dayOf(to) }; return { ...base, ...tellReport(base) };
  }
  /** Which device did what: the server from its runs, a computer from the log of what was done there, a tablet from what it reported. */
  private devices(s: Shift, all: Item[], to: number): Report["devices"] {
    const rounds = all.reduce((n, i) => n + i.rounds, 0), jobs = all.filter(i => i.rounds).length, out: Report["devices"] = [{ name: "Server", did: jobs ? [`${many(jobs, "job")} in ${many(rounds, "round")}`] : ["Nothing"] }], by = new Map<string, string[]>(); for (const l of this.db.prepare("select who, text from night_log where night=? order by id").all(s.id) as { who: string; text: string }[]) by.set(l.who, [...by.get(l.who) ?? [], l.text]);
    const slugs = all.map(i => i.agent && this.w.agents.byId(i.agent)?.slug).filter(Boolean) as string[], acts = slugs.length ? this.db.prepare(`select action, actor, why from audit where ts>=? and ts<=? and action like 'computer.%' and actor in ('wingman',${slugs.map(() => "?").join(",")})`).all(s.began, to, ...slugs) as { action: string; actor: string; why: string }[] : [];
    const count = (re: RegExp) => acts.filter(a => a.actor !== "wingman" && re.test(a.action)).length, moved = acts.filter(a => a.actor === "wingman" && a.action === "computer.move").reduce((n, a) => n + (Number(/^\d+/.exec(a.why ?? "")?.[0]) || 0), 0), looked = count(/\.(?:find|list|read)$/), got = count(/\.get$/), put = count(/\.put$/), did = [looked ? `Looked at files ${looked === 1 ? "once" : `${looked} times`}` : "", moved ? `Moved ${many(moved, "file")}` : "", got ? `Handed over ${many(got, "file")}` : "", put ? `Got ${many(put, "file")}` : ""].filter(Boolean);
    if (did.length) { const l = this.w.computers.nights(), name = [...by.keys()].filter(k => l.some(c => c.name === k)), to = name.length === 1 ? name[0]! : l.length === 1 ? l[0]!.name : "Your computer"; by.set(to, [...did, ...by.get(to) ?? []]); }
    return [...out, ...[...by].map(([name, did]) => ({ name, did: did.slice(0, 8) }))];
  }
  seen(id: number) { this.db.prepare("update nights set seen=? where id=? and seen is null").run(Date.now(), id); this.changed(); }
  /** The last night, while it is news. */
  private get last(): Shift | null { const s = this.db.prepare("select * from nights where ended is not null order by id desc limit 1").get() as unknown as Shift | undefined; return s && Date.now() - s.ended! < 18 * HOUR ? s : null; }

  // ---------- what could go on tonight ----------
  /** At most two, and each stands on words that are really there: a list one of their agents left open, a job that wasn't finished, something they said themselves. Gone with "stop suggesting". */
  offers(now = Date.now()): { id: string; what: string; quote: string; where: string; agent: string | null }[] {
    if (!this.w.proactive || this.w.paused) return []; const no = new Set((safe(kvGet(this.db, "night:no")) ?? []) as string[]), have = this.items("state in ('listed','next','on','asks')"), out: ReturnType<Night["offers"]> = [], since = now - 18 * HOUR;
    const offer = (id: string, what: string, quote: string, where: string, a: Agent | null) => { if (out.length < 2 && !no.has(id) && !scan(`${what} ${quote}`).flagged && !have.some(i => a && i.agent === a.id || i.what.toLowerCase() === what.toLowerCase())) out.push({ id, what, quote: line(quote, 160), where, agent: a?.slug ?? null }); };
    for (const a of this.w.crew.mine()) {
      if (a.status === "paused" || this.w.goals.on(a.id) || this.w.agentBusy(a.id) || this.w.asksOwner(a.id)) continue; const last = this.w.runs.list(a.id, 1)[0], open = this.w.runs.items(a.id); if (!last || last.odd || (last.end ?? last.start) < since) continue;
      if (open.length) offer(`l${open[0]!.id}`, `Go on with what is open on your list, first: ${open[0]!.what}`, open[0]!.what, `${a.name}'s list`, a); else if (/^(?:partial|limit)$/.test(last.outcome ?? "") && last.asked && !/^\[Wingman\]|^Scheduled run/.test(last.asked)) offer(`r${last.id}`, line(last.asked, 300), line(last.result || last.asked, 160), `${a.name}, ${this.clock(last.end ?? last.start)}: not all of it done`, a);
    }
    for (const t of this.db.prepare("select id, ts, text from tasks where coalesce(origin,'owner')='owner' and ts>? order by id desc limit 80").all(since) as { id: number; ts: number; text: string }[]) {
      const m = t.text.match(/\b(?:i|we) (?:still |really )?(?:need|have|want|ought) to ((?:find out|look into|research|compare|figure out|go through|sort out|collect|put together|write up|plan|look up|clean up) .{6,160}?)(?=[.!?]|,? (?:but|because|before|so) |$)/i); if (m) offer(`t${t.id}`, m[1]!.trim().replace(/^./, c => c.toUpperCase()), m[0], `you, at ${this.clock(t.ts)}`, null);
    }
    return out;
  }
  /** Yes puts it on the list. No, and it isn't offered again. */
  took(id: string, ok: boolean): Item | null { const o = this.offers().find(x => x.id === id); if (!o) throw new Error("That is no longer there."); kvSet(this.db, "night:no", JSON.stringify([...(safe(kvGet(this.db, "night:no")) ?? []), id].slice(-200))); if (!ok) { this.changed(); return null; } const a = o.agent ? this.w.agents.get(o.agent) : null; return this.add({ what: o.what, agent: a, fresh: !a && !fits(o.what, this.w.crew.mine()), src: "offer" }); }
  /** An agent offered something for tonight (suggest), and they said yes to it. */
  accept(agent: Agent | null, title: string, run: string | null) { return this.add({ what: run?.trim() || title, agent, fresh: !agent, src: "offer" }); }

  // ---------- what they say ----------
  /** For the router. */
  get ctx(): NightCtx { const s = this.shift, near = Date.now() - this.just < 10 * MIN, l = this.items(s ? "night=? and state in ('next','on','asks')" : "state='listed'", ...(s ? [s.id] : [])); return { on: !!s, just: near, news: !!s || !!this.last, fresh: !!s || !!this.last && !this.last.seen, listed: l.map(i => i.what), offered: Date.now() - this.offeredAt < 3 * MIN }; }
  private who(it: Item) { return it.agent ? this.name(it) : "a new agent"; }
  private starts(now = Date.now()): number { const slot = inNight(this.hours, now, this.tz), free = Number(kvGet(this.db, "night:free") ?? 0); return slot && now >= free ? now : clockAfter(this.hours.from, Math.max(now, slot ? free : 0), this.tz); }
  private begins(): string { return this.on ? "It begins as soon as there is a place free." : `It begins at ${this.oclock(this.hours.from)}, or when you say good night.`; }
  /** Null: somebody who knows more answers. `last`: what was talked about before this. */
  async answer(ask: NightAsk, o: { task: number | null; last?: string; said?: string }): Promise<{ ok: boolean; say: string } | null> {
    const yes = (say: string) => ({ ok: true, say }), no = (say: string) => ({ ok: false, say }), keep = (keys: string[], say: string) => this.w.back.note({ on: "set", kv: keys.map(k => [k, kvGet(this.db, k) ?? null]), rules: [] }, say, o.task), thinks = this.w.meter.choose("reason").length > 0 || this.w.ais.all().some(a => a.model && a.ok);
    this.just = Date.now(); try { switch (ask.do) {
      case "add": {
        let a = ask.who ? this.w.agents.get(ask.who) : null, what = ask.what, words = o.said ?? what;
        if (!what) { const near = this.w.crew.team().near; a ??= near && near !== "*" ? this.w.agents.get(near) : null; const goal = a ? this.w.goals.on(a.id) ?? this.w.goals.get(a.id) : null, open = a ? this.w.runs.items(a.id) : [], said = a ? this.w.agents.messages(a.id, 30).filter(m => m.who === "owner" && m.text !== o.said).at(-1)?.text : ""; what = goal?.what || (open.length ? `Go on with what is open on your list, first: ${open[0]!.what}` : said || "") || (ask.who ? "" : o.last ?? ""); words = what; if (!what) return yes(a ? `What should ${a.name} do tonight?` : "What should get done tonight?"); }
        const it = this.add({ what, words, agent: a, fresh: ask.fresh, long: ask.long }), pc = it.place !== "here" ? this.pcLine(it) : "", ask1 = needsYes(what) ? " If it has to send, pay or delete something, that waits for your yes in the morning." : "";
        if (ask.good) { this.start("words"); this.touched = 0; return yes(`Good night. ${it.agent ? `${this.who(it)} is` : "A new agent is"} on it: ${low(line(what, 120))}. ${thinks ? `At ${this.oclock(this.hours.to)} you hear what came of it.` : "It can't begin yet, though: no AI is connected."}${pc}`); }
        return yes(`On for tonight: ${low(dot(line(what, 160)))} ${it.agent ? `${this.who(it)} does it` : "A new agent does it"}. ${this.begins()}${ask1}${pc}`);
      }
      case "list": {
        const s = this.shift, l = this.items(s ? "night=? and state<>'dropped'" : "state='listed'", ...(s ? [s.id] : [])); if (l.length) { const tell = (i: Item) => `${low(line(i.what, 90))} (${this.who(i)}${s ? `, ${i.state === "next" ? i.hold ? "waits" : "next" : i.state === "on" ? "at it" : i.state === "asks" ? "waits for you" : i.state === "done" ? "done" : "didn't work"}` : ""})`; return yes(`${words[l.length] ?? l.length} ${l.length === 1 ? "thing is" : "things are"} on for tonight: ${l.map(tell).join("; ")}.${s ? "" : ` ${l.length === 1 ? "It begins" : "They begin"} at ${this.oclock(this.hours.from)}, or when you say good night.`}`); }
        const f = this.offers(); if (f.length) { this.offeredAt = Date.now(); return yes(`Nothing is on for tonight yet. ${f.map(x => `${x.agent ? `${this.w.agents.get(x.agent)!.name} could` : "An agent could"} ${low(x.what.replace(/ your list/, " its list"))}, from ${x.where}: “${x.quote}”`).join(". Or: ")}. Shall I put ${f.length > 1 ? "both" : "that"} on?`); } return this.w.day.there ? null : yes("Nothing is on for tonight yet. Say something like “work on the shop tonight”.");
      }
      case "take": { const f = this.offers(); this.offeredAt = 0; if (!f.length) return null; for (const x of f) this.took(x.id, true); return yes(`${f.length > 1 ? "Both are" : "It's"} on for tonight. ${this.begins().replace(/^It begins/, f.length > 1 ? "They begin" : "It begins")}`); }
      case "drop": { const s = this.shift, l = this.items(s ? "night=? and state in ('next','on','asks')" : "state='listed'", ...(s ? [s.id] : [])), i = ask.which ? whichOf(ask.which, l.map(x => x.what)) : l.length - 1; if (!l.length) return yes("Nothing is on for tonight."); if (i < 0) return no(`I don't know which one. On the list: ${l.map(x => low(line(x.what, 60))).join("; ")}.`); this.drop(l[i]!.id); return yes(`Off the list: ${low(line(l[i]!.what, 120))}.`); }
      case "clear": { const s = this.shift, l = this.items(s ? "night=? and state in ('next','on','asks')" : "state='listed'", ...(s ? [s.id] : [])); for (const it of l) this.drop(it.id); if (s) { this.end("words", Date.now(), true); this.seen(s.id); } return yes(l.length ? "Nothing is on for tonight any more." : "Nothing is on for tonight."); }
      case "start": {
        if (ask.good) { const on = this.start("words"), n = on ? this.items("night=? and state in ('next','on')", this.shift!.id).length : 0; this.touched = 0; return yes(!n ? "Good night." : thinks ? `Good night. ${words[n] ?? n} ${n === 1 ? "thing is" : "things are"} on for tonight, and at ${this.clock(this.ends(this.shift!))} you hear what came of ${n === 1 ? "it" : "them"}.` : "Good night. The list can't begin yet, though: no AI is connected."); }
        if (this.on) return yes("The night shift is on already."); return yes(this.start("words") ? "The night shift is on. Nothing rings until the morning." : "Nothing is on the list yet. Say what should get done tonight.");
      }
      case "end": { const s = this.shift; if (!s && !ask.good) return yes("The night shift isn't on."); if (s && ask.good && Date.now() < this.ends(s) - 3 * HOUR) return yes(`It's ${this.clock(Date.now())}. The night shift goes on, and nothing needs you now. Say “end the night shift” to stop it.`); if (s) this.end("words", Date.now(), true); const r = this.report(); if (!r) return null; this.seen(r.id); return yes(`${ask.good ? "Good morning." : "The night shift is over."} ${this.tell(r)}`); }
      case "told": { const s = this.shift ?? this.last; if (!s) return yes("Nothing was on the list for last night, so nothing ran."); const r = this.report(s.id)!; if (s.ended) this.seen(s.id); return yes(`${s.ended ? "" : "So far: "}${this.tell(r)}`); }
      case "hours": { keep(["night:hours"], "Your night is as it was."); this.setHours(ask); const h = this.hours; return yes(`Your night is from ${this.oclock(h.from)} to ${this.oclock(h.to)} now.`); }
      case "share": keep(["night:share"], "The night uses as much as before."); this.setShare(ask.share); return yes(ask.share >= 100 ? "The night may use as much of your AI plan as it needs now." : `The night uses at most ${ask.share === 50 ? "half" : ask.share === 25 ? "a quarter" : `${ask.share} percent`} now, and the rest is there for you in the morning.`);
      case "awake": {
        const l = this.w.computers.nights().filter(c => !ask.which || (ask.which === "mac") === (c.os === "darwin")); if (!l.length) return no(this.w.computers.away()); const able = l.filter(c => c.can); if (!able.length) return no(`The program on ${l[0]!.name} is too old for that. It renews itself when it is there for a while.`);
        for (const c of able) this.setAwake(c.door, ask.on); const n = able.map(c => c.name).join(" and "); return yes(ask.on ? `${n} ${able.length > 1 ? "stay" : "stays"} awake at night while there is something to do and it is plugged in. The screen may go dark. A laptop that is shut sleeps all the same.` : `${n} may sleep at night again.`);
      }
    } } catch (e: any) { return no(e.message); }
  }
  private pcLine(it: Item): string { const l = this.w.computers.nights().filter(c => it.place === "computer" || (it.place === "mac") === (c.os === "darwin")); return !l.length ? ` ${this.w.computers.away().split(". ")[0]!.replace(/\.$/, "")}, so it waits until that computer is there.` : l.some(c => this.allowed.includes(c.door)) ? "" : ` ${l[0]!.name} has to stay awake for it: say “keep my computer awake at night” and it does while it's plugged in.`; }
  /** Read out, and what waits for a yes is asked right after it, one after the other. */
  private tell(r: Report): string { this.asking = Date.now(); const q = this.next(), more = r.waits.filter(w => !w.id); return [r.say, ...more.slice(0, 2).map(w => `${w.name} asks: ${dot(line(w.text, 160))}`), q].filter(Boolean).join(" "); }
  /** The next thing that waits, once the one before it was answered. Empty: that was all, or nobody is going through them. */
  next(): string { if (Date.now() - this.asking > 10 * MIN) return ""; const w = this.report()?.waits.find(x => x.id); if (!w) { const had = this.asking; this.asking = 0; return had && this.asked ? "That was all." : ""; } this.asking = Date.now(); this.asked = true; const text = `${w.name}: ${line(w.text, 200)}`; this.w.askNext(w.id!, text); return `${text}${/[?.!…]$/.test(text) ? "" : "?"} Yes or no?`; }
  private asked = false;
  /** In the talk with one agent: "go on with it tonight". */
  async here(a: Agent, text: string): Promise<boolean> {
    const x = nightHere(text, a); if (!x) return false; const id = this.w.agents.say(a.id, "owner", text); this.w.agents.read(id); const r = await this.answer(x, { task: null, said: text }); const say = (r?.say ?? "").replace(/^What should .+ do tonight\?$/, "What should I do tonight?").replace(new RegExp(` ${a.name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")} does it\\.`), " I do it."); this.w.agents.say(a.id, "agent", say); this.w.agents.see(a.id); this.w.emit({ type: "agents" }); return true;
  }

  // ---------- a phone or tablet, for the minutes it gets ----------
  private mark = () => `wingman-night://${randomBytes(9).toString("base64url")}`;
  /** An entry an agent may write, and no device is there to write it: it is written the next time one asks. The same one is kept once. */
  write(kind: "event" | "todo", args: Record<string, unknown>, agent: Agent | null): string {
    const p = PIECES[kind].safeParse(Object.fromEntries(Object.entries({ ...args, mark: this.mark() }).filter(([k, v]) => v !== undefined && k in PIECES[kind].shape))); if (!p.success) throw new Error("Say a title and a time for it."); const { mark, ...rest } = p.data as Record<string, any>, same = (this.db.prepare("select args from night_pieces where kind=? and done is null").all(kind) as { args: string }[]).some(r => { const { mark: _m, ...x } = JSON.parse(r.args); return JSON.stringify(x) === JSON.stringify(rest); }), when = Date.parse(rest.start ?? rest.due ?? ""); if (when && when < Date.now()) throw new Error("That time is over.");
    if (!same) this.db.prepare("insert into night_pieces(key,at,kind,args,until,agent) values(?,?,?,?,?,?)").run(mark, Date.now(), kind, JSON.stringify({ ...rest, mark }), Math.min(when || Infinity, Date.now() + 7 * DAY), agent?.id ?? null); return `No device of theirs is there right now. “${line(String(rest.title), 80)}” is kept, and their iPad or iPhone writes it in the next time Wingman runs on it. Don't add it again.`;
  }
  /** What there is for this device: a handful of pieces that fit into the seconds it has. */
  pieces(device: string, can: string[], secs = 120, now = Date.now()): { night: { on: boolean; until: number | null }; pieces: PieceOut[]; again: number } {
    const s = this.shift, slot = inNight(this.hours, now, this.tz), at = s ? this.ends(s) : slot?.to ?? 0, does = KINDS.filter(k => can.includes(k)), date = new Intl.DateTimeFormat("en-CA", { timeZone: this.tz }).format(at || now), put = (key: string, kind: PieceKind, args: object, until: number) => this.db.prepare("insert or ignore into night_pieces(key,at,kind,args,device,until) values(?,?,?,?,?,?)").run(key, now, kind, JSON.stringify(args), device, until);
    if (at && now < at + LATEST) {
      const from = clockBefore("00:00", at, this.tz), key = `day:${date}:${device}`; put(key, "day", { from: new Date(from).toISOString(), to: new Date(from + 36 * HOUR).toISOString() }, at + 6 * HOUR); // read once more when that was a while ago
      this.db.prepare("update night_pieces set done=null, given=null, tries=0 where key=? and got<?").run(key, now - 90 * MIN);
      const v = safe((this.db.prepare("select value from night_pieces where key=? and ok=1").get(key) as any)?.value), todos = ((v?.todos ?? []) as { title: string; due?: string | null }[]).slice(0, 60); if (todos.length >= 5) put(`sort:${date}:${device}`, "sort", { about: "Their open to-dos, for the day that begins", groups: [{ key: "today", means: "should be done today" }, { key: "soon", means: "this week is fine" }, { key: "later", means: "can wait, or is only an idea" }], items: todos.map((t, i) => ({ id: `t${i}`, text: `${line(t.title, 140)}${t.due ? ` (due ${t.due.slice(0, 10)})` : ""}` })) }, at + 2 * HOUR);
    }
    const night = s ?? this.last; if (night) { let sum = 0; for (const f of this.items("night=? and state='done'", night.id).flatMap(i => (safe(i.files) ?? []) as Did["files"])) { sum += f.size; if (sum <= 200e6) put(`file:${f.id}:${device}`, "file", { file: f.id, name: f.name, size: f.size, url: `/v1/files/${f.id}` }, now + 2 * DAY); } }
    // One that writes something stays with the device that took it first: another one would write it a second time before the first has told.
    const free = (this.db.prepare("select * from night_pieces where done is null and until>? and tries<4 and (device is null or device=?) and (given is null or given<?) order by id").all(now, device, now - 10 * MIN) as unknown as PieceRow[]).filter(p => does.includes(p.kind)).sort((a, b) => KINDS.indexOf(a.kind) - KINDS.indexOf(b.kind)), out: PieceOut[] = []; let left = Math.max(10, Math.min(600, secs));
    for (const p of free) { if (out.length >= 12 || out.length && TAKES[p.kind] > left) break; left -= TAKES[p.kind]; this.db.prepare("update night_pieces set device=?, given=?, tries=tries+1 where id=?").run(device, now, p.id); out.push({ id: p.id, do: p.kind, args: JSON.parse(p.args), secs: TAKES[p.kind], until: p.until }); }
    // Near the morning once more, so that the day is read fresh. Else when the next night has begun.
    const again = free.length > out.length ? now + MIN : at && now < at - 2 * HOUR ? Math.min(now + 2 * HOUR, at - 90 * MIN) : at && now < at ? now + 30 * MIN : clockAfter(this.hours.from, now, this.tz) + HOUR; return { night: { on: !!s, until: at || null }, pieces: out, again };
  }
  /** What became of them. Telling the same twice changes nothing. */
  did(device: string, list: { id: number; ok: boolean; value?: unknown; error?: string; left?: boolean }[], now = Date.now()): { id: number; ok: boolean; why?: string }[] {
    const s = this.shift ?? this.last, name = device === "iphone" ? "iPhone" : device === "ipad" ? "iPad" : device, clean = (t: unknown) => { const x = String(t ?? ""), r = scan(x); return r.flagged ? "something with odd words in its name" : redact(r.text); };
    return list.map(x => {
      const p = this.db.prepare("select * from night_pieces where id=?").get(x.id) as unknown as PieceRow | undefined; if (!p || p.device !== device) return { id: x.id, ok: false, why: "That piece isn't yours." }; if (p.done) return { id: x.id, ok: !!p.ok };
      const fail = (why: string) => { const over = p.tries >= 3; this.db.prepare("update night_pieces set given=null, error=?, done=? where id=?").run(redact(why).slice(0, 200), over ? now : null, p.id); if (over && s && /^(?:event|todo)$/.test(p.kind)) this.log(s.id, name, `Couldn't write “${line(JSON.parse(p.args).title, 60)}”: ${line(why, 80)}`, now); return { id: x.id, ok: false, why }; };
      if (x.left) { this.db.prepare("update night_pieces set given=null, tries=max(0,tries-1) where id=?").run(p.id); return { id: x.id, ok: true }; } if (!x.ok) return fail(x.error?.trim() || "It didn't say why."); // iPadOS took the time away: no fault of it
      const v = BACK[p.kind].safeParse(x.value), args = JSON.parse(p.args); if (!v.success) return fail("That wasn't readable."); let keep: any = v.data;
      if (p.kind === "day") { keep = { events: keep.events.map((e: any) => ({ ...e, title: clean(e.title), ...(e.place ? { place: clean(e.place) } : {}) })), todos: keep.todos.map((t: any) => ({ ...t, title: clean(t.title), ...(t.list ? { list: clean(t.list) } : {}) })) }; this.w.sawDay([...keep.events, ...keep.todos]); }
      if (p.kind === "sort") { const keys = new Set(args.groups.map((g: any) => g.key)), ids = new Map(args.items.map((i: any) => [i.id, i.text])); keep = { groups: Object.fromEntries(Object.entries(keep.groups).filter(([id, g]) => ids.has(id) && keys.has(g))) }; if (!Object.keys(keep.groups).length) return fail("None of it could be sorted."); }
      if (p.kind === "file" && keep.size !== args.size) return fail("The file didn't arrive whole.");
      this.db.prepare("update night_pieces set done=?, got=?, ok=1, value=?, error=null where id=?").run(now, now, JSON.stringify(keep), p.id);
      if (s) this.log(s.id, name, p.kind === "day" ? `Read your day at ${this.clock(now)}` : p.kind === "sort" ? "Sorted your to-dos by what is for today" : p.kind === "file" ? `Fetched ${line(args.name, 60)}` : `${keep.new ? "Wrote" : "Had already"} “${line(args.title, 60)}” ${p.kind === "event" ? "into your calendar" : "on your list"}`, now); this.changed(); return { id: x.id, ok: true };
    });
  }
  private readDay(at: number): { events: { title: string; start: string; end?: string | null; place?: string | null; all_day?: boolean }[]; todos: { title: string }[]; key: string } | null { const r = this.db.prepare("select key, value from night_pieces where kind='day' and ok=1 and got>? and got<=? order by got desc limit 1").get(at - 14 * HOUR, at + 6 * HOUR) as { key: string; value: string } | undefined, v = safe(r?.value); return v ? { ...v, key: r!.key } : null; }
  /** Their calendar as the device read it in the night, for when it isn't there in the morning. */
  calendar(from: number, to: number): DayEvent[] | null { const v = this.readDay(from); return v ? v.events.filter(e => { const t = Date.parse(e.start); return t >= from - HOUR && t < to; }).map(e => ({ title: e.title, start: e.start, ...(e.end ? { end: e.end } : {}), ...(e.place ? { place: e.place } : {}) })) : null; }
  private dayOf(at: number): Report["day"] { const v = this.readDay(at); if (!v) return null; const g = safe((this.db.prepare("select value from night_pieces where key=? and ok=1").get(v.key.replace(/^day:/, "sort:")) as any)?.value)?.groups as Record<string, string> | undefined, end = clockAfter("00:00", at, this.tz); return { events: v.events.filter(e => Date.parse(e.start) < end && Date.parse(e.end ?? e.start) >= at).slice(0, 6).map(e => ({ title: e.title, start: e.start })), first: g ? v.todos.filter((_t, i) => g[`t${i}`] === "today").map(t => t.title).slice(0, 5) : [] }; }

  // ---------- for the pages ----------
  private view1(it: Item) { const a = it.agent ? this.w.agents.byId(it.agent) : null, live = it.state === "on" && a ? this.w.agentView(a) : null; return { id: it.id, what: it.what, agent: a?.active ? a.slug : null, name: this.name(it), place: it.place, long: !!it.long, state: it.state, hold: it.hold, step: live?.step ?? null, yes: needsYes(it.what), rounds: it.rounds, at: it.at }; }
  view(now = Date.now()) {
    const s = this.shift, l = s ? this.items("night=? and state<>'dropped'", s.id) : this.items("state='listed'"), last = this.last, there = this.w.computers.nights(), doors = this.w.doors.list().filter(d => d.kind === "helper" && !there.some(c => c.door === d.id)), b = s ? this.room(s, now) : null;
    return { on: !!s, paused: this.w.paused, hours: this.hours, share: this.share, began: s?.began ?? null, ends: s ? this.ends(s) : null, starts: s ? null : this.starts(now), items: l.map(i => this.view1(i)), offers: s ? [] : this.offers(now),
      computers: [...there.map(c => ({ door: c.door, name: c.name, here: true, can: c.can, allowed: this.allowed.includes(c.door), awake: this.stays.get(c.door)?.awake ?? false, plugged: this.stays.get(c.door)?.plugged ?? null })), ...doors.map(d => ({ door: d.id, name: d.name, here: false, can: true, allowed: this.allowed.includes(d.id), awake: false, plugged: null }))],
      usage: b ? { known: b.known, full: !b.ok, until: b.until } : null, last: last ? { id: last.id, seen: !!last.seen } : null };
  }
  /** For the home page: a line, and nothing while there is nothing. */
  brief() { const s = this.shift, last = s ? null : this.last, n = s ? this.items("night=? and state in ('next','on','asks')", s.id).length : this.items("state='listed'").length, morning = !!s && Date.now() >= this.ends(s); return { on: !!s, listed: n, report: morning || last && !last.seen ? (r => r ? { id: r.id, say: r.short.split("\n")[0]!, done: r.done.length, waits: r.waits.length } : null)(this.report((s ?? last)!.id)) : null }; }
}

// ---------- the addresses ----------
const Add = z.object({ what: z.string().trim().min(4).max(600), agent: z.string().max(60).nullable().optional(), long: z.boolean().optional() }).strict(), Set_ = z.object({ from: z.string().max(5).optional(), to: z.string().max(5).optional(), share: z.number().int().min(5).max(100).optional(), awake: z.object({ door: z.number().int(), on: z.boolean() }).strict().optional() }).strict();
const Told = z.object({ device: z.string().max(24).optional(), done: z.array(z.object({ id: z.number().int(), ok: z.boolean(), value: z.unknown().optional(), error: z.string().max(400).optional(), left: z.boolean().optional() }).strict()).max(40), can: z.array(z.string().max(20)).max(20).optional(), secs: z.number().min(1).max(3600).optional() }).strict();
/** GET and POST /v1/night and below it. The caller has seen to it that it is them. */
export async function nightRoutes(w: Wingman, req: IncomingMessage, res: ServerResponse, url: URL, body: () => Promise<string>): Promise<void> {
  const say = (code: number, o: unknown) => { res.writeHead(code, { "content-type": "application/json", "cache-control": "no-store" }); res.end(JSON.stringify(o)); }, n = w.night, p = url.pathname.slice("/v1/night".length), get = req.method === "GET", post = req.method === "POST", dev = (v: unknown) => { const t = String(v ?? "ipad").toLowerCase(); return /^[a-z0-9][a-z0-9-]{0,23}$/.test(t) ? t : "ipad"; };
  try {
    const b = post || req.method === "PATCH" ? JSON.parse((await body()) || "{}") : {}, bad = (t: string) => say(400, { error: t }); let m: RegExpMatchArray | null;
    if (!p && get) return say(200, n.view()); if (!p && post) { const r = Add.safeParse(b); if (!r.success) return bad("Say what should get done tonight."); const a = r.data.agent ? w.agents.get(r.data.agent) : null; if (r.data.agent && !a) return say(404, { error: "That agent is gone." }); n.add({ what: r.data.what, agent: a, fresh: r.data.agent === null, long: r.data.long ?? /\ball night\b/i.test(r.data.what) }); return say(200, n.view()); }
    if (p === "/start" && post) { if (!n.start("words")) return bad("Nothing is on the list yet."); return say(200, n.view()); } if (p === "/end" && post) { n.end("words", Date.now(), true); return say(200, n.view()); } if (p === "/up" && post) { n.touch(); return say(200, { ok: true, on: n.on }); }
    if (p === "/settings" && post) { const r = Set_.safeParse(b); if (!r.success) return bad("Check what you changed."); if (r.data.from || r.data.to) n.setHours(r.data); if (r.data.share) n.setShare(r.data.share); if (r.data.awake) n.setAwake(r.data.awake.door, r.data.awake.on); return say(200, n.view()); }
    if (p === "/report" && get) { const r = n.report(Number(url.searchParams.get("id")) || undefined); return r ? say(200, r) : say(404, { error: "There was no night shift yet." }); }
    if ((m = p.match(/^\/report\/(\d+)\/seen$/)) && post) { n.seen(Number(m[1])); return say(200, { ok: true }); } if ((m = p.match(/^\/offers\/([a-z]\d+)$/)) && post) { n.took(m[1]!, b.ok === true); return say(200, n.view()); }
    if (p === "/device" && get) { const q = url.searchParams; return say(200, n.pieces(dev(q.get("device")), (q.get("can") ?? "").split(",").map(x => x.trim()).filter(Boolean), Number(q.get("secs")) || 120)); }
    if (p === "/device" && post) { const r = Told.safeParse(b); if (!r.success) return bad("Say what became of each: done: [{ id, ok, value }]."); const d = dev(r.data.device), done = n.did(d, r.data.done as Parameters<Night["did"]>[1]); return say(200, { done, ...(r.data.can ? n.pieces(d, r.data.can, r.data.secs) : {}) }); }
    if ((m = p.match(/^\/(\d+)(\/again)?$/))) { const id = Number(m[1]); if (m[2] && post) n.again(id); else if (!m[2] && req.method === "DELETE") n.drop(id); else if (!m[2] && req.method === "PATCH") n.give(id, typeof b.agent === "string" ? b.agent : null); else return say(405, { error: "not that way" }); return say(200, n.view()); }
    return say(404, { error: "not found" });
  } catch (e: any) { return say(400, { error: e instanceof SyntaxError ? "That wasn't readable." : e.message }); }
}
