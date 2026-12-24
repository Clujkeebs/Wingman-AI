// Replay recipes (after Kestrel ghost.rs record/replay): anything done before replays instantly and
// calls a model only if the screen changed. Steps are stored by target TEXT, not element number, so
// they survive reordering; each step remembers the screen fingerprint it was recorded on.
import { DB } from "./db.js";
import { unwake } from "./router.js";
import { Hands, NoSuchApp, same } from "../hands/hands.js";
import { RecipeStep, exec, Action, FAILED, FIELD, type At } from "./screenloop.js";
import { scan } from "./firewall.js";

export interface Recipe { id: number; name: string; intent: string; steps: RecipeStep[]; runs: number; fails: number; avg_ms: number;
  /** The app it starts in. Empty when its first step opens one. */
  app?: string | null; say?: string | null }

export const intentKey = (s: string) => unwake(s).toLowerCase().replace(/[^a-z0-9 ]/g, "").replace(/\s+/g, " ").trim();

/** Words that mean something else every time, so a way that worked once says nothing about the next time. */
const MOMENT = /\b(?:first|second|third|fourth|last|next|previous|other|another|this|that|these|those|it|its|one|ones|him|her|them|his|their|he|she|they|again|here|there|same|top|bottom|latest|newest|recent|back|no|not|instead|and|then|send|text|reply|buy|pay|delete|order (?:it|a|the))\b/;
export const repeatable = (goal: string) => { const k = intentKey(goal); return !!k && !MOMENT.test(k); };

export class Recipes {
  constructor(private db: DB) {}
  save(name: string, intent: string, steps: RecipeStep[], more: { app?: string; say?: string } = {}) {
    const app = steps.length && /^(?:open|url|home)$/.test(steps[0]!.action.op) ? null : more.app ?? null;
    this.db.prepare("insert into recipes(name,intent,steps,fingerprints,created,app,say) values(?,?,?,?,?,?,?) on conflict(name) do update set steps=excluded.steps, fingerprints=excluded.fingerprints, app=excluded.app, say=excluded.say")
      .run(name, intentKey(intent), JSON.stringify(steps), JSON.stringify(steps.map(s => s.fp)), Date.now(), app, more.say ?? null);
  }
  /** The way that worked before for these words in this app, unless it has been failing. */
  known(intent: string, app: string | undefined): Recipe | null {
    const rows = this.db.prepare("select * from recipes where intent=? order by runs desc").all(intentKey(intent)) as any[];
    for (const r of rows) {
      const steps = JSON.parse(r.steps) as RecipeStep[], anywhere = /^(?:open|url|home)$/.test(steps[0]?.action.op ?? "");
      if (steps.length && (anywhere || (r.app && r.app === app)) && !(r.fails >= 2 && r.fails * 2 > r.runs)) return { ...r, steps };
    }
    return null;
  }
  find(intent: string): Recipe | null {
    const r = this.db.prepare("select * from recipes where intent=?").get(intentKey(intent)) as any;
    return r ? { ...r, steps: JSON.parse(r.steps) } : null;
  }
  get(name: string): Recipe | null { const r = this.db.prepare("select * from recipes where name=?").get(name) as any; return r ? { ...r, steps: JSON.parse(r.steps) } : null; }
  list() { return (this.db.prepare("select name, intent, runs, fails, avg_ms from recipes order by runs desc").all() as any[]); }
  stat(name: string, ok: boolean, ms: number) {
    this.db.prepare("update recipes set runs=runs+1, fails=fails+?, avg_ms=(avg_ms*runs+?)/(runs+1) where name=?").run(ok ? 0 : 1, ms, name);
  }

