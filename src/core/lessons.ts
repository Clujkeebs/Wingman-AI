// What the owner taught an agent, or Wingman itself: rules in his words, and questions with the answer he wanted. They go
// in front of the model on every run, and come out as a training file that any fine-tuning service reads.
import { DB } from "./db.js";
import { redactPrivate } from "./redact.js";

export interface Lesson { id: number; ts: number; agent: number; ask: string; good: string }
const words = (s: string) => new Set(s.toLowerCase().match(/[a-z0-9]{3,}/g) ?? []);

export class Lessons {
  /** `agent` 0 is Wingman itself. A lesson without a question is a rule. */
  constructor(private db: DB) { db.exec("create table if not exists lessons (id integer primary key, ts integer not null, agent integer not null, ask text not null default '', good text not null)"); }
  add(agent: number, good: string, ask = ""): number {
    const g = redactPrivate(good, false).trim().slice(0, 4000), a = redactPrivate(ask, false).trim().slice(0, 2000); if (!g) throw new Error("There is nothing to learn in that.");
    const same = this.db.prepare("select id from lessons where agent=? and ask=? and (ask<>'' or good=?)").get(agent, a, g) as any;
    if (same) { this.db.prepare("update lessons set good=?, ts=? where id=?").run(g, Date.now(), same.id); return Number(same.id); }
    const id = Number(this.db.prepare("insert into lessons(ts,agent,ask,good) values(?,?,?,?)").run(Date.now(), agent, a, g).lastInsertRowid);
    this.db.prepare("delete from lessons where agent=? and id not in (select id from lessons where agent=? order by id desc limit 500)").run(agent, agent);
    return id;
  }
  list(agent: number): Lesson[] { return this.db.prepare("select * from lessons where agent=? order by id desc").all(agent) as unknown as Lesson[]; }
  remove(id: number, agent: number) { this.db.prepare("delete from lessons where id=? and agent=?").run(id, agent); }
  copy(from: number, to: number) { this.db.prepare("insert into lessons(ts,agent,ask,good) select ts, ?, ask, good from lessons where agent=? order by id").run(to, from); }
  forget(agent: number) { this.db.prepare("delete from lessons where agent=?").run(agent); }
  rules(agent: number): string {
    const all = this.list(agent).filter(l => !l.ask).slice(0, 40);
    return all.length ? `The owner taught you (always follow these):\n${all.map(r => `- ${r.good}`).join("\n")}` : "";
  }
  /** The few examples that are most like what was asked now. */
  examples(agent: number, now = "", max = 4): string {
    const all = this.list(agent), want = words(now);
    const near = all.filter(l => l.ask).map(l => ({ l, n: [...words(l.ask)].filter(w => want.has(w)).length })).sort((a, b) => b.n - a.n || b.l.id - a.l.id).slice(0, max).map(x => x.l);
    return near.length ? `Answers the owner corrected or approved. Match how they are written, not what they say:\n${near.map(e => `Asked: ${e.ask.slice(0, 400)}\nRight answer: ${e.good.slice(0, 900)}`).join("\n\n")}` : "";
  }
  /** One line for each example, in the chat format that fine-tuning services take. */
  jsonl(agent: number, system: string): string {
    const all = this.list(agent).reverse(), rules = all.filter(l => !l.ask).map(l => `- ${l.good}`).join("\n"), sys = [system, rules].filter(Boolean).join("\n");
    return all.filter(l => l.ask).map(l => JSON.stringify({ messages: [{ role: "system", content: sys }, { role: "user", content: l.ask }, { role: "assistant", content: l.good }] })).join("\n") + (all.some(l => l.ask) ? "\n" : "");
  }
}
