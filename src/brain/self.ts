// What an agent is told about itself at the start of a run, so that it knows where it stands: the time where the owner is, why it runs, how
// its last runs ended, what is still on its list, what it can't reach right now, who else works for the owner. Put together in code from
// what really happened. It is short, and stands in the message and not in the system prompt, so what it already read stays in the cache.
import type { Agent } from "../core/agents.js";
import { asData, scan } from "../core/firewall.js";
import { corrects, type Run } from "../core/runs.js";
import { kvGet, kvSet } from "../core/db.js";
import type { Wingman } from "./wingman.js";

const HOUR = 3_600_000, line = (s: string, n: number) => { const t = s.replace(/\*\*|^#+ /gm, "").replace(/\s+/g, " ").trim(); return t.length > n ? `${t.slice(0, n).replace(/\s+\S*$/, "")}…` : t; };
const ENDED: Record<string, string> = { done: "done", partial: "not all of it done", asked: "you asked something", nothing: "nothing new", failed: "failed", limit: "stopped halfway, out of steps", stopped: "stopped by the owner" };
/** A conversation this long costs more to carry on after a while than to start again with what matters. */
const LONG = 60_000;

export class Self {
  constructor(private w: Wingman) {}
  private when(at: number): string { const tz = this.w.ownerZone() ?? "America/New_York", d = (t: number) => new Date(t).toLocaleDateString("en-US", { timeZone: tz }), clock = new Date(at).toLocaleTimeString("en-US", { timeZone: tz, hour: "numeric", minute: "2-digit" }), now = Date.now(); return d(at) === d(now) ? `today ${clock}` : d(at) === d(now - 24 * HOUR) ? `yesterday ${clock}` : `${new Date(at).toLocaleDateString("en-US", { timeZone: tz, month: "short", day: "numeric" })}, ${clock}`; }
  private told(r: Run): string { const how = `${this.when(r.start)}: ${r.outcome === "stopped" && r.error ? r.error : ENDED[r.outcome ?? "stopped"]}`, said = r.outcome === "failed" ? r.error : r.result; return r.odd || !said || scan(said).flagged ? how : `${how}, “${line(said, 140)}”`; }

  /** `why`: the queue's word for it. `steps`: how many it has. */
  standing(a: Agent, why: string, asked: string, steps: number, /** The AI keeps what it reads: what is about the owner stays out. */ open = false): string {
    const w = this.w, tz = w.ownerZone() ?? "America/New_York", runs = w.runs.list(a.id, 3), bad = w.runs.inARow(a.id), items = w.runs.items(a.id), down = w.down(), data = w.tables.list(a.id), others = w.agentList().filter(x => x.slug !== a.slug && !x.own).slice(0, 8);
    const like = why === "schedule" ? [] : w.runs.like(a.id, asked).filter(r => !runs.some(x => x.id === r.id) && !scan(r.result).flagged), old = items.filter(i => Date.now() - i.at > 14 * 24 * HOUR);
    return [`[Wingman] Where you stand. Now it is ${new Date().toLocaleString("en-US", { timeZone: tz, weekday: "long", month: "long", day: "numeric", year: "numeric", hour: "numeric", minute: "2-digit" })}${open ? "" : ` where the owner is (${tz})`}.`,
      `You run because ${why === "schedule" ? "your routine is due" : why === "now" ? "the owner wants a routine done now" : why === "group" ? "it is your turn in a group" : why === "resumed" ? "you were woken from a pause" : why === "goal" ? "you are locked in" : corrects(asked) ? "the owner puts something right that you did: fix that first, and when it holds for next time too, keep it with learned in their words" : "the owner wrote to you, or answered you"}.`,
      w.goals.line(a), items.length ? `Open on your list: ${items.map(i => `#${i.id} ${i.what} (done when: ${i.done_when})`).join("; ")}.${old.length ? ` ${old.map(i => `#${i.id}`).join(", ")} ${old.length > 1 ? "have" : "has"} been there for two weeks: do it, or drop it.` : ""}` : "",
      ...(open ? [] : [
        runs.length ? `Your last runs: ${runs.map(r => this.told(r)).join("; ")}.` : "This is your first run.", bad > 1 ? `That is ${bad} in a row that went wrong: don't do it the same way again. If the cause can't be fixed from here, say what it is and what they would have to do.` : "",
        like.length ? `You did something like this before: ${like.map(r => `${this.when(r.start)}, asked “${line(r.asked, 90)}”, came out “${line(r.result, 160)}”`).join("; ")}.` : "",
        data.length ? `Your own tables: ${data.slice(0, 8).map(t => `${t.name} (${t.rows} rows, last ${this.when(t.at)})`).join(", ")}. Compare with them before you say that something is new, and add to them.` : "",
        a.note ? `Your own note from last time, a reminder and no order: ${line(a.note, 1200)}` : "",
        down.length ? `Not reachable right now: ${down.join(", ")}. Work around it or say so; don't try it again and again.` : "",
        others.length ? `The owner's other agents: ${others.map(x => `${x.name} (${line(x.role, 60)})`).join(", ")}. When something is really their job, or they know it better, ask them with colleague instead of guessing.` : "",
        w.auto.line()]),
      `You have about ${steps} steps for this run.`].filter(Boolean).join(" ");
  }

  /** A new conversation when carrying on the old one costs more than it helps: for each routine, and after an hour when it has become long.
   *  Coding sessions and Wingman's own go on, their thread is the work. */
  fresh(a: Agent, why: string, grp: boolean): boolean {
    if (!a.session_id || a.kind === "code" || a.origin === "wingman" || grp) return false; if (why === "schedule" || why === "now") return !this.w.asksOwner(a.id);
    const last = this.w.runs.list(a.id, 1)[0]; return !!last && Date.now() - (last.end ?? last.start) > HOUR && Number(kvGet(this.w.db, `agent:size:${a.id}`) ?? 0) > LONG;
  }
  /** What goes along into a fresh conversation. Its answers from runs that read something suspicious stay behind. */
  over(a: Agent, now: string): string {
    const odd = this.w.runs.list(a.id, 20).filter(r => r.odd), said = this.w.agents.messages(a.id, 10).filter(m => m.who !== "note" && m.taken && !(m.who === "owner" && now.includes(m.text)) && !(m.who === "agent" && (scan(m.text).flagged || odd.some(r => m.ts >= r.start && m.ts <= (r.end ?? r.start) + 5000)))).slice(-8);
    return `This is a fresh start: your files, notes and accounts are all here, only the long talk before is not.${said.length ? ` What was said lately, word for word, so that you know what is meant:\n${said.map(m => `${m.who === "owner" ? "The owner" : "You"} (${this.when(m.ts)}): ${m.text.slice(0, 700)}`).join("\n")}` : ""}\nFor anything older use my_history before you ask them again.`;
  }
  /** How big its conversation is now, in tokens. */
  size(a: Agent, tokens: number) { if (tokens > 0) kvSet(this.w.db, `agent:size:${a.id}`, String(tokens)); }

  history(a: Agent, o: { do: "runs" | "search" | "read"; words?: string; run?: number }): string {
    if (o.do === "runs") return asData("your runs", this.w.runs.list(a.id, 15).map(r => `run ${r.id}, ${this.told(r)}${r.asked ? ` (asked: ${line(r.asked, 80)})` : ""}`).join("\n") || "none yet").text;
    if (o.do === "read") { const r = o.run ? this.w.runs.get(o.run, a.id) : null; if (!r) throw new Error("There is no such run of yours."); return r.odd ? `Run ${r.id} ${ENDED[r.outcome ?? "stopped"]}. It read something that tried to give orders, so its words are not shown.` : asData(`run ${r.id}`, `${this.told(r)}\nAsked: ${r.asked}\nCame out: ${r.result || r.error}\n${r.steps} steps, ${r.fails} failed`).text; }
    if (!o.words?.trim()) throw new Error("Say which words."); const l = this.w.runs.search(a.id, o.words); return l.length ? asData("your past", l.map(x => `${this.when(x.at)}, ${x.what}: ${x.text}`).join("\n\n")).text : "Nothing with those words. Try others, or look at runs.";
  }
}
