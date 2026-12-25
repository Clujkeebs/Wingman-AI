// The board: who does what right now, how far, what blocks and what comes next, for every agent in one list. Put together from the run log, the
// queue and the open questions, so looking costs an agent nothing. And the desk in front of a busy agent: a question about how far it is gets
// its answer from here, what can wait waits, and only what changes its work goes in at once.
import type { Agent } from "../core/agents.js";
import { kvGet } from "../core/db.js";
import { corrects } from "../core/runs.js";
import type { Wingman } from "./wingman.js";

export type State = "blocked" | "running" | "queued" | "failed" | "done" | "paused" | "idle";
export interface Row { slug: string; name: string; bird: unknown; state: State; task: string; now: string | null; progress: { done: number; all: number } | null; needs: string | null; ask: string | null; next: string | null; last: { at: number; text: string } | null; files: { id: number; name: string }[]; waiting: number; locked: boolean; ai: string | null; since: number | null }
const ORDER: State[] = ["blocked", "running", "queued", "failed", "done", "paused", "idle"], DAY = 86_400_000;
const line = (s: string, n: number) => { const t = s.replace(/\[Wingman\]\s*/g, "").replace(/\*\*|^#+ /gm, "").replace(/\s+/g, " ").trim(); return t.length > n ? `${t.slice(0, n).replace(/\s+\S*$/, "")}…` : t; }, first = (s: string, n = 140) => line(s.trim().match(/^[\s\S]{12,}?[.!?](?=\s|$)/)?.[0] ?? s, n);
const safe = (s: string | null | undefined): any => { try { return JSON.parse(s ?? "null"); } catch { return null; } };

export function board(w: Wingman, now = Date.now()): Row[] {
  const asks = w.agents.openAsks();
  return w.agents.list().filter(a => a.origin !== "wingman" && (w.testing || a.origin !== "test")).map(a => rowOf(w, a, asks, now)).sort((x, y) => ORDER.indexOf(x.state) - ORDER.indexOf(y.state) || (y.last?.at ?? 0) - (x.last?.at ?? 0));
}
function rowOf(w: Wingman, a: Agent, asks: ReturnType<Wingman["agents"]["openAsks"]>, now: number): Row {
  const v = w.agentView(a), run = w.runs.current(a.id), goal = w.goals.on(a.id), items = w.runs.items(a.id, true).filter(i => i.state === "open" || (i.closed ?? 0) > (goal?.since ?? now - DAY)), open = items.filter(i => i.state === "open"), mine = asks.filter(x => x.agent === a.id), q = safe(kvGet(w.db, `agent:options:${a.id}`))?.q as string | undefined, ended = w.runs.list(a.id, 1)[0] ?? null;
  const queued = !!w.db.prepare("select 1 from queue where lane='agent' and status='queued' and json_extract(task,'$.agent')=?").get(a.id), needs = mine[0]?.text ?? (a.status === "waiting" ? q ?? null : null), bad = ended && (ended.outcome === "failed" || ended.outcome === "limit") ? ended : null;
  const state: State = a.status === "paused" ? "paused" : needs && !run ? "blocked" : run ? "running" : queued ? "queued" : bad ? "failed" : ended && ended.outcome !== "stopped" && now - (ended.end ?? ended.start) < DAY ? "done" : "idle";
  const said = w.agents.messages(a.id, 20).filter(m => m.who === "owner").at(-1), task = goal?.what ?? (run?.asked && !/^\[Wingman\]/.test(run.asked) ? run.asked : said?.text ?? a.role), last = w.agents.messages(a.id, 12).filter(m => m.who === "agent").at(-1);
  return { slug: a.slug, name: a.name, bird: v.bird, state, task: line(task, 110), now: run ? line(v.step ?? "Getting started", 110) : null, progress: items.length ? { done: items.length - open.length, all: items.length } : null,
    needs: needs ? line(String(needs), 200) : state === "failed" ? line(bad!.error || "It stopped without saying why.", 160) : null, ask: mine[0] ? `a${mine[0].id}` : null,
    next: goal ? `goes on by itself, round ${goal.runs + (run ? 1 : 0) || 1} of ${goal.most}` : open[0] ? `next: ${line(open[0].what, 80)}` : v.next ? w.sayMoment(v.next).replace(/^./, c => c.toUpperCase()) : null,
    last: last ? { at: last.ts, text: first(last.text) } : null, files: w.shelf.madeBy(a.id, 2), waiting: w.waitingFor(a).length, locked: !!goal, ai: w.onAi(a), since: run?.start ?? null };
}
/** One sentence about one of them, from its row. */
export function tellRow(r: Row, now = Date.now()): string {
  const mins = r.since ? Math.max(1, Math.round((now - r.since) / 60_000)) : 0, far = r.progress && r.progress.all > 1 ? ` ${r.progress.done} of ${r.progress.all} parts are done.` : "";
  if (r.state === "running") return `${r.now}${mins > 1 ? `, for ${mins} minutes now` : ""}.${far}${r.needs ? ` It waits for you with one thing: ${r.needs}` : ""}`.replace(/\.\./g, "."); if (r.state === "blocked") return `It waits for you: ${r.needs}`; if (r.state === "queued") return `It starts as soon as another one is done.${far}`; if (r.state === "failed") return `It stopped: ${r.needs}`; if (r.state === "paused") return "It is paused.";
  return r.last ? `It is done. ${r.last.text}` : "It has nothing to do right now.";
}

/** What something the owner writes means for an agent that is at work. ask: they want to know how far it is. now: it changes what it does. later: it can wait until it is done. */
export function weigh(text: string): "ask" | "now" | "later" {
  const t = text.trim().replace(/[\u2019]/g, "'"), s = t.toLowerCase().replace(/[.!?]+$/, "").replace(/^(?:hey|ok|okay|so|and|bro|yo)[, ]+/, "");
  if (/^(?:how(?:'s| is) (?:it|that|this|everything)(?: going| coming(?: along)?)?|how far (?:are you|is it|along)?.{0,20}|(?:any|what's the|give me an?) (?:update|news|progress|status)s?.{0,20}|status|are you (?:done|finished|there|still (?:on it|working)).{0,12}|(?:is it |you )?(?:done|finished|ready)(?: yet)?|what are you (?:doing|working on|up to)(?: (?:right )?now)?|what's (?:taking so long|happening|going on)|how (?:much )?long(?:er)?(?: (?:will|does) (?:it|this) take)?|when (?:will you be|are you) (?:done|ready))$/.test(s)) return "ask";
  if (corrects(t) || /^(?:stop|wait|hold on|hold up|no\b|don't|do not|cancel|instead|actually|never ?mind|forget|skip|leave out|only|use|not |make (?:it|sure)|change|switch|by the way|btw|also|oh and|and |plus|one more thing|important|urgent|asap|quick|remember)\b/.test(s) || /\b(?:right now|immediately|asap|urgent|instead of|rather than|while you're at it|for (?:this|that) one)\b/.test(s)) return "now"; return "later";
}
