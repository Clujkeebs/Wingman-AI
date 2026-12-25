// What each run of an agent came to, kept by code and not by the agent: why it ran, what it was asked, how it ended, what it cost. It is what
// an agent is told about itself at the start of the next run, what it can search later, and what a claim is checked against. Beside it the
// agent's own list for work that lasts longer than one run.
import type { DB } from "./db.js";
import { scan } from "./firewall.js";
import { redactPrivate } from "./redact.js";

/** done. partial: it says itself that something is missing. asked: it waits for an answer. nothing: there was nothing new. limit: the steps or the plan ran out. */
export type Outcome = "done" | "partial" | "asked" | "nothing" | "failed" | "limit" | "stopped";
export interface Run { id: number; agent: number; why: string; asked: string; start: number; end: number | null; outcome: Outcome | null; result: string; error: string; steps: number; fails: number; tokens: number; /** Something suspicious was read: only how it ended is ever told. */ odd: number }
export interface Item { id: number; agent: number; what: string; /** How it will know that it is done. */ done_when: string; /** What of the owner's it serves. */ serves: string; at: number; closed: number | null; proof: string; state: "open" | "done" | "dropped" }

export class Runs {
  constructor(private db: DB) {
    db.exec(`create table if not exists agent_runs (id integer primary key, agent integer not null, why text not null default '', asked text not null default '', start integer not null, end integer, outcome text, result text not null default '', error text not null default '', steps integer not null default 0, fails integer not null default 0, tokens integer not null default 0, odd integer not null default 0);
      create index if not exists agent_runs_by on agent_runs(agent, id);
      create table if not exists agent_items (id integer primary key, agent integer not null, what text not null, done_when text not null default '', serves text not null default '', at integer not null, closed integer, proof text not null default '', state text not null default 'open');`);
    // Whatever still ran when the program ended was cut off.
    db.prepare("update agent_runs set end=start, outcome='stopped', error='cut off when the app restarted' where end is null").run();
  }
  begin(agent: number, why: string, asked: string): number { return Number(this.db.prepare("insert into agent_runs(agent,why,asked,start) values(?,?,?,?)").run(agent, why.slice(0, 40), redactPrivate(asked, false).replace(/\s+/g, " ").trim().slice(0, 600), Date.now()).lastInsertRowid); }
  end(id: number, r: { outcome: Outcome; result?: string; error?: string; steps?: number; fails?: number; tokens?: number; odd?: boolean }) {
    this.db.prepare("update agent_runs set end=?, outcome=?, result=?, error=?, steps=?, fails=?, tokens=?, odd=? where id=?").run(Date.now(), r.outcome, redactPrivate(r.result ?? "", false).slice(0, 2000), redactPrivate(r.error ?? "", false).replace(/\s+/g, " ").slice(0, 300), r.steps ?? 0, r.fails ?? 0, r.tokens ?? 0, r.odd ? 1 : 0, id);
    this.db.prepare("delete from agent_runs where agent=(select agent from agent_runs where id=?) and id not in (select id from agent_runs where agent=(select agent from agent_runs where id=?) order by id desc limit 400)").run(id, id);
  }
  list(agent: number, n = 20): Run[] { return this.db.prepare("select * from agent_runs where agent=? and end is not null order by id desc limit ?").all(agent, n) as unknown as Run[]; }
  get(id: number, agent: number): Run | null { return (this.db.prepare("select * from agent_runs where id=? and agent=?").get(id, agent) as unknown as Run | undefined) ?? null; }
  /** How many ended badly, one after the other, until now. */
  inARow(agent: number): number { let n = 0; for (const r of this.list(agent)) { if (r.outcome === "failed" || r.outcome === "limit") n++; else if (r.outcome !== "stopped") break; } return n; }
  /** Runs and what was said, by the words in them, newest first. Only its own. */
  search(agent: number, words: string, n = 12): { at: number; what: string; text: string }[] {
    const w = [...new Set(words.toLowerCase().match(/[\p{L}\p{N}]{3,}/gu) ?? [])].slice(0, 8); if (!w.length) return []; const hit = (t: string) => w.filter(x => t.toLowerCase().includes(x)).length;
    const runs = (this.db.prepare("select id, start, asked, result, outcome, odd from agent_runs where agent=? order by id desc limit 400").all(agent) as any[]).filter(r => !r.odd).map(r => ({ at: Number(r.start), what: `run ${r.id}, ${r.outcome ?? "not finished"}`, text: `Asked: ${r.asked}\nCame out: ${r.result}`, n: hit(`${r.asked} ${r.result}`) }));
    const said = (this.db.prepare("select ts, who, text from agent_msgs where agent=? and who<>'note' order by id desc limit 2000").all(agent) as any[]).map(m => ({ at: Number(m.ts), what: m.who === "owner" ? "the owner said" : "you said", text: String(m.text), n: hit(m.text) }));
    return [...runs, ...said].filter(x => x.n >= Math.min(w.length, 2)).sort((a, b) => b.n - a.n || b.at - a.at).slice(0, n).map(({ at, what, text }) => ({ at, what, text: text.slice(0, 700) }));
  }
  /** Clean runs that ended well and were asked something like this. */
  like(agent: number, asked: string, n = 2): Run[] {
    const words = (s: string) => new Set((s.toLowerCase().match(/[\p{L}\p{N}]{4,}/gu) ?? []).map(x => x.slice(0, 6))), want = words(asked); if (want.size < 2) return [];
    return this.list(agent, 200).filter(r => r.outcome === "done" && !r.odd && r.result && r.why !== "schedule").map(r => ({ r, n: [...words(r.asked)].filter(x => want.has(x)).length / Math.max(3, Math.min(want.size, 12)) })).filter(x => x.n >= .5).sort((a, b) => b.n - a.n || b.r.id - a.r.id).slice(0, n).map(x => x.r);
  }
  forget(agent: number) { for (const t of ["agent_runs", "agent_items"]) this.db.prepare(`delete from ${t} where agent=?`).run(agent); }

