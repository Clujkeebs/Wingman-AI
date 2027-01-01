// Steering the owner's agents, done at once and without a model: stop, pause, carry on, run now or later, other hours, another name, gone.
// What changes an agent can be taken back for a day, also that it is gone: until then nothing of it is thrown away.
import { createHash } from "node:crypto";
import type { Agent } from "../core/agents.js";
import { kvGet, kvSet } from "../core/db.js";
import type { EffectKind } from "../core/effects.js";
import { describeHours, recurrence } from "./crew-hours.js";
import { steerHere, type Steer, type Team } from "../core/steer.js";
import { LOOKOUT, type Wingman } from "./wingman.js";
import { SELF } from "./ship.js";

/** What one step changed about an agent, as it was before. Nothing else is touched when that step is taken back: a permission that was taken
 *  away since stays away, and a pause from later stays a pause. */
export interface Was { slug: string; /** It was there. */ here?: boolean; name?: string; hours?: { schedule: string | null; task: string | null; timezone?: string; expected?: string; off?: {schedule:string; task:string; timezone?:string} }; pause?: { on: boolean; until: string | null; /** It was in the middle of something, or waited for an answer. */ busy: boolean }; quiet?: boolean; may?: { may: EffectKind[]; free: { kind: EffectKind; place: string }[] }; once?: number[] }
const and = (l: string[]) => l.length < 2 ? l.join("") : `${l.slice(0, -1).join(", ")} and ${l.at(-1)}`, DAY = 86_400_000;

const COUNTS = ["", "One", "Two", "Three", "Four", "Five", "Six", "Seven", "Eight", "Nine"], safe = (s: string | null | undefined): any => { try { return JSON.parse(s ?? "null"); } catch { return null; } };
export class Crew {
  constructor(private w: Wingman) {}
  /** The one the last answer was about, for "pause it until Monday". */
  private about: { slug: string; task: number; loose: boolean } | null = null;
  /** `loose`: they heard about it, and did nothing with it. "Delete it" may then be what it told them about. */
  meant(slug: string, task: number | null, loose = false) { if (task != null) this.about = { slug, task, loose }; }
  meantAll(task: number | null) { this.meant("*", task); }
  /** Those that are the owner's, without Wingman's own. */
  mine(): Agent[] { return this.w.agents.list().filter(a => a.slug !== LOOKOUT && a.slug !== SELF && a.origin !== "wingman" && (this.w.testing || a.origin !== "test")); }
  /** `newest`: the last thing they asked. What was meant holds only while nothing else was asked since. */
  team(newest = 0, here?: string): Team { const m = this.about && this.about.task >= newest ? this.about : null, near = here ?? (m && this.w.agents.get(m.slug) ? m.slug : undefined); return { agents: this.w.agents.list().filter(a => a.slug !== LOOKOUT && a.slug !== SELF).map(a => ({ slug: a.slug, name: a.name, schedule: a.schedule, waits: a.status === "waiting" || this.w.asksOwner(a.id) })), near, loose: !!m?.loose, those: m?.slug === "*", now: Date.now(), tz: this.w.ownerZone() ?? "America/New_York", else: n => !!this.w.hands.knows(n), find: s => this.w.agents.find(s)?.slug ?? null }; }

