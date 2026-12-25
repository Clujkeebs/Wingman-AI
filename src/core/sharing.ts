// What is learned from is theirs to decide. Without a yes nothing leaves this person's own database: that is checked here, where a line is
// written, and once more where it arrives. What is shared is a full list, not a stream: the server holds exactly the lines this list has now,
// so taking one back takes it away there too.
import { randomBytes } from "node:crypto";
import type { DB } from "./db.js";
import { clean, theirs } from "./nameless.js";
import { flat, WHYS, type Why } from "./signals.js";

/** feedback: how it did, without names, for a better Wingman for everybody. examples: what was asked and what was right, for Wingman's own small model. */
export type Level = "feedback" | "examples";
export const LEVELS: Level[] = ["feedback", "examples"];
/** The words they say yes to have a number. When those words come to mean more than before, it goes up, and every old yes is over. */
export const PAPER = 1;
const SIGNS = ["good", "wrong", "upset", "again", "undo", "stopped", "no", "failed", "wish"] as const, AREAS = /^(?:answers|screen|reminders|music|mail|files|computer|agents|device)$/;
export type Body = { sign: typeof SIGNS[number]; area: string; whys: Why[]; words: string } | { said: string; right: string; by: "them" | "code" };
/** One line, as it lies there. `yes`: the day they agreed to it. */
export interface Line { id: string; level: Level; day: string; yes: string; body: Body }
export const dayOf = (t: number) => new Date(t).toISOString().slice(0, 10);
export const DAY_RE = /^20\d\d-\d\d-\d\d$/;
const DAY = DAY_RE, ID = /^[0-9a-f]{16}$/, MOST = 1000;

/** What Wingman Mini can be told to do, and the fields of each. Nothing about the calendar, reminders or people is among them. */
const DOES: Record<string, string[]> = { say: ["text"], alarm: ["when", "title"], alarms: [], music: ["turn", "what"], dial: ["what", "to"], open: ["what"], find: ["what"], pass: ["why"] };
const TURNS: Record<string, RegExp> = { "music.turn": /^(?:play|pause|next|back)$/, "dial.what": /^(?:volume|brightness|light)$/, "dial.to": /^(?:up|down|on|off|max|\d{1,3})$/, "pass.why": /^(?:web|person|screen|files|hard|other)$/, "alarm.title": /^$/ };
/** Is that a right answer as the small model writes it, in words they said? */
function rightOf(said: string, right: string, by: string): string | null {
  let o: any; try { o = JSON.parse(right); } catch { return null; } const fields = o && typeof o === "object" && !Array.isArray(o) ? DOES[o.do] : undefined; if (!fields || Object.keys(o).some(k => k !== "do" && !fields.includes(k)) || fields.some(k => typeof o[k] !== "string")) return null;
  // What an AI of somebody else wrote is never in it: an answer in words is theirs, everything else comes from code.
  if ((o.do === "say") !== (by === "them")) return null; const words = flat(said).split(/[^\p{L}\p{N}]+/u);
  for (const k of fields) { const v = o[k] as string, re = TURNS[`${o.do}.${k}`]; if (re ? !re.test(v) : o.do === "say" ? !(v.trim().length > 1 && v.length <= 500 && plain(v)) : !(v.length <= 80 && flat(v).split(/[^\p{L}\p{N}]+/u).filter(Boolean).every(w => words.includes(w)))) return null; }
  return JSON.stringify(Object.fromEntries(["do", ...fields].map(k => [k, o[k]])));
}
/** Nothing had to be cut, and nothing in it belongs to somebody. */
const plain = (s: string) => { const c = clean(s); return !!c && !c.cut && !theirs(s); };
/** The gate. What comes out may lie in the shared list; null may not. Going through it twice changes nothing. */
export function fit(level: Level, b: any): Body | null {
  if (!b || typeof b !== "object") return null;
  if (level === "examples") {
    const said = typeof b.said === "string" ? b.said.replace(/\s+/g, " ").trim() : ""; if (said.length < 2 || said.length > 160 || !/^(?:them|code)$/.test(b.by) || !plain(said)) return null;
    const right = rightOf(said, String(b.right ?? ""), b.by); return right ? { said, right, by: b.by } : null;
  }
  if (!SIGNS.includes(b.sign) || !AREAS.test(String(b.area))) return null; const words = typeof b.words === "string" && b.words.trim() ? clean(b.words) : { text: "" }, whys = (Array.isArray(b.whys) ? b.whys : []).filter((w: any) => WHYS.includes(w));
  // Words that can't be used are left out; how it did still counts. A wish without its words is nothing.
  if (b.sign === "wish" && !words?.text) return null; return { sign: b.sign, area: b.area, whys: [...new Set(whys)] as Why[], words: words?.text.slice(0, 300) ?? "" };
}

