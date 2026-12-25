// Many signs, few causes. Signs of the same kind at the same place become one problem: how often, how bad, the newest example, and what came of it.
// A problem that comes back after it was solved is open again, with its history.
import type { DB } from "./db.js";
import type { Signal } from "./feedback.js";
import { flat, type Why } from "./signals.js";

/** new: nobody did anything yet. working: a change is being made. shipped: the change is on its way. solved. away: put aside by the owner. */
export type State = "new" | "working" | "shipped" | "solved" | "away";
export interface Problem { id: number; key: string; title: string; area: string; kind: "trouble" | "wish"; /** own: this person's. shared: what others on this server chose to share. */ src: "own" | "shared"; state: State; made: number; last: number; times: number; weight: number;
  /** The newest example. */ ask: string; words: string; got: string; /** What came of it, one sentence. */ came: string; sha: string; shipped: number | null; solved: number | null; /** How often it came back after it was solved. */ back: number; /** When a change of Wingman's own code was last tried for it. */ tried: number | null }

const WHY: Record<Why, string> = { wrong: "Answers that are wrong", long: "Answers that are too long", undone: "Says it’s done, but nothing happened", other: "Does something else than what was asked", slow: "Takes too long" };
const AREA: Record<string, string> = { answers: "", screen: " on the screen", reminders: " with reminders", music: " with music and sound", mail: " with mail", files: " with files", computer: " on the computer", agents: " by agents" };
/** An error as the cause it stands for: without the numbers, names and addresses in it. */
export const cause = (error: string) => flat(error).replace(/https?:\S+/g, "").replace(/["“”'][^"“”']{1,80}["“”']/g, "…").replace(/[\d#]+/g, "#").replace(/[^\p{L}#… ]+/gu, " ").replace(/\s+/g, " ").trim().split(" ").slice(0, 9).join(" ");
const stems = (s: string) => new Set((flat(s).match(/[\p{L}\p{N}]{3,}/gu) ?? []).map(w => w.slice(0, 5)).filter(w => !/^(?:you|the|and|for|that|this|with|when|could|would|from|your|mein|dass|und|que|para|les|des)$/.test(w)));
const alike = (a: string, b: string) => { const x = stems(a), y = stems(b), n = [...x].filter(w => y.has(w)).length; return n ? n / Math.max(x.size, y.size) : 0; };
const short = (s: string, n: number) => { const t = s.replace(/\s+/g, " ").trim(); return t.length > n ? `${t.slice(0, n).replace(/\s+\S*$/, "")}…` : t; };

export class Problems {
  constructor(private db: DB) {
    db.exec(`create table if not exists problems (id integer primary key, key text not null, title text not null, area text not null, kind text not null, src text not null default 'own', state text not null default 'new', made integer not null, last integer not null, times integer not null default 0, weight integer not null default 0, ask text not null default '', words text not null default '', got text not null default '', came text not null default '', sha text not null default '', shipped integer, solved integer, back integer not null default 0, tried integer);
      create unique index if not exists problems_key on problems(src, key);`);
  }
  get(id: number): Problem | null { return (this.db.prepare("select * from problems where id=?").get(id) as unknown as Problem | undefined) ?? null; }
  /** Open ones first, the worst on top; wishes after trouble. */
  list(o: { src?: "own" | "shared"; state?: State[]; n?: number } = {}): Problem[] {
    const all = this.db.prepare("select * from problems order by last desc limit 600").all() as unknown as Problem[], rank: Record<State, number> = { new: 0, working: 1, shipped: 2, solved: 3, away: 4 };
    return all.filter(p => (!o.src || p.src === o.src) && (!o.state || o.state.includes(p.state))).sort((a, b) => rank[a.state] - rank[b.state] || Number(a.kind === "wish") - Number(b.kind === "wish") || b.weight - a.weight || b.last - a.last).slice(0, o.n ?? 100);
  }
  /** "a little", "annoying", "bad": from how strong the signs were and how many. */
  static bad(p: Problem): "little" | "annoying" | "bad" { return p.weight >= 9 ? "bad" : p.weight >= 4 ? "annoying" : "little"; }
  /** Which problem a sign belongs to, and what that is called. Null: it is no problem. */
  static of(s: Pick<Signal, "sign" | "whys" | "area" | "words" | "got">): { key: string; title: string; kind: "trouble" | "wish" } | null {
    if (s.sign === "good") return null; const area = s.area.startsWith("agent:") ? "agents" : s.area, where = AREA[area] ?? ` in ${area}`; if (s.sign === "wish") return { key: `wish:${[...stems(s.words)].sort().join("-").slice(0, 80)}`, title: short(s.words, 90).replace(/^./u, c => c.toUpperCase()), kind: "wish" };
    if (s.sign === "failed") { const c = cause(s.got); return { key: `${area}:failed:${c}`, title: `${area === "agents" ? "An agent stopped" : `Fails${where}`}: ${short(s.got.replace(/^(?:that failed|error|failed): */i, "").replace(/^./u, x => x.toLowerCase()) || "no reason given", 80)}`, kind: "trouble" }; }
    if (s.whys.length) return { key: `${area}:${s.whys[0]}`, title: WHY[s.whys[0]!] + where, kind: "trouble" };
    const t = { again: "Has to be asked twice", undo: "Taken back right after it was done", stopped: "Stopped right after it began", no: "Asks for things they don’t want", upset: "They were annoyed", wrong: "Not good, without a reason" }[s.sign as "again"]; return { key: `${area}:${s.sign}`, title: t + where, kind: "trouble" };
  }
  /** Puts a sign where it belongs. `was`: where the same sign stood before it changed, so that it counts once. */
  file(s: Pick<Signal, "sign" | "whys" | "area" | "words" | "got" | "ask" | "ts" | "weight">, src: "own" | "shared" = "own", was: { problem: number; weight: number } | null = null): Problem | null {
    const to = Problems.of(s), old = was ? this.get(was.problem) : null; if (old && to && (old.key === to.key || old.kind === "wish" && to.kind === "wish" && alike(old.words || old.title, s.words) >= .6)) { this.db.prepare("update problems set weight=max(0,weight-?+?), words=case when ?<>'' then ? else words end where id=?").run(was!.weight, s.weight, s.words, s.words, old.id); return this.get(old.id); }
    if (was) this.leave(was.problem, was.weight); if (!to) return null;
    const near = to.kind === "wish" ? this.list({ src }).filter(p => p.kind === "wish").map(p => ({ p, n: alike(p.words || p.title, s.words) })).filter(x => x.n >= .6).sort((a, b) => b.n - a.n)[0]?.p : undefined, had = near ?? this.db.prepare("select * from problems where src=? and key=?").get(src, to.key) as unknown as Problem | undefined;
    if (!had) return this.get(Number(this.db.prepare("insert into problems(key,title,area,kind,src,made,last,times,weight,ask,words,got) values(?,?,?,?,?,?,?,1,?,?,?,?)").run(to.key, to.title, s.area, to.kind, src, s.ts, s.ts, s.weight, s.ask, s.words, s.got).lastInsertRowid));
    // It was solved, and here it is again.
    const back = had.state === "solved" && s.ts > (had.solved ?? 0);
    this.db.prepare("update problems set last=max(last,?), times=times+1, weight=weight+?, ask=?, words=case when ?<>'' then ? else words end, got=?, state=case when ? then 'new' else state end, back=back+? where id=?").run(s.ts, s.weight, s.ask || had.ask, s.words, s.words, s.got || had.got, back ? 1 : 0, back ? 1 : 0, had.id); return this.get(had.id);
  }
  /** One sign less: it was taken back, or belongs somewhere else. A problem without any is gone. */
  leave(id: number, weight: number) { this.db.prepare("update problems set times=times-1, weight=max(0,weight-?) where id=?").run(weight, id); this.db.prepare("delete from problems where id=? and times<=0").run(id); }
  set(id: number, p: Partial<Pick<Problem, "state" | "came" | "sha" | "shipped" | "solved" | "title" | "tried">>) { for (const [k, v] of Object.entries(p)) this.db.prepare(`update problems set ${k}=? where id=?`).run(v as string | number | null, id); }
  empty(src?: "own" | "shared") { if (src) this.db.prepare("delete from problems where src=?").run(src); else this.db.prepare("delete from problems").run(); }
  counts(): Record<State, number> { const n = Object.fromEntries((["new", "working", "shipped", "solved", "away"] as State[]).map(s => [s, 0])) as Record<State, number>; for (const r of this.db.prepare("select state, count(*) n from problems group by state").all() as any[]) n[r.state as State] = Number(r.n); return n; }
}
