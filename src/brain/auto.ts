// "Auto": the AI is picked for each thing they ask, from those they connected, by how big it is, what is used up, what is down, and whether it
// is about something private. It changes in the middle of a job when the one that works on it runs out. Without Auto their own choice holds.
import type { Agent } from "../core/agents.js";
import type { Ai } from "../core/ais.js";
import { kvGet, kvSet } from "../core/db.js";
import { gauge, strength, type Gauge } from "../core/gauge.js";
import type { Wingman } from "./wingman.js";

export interface Window { used: number; resets: number | null }
export interface PlanUsage { name: string; day: Window | null; week: Window | null; at: number }
export interface Pick { at: number; what: string; ai: string; why: string }
const NEED = { small: 1, normal: 2, big: 3 } as const, USUAL = "Wingman’s usual AI";

export class Auto {
  private last: Pick[] = [];
  /** An AI that just failed is left alone for a while. */
  private rest = new Map<number, number>();
  constructor(private w: Wingman) {}
  get on() { return kvGet(this.w.db, "ai:auto") === "1"; }
  set(on: boolean) { kvSet(this.w.db, "ai:auto", on ? "1" : "0"); this.w.audit.log("owner", "ai.auto", on ? "on" : "off"); this.w.emit({ type: "ais" }); }
  view() { return { on: this.on, last: this.last.slice(0, 5) }; }
  failed(ai: Ai, ms = 10 * 60_000) { this.rest.set(ai.id, Date.now() + ms); }
  private note(what: string, ai: string, why: string) { this.last = [{ at: Date.now(), what: what.replace(/\s+/g, " ").trim().slice(0, 60), ai, why }, ...this.last].slice(0, 20); this.w.audit.log("wingman", "ai.pick", ai, why); }

  // ---------- what is used up ----------
  usage(): PlanUsage | null { try { return JSON.parse(kvGet(this.w.db, "plan:usage") ?? "null"); } catch { return null; } }
  /** From what the plan says along the way. */
  heard(i: { rateLimitType?: string; status?: string; utilization?: number; resetsAt?: number } | undefined) {
    if (!i || (i.utilization == null && i.status !== "rejected") || !/^(?:five_hour|seven_day)$/.test(i.rateLimitType ?? "")) return; const u = this.usage() ?? { name: "Claude", day: null, week: null, at: 0 }, used = i.status === "rejected" ? 100 : Math.round(i.utilization! <= 1 ? i.utilization! * 100 : i.utilization!), x: Window = { used: Math.min(100, Math.max(0, used)), resets: i.resetsAt ? i.resetsAt * 1000 : null };
    kvSet(this.w.db, "plan:usage", JSON.stringify({ ...u, ...(i.rateLimitType === "five_hour" ? { day: x } : { week: x }), at: Date.now() }));
  }
  /** From the plan's own page, when it can be asked. */
  read(r: any) {
    const x = (v: any): Window | null => v && v.utilization != null ? { used: Math.min(100, Math.max(0, Math.round(v.utilization))), resets: v.resets_at ? Date.parse(v.resets_at) || null : null } : null; if (!r?.rate_limits_available || !r.rate_limits) return;
    kvSet(this.w.db, "plan:usage", JSON.stringify({ name: `Claude${r.subscription_type ? ` ${String(r.subscription_type).replace(/^\w/, (c: string) => c.toUpperCase())}` : ""}`, day: x(r.rate_limits.five_hour), week: x(r.rate_limits.seven_day), at: Date.now() }));
  }
  /** What is still true of it: a window that has started again is empty. */
  now(): PlanUsage | null { const u = this.usage(), x = (v: Window | null) => v && v.resets && v.resets < Date.now() ? { used: 0, resets: null } : v; return u ? { ...u, day: x(u.day), week: x(u.week) } : null; }
  /** One line for an agent. Empty while there is plenty. */
  line(): string { const u = this.now(), hot = Math.max(u?.day?.used ?? 0, u?.week?.used ?? 0); return hot < 70 ? "" : `The owner's AI plan: ${u!.day ? `${u!.day.used} % of this window used` : ""}${u!.day && u!.week ? ", " : ""}${u!.week ? `${u!.week.used} % of the week` : ""}. ${hot >= 90 ? "Almost nothing is left: do only what matters most, in as few steps as you can." : "Be sparing: no long detours."}`; }