const AREA: Record<string, string> = { answers: "an answer", screen: "something on the screen", reminders: "a reminder", music: "music or sound", mail: "mail", files: "files", computer: "the computer", agents: "an agent’s work", device: "an answer on the device" }, WHY: Record<Why, string> = { wrong: "wrong", long: "too long", undone: "didn’t do it", other: "not what was asked", slow: "slow" };
const SAYS: Record<string, string> = { good: "Good", wrong: "Not good", upset: "Annoyed", again: "Asked twice", undo: "Taken back", stopped: "Stopped", no: "Said no", failed: "Failed", wish: "A wish" };
/** One line as they read it. All of what is stored is in it, besides the number and the two days. */
export function tells(l: Pick<Line, "body">): { what: string; words: string } {
  const b = l.body; if ("said" in b) { const o = JSON.parse(b.right), t = o.do === "say" ? o.text : Object.entries(o).filter(([k, v]) => k !== "do" && v).map(([, v]) => v).join(", "); return { what: `You said “${b.said}”`, words: o.do === "say" ? `Right would be: “${t}”` : `Right was: ${o.do}${t ? ` (${t})` : ""}` }; }
  return { what: b.sign === "wish" ? "A wish" : `${SAYS[b.sign]}: ${AREA[b.area] ?? b.area}${b.whys.length ? `, ${b.whys.map(w => WHY[w]).join(", ")}` : ""}`, words: b.words };
}

// ---------- their side ----------
export class Sharing {
  constructor(private db: DB) {
    db.exec(`create table if not exists consents (id integer primary key, ts integer not null, level text not null, agreed integer not null, paper integer not null);
      create table if not exists shares (id text primary key, ts integer not null, level text not null, day text not null, yes text not null, body text not null, signal integer, there integer not null default 0);`);
  }
  /** When they said yes to that, to the words as they are now. Null: they didn't. */
  on(level: Level): number | null { const r = this.db.prepare("select ts, agreed, paper from consents where level=? order by id desc limit 1").get(level) as any; return r?.agreed && Number(r.paper) === PAPER ? Number(r.ts) : null; }
  view(): Record<Level, number | null> { return { feedback: this.on("feedback"), examples: this.on("examples") }; }
  history(): { ts: number; level: Level; agreed: number; paper: number }[] { return this.db.prepare("select ts, level, agreed, paper from consents order by id").all() as any; }
  /** `paper`: the number of the words they read. */
  agree(level: Level, paper: number, now = Date.now()) { if (!LEVELS.includes(level)) throw new Error("There is no such choice."); if (paper !== PAPER) throw new Error("What this means has changed. Read it once more, then decide."); if (!this.on(level)) this.db.prepare("insert into consents(ts,level,agreed,paper) values(?,?,1,?)").run(now, level, PAPER); }
  /** Off: what was shared under it is taken back with it. */
  stop(level: Level, now = Date.now()): number { if (this.on(level)) this.db.prepare("insert into consents(ts,level,agreed,paper) values(?,?,0,?)").run(now, level, PAPER); return this.gone("level=?", level); }
  private gone(where: string, ...a: (string | number)[]): number { const n = Number(this.db.prepare(`delete from shares where ${where}`).run(...a).changes); if (n) this.touch(); return n; }
  /** Something changed that the server has to hear. */
  dirty = true; private n = 0; private touch() { this.dirty = true; this.n++; }
  /** Nothing without a yes, nothing from before it, and nothing the gate refuses. The number of the line, or null. */
  add(level: Level, body: unknown, signal: number | null, at = Date.now()): string | null {
    const yes = this.on(level); if (yes === null || at < yes) return null; if (signal != null) this.gone("signal=? and level=?", signal, level); const b = fit(level, body); if (!b) return null;
    const id = randomBytes(8).toString("hex"); this.db.prepare("insert into shares(id,ts,level,day,yes,body,signal) values(?,?,?,?,?,?,?)").run(id, at, level, dayOf(at), dayOf(yes), JSON.stringify(b), signal);
    this.db.prepare("delete from shares where id not in (select id from shares order by ts desc, rowid desc limit ?)").run(MOST); this.touch(); return id;
  }
  /** The feedback behind it was changed or deleted. */
  without(signal: number) { this.gone("signal=?", signal); }
  back(ids: string[] | "all"): number { return ids === "all" ? this.gone("1") : ids.reduce((n, id) => n + this.gone("id=?", id), 0); }
  /** Every line, newest first, exactly as the server has it or is about to get it. */
  list(): (Line & { there: boolean; signal: number | null })[] { return (this.db.prepare("select * from shares order by ts desc, rowid desc").all() as any[]).map(r => ({ id: r.id, level: r.level, day: r.day, yes: r.yes, body: JSON.parse(r.body), there: !!r.there, signal: r.signal ?? null })); }
  /** What the server should have now. A yes that is over takes everything of it along, also when the words changed meanwhile. */
  set(): { lines: Line[]; n: number } { for (const l of LEVELS) if (this.on(l) === null) this.gone("level=?", l); return { n: this.n, lines: this.list().map(({ there: _t, signal: _s, ...l }) => l) }; }
  /** The server says which ones it has. One it refuses isn't shared, so it doesn't stand here either. */
  landed(n: number, kept: string[]) { const has = new Set(kept); if (n !== this.n) return; for (const r of this.db.prepare("select id from shares").all() as { id: string }[]) if (has.has(r.id)) this.db.prepare("update shares set there=1 where id=?").run(r.id); else this.db.prepare("delete from shares where id=?").run(r.id); this.dirty = false; }
}