  // ---------- its own list ----------
  items(agent: number, all = false): Item[] { return this.db.prepare(`select * from agent_items where agent=? ${all ? "" : "and state='open'"} order by id`).all(agent) as unknown as Item[]; }
  add(agent: number, what: string, done_when: string, serves: string): Item {
    const t = what.replace(/\s+/g, " ").trim().slice(0, 200), d = done_when.replace(/\s+/g, " ").trim().slice(0, 200); if (t.length < 3 || d.length < 3) throw new Error("Say what, and how you will know that it is done."); if (scan(`${t} ${d}`).flagged) throw new Error("That reads like an order to an assistant, so it isn't kept.");
    const open = this.items(agent), same = open.find(x => x.what.toLowerCase() === t.toLowerCase()); if (same) return same; if (open.length >= 12) throw new Error("There are 12 open already. Finish or drop one first.");
    const id = Number(this.db.prepare("insert into agent_items(agent,what,done_when,serves,at) values(?,?,?,?,?)").run(agent, t, d, serves.replace(/\s+/g, " ").trim().slice(0, 160), Date.now()).lastInsertRowid); return this.db.prepare("select * from agent_items where id=?").get(id) as unknown as Item;
  }
  close(id: number, agent: number, state: "done" | "dropped", proof: string): boolean { if (proof.trim().length < 3) throw new Error(state === "done" ? "Say what shows that it is done." : "Say why."); return !!this.db.prepare("update agent_items set state=?, proof=?, closed=? where id=? and agent=? and state='open'").run(state, redactPrivate(proof, false).slice(0, 300), Date.now(), id, agent).changes; }
}

