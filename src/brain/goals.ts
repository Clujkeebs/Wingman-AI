// An agent that is locked in on one thing: it goes on round after round by itself, along its own list, until it is done and can show it, or
// says what stands in the way. The owner hears of it when it is over or when it needs them, and not after every round.
import { launchPlan, launchBrief } from "./launch.js";
import type { Agent } from "../core/agents.js";
import { kvGet, kvSet } from "../core/db.js";
import type { Outcome } from "../core/runs.js";
import type { Wingman } from "./wingman.js";

export interface Goal { launch?: number[]; review?: boolean; what: string; since: number; until: number | null; /** Rounds done, and the most there are. */ runs: number; most: number; state: "on" | "done" | "stuck" | "over"; /** What shows that it is done, or what stands in the way. */ said: string; ended: number | null; /** Rounds in a row in which nothing moved. */ idle: number; /** The owner has heard how it ended. */ told?: boolean }
const DAY = 86_400_000, MOST = 12;

export class Goals {
  constructor(private w: Wingman) {}
  get(id: number): Goal | null { try { return JSON.parse(kvGet(this.w.db, `agent:goal:${id}`) ?? "null"); } catch { return null; } }
  on(id: number): Goal | null { const g = this.get(id); return g?.state === "on" ? g : null; }
  /** It ended in the run that is on, and the owner hears it in a moment. */
  fresh(id: number): boolean { const g = this.get(id); return !!g && g.state !== "on" && !g.told; }
  private put(id: number, g: Goal) { kvSet(this.w.db, `agent:goal:${id}`, JSON.stringify(g)); this.w.emit({ type: "agents" }); }
  /** `now`: it starts at once. An agent that locks itself in is at work already. */
  start(a: Agent, what: string, o: { launch?: boolean; review?: boolean; until?: number | null; most?: number; now?: boolean } = {}): Goal {
    const t = what.replace(/\s+/g, " ").trim().slice(0, 600); if (t.length < 4) throw new Error("Say what it should get done."); if (o.until && o.until < Date.now() + 60_000) throw new Error("That time is over already.");
    const current = this.on(a.id);
    if (o.launch && current?.launch && current.what === t && !!current.review === !!o.review) return current;
    if (current && (o.launch || current.launch || current.review)) throw new Error("Finish or stop the current goal first.");
    const g: Goal = {
      ...(o.review ? { review: true } : {}), what: t, since: Date.now(), until: o.until ?? Date.now() + 2 * DAY,
      runs: 0, most: Math.min(40, Math.max(1, Math.round(o.most ?? (o.launch ? 24 : MOST)))),
      state: "on", said: "", ended: null, idle: 0
    };
    if (o.launch) {
      if (this.w.runs.items(a.id).length) throw new Error("This agent still has open work. Finish it or choose another agent for the launch.");
      this.w.db.exec("savepoint launch_items");
      try {
        g.launch = launchPlan.map(([task, evidence]) => this.w.runs.add(a.id, task, evidence, t).id);
        kvSet(this.w.db, `agent:goal:${a.id}`, JSON.stringify(g));
        this.w.db.exec("release launch_items");
      } catch (e) {
        this.w.db.exec("rollback to launch_items; release launch_items");
        throw e;
      }
      this.w.emit({ type: "agents" });
    } else this.put(a.id, g);
    this.w.audit.log("owner", "agent.goal", a.slug, t.slice(0, 160));
    if (o.now !== false) { this.w.goAhead(); if (a.status === "paused") this.w.pauseAgent(a, false); this.w.tellAgent(this.w.agents.byId(a.id)!, o.launch ? "Start with the brief on your existing launch list. Build and verify the first usable version." : "You are locked in now. Read “Where you stand”, put the parts of it on my_list, and begin with the first.", "note", "goal"); } return g;
  }
  end(a: Agent, state: "done" | "stuck" | "over", said: string): Goal {
    const g = this.on(a.id); if (!g) throw new Error("It isn't locked in on anything."); const s = said.replace(/\s+/g, " ").trim().slice(0, 600), open = this.w.runs.items(a.id).length;
    if (state === "done") {
      if (g.launch && this.w.agents.openAsks().some(x => x.agent === a.id)) throw new Error("An approval is still pending. Continue with the independent work.");
      if (g.launch && !open) {
        const done = this.w.runs.items(a.id, true).filter(x => x.state === "done" && x.proof.trim());
        if (!g.launch.every(id => done.some(x => x.id === id))) throw new Error("A launch milestone is missing proof. Report what is blocked instead.");
      }
      if (open) throw new Error(`${open} ${open > 1 ? "things are" : "thing is"} still open on your list. Finish or drop ${open > 1 ? "them" : "it"} first, each with what shows it.`); if (s.split(" ").length < 3) throw new Error("Say what shows that it is done."); } if (state === "stuck" && s.split(" ").length < 3) throw new Error("Say what stands in the way, and what the owner would have to do.");
    const n: Goal = { ...g, state, said: s, ended: Date.now() }; this.put(a.id, n); return n;
  }
  /** The owner lets it go. */
  drop(id: number) {
    const goal = this.get(id);
    if (!goal) return;
    for (const item of goal.launch ?? []) this.w.runs.close(item, id, "dropped", "Launch stopped");
    this.w.db.prepare("delete from kv where k=?").run(`agent:goal:${id}`);
    this.w.emit({ type: "agents" });
  }
  /** For "Where you stand". */
  line(a: Agent): string {
    const g = this.on(a.id); if (!g) return ""; const left = g.until ? g.until - Date.now() : 0;
    return `${g.launch ? launchBrief + " " : ""}${g.review ? "The owner wants to review consequential actions for this goal. " : ""}YOU ARE LOCKED IN on one thing: “${g.what}”. This is round ${g.runs + 1} of at most ${g.most}${g.until ? `, and it ends ${this.w.sayMoment(g.until)}` : ""}${g.idle ? "; the last round moved nothing, so go about it differently" : ""}. You go on by yourself after this round, nobody has to ask, so don't stop to report. Put the parts on my_list with how you will know each is done, do the next one whole, check it and close it with what shows it. Ask the owner only what nobody else can answer, and do the rest meanwhile. When all of it is done: my_goal done, with what shows it. When nothing is left that you can do: my_goal stuck, with what they would have to do.${g.runs + 1 >= g.most || left > 0 && left < 20 * 60_000 ? " THIS IS THE LAST ROUND: finish what you have and say plainly what is done and what is missing." : ""}`;
  }
  /** More time and rounds, or less of both: `until` now makes this round the last. */
  longer(id: number, until: number, more = 0) { const g = this.on(id); if (g) this.put(id, { ...g, until, most: g.most + more }); }
  /** A round is over. True: the next one has started. `quiet`: whoever asked tells the owner about it later. */
  after(a: Agent, outcome: Outcome, steps: number, answer: string, quiet = false): boolean {
    const g = this.get(a.id); if (!g || g.state !== "on" && (g.ended ?? 0) < Date.now() - 6 * 3_600_000) return false; const w = this.w, tell = (kind: "done" | "needs", title: string, body: string) => quiet ? 0 : w.notices.add({ kind, title, body: body.slice(0, 280), agent: a.slug, key: `goal:${a.slug}:${g.since}`, urgent: true });
    if (g.state === "done" || g.state === "stuck") { if (!g.told) { this.put(a.id, { ...g, runs: g.runs + 1, told: true }); tell(g.state === "done" ? "done" : "needs", g.state === "done" ? `${a.name} got it done` : `${a.name} is stuck`, g.state === "done" ? answer || g.said : g.said); } return false; }
    if (g.state !== "on") return false;
    const n: Goal = { ...g, runs: g.runs + 1, idle: steps < 2 && outcome !== "asked" ? g.idle + 1 : 0 }, over = (said: string, kind: "done" | "needs", title: string) => { this.put(a.id, { ...n, state: "over", said, ended: Date.now(), told: true }); tell(kind, title, answer || said); return false; };
    if (outcome === "asked") { this.put(a.id, n); return false; } // their answer starts the next round
    if (outcome !== "done" && w.runs.inARow(a.id) >= 3) return over("Three rounds in a row went wrong.", "needs", `${a.name} is stuck`); if (n.idle >= 2) return over("Nothing moved any more.", "done", `${a.name} stopped: nothing moved any more`);
    if (n.runs >= n.most || n.until && n.until <= Date.now() + 60_000) { const open = w.runs.items(a.id).length; return over(open ? `${open} of its list ${open > 1 ? "are" : "is"} still open.` : "Its time was up.", "done", `${a.name}'s time is up${open ? `, ${open} still open` : ""}`); }
    this.put(a.id, n); if (a.status === "paused" || w.paused) return false; if (!w.agents.hasNew(a.id)) w.agents.say(a.id, "note", "The next round. Go on with what is open on your list; look at where you stand first."); w.startAgent(a, "goal"); return true;
  }
  /** Awake again: it goes on. */
  wake(a: Agent) { if (this.on(a.id) && !this.w.agentBusy(a.id) && !this.w.asksOwner(a.id)) { if (!this.w.agents.hasNew(a.id)) this.w.agents.say(a.id, "note", "You are awake again and still locked in. Go on with what is open on your list."); this.w.startAgent(a, "goal"); } }
  view(a: Agent) { const g = this.get(a.id); return g ? { ...(g.launch ? { launch: true } : {}), ...(g.review ? { review: true } : {}), what: g.what, since: g.since, until: g.until, runs: g.runs, most: g.most, state: g.state, said: g.said, ended: g.ended } : null; }
}