// ---------- the server's side ----------
/** Where the lines of everybody lie who said yes. Person 0 is the owner. Which person a line is from is kept only so that it can be taken back, and is
 *  shown to nobody. */
export class Pool {
  constructor(private db: DB) { db.exec("create table if not exists pool (id text not null, person integer not null, at integer not null, level text not null, day text not null, yes text not null, body text not null, problem integer, told integer not null default 0, primary key (person, id))"); }
  /** Their whole list as it is now: what isn't in it any more goes. Whatever arrives is checked as if a stranger had written it. */
  take(person: number, lines: unknown, on: { added?: (l: Line) => number | null; gone?: (problem: number | null) => void } = {}): string[] {
    const today = dayOf(Date.now() + 86_400_000), good = new Map<string, Line>();
    for (const l of (Array.isArray(lines) ? lines : []).slice(0, MOST) as any[]) { if (!l || !ID.test(l.id) || !LEVELS.includes(l.level) || !DAY.test(l.day) || !DAY.test(l.yes) || l.yes > l.day || l.day > today) continue; const b = fit(l.level, l.body); if (!b || JSON.stringify(b) !== JSON.stringify(l.body)) continue; good.set(l.id, { id: l.id, level: l.level, day: l.day, yes: l.yes, body: b }); }
    const had = new Map((this.db.prepare("select id, body, problem from pool where person=?").all(person) as any[]).map(r => [String(r.id), r]));
    for (const [id, r] of had) if (!good.has(id) || JSON.stringify(good.get(id)!.body) !== r.body) { this.db.prepare("delete from pool where person=? and id=?").run(person, id); had.delete(id); on.gone?.(r.problem ?? null); }
    for (const l of good.values()) if (!had.has(l.id)) { this.db.prepare("insert into pool(id,person,at,level,day,yes,body) values(?,?,?,?,?,?,?)").run(l.id, person, Date.now(), l.level, l.day, l.yes, JSON.stringify(l.body)); const p = l.level === "feedback" ? on.added?.(l) ?? null : null; if (p !== null) this.db.prepare("update pool set problem=? where person=? and id=?").run(p, person, l.id); }
    return [...good.keys()];
  }
  /** Somebody left, or was removed: nothing of theirs stays. */
  gone(person: number, on: (problem: number | null) => void = () => {}) { for (const r of this.db.prepare("select problem from pool where person=?").all(person) as any[]) on(r.problem ?? null); this.db.prepare("delete from pool where person=?").run(person); }
  lines(level: Level): Line[] { return (this.db.prepare("select id, level, day, yes, body from pool where level=?").all(level) as any[]).map(r => ({ ...r, body: JSON.parse(r.body) })); }
  counts(): Record<Level, number> & { people: number } { const n = (l: Level) => Number((this.db.prepare("select count(*) n from pool where level=?").get(l) as any).n); return { feedback: n("feedback"), examples: n("examples"), people: Number((this.db.prepare("select count(distinct person) n from pool").get() as any).n) }; }
  /** How many people are behind a problem. */
  behind(problem: number): number { return Number((this.db.prepare("select count(distinct person) n from pool where problem=?").get(problem) as any).n); }
  /** The lines of theirs behind it that nobody told them about yet. */
  untold(person: number, problem: number): string[] { const l = (this.db.prepare("select id from pool where person=? and problem=? and told=0").all(person, problem) as any[]).map(r => String(r.id)); this.db.prepare("update pool set told=1 where person=? and problem=?").run(person, problem); return l; }
}