  /** Undo is persisted across restarts. A panel edit token deliberately
   * expires at restart, so bind this to the saved timer generation instead.
   * Include the last deactivated job when a command removed the schedule. */
  private hoursStamp(id: number): string {
    const w = this.w, a = w.agents.byId(id)!;
    const view = w.agentModelView(a);
    const main = "kind='agent' and json_extract(spec,'$.agent')=? and json_extract(spec,'$.once') is null and json_extract(spec,'$.routine') is null";
    const jobs = w.db.prepare(`select id, active, schedule, spec, next_at, last_at from jobs where ${main} and active in (1,2) order by id`).all(id);
    const last = jobs.length ? null : w.db.prepare(`select max(id) as generation from jobs where ${main}`).get(id);
    return createHash("sha256").update(JSON.stringify([
      "clock", a.id, a.created, a.slug, a.name, a.role, a.repo, a.branch, a.schedule, a.task, a.may,
      a.status==="paused", w.paused, view.selected, view.choices, view.server, view.fallback,
      w.auto.on, w.ais.role("agents")?.id, w.modelHold(id), kvGet(w.db,`agent:title:${id}`),
      kvGet(w.db,`agent:off:${id}`), jobs, last
    ])).digest("hex");
  }
  private was(a: Agent, what: ("here" | "name" | "hours" | "pause" | "quiet" | "may" | "once")[]): Was {
    const w = this.w;
    const main = what.includes("hours") ? w.routines.list(a).find(r=>r.id==="m1") : undefined;
    const hours: NonNullable<Was["hours"]> = {schedule:a.schedule, task:a.task, timezone:main?.timezone};
    if (what.includes("here") && main?.schedule && !a.schedule && !main.on) {
      // Removal clears this separately stored switch. Undo must restore
      // the disabled timing without scheduling even a temporary run.
      hours.off = {schedule:main.schedule, task:main.task, timezone:main.timezone};
    }
    const all: Required<Was> = { slug: a.slug, here: true, name: a.name, hours, pause: { on: a.status === "paused", until: kvGet(w.db, `agent:until:${a.id}`) ?? null, busy: w.agentBusy(a.id) || w.asksOwner(a.id) }, quiet: this.quiet(a), may: { may: a.may, free: w.agents.free(a.id) }, once: w.onceOf(a.id) };
    return { slug: a.slug, ...Object.fromEntries(what.map(k => [k, all[k]])) };
  }
  /** It works as always, and only its questions ring. */
  quiet(a: Agent): boolean { return !this.w.notices.rings(a.slug); }
  private keep(a: Agent, say: string, task: number | null, ...what: Parameters<Crew["was"]>[1]) { this.w.back.note({ on: "agent", id: a.id, was: this.was(a, what) }, say, task); }
  /** "Undo", for exactly what that step changed. */
  restore(id: number, was: Was) {
    const w = this.w; let a = w.agents.byId(id); if (!a) throw new Error("That agent is gone for good.");
    if (!a.active) { if (!was.here || !w.agents.revive(id, was.slug)) throw new Error("That agent is gone."); w.db.prepare("delete from kv where k=?").run(`agent:gone:${id}`); a = w.agents.byId(id)!; w.shelve(a.slug, id, true); }
    else if (was.here) throw new Error(`${a.name} is there already.`);
    if (was.name !== undefined) w.agents.set(id, { name: was.name }); if (was.may) { w.agents.set(id, { may: was.may.may }); w.agents.setFree(id, was.may.free); } if (was.quiet !== undefined) w.notices.setRings(a.slug, !was.quiet);
    if (was.here) w.routines.rest(id, false);
    if (was.hours) {
      const saved = was.hours;
      if (saved.expected !== undefined && this.hoursStamp(id) !== saved.expected)
        throw new Error("The routine changed after that edit. Check its current hours before making another change.");
      const zone = saved.timezone ?? w.routines.list(a).find(r=>r.id==="m1")?.timezone;
      if (saved.schedule) { w.goodSchedule(saved.schedule); w.routineZone(zone); }
      w.db.exec("savepoint restore_hours");
      try {
        w.agents.set(id, { task: saved.task });
        w.scheduleAgent(w.agents.byId(id)!, saved.schedule, saved.task ?? undefined, zone);
        if (saved.off && !saved.schedule && was.here)
          kvSet(w.db, `agent:off:${id}`, JSON.stringify(saved.off));
        w.db.exec("release restore_hours");
      } catch (e) {
        w.db.exec("rollback to restore_hours; release restore_hours");
        throw e;
      }
      w.emit({type:"flows"});
    }
    if (was.once) { w.dropOnce(id); for (const at of was.once) if (at > Date.now()) w.runAgentAt(w.agents.byId(id)!, at); }
    if (was.pause) { w.pauseAgent(w.agents.byId(id)!, was.pause.on, was.pause.until ? Number(was.pause.until) : undefined); if (was.pause.busy && !was.pause.on && !w.agentBusy(id) && !w.asksOwner(id)) w.tellAgent(w.agents.byId(id)!, "Carry on where you stopped. What you had asked is closed: ask it again if you still need it.", "note"); }
    w.refreshWarm(); w.emit({ type: "agents" });
  }
  /** Gone from every list and doing nothing any more. What it knew and where it is signed in goes a day later, so that until then it can come back. */
  retire(a: Agent) { const w = this.w; w.endAgent(a); kvSet(w.db, `agent:gone:${a.id}`, JSON.stringify({ slug: a.slug, at: Date.now() })); w.shelve(a.slug, a.id); w.agents.remove(a.id); w.audit.log("owner", "agent.remove", a.slug); w.refreshWarm(); w.emit({ type: "agents" }); }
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
  private when(at: number): string { return this.w.sayMoment(at).replace(/^(?=[A-Z][a-z]+day\b)/, "on "); }
  private pick(who: string[] | "all"): Agent[] { return who === "all" ? this.mine() : who.map(s => this.w.agents.get(s)).filter((a): a is Agent => !!a); }

