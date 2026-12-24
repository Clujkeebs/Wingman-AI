// Replay recipes (after Kestrel ghost.rs record/replay): anything done before replays instantly and
// calls a model only if the screen changed. Steps are stored by target TEXT, not element number, so
// they survive reordering; each step remembers the screen fingerprint it was recorded on.
import { DB } from "./db.js";
import { unwake } from "./router.js";
import { Hands } from "../hands/hands.js";
import { RecipeStep, exec, Action } from "./screenloop.js";

export interface Recipe { id: number; name: string; intent: string; steps: RecipeStep[]; runs: number; fails: number; avg_ms: number }

export const intentKey = (s: string) => unwake(s).toLowerCase().replace(/[^a-z0-9 ]/g, "").replace(/\s+/g, " ").trim();

export class Recipes {
  constructor(private db: DB) {}
  save(name: string, intent: string, steps: RecipeStep[]) {
    this.db.prepare("insert into recipes(name,intent,steps,fingerprints,created) values(?,?,?,?,?) on conflict(name) do update set steps=excluded.steps, fingerprints=excluded.fingerprints")
      .run(name, intentKey(intent), JSON.stringify(steps), JSON.stringify(steps.map(s => s.fp)), Date.now());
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
  async replay(r: Recipe, hands: Hands, gate: (a: Action, target?: string) => Promise<{ allow: boolean; reason?: string; asked?: boolean }>): Promise<{ ok: boolean; done: number; diverged: boolean; ms: number; reason?: string }> {
    const t0 = performance.now();
    let done = 0;
    for (const step of r.steps) {
      const { screen } = await hands.read();
      let resolve: ((n: number) => number) | undefined;
      if (step.action.op === "tap") {
        const names = (step.target ?? "").split(", ");
        const nums = names.map(t => screen.elements.find(e => e.text === t)?.n);
        if (nums.some(n => n === undefined)) { this.stat(r.name, false, performance.now() - t0); return { ok: false, done, diverged: true, ms: performance.now() - t0 }; }
        const map = new Map((step.action as any).n.map((orig: number, i: number) => [orig, nums[i]!]));
        resolve = (n: number) => map.get(n) as number;
      } else if (screen.fingerprint !== step.fp && step.action.op === "type" && !screen.keyboard) {
        this.stat(r.name, false, performance.now() - t0); return { ok: false, done, diverged: true, ms: performance.now() - t0 };
      }
      const g = await gate(step.action, step.target), stop = (reason?: string) => ({ ok: false, done, diverged: false, ms: performance.now() - t0, reason });
      if (!g.allow) return stop(g.reason);
      if (g.asked && /^(tap|type|enter|swipe)$/.test(step.action.op)) {
        const picks = step.action.op === "tap" ? step.action.n : [], now = await hands.backTo(screen, picks.map(n => resolve!(n)));
        if (!now) return stop("The screen changed while I waited, so I stopped.");
        const at = new Map(picks.map((n, i) => [n, now[i]!]));
        resolve = n => at.get(n)!;
      }
      await exec(hands, step.action, resolve);
      done++;
    }
    const ms = performance.now() - t0;
    this.stat(r.name, true, ms);
    return { ok: true, done, diverged: false, ms };
  }
}
