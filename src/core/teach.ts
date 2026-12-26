// Teach mode ("watch me <name>"): the owner does the task by hand while Wingman reads the screen
// (accessibility tree only, no screenshots) a few times a second. On "done", consecutive screens are
// distilled into a replayable recipe keyed by target TEXT. Deterministic first; the fast model only
// names a tapped element when the diff alone is ambiguous.
import { Hands, Screen } from "../hands/hands.js";
import { quietly } from "../hands/relay.js";
import { RecipeStep, Action } from "./screenloop.js";
import { Element } from "../ictrl/pagesource.js";

const FIELD = /^(TextField|SecureTextField|TextView|SearchField)$/;

export class TeachSession {
  frames: Screen[] = [];
  private timer: NodeJS.Timeout | null = null;
  private busy = false;
  /** When something new was last seen, and when it began. A lesson nobody ends must not watch the screen for good: ten minutes without news end it, and an hour in all. */
  private newAt = Date.now(); private since = Date.now();
  constructor(public name: string, public intent: string, private hands: Hands, private everyMs = 400, private quietMs = 10 * 60_000) {}
  get watching() { return !!this.timer; }

  start() {
    this.timer = setInterval(async () => {
      if (this.busy) return;
      if (Date.now() - this.newAt > this.quietMs || Date.now() - this.since > 6 * this.quietMs) { this.stop(); return; }
      this.busy = true;
      // Quietly: a look that comes twice a second must not ask for the helper each time.
      try { const { screen } = await quietly(() => this.hands.read()); if (this.watching) this.capture(screen); } catch { /* iPad hiccup; keep watching */ } finally { this.busy = false; }
    }, this.everyMs);
    return this;
  }
  capture(s: Screen) { if (this.frames.at(-1)?.fingerprint !== s.fingerprint || this.fieldChanged(this.frames.at(-1), s)) { this.frames.push(s); this.newAt = Date.now(); } }
  stop() { if (this.timer) clearInterval(this.timer); this.timer = null; return this.frames; }
  private fieldChanged(a: Screen | undefined, b: Screen) { return !!a && JSON.stringify(fields(a)) !== JSON.stringify(fields(b)); }
}

const fields = (s: Screen) => s.elements.filter(e => FIELD.test(e.kind)).map(e => e.text);

export type Namer = (before: Screen, after: Screen) => Promise<string | null>;

/** Turn the observed screens into recipe steps. */
export async function distill(frames: Screen[], namer?: Namer): Promise<RecipeStep[]> {
  const steps: RecipeStep[] = [];
  for (let i = 1; i < frames.length; i++) {
    const a = frames[i - 1], b = frames[i];
    if (a.app !== b.app) { steps.push({ action: { op: "open", app: b.app }, fp: a.fingerprint }); continue; }
    const fa = a.elements.filter(e => FIELD.test(e.kind)), fb = b.elements.filter(e => FIELD.test(e.kind));
    const typed = fb.find((e, j) => fa[j] && fa[j].text !== e.text);
    if (typed) {
      const val = (t: string) => t.includes(" = ") ? t.slice(t.indexOf(" = ") + 3) : "";
      const prev = val(fa[fb.indexOf(typed)]?.text ?? ""), now = val(typed.text);
      const added = now.startsWith(prev) ? now.slice(prev.length) : now;
      const last = steps.at(-1);
      if (last?.action.op === "type") (last.action as any).text += added; else steps.push({ action: { op: "type", text: added }, fp: a.fingerprint });
      if (a.fingerprint === b.fingerprint) continue;
    }
    const target = guessTap(a, b) ?? (namer ? await namer(a, b) : null);
    if (target) {
      const el = a.elements.find(e => e.text === target);
      steps.push({ action: { op: "tap", n: [el?.n ?? 0] } as Action, target, fp: a.fingerprint });
    }
  }
  return steps;
}

/** The tapped element is usually the one whose label shows up as new text on the next screen
 *  (a cell becoming a title), or a button that toggled. Return its text, or null if unsure. */
export function guessTap(a: Screen, b: Screen): string | null {
  const before = new Set(a.elements.map(e => e.text));
  const fresh = b.elements.filter(e => !before.has(e.text)).map(e => e.text.toLowerCase());
  const tappable = a.elements.filter((e: Element) => /Button|Cell|Link|Tab|Icon|MenuItem|Switch|Key/.test(e.kind) && e.text);
  const hit = tappable.filter(e => fresh.some(f => f.includes(e.text.toLowerCase()) || e.text.toLowerCase().includes(f) && f.length > 2));
  if (hit.length === 1) return hit[0].text;
  const gone = tappable.filter(e => !b.elements.some(x => x.text === e.text));
  if (gone.length === 1 && b.elements.length) return gone[0].text;
  return null;
}