  /** Who did what since then, and what needs them: from what the runs really came to, so nothing in it is made up. */
  roundup(since: number): { rows: { slug: string; did: string; needs: string | null }[]; say: string } {
    const w = this.w, cut = (s: string, n: number) => { const t = s.replace(/\*\*|^#+ /gm, "").replace(/\s+/g, " ").trim(), one = t.match(/^.{12,}?[.!?](?= |$)/)?.[0] ?? t, k = one.length <= n ? one : t; return (k.length > n ? `${k.slice(0, n).replace(/\s+\S*$/, "")}…` : k).replace(/[.;,]$/, ""); };
    const rows = this.mine().flatMap(a => {
      const runs = w.runs.list(a.id, 60).filter(r => (r.end ?? r.start) >= since), last = runs.find(r => r.result && (r.outcome === "done" || r.outcome === "partial")), bad = runs[0] && (runs[0].outcome === "failed" || runs[0].outcome === "limit") ? runs[0] : null, asks = w.agents.openAsks().filter(x => x.agent === a.id), q = asks[0]?.text ?? (a.status === "waiting" ? safe(kvGet(w.db, `agent:options:${a.id}`))?.q : null) ?? null, busy = w.agentBusy(a.id);
      if (!runs.length && !q && !busy) return []; const did = last ? cut(last.result, 110) : busy ? `Working: ${cut(w.agentView(a).step ?? "just started", 80)}` : bad ? "Didn't get it done" : runs.length ? "Looked, nothing new" : "Nothing yet";
      return [{ slug: a.slug, name: a.name, did, needs: q ? cut(String(q), 110) : bad ? `It stopped: ${cut(bad.error || "no reason given", 80)}` : null }];
    }).sort((x, y) => Number(!!y.needs) - Number(!!x.needs)), needs = rows.filter(r => r.needs), idle = this.mine().length - rows.length;
    const say = !rows.length ? "Nobody ran since then." : rows.length === 1 ? `${rows[0]!.name}: ${rows[0]!.did}.${rows[0]!.needs ? ` It needs you: ${rows[0]!.needs}${/[?!.…]$/.test(rows[0]!.needs) ? "" : "."}` : ""}` : `${COUNTS[rows.length] ?? rows.length} of them were busy${idle ? "" : ", that is everybody"}. ${needs.length ? `${needs.length === 1 ? `${needs[0]!.name} needs you: ${needs[0]!.needs}${/[?!.…]$/.test(needs[0]!.needs!) ? "" : "."}` : `${COUNTS[needs.length] ?? needs.length} things need you, ${and(needs.slice(0, 3).map(r => r.name))} first.`}` : "Nothing needs you."}`;
    return { rows: rows.map(({ slug, did, needs }) => ({ slug, did, needs })), say };
  }
  /** Does it and says what is so now. */
  async do(ask: Steer, task: number | null, sent?: string): Promise<{ ok: boolean; say: string }> {
    const w = this.w, all = this.pick(ask.who), names = and(all.map(a => a.name)), one = all.length === 1 ? all[0]! : null, every = ask.who === "all" && all.length > 2, them = every ? `All ${all.length}` : names, are = (n: number) => n > 1 ? "are" : "is", yes = (say: string) => ({ ok: true, say });
    if (!all.length) return ask.who === "all" ? yes("You have no agents yet. Say what one should do, and it starts.") : { ok: false, say: "That agent is gone." };
    if (one && ask.do !== "remove") this.meant(one.slug, task, ask.do === "found" || ask.do === "open"); else if (!one && ask.do !== "remove") this.meantAll(task);
    switch (ask.do) {
      case "roundup": { const r = this.roundup(ask.since); if (r.rows.length > 1) w.show({ kind: "crew", rows: r.rows }, { task }); return yes(r.say); }
      case "count": return yes(`You have ${all.length === 1 ? "one agent" : `${all.length} agents`}: ${names}.`);
      case "stop": {
        const busy = all.filter(a => w.agentBusy(a.id) || a.status === "waiting"); for (const a of busy) w.stopAgent(a);
        if (busy.length) return yes(`${and(busy.map(a => a.name))} stopped.${busy.length === 1 ? this.next(busy[0]!) : ""}`);
        // Not at work, but it would start again by itself: that is what they want to end.
        const soon = one ? w.onceOf(one.id) : []; if (one && soon.length && one.status !== "paused" && !one.schedule) { this.keep(one, `${one.name} runs ${this.when(soon[0]!)} after all.`, task, "once"); w.dropOnce(one.id); w.emit({ type: "agents" }); return yes(`${one.name} doesn't run ${this.when(soon[0]!)} any more.`); }
        const back = all.filter(a => a.schedule && a.status !== "paused"); if (one && back.length) return this.do({ do: "pause", who: [one.slug] }, task);
        return yes(one ? one.status === "paused" ? `${one.name} is paused already.` : `${one.name} isn't doing anything right now.` : `None of them is working right now.${back.length ? ` ${and(back.map(a => a.name))} still ${back.length > 1 ? "come" : "comes"} back by ${back.length > 1 ? "themselves" : "itself"}. Say “pause all my agents” to end that too.` : ""}`);
      }
      case "pause": {
        for (const a of all) { if (a.status !== "paused" || ask.until) this.keep(a, a.status === "paused" ? `${a.name} is paused as before.` : `${a.name} is back on.`, task, "pause"); w.pauseAgent(a, true, ask.until); }
        return yes(`${them} ${are(all.length)} paused${ask.until ? ` until ${w.sayMoment(ask.until)}` : ""}.`);
      }
      case "resume": {
        if (ask.who === "all" && w.paused) w.goAhead(); const off = all.filter(a => a.status === "paused"); for (const a of off) w.pauseAgent(a, false);
        if (off.length) return yes(`${off.length === all.length ? them : and(off.map(a => a.name))} ${are(off.length)} back on.${off.length === 1 ? this.next(off[0]!) : ""}`);
        return one ? this.run(one) : yes("None of them was paused.");
      }
      case "run": {
        if (ask.at) {
          // One that is paused has to be awake for it, and is from then on.
          const off = all.filter(a => a.status === "paused"); for (const a of all) { this.keep(a, `${a.name} doesn't run then.`, task, "once", ...(off.includes(a) ? ["pause" as const] : [])); w.runAgentAt(a, ask.at); if (off.includes(a)) w.pauseAgent(a, true, ask.at); }
          return yes(`${names} ${all.length > 1 ? "run" : "runs"} ${this.when(ask.at)}.${off.length ? ` Until then ${off.length > 1 ? "they stay" : all.length > 1 ? `${off[0]!.name} stays` : "it stays"} paused.` : ""}`);
        }
        if (one) { w.showAgent(one.slug, task); return this.run(one); } for (const a of all) this.run(a); return yes(`${them} ${are(all.length)} on it.`);
      }
      case "remove": {
        for (const a of all) { this.keep(a, `${a.name} is back.`, task, "here", "hours", "pause", "may", "once"); this.retire(a); }
        return yes(one ? `${one.name} is gone.` : `${every ? `All ${all.length} are gone` : `${names} are gone`}.${every ? ` That was ${names}.` : ""}`);
      }
      case "mute": case "unmute": {
        const on = ask.do === "mute"; for (const a of all) { if (this.quiet(a) !== on) this.keep(a, on ? `${a.name} rings again.` : `${a.name} is quiet again.`, task, "quiet"); w.notices.setRings(a.slug, !on); w.audit.log("owner", "agent.change", a.slug, ask.do); }
        const s = all.length > 1; return yes(on ? `${them} ${s ? "don't" : "doesn't"} ring any more. What ${s ? "they find" : "it finds"} is on ${s ? "their pages" : "its page"}, and ${s ? "they still ask" : "it still asks"} when ${s ? "they need" : "it needs"} you.` : `${them} ${s ? "tell" : "tells"} you again when something is done.`);
      }
      case "may": {
        const money = ask.kinds.includes("buy"), s = all.length > 1, verbs = (l: string[], j = "and") => l.length < 2 ? l.join("") : `${l.slice(0, -1).join(", ")} ${j} ${l.at(-1)}`; let kinds = ask.kinds.filter(k => k !== "buy");
        if (ask.on && !kinds.length) return yes(`${them} always ${s ? "ask" : "asks"} before spending money. That stays.`);
        // Everybody can read a post, so that is not let go of with half a sentence.
        if (ask.on && kinds.includes("post") && await w.askConfirm(`Let ${names} post in public without asking you?`, [], false, undefined, ["grant"]) !== "approved") { kinds = kinds.filter(k => k !== "post"); if (!kinds.length) return yes(`Okay, ${names} still ${s ? "ask" : "asks"} before posting.`); }
        for (const a of all) { this.keep(a, `${a.name} asks as before.`, task, "may"); w.agents.set(a.id, { may: ask.on ? [...new Set([...a.may, ...kinds])] : a.may.filter(k => !(ask.kinds as string[]).includes(k)) }); if (!ask.on) w.agents.setFree(a.id, w.agents.free(a.id).filter(f => !(ask.kinds as string[]).includes(f.kind))); w.audit.log("owner", "agent.change", a.slug, `may ${ask.on ? "" : "not "}${(ask.on ? kinds : ask.kinds).join(", ")}`); }
        // What was asked before that still needs its own yes: it may be the very thing somebody else talked it into.
        const open = ask.on ? w.agents.openAsks().filter(q => all.some(a => a.id === q.agent)).length : 0;
        w.emit({ type: "agents" }); return yes(ask.on ? `${them} may ${verbs(kinds)} without asking now.${money ? ` Before spending money ${s ? "they" : "it"} always ${s ? "ask" : "asks"}.` : ""}${open ? ` What ${s ? "they" : "it"} asked before still waits for your answer.` : ""}` : `${them} ${s ? "ask" : "asks"} before ${s ? "they" : "it"} ${verbs(ask.kinds.map(k => s ? k : `${k}s`), "or")} now.`);
      }
      case "name": {
        const a = one!, name = ask.name.slice(0, 40), other = w.agents.list().find(x => x.id !== a.id && x.name.toLowerCase() === name.toLowerCase()); if (other) return { ok: false, say: `You already have an agent called ${other.name}.` };
        this.keep(a, `It's called ${a.name} again.`, task, "name"); w.agents.set(a.id, { name }); w.audit.log("owner", "agent.change", a.slug, "name"); w.refreshWarm(); w.emit({ type: "agents" }); return yes(`It's called ${name} now.`);
      }
      case "when": {
        const viewer = w.ownerZone(sent) ?? "America/New_York";
        const schedule = ask.schedule ? w.goodSchedule(ask.schedule) : null;
        const changes = all.map(a => {
          const row = w.routines.list(a).find(r => r.id === "m1");
          const zone = w.routineZone(row?.timezone ?? viewer);
          return {a,row,zone};
        });
        const stopped = changes.find(x => x.row && !x.row.on);
        if (stopped) return { ok:false, say:`${stopped.a.name} has that routine switched off. Open its routines to review the timing. Nothing changed.` };

        const replies: string[] = [];
        let changed = false;
        w.db.exec("savepoint crew_hours");
        try {
          for (const {a,row,zone} of changes) {
            const words = schedule ? recurrence(schedule,zone,viewer) : "only when you ask for it";
            if (schedule === a.schedule) {
              replies.push(`${a.name} already runs ${words}.`);
              continue;
            }
            // Keep the actual stored clock and task. The last device to send
            // a message can have a completely different time zone.
            const was = this.was(a, ["hours"]);
            const undo = a.schedule ? `${a.name} runs ${recurrence(a.schedule,zone,viewer)} again.` : `${a.name} only runs when you ask for it again.`;
            w.scheduleAgent(a, schedule, row?.task, zone);
            was.hours!.expected = this.hoursStamp(a.id);
            w.back.note({on:"agent",id:a.id,was},undo,task);
            w.audit.log("owner", "agent.change", a.slug, "schedule");
            const outcome = schedule ? `now runs ${words}` : "now only runs when you ask for it";
            replies.push(`${a.name} ${outcome}.` + (a.status==="paused" ? " It is still paused." : ""));
            changed = true;
          }
          w.db.exec("release crew_hours");
        } catch (e) {
          w.db.exec("rollback to crew_hours; release crew_hours");
          throw e;
        }
        if (changed) { w.emit({type:"agents"}); w.emit({type:"flows"}); }
        return yes(replies.join(" "));
      }
      case "hours": {
        const viewer = w.ownerZone(sent) ?? "America/New_York";
        return yes(all.map(a => describeHours(a.name, w.routines.list(a), viewer,
          a.status === "paused" || w.paused, Number(kvGet(w.db, `agent:until:${a.id}`) ?? 0))).join(" "));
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
    if (await this.w.night.here(a, text)) return true;
    const ask = steerHere(text, this.team(0, a.slug)); if (!ask || ask.do === "run" && !ask.at) return false; // "run again" it can do itself
    const w = this.w, id = w.agents.say(a.id, "owner", text); w.agents.read(id); const r = await this.do(ask, null).catch((e: any) => ({ ok: false, say: String(e.message) })), now = w.agents.get(a.slug);
    if (now) { w.agents.say(now.id, "agent", asItself(r.say, a.name)); w.agents.see(now.id); } w.emit({ type: "agents" }); return true;
  }
}
/** "Scout is paused until Monday" in its own mouth. */
export function asItself(say: string, name: string): string {
  const N = name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), s = say.replace(new RegExp(`^${N} already runs\\b`), "I already run").replace(new RegExp(`^${N} has\\b`), "I have").replace(new RegExp(`^${N} is\\b`), "I'm").replace(new RegExp(`^${N} isn't\\b`), "I'm not").replace(new RegExp(`^${N} now (only )?runs\\b`), "I now $1run").replace(new RegExp(`^${N} runs\\b`), "I run").replace(new RegExp(`^${N} stopped\\b`), "I stopped").replace(/^It's called (.+) now\.$/, "I'm called $1 now.").replace(/ It runs again\b/, " I run again").replace(/ It is still\b/, " I'm still"); return s;
}
