// Steering the owner's agents, done at once and without a model: stop, pause, carry on, run now or later, other hours, another name, gone.
// What changes an agent can be taken back for a day, also that it is gone: until then nothing of it is thrown away.
import type { Agent } from "../core/agents.js";
import { kvGet, kvSet } from "../core/db.js";
import type { EffectKind } from "../core/effects.js";
import { sayHours, steerHere, type Steer, type Team } from "../core/steer.js";
import { LOOKOUT, type Wingman } from "./wingman.js";
import { SELF } from "./ship.js";

/** An agent as it was, so that it can be that again. */
export interface Was { slug: string; name: string; schedule: string | null; task: string | null; paused: boolean; until: string | null; quiet: boolean; may: EffectKind[]; busy: boolean; free: { kind: EffectKind; place: string }[] }
const and = (l: string[]) => l.length < 2 ? l.join("") : `${l.slice(0, -1).join(", ")} and ${l.at(-1)}`, DAY = 86_400_000;

export class Crew {
  constructor(private w: Wingman) {}
  /** The one the last answer was about, for "pause it until Monday". */
  private about: { slug: string; task: number } | null = null;
  meant(slug: string, task: number | null) { if (task != null) this.about = { slug, task }; }
  /** Only while nothing else was asked since. */
  near(newest = 0): string | undefined { const a = this.about; return a && a.task >= newest && this.w.agents.get(a.slug) ? a.slug : undefined; }
  /** Those that are the owner's, without Wingman's own. */
  mine(): Agent[] { return this.w.agents.list().filter(a => a.slug !== LOOKOUT && a.slug !== SELF && a.origin !== "wingman" && (this.w.testing || a.origin !== "test")); }
  team(near?: string): Team { return { agents: this.w.agents.list().filter(a => a.slug !== LOOKOUT && a.slug !== SELF).map(a => ({ slug: a.slug, name: a.name, schedule: a.schedule })), near, now: Date.now(), tz: this.w.ownerZone() ?? "America/New_York", else: n => !!this.w.hands.knows(n), find: s => this.w.agents.find(s)?.slug ?? null }; }

  private was(a: Agent): Was { return { slug: a.slug, name: a.name, schedule: a.schedule, task: a.task, paused: a.status === "paused", until: kvGet(this.w.db, `agent:until:${a.id}`) ?? null, quiet: this.quiet(a), may: a.may, busy: this.w.agentBusy(a.id), free: this.w.agents.free(a.id) }; }
  /** It works as always, and only its questions ring. */
  quiet(a: Agent): boolean { return !this.w.notices.rings(a.slug); }
  private keep(a: Agent, say: string, task: number | null) { this.w.back.note({ on: "agent", id: a.id, was: this.was(a) }, say, task); }
  /** "Undo": what it is called, its hours, its pause, and that it is there at all. */
  restore(id: number, was: Was) {
    const w = this.w; let a = w.agents.byId(id); if (!a) throw new Error("That agent is gone for good.");
    if (!a.active) { if (!w.agents.revive(id, was.slug)) throw new Error("That agent is gone for good."); w.db.prepare("delete from kv where k=?").run(`agent:gone:${id}`); a = w.agents.byId(id)!; }
    w.agents.set(id, { name: was.name, task: was.task, may: was.may }); w.agents.setFree(id, was.free); w.notices.setRings(a.slug, !was.quiet); w.scheduleAgent(a, was.schedule, was.task ?? undefined); w.pauseAgent(a, was.paused); if (was.paused && was.until) kvSet(w.db, `agent:until:${id}`, was.until);
    if (was.busy && !was.paused && !w.agentBusy(id)) w.tellAgent(w.agents.byId(id)!, "Carry on where you stopped.", "note"); w.refreshWarm(); w.emit({ type: "agents" });
  }
  /** Gone from every list and doing nothing any more. What it knew and where it is signed in goes a day later, so that until then it can come back. */
  retire(a: Agent) { const w = this.w; w.endAgent(a); kvSet(w.db, `agent:gone:${a.id}`, JSON.stringify({ slug: a.slug, at: Date.now() })); w.agents.remove(a.id); w.audit.log("owner", "agent.remove", a.slug); w.refreshWarm(); w.emit({ type: "agents" }); }
  /** Those whose day is over, or whose place somebody new takes: a new agent never finds what an old one of that name left. */
  clear(slug: string | null = null, now = Date.now()) {
    const w = this.w;
    for (const r of w.db.prepare("select k, v from kv where k like 'agent:gone:%'").all() as { k: string; v: string }[]) { const g = JSON.parse(r.v) as { slug: string; at: number }, id = Number(r.k.split(":")[2]); if (slug !== null ? g.slug !== slug : now - g.at < DAY) continue; w.forgetAgent(id, g.slug); w.db.prepare("delete from kv where k=?").run(r.k); }
  }
  /** Pauses that said how long. */
  wake(now = Date.now()) {
    for (const r of this.w.db.prepare("select k, v from kv where k like 'agent:until:%'").all() as { k: string; v: string }[]) { if (Number(r.v) > now) continue; const a = this.w.agents.byId(Number(r.k.split(":")[2])); this.w.db.prepare("delete from kv where k=?").run(r.k); if (a?.active && a.status === "paused") this.w.pauseAgent(a, false); }
  }