  // ---------- picking ----------
  /** `null`: the usual one. */
  private choose(g: Gauge, o: { agents?: boolean; personal: boolean; /** The night's share of the plan is used up. */ spent?: boolean; /** The one that has the conversation, 0 for the usual one: changing costs it what was said. */ stay?: number }): { ai: Ai | null; why: string } | null {
    const w = this.w, u = this.now(), hot = Math.max(u?.day?.used ?? 0, u?.week?.used ?? 0), need = NEED[g.size], usual = !o.spent && (o.agents ? !!w.smallProvider() : w.meter.choose("reason").length > 0);
    const all = [...(usual ? [{ ai: null as Ai | null, power: 3, cost: hot >= 95 ? 4 : hot >= 85 && need < 3 ? 3 : 0 }] : []), ...w.ais.all().filter(a => a.model && a.preset !== "elevenlabs" && a.ok && (this.rest.get(a.id) ?? 0) < Date.now() && (!o.agents || w.ais.canRunAgents(a)) && !(o.personal && w.ais.leaky(a))).map(a => ({ ai: a as Ai | null, power: strength(a.model), cost: w.ais.leaky(a) ? 1 : 2 }))];
    // Respect eligibility first, then keep Kilo last even if its session is warm.
    const others = all.filter(x => x.ai?.preset !== "kilo");
    const eligible = others.length ? others : all;
    const preferred = eligible.filter(x => !x.ai || !w.ais.leaky(x.ai));
    const choices = preferred.length ? preferred : eligible;
    if (!choices.length) return null; const same = o.stay === undefined ? undefined : choices.find(x => (x.ai?.id ?? 0) === o.stay && x.power >= need && x.cost < 3); if (same) return { ai: same.ai, why: g.why };
    const best = choices.sort((a, b) => Math.max(0, need - a.power) - Math.max(0, need - b.power) || a.cost - b.cost || b.power - a.power)[0]!;
    return { ai: best.ai, why: !best.ai ? g.why : !usual ? "the usual one can't work right now" : hot >= 85 ? `your plan is ${hot} % used` : g.why };
  }
  /** For something they ask Wingman. Undefined: Auto has nothing to say, or is off. */
  answers(said: string, pictures: boolean): Ai | null | undefined { if (!this.on) return undefined; const g = gauge(said, { pictures }), r = this.choose(g, { personal: g.personal }); if (!r) return undefined; if (r.ai) this.note(said, r.ai.name, r.why); return r.ai; }
  /** For an agent. Its job is private when it can reach the owner's accounts or is about their things. */
  agent(a: Agent, said = "", spent = this.w.night.spent(a)): Ai | null | undefined { if (!this.on || a.ai != null) return undefined; const g = this.gauge(a, said, ""), r = this.choose(g, { agents: true, spent, ...(a.session_id ? { stay: a.session_by ?? 0 } : {}), personal: this.w.privateJob(a, said) }); return r ? r.ai : undefined; }
  picked(a: Agent, ai: Ai | null, g: Gauge) { if (this.on) this.note(`${a.name}: ${a.role}`, ai?.name ?? USUAL, g.why); }
  gauge(a: Agent, said: string, why: string): Gauge { const w = this.w, how = w.runs.list(a.id, 1)[0]; return gauge(said || a.role, { code: a.kind === "code", goal: !!w.goals.on(a.id), routine: why === "schedule", again: w.runs.inARow(a.id) + (how?.fixed ? 1 : 0) }); }
}
