import { createHash, randomUUID } from "node:crypto";
import { readFileSync, lstatSync } from "node:fs";
import { planningAdvice } from "../core/planning.js";
import { withdrawal } from "../core/withdrawal.js";
// An agent that is locked in on one thing: it goes on round after round by itself, along its own list, until it is done and can show it, or
// says what stands in the way. The owner hears of it when it is over or when it needs them, and not after every round.
import { chooseMethod, skillAdvice, type Method } from "./mission-skills.js";
import { launchPlan, launchBrief } from "./launch.js";
import type { Agent } from "../core/agents.js";
import { kvGet, kvSet } from "../core/db.js";
import type { Outcome } from "../core/runs.js";
import type { Wingman } from "./wingman.js";

export const missionKey = (agent: number, ref: string) => "mission:used:" + agent + ":" + ref;
interface FileProof { id: number; name: string; size: number; digest: string }
export interface Goal { revision?: string; afterFile?: number; evidence?: FileProof[]; ref?: string; fingerprint?: string; method?: Method; selection?: Method; /** Internal prompts only. Never retire an owner message. */ nudges?: number[]; launch?: number[]; review?: boolean; what: string; since: number; until: number | null; /** Rounds done, and the most there are. */ runs: number; most: number; state: "on" | "done" | "stuck" | "over"; /** What shows that it is done, or what stands in the way. */ said: string; ended: number | null; /** Rounds in a row in which nothing moved. */ idle: number; /** The owner has heard how it ended. */ told?: boolean }
const DAY = 86_400_000, MOST = 12;

export class Goals {
  constructor(private w: Wingman) {}
  get(id: number): Goal | null { try { return JSON.parse(kvGet(this.w.db, `agent:goal:${id}`) ?? "null"); } catch { return null; } }
  on(id: number): Goal | null { const g = this.get(id); return g?.state === "on" ? g : null; }
  /** It ended in the run that is on, and the owner hears it in a moment. */
  fresh(id: number): boolean { const g = this.get(id); return !!g && g.state !== "on" && !g.told; }
  private put(id: number, g: Goal) { kvSet(this.w.db, `agent:goal:${id}`, JSON.stringify(g)); this.w.emit({ type: "agents" }); }
  /** `now`: it starts at once. An agent that locks itself in is at work already. */
  start(a: Agent, what: string, o: { receipt?: {ref: string; fingerprint: string}; method?: Method; launch?: boolean; review?: boolean; until?: number | null; most?: number; now?: boolean } = {}): Goal {
    const held = withdrawal(what); if (held) throw new Error(held);
    const t = what.replace(/\s+/g, " ").trim().slice(0, 600); if (t.length < 4) throw new Error("Say what it should get done.");
    const current = this.on(a.id);
    const most = Math.min(40, Math.max(1, Math.round(o.most ?? (o.launch ? 24 : MOST))));
    if (current) {
      if (!o.receipt && current.what === t && !!current.launch === !!o.launch && !!current.review === !!o.review &&
          (current.selection ?? "auto") === (o.method ?? "auto") && current.most === most && (o.until == null || current.until === o.until)) return current;
      throw new Error("Finish or stop the current goal first.");
    }
    if (o.until != null && (!Number.isFinite(o.until) || o.until < Date.now() + 60_000))
      throw new Error("Choose a valid deadline at least one minute from now.");
    const g: Goal = {
      revision: randomUUID(), afterFile: Number(this.w.db.prepare("select max(id) as n from files").get()?.n ?? 0),
      ...o.receipt, method: chooseMethod(t, o.method), selection: o.method,
      ...(o.review ? { review: true } : {}), what: t, since: Date.now(), until: o.until ?? Date.now() + 2 * DAY,
      runs: 0, most,
      state: "on", said: "", ended: null, idle: 0
    };
    if (o.launch && this.w.runs.items(a.id).length)
      throw new Error("This agent still has open work. Finish it or choose another agent for the launch.");
    // Publish the receipt and the exact plan together. Even after a stop, the old
    // request can never restart a worker. The marker contains no owner text.
    this.w.db.exec("savepoint mission_start");
    try {
      if (g.ref) this.w.db.prepare("insert into kv(k,v) values(?,?)").run(missionKey(a.id, g.ref), "used");
      if (o.launch) g.launch = launchPlan.map(([task, evidence]) => this.w.runs.add(a.id, task, evidence, t).id);
      kvSet(this.w.db, `agent:goal:${a.id}`, JSON.stringify(g));
      this.w.db.exec("release mission_start");
    } catch (e) {
      this.w.db.exec("rollback to mission_start; release mission_start");
      throw e;
    }
    this.w.emit({ type: "agents" });
    this.w.audit.log("owner", "agent.goal", a.slug, t.slice(0, 160));
    if (o.now !== false) { this.w.goAhead(); if (a.status === "paused") this.w.pauseAgent(a, false); this.w.tellAgent(this.w.agents.byId(a.id)!, o.launch ? "Start with the brief on your existing launch list. Build and verify the first usable version." : "You are locked in now. Read “Where you stand”, put the parts of it on my_list, and begin with the first.", "note", "goal"); } return g;
  }
  // Only give_file calls this, after handing over a copy. No model-supplied path is opened.
  private readFile(a: Agent, g: Goal, id: number): FileProof {
    const f = this.w.shelf.open(id);
    const owned = this.w.db.prepare("select 1 from files where id=? and src='agent' and agent=? and ts>=?").get(id,a.id,g.since);
    const invalid = new Error("No readable file from this mission. Hand it over again or report what is blocked.");
    if (!f || !owned || !g.revision || id <= (g.afterFile ?? Infinity) || !f.size) throw invalid;
    try {
      const st = lstatSync(f.path);
      if (!st.isFile() || st.size !== f.size) throw invalid;
      const bytes = readFileSync(f.path);
      if (bytes.length !== f.size) throw invalid;
      return { id, name: f.name, size: f.size, digest: createHash("sha256").update(bytes).digest("hex") };
    } catch { throw invalid; }
  }
  recordFile(a: Agent, revision: string | undefined, id: number) {
    const g = this.on(a.id);
    if (!g || !revision || g.revision !== revision) throw new Error("The mission changed. File was not counted.");
    const receipt = this.readFile(a,g,id);
    if (!g.evidence?.some(x=>x.id===id)) this.put(a.id,{...g,evidence:[...g.evidence ?? [],receipt].slice(-24)});
  }
  private intact(a: Agent, g: Goal, f: FileProof) {
    try { const now=this.readFile(a,g,f.id); return now.digest===f.digest && now.name===f.name; }
    catch { return false; }
  }