  private next(a: Agent): string { const t = this.w.agentView(this.w.agents.byId(a.id)!).next; return t ? ` It runs again ${this.w.sayMoment(t).replace(/^(?=[A-Z][a-z]+day\b)/, "on ")}.` : ""; }
  private pick(who: string[] | "all"): Agent[] { return who === "all" ? this.mine() : who.map(s => this.w.agents.get(s)).filter((a): a is Agent => !!a); }

  /** Does it and says what is so now. */
  async do(ask: Steer, task: number | null): Promise<{ ok: boolean; say: string }> {
    const w = this.w, all = this.pick(ask.who), names = and(all.map(a => a.name)), one = all.length === 1 ? all[0]! : null, every = ask.who === "all" && all.length > 2, them = every ? `All ${all.length}` : names, are = (n: number) => n > 1 ? "are" : "is", yes = (say: string) => ({ ok: true, say });
    if (!all.length) return ask.who === "all" ? yes("You have no agents yet. Say what one should do, and it starts.") : { ok: false, say: "That agent is gone." };
    if (one && ask.do !== "remove") this.meant(one.slug, task);
    switch (ask.do) {
      case "count": return yes(`You have ${all.length === 1 ? "one agent" : `${all.length} agents`}: ${names}.`);
      case "stop": {
        const busy = all.filter(a => w.agentBusy(a.id) || a.status === "waiting"); for (const a of busy) w.stopAgent(a);
        if (busy.length) return yes(`${and(busy.map(a => a.name))} stopped.${busy.length === 1 ? this.next(busy[0]!) : ""}`);
        // Not at work, but it would start again by itself: that is what they want to end.
        const back = all.filter(a => a.schedule && a.status !== "paused"); if (one && back.length) return this.do({ do: "pause", who: [one.slug] }, task);
        return yes(one ? one.status === "paused" ? `${one.name} is paused already.` : `${one.name} isn't doing anything right now.` : `None of them is working right now.${back.length ? ` ${and(back.map(a => a.name))} still ${back.length > 1 ? "come" : "comes"} back by ${back.length > 1 ? "themselves" : "itself"}. Say “pause all my agents” to end that too.` : ""}`);
      }
      case "pause": {
        for (const a of all) { if (a.status !== "paused" || ask.until) this.keep(a, a.status === "paused" ? `${a.name} is paused as before.` : `${a.name} is back on.`, task); w.pauseAgent(a, true, ask.until); }
        return yes(`${them} ${are(all.length)} paused${ask.until ? ` until ${w.sayMoment(ask.until)}` : ""}.`);
      }
      case "resume": {
        if (ask.who === "all" && w.paused) w.goAhead(); const off = all.filter(a => a.status === "paused"); for (const a of off) w.pauseAgent(a, false);
        if (off.length) return yes(`${off.length === all.length ? them : and(off.map(a => a.name))} ${are(off.length)} back on.${off.length === 1 ? this.next(off[0]!) : ""}`);
        return one ? this.run(one) : yes("None of them was paused.");
      }
      case "run": {
        if (ask.at) { for (const a of all) w.runAgentAt(a, ask.at); return yes(`${names} ${all.length > 1 ? "run" : "runs"} ${w.sayMoment(ask.at).replace(/^(?=[A-Z][a-z]+day\b)/, "on ")}.`); }
        if (one) { w.showAgent(one.slug, task); return this.run(one); } for (const a of all) this.run(a); return yes(`${them} ${are(all.length)} on it.`);
      }
      case "remove": {
        for (const a of all) { this.keep(a, `${a.name} is back.`, task); this.retire(a); }
        return yes(one ? `${one.name} is gone.` : `${every ? `All ${all.length} are gone` : `${names} are gone`}.${every ? ` That was ${names}.` : ""}`);
      }
      case "mute": case "unmute": {
        const on = ask.do === "mute"; for (const a of all) { if (this.quiet(a) !== on) this.keep(a, on ? `${a.name} rings again.` : `${a.name} is quiet again.`, task); w.notices.setRings(a.slug, !on); w.audit.log("owner", "agent.change", a.slug, ask.do); }
        const s = all.length > 1; return yes(on ? `${them} ${s ? "don't" : "doesn't"} ring any more. What ${s ? "they find" : "it finds"} is on ${s ? "their pages" : "its page"}, and ${s ? "they still ask" : "it still asks"} when ${s ? "they need" : "it needs"} you.` : `${them} ${s ? "tell" : "tells"} you again when something is done.`);
      }
      case "may": {
        const kinds = ask.kinds.filter(k => k !== "buy"), money = ask.kinds.includes("buy"), s = all.length > 1, verbs = (l: string[], j = "and") => l.length < 2 ? l.join("") : `${l.slice(0, -1).join(", ")} ${j} ${l.at(-1)}`;
        if (ask.on && !kinds.length) return yes(`${them} always ${s ? "ask" : "asks"} before spending money. That stays.`);
        for (const a of all) {
          this.keep(a, `${a.name} asks as before.`, task); w.agents.set(a.id, { may: ask.on ? [...new Set([...a.may, ...kinds])] : a.may.filter(k => !(ask.kinds as string[]).includes(k)) }); if (!ask.on) w.agents.setFree(a.id, w.agents.free(a.id).filter(f => !(ask.kinds as string[]).includes(f.kind))); w.audit.log("owner", "agent.change", a.slug, `may ${ask.on ? "" : "not "}${ask.kinds.join(", ")}`);
          // What it is waiting to hear about right now is answered with it.
          if (ask.on) for (const q of w.agents.openAsks()) if (q.agent === a.id && q.does.length && q.does.every(d => (kinds as string[]).includes(d))) w.answerAsk(q.id, true);
        }
        w.emit({ type: "agents" }); return yes(ask.on ? `${them} may ${verbs(kinds)} without asking now.${money ? ` Before spending money ${s ? "they" : "it"} always ${s ? "ask" : "asks"}.` : ""}` : `${them} ${s ? "ask" : "asks"} before ${s ? "they" : "it"} ${verbs(ask.kinds.map(k => s ? k : `${k}s`), "or")} now.`);
      }
      case "name": {
        const a = one!, name = ask.name.slice(0, 40), other = w.agents.list().find(x => x.id !== a.id && x.name.toLowerCase() === name.toLowerCase()); if (other) return { ok: false, say: `You already have an agent called ${other.name}.` };
        this.keep(a, `It's called ${a.name} again.`, task); w.agents.set(a.id, { name }); w.audit.log("owner", "agent.change", a.slug, "name"); w.refreshWarm(); w.emit({ type: "agents" }); return yes(`It's called ${name} now.`);
      }
      case "when": {
        for (const a of all) { this.keep(a, a.schedule ? `${a.name} runs ${sayHours(a.schedule)} again.` : `${a.name} only runs when you ask for it again.`, task); w.scheduleAgent(a, ask.schedule || null); w.audit.log("owner", "agent.change", a.slug, "schedule"); } w.emit({ type: "agents" });
        const off = all.some(a => a.status === "paused"), s = all.length > 1 ? "" : "s"; return yes(`${names} ${ask.schedule ? `now run${s} ${sayHours(ask.schedule)}` : `now only run${s} when you ask for it`}.${off ? ` ${all.length > 1 ? "They are" : "It is"} still paused.` : ""}`);
      }
      case "found": {
        const said = all.map(a => ({ a, m: w.agents.messages(a.id, 30).filter(m => m.who === "agent" && !m.text.startsWith("I stopped: ")).at(-1) }));
        if (one) { w.showAgent(one.slug, task); const m = said[0]!.m; if (!m) return yes(`Nothing yet. ${w.whoDoesWhat(one.name, task)}`); w.agents.see(one.id); w.emit({ type: "agents" }); return yes(`${one.name}, ${this.at(m.ts)}: ${this.short(m.text)}`); }
        return yes(said.map(({ a, m }) => m ? `${a.name}, ${this.at(m.ts)}: ${this.short(m.text, 300)}` : `${a.name}: nothing yet.`).join("\n\n"));
      }
      case "open": {
        const a = one ?? all[0]!; w.agents.see(a.id); if (await w.goTo(`agent:${a.slug}`)) return yes(w.whoDoesWhat(a.name)); return yes(w.whoDoesWhat(a.name, task));
      }
    }
  }
  /** Now, whatever its hours say. One that was stopped in the middle goes on from there. */
  private run(a: Agent): { ok: boolean; say: string } {
    const w = this.w; if (w.agentBusy(a.id)) return { ok: true, say: `${a.name} is already on it.` }; if (this.w.agents.openAsks().some(x => x.agent === a.id)) return { ok: true, say: w.whoDoesWhat(a.name) };
    const cut = (w.db.prepare("select status from queue where lane='agent' and json_extract(task,'$.agent')=? order by id desc limit 1").get(a.id) as any)?.status === "cancelled";
    w.goAhead(); if (a.status === "paused") w.pauseAgent(a, false); w.tellAgent(w.agents.byId(a.id)!, cut ? "Carry on where you stopped." : `The owner wants a run now. ${a.task ?? "Do your job once more, with what is there today."}`, "note"); return { ok: true, say: `${a.name} is on it.` };
  }
  private at(ts: number): string { const tz = this.w.ownerZone() ?? "America/New_York", day = (t: number) => new Date(t).toLocaleDateString("en-US", { timeZone: tz }), clock = new Date(ts).toLocaleTimeString("en-US", { timeZone: tz, hour: "numeric", minute: "2-digit" }), now = Date.now(); return day(ts) === day(now) ? clock : day(ts) === day(now - DAY) ? `yesterday, ${clock}` : new Date(ts).toLocaleDateString("en-US", { timeZone: tz, weekday: "long", month: "long", day: "numeric" }); }
  /** Whole paragraphs, as far as they are for an answer. All of it stands on its page. */
  private short(text: string, most = 900): string { const t = text.trim(); if (t.length <= most) return t; const cut = t.slice(0, most), end = Math.max(cut.lastIndexOf("\n\n"), cut.search(/[.!?](?=[^.!?]*$)/) + 1); return `${cut.slice(0, end > most / 3 ? end : most).trimEnd()} …`; }