  /** Replay. Returns how far it got; `diverged` means the screen no longer matches and a model must take over. */
  async replay(r: Recipe, hands: Hands, gate: (a: Action, target?: string, at?: At) => Promise<{ allow: boolean; reason?: string; asked?: boolean }>): Promise<{ ok: boolean; done: number; diverged: boolean; ms: number; reason?: string }> {
    const t0 = performance.now();
    let done = 0, field: string | undefined, tainted = false;
    const off = () => { this.stat(r.name, false, performance.now() - t0); return { ok: false, done, diverged: true, ms: performance.now() - t0 }; };
    for (const step of r.steps) {
      const { screen } = await hands.read();
      // A page that talks to machines gets the model's careful look, never a blind replay.
      if (scan(screen.text).flagged) tainted = true;
      if (tainted) return off();
      let resolve: ((n: number) => number) | undefined;
      if (step.action.op === "tap") {
        const names = (step.target ?? "").split(", ");
        const head = (t: string) => t.split(/, | = /)[0];
        const nums = [step.target ?? "", ...names].some(t => t) ? (names.length === (step.action as any).n.length ? names : [step.target ?? ""]).map(t => {
          const same = screen.elements.filter(e => e.text === t);
          if (same.length) return same.length === 1 || (step.action as any).n.length > 1 ? same[0]!.n : undefined; // two alike: only a look can tell which
          // "Orders, 3 new" today is "Orders" tomorrow. Only when nothing else starts that way.
          const near = screen.elements.filter(e => e.kind !== "StaticText" && head(e.text) === head(t));
          return near.length === 1 ? near[0]!.n : undefined;
        }) : [undefined];
        if (nums.length !== step.action.n.length || nums.some(n => n === undefined)) { this.stat(r.name, false, performance.now() - t0); return { ok: false, done, diverged: true, ms: performance.now() - t0 }; }
        const map = new Map((step.action as any).n.map((orig: number, i: number) => [orig, nums[i]!]));
        resolve = (n: number) => map.get(n) as number;
      } else if (screen.fingerprint !== step.fp && step.action.op === "type" && !screen.keyboard) {
        this.stat(r.name, false, performance.now() - t0); return { ok: false, done, diverged: true, ms: performance.now() - t0 };
      }
      const on = step.action.op === "tap" ? step.action.n.map(n => screen.elements.find(e => e.n === resolve!(n))!) : [];
      const g = await gate(step.action, step.target, { controls: on, screen, field }), stop = (reason?: string) => ({ ok: false, done, diverged: false, ms: performance.now() - t0, reason });
      if (!g.allow) return stop(g.reason);
      if (g.asked && /^(tap|type|enter|swipe)$/.test(step.action.op)) {
        const picks = step.action.op === "tap" ? step.action.n : [], now = await hands.backTo(screen, picks.map(n => resolve!(n)));
        if (!now) return stop("The screen changed while I waited, so I stopped.");
        const at = new Map(picks.map((n, i) => [n, now[i]!]));
        resolve = n => at.get(n)!;
      }
      if (step.action.op === "back") return { ok: false, done, diverged: true, ms: performance.now() - t0 };
      try { await exec(hands, step.action, resolve); }
      catch (e) { if (!(e instanceof NoSuchApp)) throw e; this.stat(r.name, false, performance.now() - t0); return { ok: false, done, diverged: true, ms: performance.now() - t0 }; }
      if (step.action.op === "tap") field = on.length === 1 && FIELD.test(on[0]!.kind) ? on[0]!.text.split(" = ")[0] || on[0]!.kind : undefined;
      done++;
    }
    // The way is only good if it still leads somewhere: a last tap that changed nothing did not do it.
    if (/^(?:tap|open|url|home)$/.test(r.steps.at(-1)?.action.op ?? "")) {
      const was = hands.last;
      let { screen } = await hands.read();
      for (let i = 0; i < 3 && was && same(was, screen); i++) { await new Promise(res => setTimeout(res, 200)); ({ screen } = await hands.read()); }
      if ((was && same(was, screen) && r.steps.at(-1)!.action.op === "tap") || FAILED.test(screen.elements.map(e => e.text).join(" \n ")) || scan(screen.text).flagged) return off();
    }
    const ms = performance.now() - t0;
    this.stat(r.name, true, ms);
    return { ok: true, done, diverged: false, ms };
  }
}