  end(a: Agent, state: "done" | "stuck" | "over", said: string): Goal {
    const g = this.on(a.id); if (!g) throw new Error("It isn't locked in on anything."); const s = said.replace(/\s+/g, " ").trim().slice(0, 600), open = this.w.runs.items(a.id).length;
    if (state === "done") {
      if (this.w.agents.openAsks().some(x => x.agent === a.id)) throw new Error("An approval is still pending. Continue with the independent work.");
      if (g.launch && !open) {
        const done = this.w.runs.items(a.id, true).filter(x => x.state === "done" && x.proof.trim());
        const used = new Set<string>();
        if (!g.launch.every(id => {
          const proof = done.find(x=>x.id===id)?.proof;
          const file = g.evidence?.find(f=>f.id===Number(proof?.match(/^file #(\d+)\b/i)?.[1]));
          if (!file || used.has(file.digest) || !this.intact(a,g,file)) return false;
          used.add(file.digest); return true;
        })) throw new Error("A launch milestone is missing proof. Report what is blocked instead.");
      }
      if (open) throw new Error(`${open} ${open > 1 ? "things are" : "thing is"} still open on your list. Finish or drop ${open > 1 ? "them" : "it"} first, each with what shows it.`); if (s.split(" ").length < 3) throw new Error("Say what shows that it is done.");
      // An evidence packet never proves a purchase, publication or third-party delivery.
      if (/^(?:please )?(?:send|book|purchase|buy|publish|pay|transfer|post|email|charge)\b/i.test(g.what) ||
          /\b(?:sent|published|booked|paid|purchased|transferred|posted)\b/i.test(s))
        throw new Error("No verified external receipt. Report the draft and the unconfirmed action as blocked.");
      const named = g.what.match(/[\w.-]+\.(?:txt|md|csv|pdf|json|xlsx|docx|zip|png)\b/i)?.[0];
      if ((named || /\b(?:pdf|csv|spreadsheet|downloadable|attachment)\b|\b(?:save|deliver|attach|write|generate|produce|make|create|hand over)\b.*\b(?:files?|report)\b|\bfile (?:exists|opens)\b/i.test(g.what)) &&
          !g.evidence?.some(f=>(!named || f.name.toLowerCase()===named.toLowerCase()) && this.intact(a,g,f)))
        throw new Error("Missing or changed file. Use give_file for the requested deliverable, then check it.");
    } if (state === "stuck" && s.split(" ").length < 3) throw new Error("Say what stands in the way, and what the owner would have to do.");
    const n: Goal = { ...g, ...(state==="done" && g.evidence ? {evidence:g.evidence.filter(f=>this.intact(a,g,f))}:{}), state, said: s, ended: Date.now() }; this.put(a.id, n); return n;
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
    return `${g.launch ? launchBrief + " " : ""}${g.review ? "The owner wants to review consequential actions for this goal. " : ""}YOU ARE LOCKED IN on one thing: “${g.what}”. This is round ${g.runs + 1} of at most ${g.most}${g.until ? `, and it ends ${this.w.sayMoment(g.until)}` : ""}${g.idle ? "; the last round moved nothing, so go about it differently" : ""}. You go on by yourself after this round, nobody has to ask, so don't stop to report. Put the parts on my_list with how you will know each is done, do the next one whole, check it and close it with what shows it. Ask the owner only what nobody else can answer, and do the rest meanwhile. When all of it is done: my_goal done, with what shows it. When nothing is left that you can do: my_goal stuck, with what they would have to do.${g.runs + 1 >= g.most || left > 0 && left < 20 * 60_000 ? " THIS IS THE LAST ROUND: finish what you have and say plainly what is done and what is missing." : ""}${skillAdvice(g.method)}${g.selection==="off"?"":" "+planningAdvice(g.what)}`;
  }
  /** More time and rounds, or less of both: `until` now makes this round the last. */
  longer(id: number, until: number, more = 0) { const g = this.on(id); if (g) this.put(id, { ...g, until, most: g.most + more }); }
  /** A round is over. True: the next one has started. `quiet`: whoever asked tells the owner about it later. */
  after(a: Agent, outcome: Outcome, steps: number, answer: string, quiet = false): boolean {
    const g = this.get(a.id); if (!g || g.state !== "on" && (g.ended ?? 0) < Date.now() - 6 * 3_600_000) return false; const w = this.w, tell = (kind: "done" | "needs", title: string, body: string) => quiet ? 0 : w.notices.add({ kind, title, body: body.slice(0, 280), agent: a.slug, key: `goal:${a.slug}:${g.since}`, urgent: true });
    if (g.state === "done" || g.state === "stuck") { if (!g.told) { this.put(a.id, { ...g, runs: g.runs + 1, told: true }); tell(g.state === "done" ? "done" : "needs", g.state === "done" ? `${a.name} reported a result` : `${a.name} is stuck`, g.state === "done" ? answer || g.said : g.said); } return false; }
    if (g.state !== "on") return false;

    const n = { ...g, runs: g.runs + 1, idle: steps < 2 && outcome !== "asked" ? g.idle + 1 : 0 };
    if (outcome === "asked") { this.put(a.id, n); return false; }
    if (outcome !== "done" && w.runs.inARow(a.id) >= 3)
      return this.expire(a, n, "Three rounds in a row went wrong.", `${a.name} is stuck`, quiet);
    if (n.idle >= 2)
      return this.expire(a, n, "Two rounds ended without enough progress. Check the open work.", `${a.name} stopped: nothing moved any more`, quiet);
    if (!this.withinBudget(a, n, 60_000, quiet)) return false;
    this.put(a.id, n);
    if (a.status === "paused" || w.paused || w.asksOwner(a.id)) return false;
    this.resume(a, "The next round. Go on with what is open on your list. Look at where you stand first.");
    return true;
  }
  /** A limit describes incomplete work, even if the last response sounds optimistic. */
  private expire(a: Agent, g: Goal, said: string, title: string, quiet: boolean): false {
    this.put(a.id, { ...g, state: "over", said, ended: Date.now(), told: true });
    if (!quiet) this.w.notices.add({ kind: "needs", title, body: said, agent: a.slug, key: `goal:${a.slug}:${g.since}`, urgent: true });
    return false;
  }
  private withinBudget(a: Agent, g: Goal, margin = 0, quiet = false): boolean {
    const capped = g.runs >= g.most;
    if (!capped && (g.until == null || g.until > Date.now() + margin)) return true;
    const open = this.w.runs.items(a.id).length;
    const reason = capped ? "Round limit reached." : margin && g.until! > Date.now() ? "Less than a minute remained." : "Deadline reached.";
    return this.expire(a, g, reason + (open ? ` Still open: ${open}.` : " Completion unconfirmed."),
      `${a.name}'s time is up${open ? `, ${open} still open` : ""}`, quiet);
  }
  /** Track exact per-agent row IDs, including notes that can be restored after a restart. */
  trackNudge(id: number, row: number) {
    const g = this.on(id);
    if (g) kvSet(this.w.db, `agent:goal:${id}`, JSON.stringify({ ...g, nudges: [...g.nudges ?? [], row] }));
  }
  /** Called after checkpoint restoration and before reading messages or choosing a provider. */
  ready(a: Agent): boolean {
    const g = this.get(a.id);
    if (!g) return false;
    if (g.state === "on" && this.withinBudget(a, g)) return true;
    if (g.nudges?.length) {
      const retire = this.w.db.prepare("update agent_msgs set taken=1 where agent=? and id=? and who='note' and taken=0");
      for (const id of g.nudges) retire.run(a.id, id);
    }
    return false;
  }
  private resume(a: Agent, text: string) {
    if (!this.w.agents.hasNew(a.id)) this.trackNudge(a.id, this.w.agents.say(a.id, "note", text));
    this.w.startAgent(a, "goal");
  }
  wake(a: Agent) {
    if (!a.active || a.status === "paused" || this.w.paused || this.w.agentBusy(a.id) || this.w.asksOwner(a.id)) return;
    if (this.ready(a)) this.resume(a, "You are awake again and still locked in. Go on with what is open on your list.");
  }
  view(a: Agent) { const g = this.get(a.id); return g ? { evidence: g.evidence?.map(f=>({id:f.id,name:f.name,size:f.size,readAtClose:g.state==="done"})), ...(g.ref ? { ref: g.ref } : {}), ...(g.method ? { method: g.method } : {}), ...(g.launch ? { launch: true } : {}), ...(g.review ? { review: true } : {}), what: g.what, since: g.since, until: g.until, runs: g.runs, most: g.most, state: g.state, said: g.said, ended: g.ended } : null; }
}