  /** Said on its own page. True when it was about how it works, and is done: it answers there in its own voice. */
  async here(a: Agent, text: string): Promise<boolean> {
    const ask = steerHere(text, this.team(a.slug)); if (!ask || ask.do === "run" && !ask.at) return false; // "run again" it can do itself
    const w = this.w, id = w.agents.say(a.id, "owner", text); w.agents.read(id); const r = await this.do(ask, null).catch((e: any) => ({ ok: false, say: String(e.message) })), now = w.agents.get(a.slug);
    if (now) { w.agents.say(now.id, "agent", asItself(r.say, a.name)); w.agents.see(now.id); } w.emit({ type: "agents" }); return true;
  }
}
/** "Scout is paused until Monday" in its own mouth. */
export function asItself(say: string, name: string): string {
  const N = name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), s = say.replace(new RegExp(`^${N} is\\b`), "I'm").replace(new RegExp(`^${N} isn't\\b`), "I'm not").replace(new RegExp(`^${N} now (only )?runs\\b`), "I now $1run").replace(new RegExp(`^${N} runs\\b`), "I run").replace(new RegExp(`^${N} stopped\\b`), "I stopped").replace(/^It's called (.+) now\.$/, "I'm called $1 now.").replace(/ It runs again\b/, " I run again").replace(/ It is still\b/, " I'm still"); return s;
}
