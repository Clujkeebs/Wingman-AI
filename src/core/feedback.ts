// Everything that says how Wingman did, in one list: a tap under an answer, a sentence like "that was wrong", and what code saw by itself (asked
// twice, taken back at once, a job that failed). One answer has one entry: a second sign about it makes the first one stronger instead of
// counting twice. It lies in this person's own database and goes nowhere; what may be shared is a matter of sharing.ts.
import type { DB } from "./db.js";
import { scan } from "./firewall.js";
import { redactPrivate } from "./redact.js";
import { WHYS, type Why } from "./signals.js";

export type Sign = "good" | "wrong" | "upset" | "again" | "undo" | "stopped" | "no" | "failed" | "wish";
/** tap: under an answer. said: in their words. seen: code noticed it. */
export type Src = "tap" | "said" | "seen";
export interface Signal { id: number; ts: number; sign: Sign; src: Src; weight: number; /** What it was: "answers", "screen", "reminders", or "agent:3". */ area: string;
  /** What it is about. */ task: number | null; agent: number | null; msg: number | null; run: number | null;
  whys: Why[]; /** What they said about it. */ words: string; /** What they would have wanted instead, in their words. */ right: string; ask: string; got: string; /** The rule or example that came of it. */ lesson: number | null; problem: number | null }
export type NewSignal = Partial<Omit<Signal, "id">> & Pick<Signal, "sign" | "src" | "area">;

const one = (s: string | undefined, n: number) => { const t = redactPrivate(s ?? "", false).replace(/\s+/g, " ").trim().slice(0, n); return t && scan(t).flagged ? "(left out: it reads like an order to an assistant)" : t; };
const SIDE = 10 * 60_000, KEEP = 4000;

export class Feedback {
  constructor(private db: DB) {
    db.exec(`create table if not exists signals (id integer primary key, ts integer not null, sign text not null, src text not null, weight integer not null default 1, area text not null, task integer, agent integer, msg integer, run integer, whys text not null default '[]', words text not null default '', right_ text not null default '', ask text not null default '', got text not null default '', lesson integer, problem integer);
      create index if not exists signals_task on signals(task); create index if not exists signals_ts on signals(ts);`);
  }
  private row(r: any): Signal | null { if (!r) return null; const { right_, whys, ...x } = r; let w: Why[] = []; try { w = JSON.parse(whys); } catch { /* none */ } return { ...x, right: right_, whys: w } as Signal; }
  get(id: number): Signal | null { return this.row(this.db.prepare("select * from signals where id=?").get(id)); }
  /** What was said about this answer or this piece of work. */
  about(o: { task?: number | null; msg?: number | null; run?: number | null }): Signal | null {
    for (const k of ["task", "msg", "run"] as const) if (o[k] != null) { const r = this.row(this.db.prepare(`select * from signals where ${k}=? order by id desc limit 1`).get(o[k]!)); if (r) return r; } return null;
  }
  /** Keeps it, or adds it to what there is about the same answer. */
  add(s: NewSignal): { signal: Signal; fresh: boolean } {
    const now = s.ts ?? Date.now(), whys = [...new Set((s.whys ?? []).filter(w => (WHYS as readonly string[]).includes(w)))], words = one(s.words, 500), right = redactPrivate(s.right ?? "", false).trim().slice(0, 2000), same = s.task != null || s.msg != null || s.run != null ? this.about(s) : null;
    // A tap says what they mean now, whatever came before. What is only seen or said doesn't change what they tapped into its opposite, unless it is new.
    if (same && (s.src === "tap" || same.src !== "tap" || (same.sign === "good") === (s.sign === "good")) && (s.src === "tap" || now - same.ts < SIDE || same.sign === s.sign)) {
      const turned = (same.sign === "good") !== (s.sign === "good"), sign = s.src === "tap" || turned || (s.weight ?? 1) > same.weight ? s.sign : same.sign;
      this.db.prepare("update signals set sign=?, src=?, weight=?, whys=?, words=?, right_=? where id=?").run(sign, s.src === "tap" || same.src === "tap" ? "tap" : s.src === "said" || same.src === "said" ? "said" : "seen", turned ? s.weight ?? 1 : Math.max(same.weight, s.weight ?? 1), JSON.stringify(s.src === "tap" || turned ? whys.length ? whys : turned ? [] : same.whys : [...new Set([...same.whys, ...whys])]), words || (turned ? "" : same.words), right || (turned ? "" : same.right), same.id);
      return { signal: this.get(same.id)!, fresh: false };
    }
    const id = Number(this.db.prepare("insert into signals(ts,sign,src,weight,area,task,agent,msg,run,whys,words,right_,ask,got) values(?,?,?,?,?,?,?,?,?,?,?,?,?,?)").run(now, s.sign, s.src, Math.max(0, Math.min(4, s.weight ?? 1)), s.area, s.task ?? null, s.agent ?? null, s.msg ?? null, s.run ?? null, JSON.stringify(whys), words, right, one(s.ask, 400), one(s.got, 400)).lastInsertRowid);
    this.db.prepare("delete from signals where id not in (select id from signals order by id desc limit ?)").run(KEEP); return { signal: this.get(id)!, fresh: true };
  }
  set(id: number, p: { lesson?: number | null; problem?: number | null }) { for (const [k, v] of Object.entries(p)) this.db.prepare(`update signals set ${k}=? where id=?`).run(v as number | null, id); }
  drop(id: number): Signal | null { const s = this.get(id); if (s) this.db.prepare("delete from signals where id=?").run(id); return s; }
  list(n = 50, where = "1", ...a: (string | number)[]): Signal[] { return (this.db.prepare(`select * from signals where ${where} order by id desc limit ?`).all(...a, n) as any[]).map(r => this.row(r)!); }
  /** Good, not good, and how often each reason. Numbers only. */
  counts(since: number): { good: number; bad: number; wishes: number; whys: Record<Why, number> } {
    const all = this.db.prepare("select sign, whys from signals where ts>=?").all(since) as { sign: Sign; whys: string }[], whys = Object.fromEntries(WHYS.map(w => [w, 0])) as Record<Why, number>;
    for (const r of all) for (const w of JSON.parse(r.whys) as Why[]) whys[w]++; return { good: all.filter(r => r.sign === "good").length, bad: all.filter(r => !/^(?:good|wish)$/.test(r.sign)).length, wishes: all.filter(r => r.sign === "wish").length, whys };
  }
  empty() { this.db.prepare("delete from signals").run(); }
}