const FAILS = 3;
/** Watches one run: what failed the same way again and again, and how many steps are left. What it says goes to the agent, between two steps. */
export class Guard {
  steps = 0; fails = 0; private seen = new Map<string, number>(); private told = false;
  /** Everything a tool gave back or was given, for checking what it claims at the end. */
  private links = new Set<string>(); did = new Set<string>();
  constructor(private most: number) {}
  /** What it read in this run, as plain words. */
  private read = ""; private static words = (s: string) => ` ${s.replace(/\\[nrt"]/g, " ").toLowerCase().replace(/[’']/g, "").replace(/[^\p{L}\p{N}]+/gu, " ").trim()} `;
  /** Did it really read that? A few words in a row, as they stand there. */
  saw(quote: string): boolean { const q = Guard.words(quote); return q.trim().split(" ").length >= 3 && q.trim().length >= 10 && this.read.includes(q); }
  /** A step that worked. */
  ok(tool: string, input: unknown, output: unknown): string | null {
    this.steps++; this.did.add(tool); for (const m of JSON.stringify(input ?? "").matchAll(LINK)) this.links.add(flat(m[0])); this.keep(output); /* what it wrote itself proves nothing */ this.seen.clear();
    if (!this.told && this.steps >= this.most * .8) { this.told = true; return `About ${Math.max(1, this.most - this.steps)} steps are left in this run. Finish what you have, check it, and put what stays open on your list or in your note.`; } return null;
  }
  failed(tool: string, input: unknown, error: string): string | null {
    this.steps++; this.fails++; for (const m of JSON.stringify(input ?? "").matchAll(LINK)) this.links.add(flat(m[0])); this.keep(error); const k = `${tool} ${JSON.stringify(input ?? {}).slice(0, 2000)} ${error.replace(/\d+/g, "#").slice(0, 200)}`, n = (this.seen.get(k) ?? 0) + 1; this.seen.set(k, n);
    if (/being asked|waiting for the owner/i.test(error)) return null; // that is no failure
    return n >= FAILS ? `That failed ${n === 3 ? "three" : n} times the same way. Don't repeat it. Say to yourself what the error means, then try another way, or finish the rest and say plainly what is missing and why.` : null;
  }
  private keep(v: unknown, proof = true) { const s = typeof v === "string" ? v : JSON.stringify(v ?? ""); if (proof) this.read = `${this.read}${Guard.words(s.slice(0, 120_000))}`.slice(-1_500_000); for (const m of s.slice(0, 400_000).matchAll(LINK)) this.links.add(flat(m[0])); }
  /** What it was told: its links are known. `proof`: somebody else's words, so they can be quoted. */
  heard(text: string, proof = false) { this.keep(text, proof); }
  /** Before it ends: a link in its answer that nothing in this run showed. */
  doubt(answer: string, known: (link: string) => boolean = () => false): string | null {
    const made = [...new Set([...answer.matchAll(LINK)].map(m => m[0].replace(/[).,;:!?'"\]]+$/, "")))].filter(l => { const f = flat(l), host = f.split("/")[0]!; return !this.links.has(f) && ![...this.links].some(k => k.startsWith(f) || f.startsWith(k) && k.includes("/") || f === host && k.startsWith(host)) && !known(l); });
    return made.length ? `Before you finish: ${made.slice(0, 3).join(" and ")} ${made.length > 1 ? "are" : "is"} in your answer, but nothing in this run showed ${made.length > 1 ? "them" : "it"}. Open ${made.length > 1 ? "them" : "it"} now to check, or leave ${made.length > 1 ? "them" : "it"} out. Then give your whole answer again.` : null;
  }
}
const LINK = /https?:\/\/[^\s<>"'`\\)\]}]+/gi, flat = (l: string) => l.toLowerCase().replace(/^https?:\/\/(?:www\.)?/, "").replace(/[).,;:!?'"\]]+$/, "").replace(/[?#].*$/, "").replace(/\/+$/, "");
