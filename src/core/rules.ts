// Rule cards (after Kestrel rules.rs): the owner says which actions need a yes or are blocked. Everything
// else executes. Cards match on deterministic facts of an action, never on model judgement. Strictest wins:
// block > confirm > allow. The cards every owner starts with look at what an action does (effects.ts), not at
// words: "order history" is a place, "Place order" is a purchase. The owner's own cards may still name words.
// After content that tried to give instructions, whatever the owner did not name themself needs a yes.
import { DB, kvGet, kvSet } from "./db.js";
import { effectsOf, toolEffects, type EffectKind } from "./effects.js";

export type Effect = "allow" | "confirm" | "block";
export interface Facts { action: string; app?: string; text?: string; amount_usd?: number; recipient?: string; domain?: string; mutates: boolean; tainted?: boolean; source: "owner" | "autopilot" | "standing-job" | "agent";
  /** What it does. Worked out from the action and its text when the caller does not know the screen. */
  effects?: EffectKind[];
  /** The owner named this control in their own words, and using it changes nothing for good. */
  named?: boolean;
  /** The owner asked for exactly this in the sentence being carried out, so asking again would only be in the way. */
  asked?: boolean }
export interface Card { id: number; text: string; match: Match; effect: Effect; active: number }
export interface Match { action?: string[]; app?: string[]; words?: string[]; amount_over?: number; any_mutation?: boolean; effects?: EffectKind[];
  /** Everything that is named has to be there: "never send anything to my boss" is about sending, and only to the boss. */
  every?: boolean; all?: string[];
  /** Does not hold when the owner just asked for exactly this one thing. */
  unless_asked?: boolean }

const RISK_WORDS = ["send", "post", "publish", "pay", "purchase", "buy", "delete", "remove", "transfer", "sign in", "log in", "password", "submit", "order", "tweet", "venmo", "cash app"];

/** The first set of cards, as older versions stored them. Used only to find rows nobody has touched. */
const V1: Record<string, { match: Match; effect: Effect; now: number }> = {
  "Money moves always need my double-verify tap": { match: { words: ["pay", "purchase", "buy", "transfer", "venmo", "cash app", "checkout", "order"], amount_over: 0 }, effect: "confirm", now: 0 },
  "Deleting anything needs my double-verify tap": { match: { words: ["delete", "remove", "erase"] }, effect: "confirm", now: 1 },
  "Never type passwords or one-time codes": { match: { words: ["password", "passcode", "verification code", "2fa"] }, effect: "block", now: 2 },
  "Public posts need my tap the first time each day": { match: { action: ["post", "publish"] }, effect: "confirm", now: 3 },
};
export const DEFAULT_CARDS: Omit<Card, "id" | "active">[] = [
  { text: "Spending money always needs my OK", match: { effects: ["buy", "unclear"], amount_over: 0 }, effect: "confirm" },
  { text: "Deleting needs my OK, unless I just asked for that one thing", match: { effects: ["delete"], unless_asked: true }, effect: "confirm" },
  { text: "Never type passwords or one-time codes", match: { effects: ["secret"] }, effect: "block" },
  { text: "Posting in public needs my OK", match: { action: ["post", "publish"], effects: ["post"], unless_asked: true }, effect: "confirm" },
  { text: "Sending needs my OK, unless I just asked for it", match: { effects: ["send"], unless_asked: true }, effect: "confirm" },
  { text: "Giving anyone or anything access needs my OK", match: { effects: ["grant"] }, effect: "confirm" },
];
const OPS: Record<string, Parameters<typeof effectsOf>[0]["op"]> = { tap: "tap", type: "type", type_text: "type", enter: "enter", url: "url", open_url: "url", run_shortcut: "shortcut" };

export class Rules {
  constructor(private db: DB) {
    const n = (db.prepare("select count(*) n from rules").get() as any).n;
    if (!n) for (const c of DEFAULT_CARDS) this.add(c.text, c.match, c.effect);
    else if (!kvGet(db, "rules:effects")) this.modernize();
    kvSet(db, "rules:effects", "1");
  }
  /** Once: starting cards that still read exactly as they were made get today's version, switched on or off as the owner
   *  left them. A card the owner wrote or changed is never touched. */
  private modernize() {
    const rows = this.db.prepare("select * from rules").all() as any[];
    let old = 0;
    for (const r of rows) {
      const was = Object.hasOwn(V1, r.text) ? V1[r.text]! : undefined;
      if (!was || r.effect !== was.effect || r.match !== JSON.stringify(was.match)) continue;
      const c = DEFAULT_CARDS[was.now]!; old++;
      this.db.prepare("update rules set text=?, match=? where id=?").run(c.text, JSON.stringify(c.match), r.id);
    }
    // Sending and giving access were only asked for by the model before, which is no protection.
    if (old || rows.length) for (const c of DEFAULT_CARDS.slice(4)) if (!rows.some(r => r.text === c.text)) this.add(c.text, c.match, c.effect);
  }
  add(text: string, match: Match, effect: Effect) {
    return Number(this.db.prepare("insert into rules(text,match,effect,created) values(?,?,?,?)").run(text, JSON.stringify(match), effect, Date.now()).lastInsertRowid);
  }
  list(): Card[] { return (this.db.prepare("select * from rules where active=1").all() as any[]).map(r => ({ ...r, match: JSON.parse(r.match) })); }
  /** What the owner wrote themself, for everybody who works for them to know. */
  own(): string[] { const first = new Set([...DEFAULT_CARDS.map(c => c.text), ...Object.keys(V1)]); return this.list().filter(c => !first.has(c.text)).map(c => c.text); }
  /** Money, access, public posts and passwords: these cards stay on, whatever is said. */
  fixed(id: number): boolean { const t = (this.db.prepare("select text from rules where id=?").get(id) as any)?.text; return DEFAULT_CARDS.some(c => c.text === t && c.match.effects?.some(e => /^(?:buy|unclear|secret|post|grant)$/.test(e))); }
  text(id: number): string | null { return (this.db.prepare("select text from rules where id=? and active=1").get(id) as any)?.text ?? null; }
  /** The cards every owner starts with that ask about these kinds of action, on or off. */
  about(kinds: string[]): number[] { const mine = DEFAULT_CARDS.filter(c => c.effect === "confirm" && c.match.effects?.some(e => kinds.includes(e))).map(c => c.text); return (this.db.prepare("select id, text from rules").all() as any[]).filter(r => mine.includes(r.text)).map(r => Number(r.id)); }
  isActive(id: number): boolean { return !!(this.db.prepare("select active from rules where id=?").get(id) as any)?.active; }
  setActive(id: number, on: boolean) { this.db.prepare("update rules set active=? where id=?").run(on ? 1 : 0, id); }

  decide(f: Facts): { effect: Effect; because: string[] } {
    if (!f.mutates) return { effect: "allow", because: [] };
    const effects = f.effects ?? (OPS[f.action] ? effectsOf({ op: OPS[f.action]!, text: f.text, control: { kind: "Button", text: f.text ?? "" }, screen: f.app ? { app: f.app, elements: [] } : null }) : toolEffects(f.action)).map(e => e.kind);
    const hay = `${f.action} ${f.app ?? ""} ${f.text ?? ""} ${f.recipient ?? ""} ${f.domain ?? ""}`.toLowerCase();
    // Characters nobody sees can split a word, so the words are looked for with and without them.
    const seen = hay.replace(/[\p{Cf}\u034f\ufe00-\ufe0f]/gu, ""), has = (w: string) => { const word = new RegExp(`\\b${w}\\b`, "i"); return word.test(hay) || word.test(seen); };
    let effect: Effect = "allow";
    const because: string[] = [];
    const bump = (e: Effect, why: string) => { because.push(why); if (e === "block" || (e === "confirm" && effect === "allow")) effect = e; };
    for (const c of this.list()) {
      const m = c.match;
      let hit = false;
      if (m.unless_asked && f.asked && !f.tainted) continue;
      if (m.every) {
        const app = (f.app ?? "").toLowerCase(), more = m.amount_over !== undefined && f.amount_usd !== undefined && f.amount_usd <= m.amount_over;
        if (!more && (!m.effects?.length || m.effects.some(e => effects.includes(e))) && (!m.app?.length || m.app.some(a => app.includes(a.toLowerCase()) || has(a.toLowerCase()))) && (m.all ?? []).every(has)) bump(c.effect, c.text);
        continue;
      }
      if (m.any_mutation) hit = true;
      if (m.action?.some(a => f.action === a || f.action.startsWith(a + "."))) hit = true;
      if (m.app?.some(a => (f.app ?? "").toLowerCase().includes(a.toLowerCase()))) hit = true;
      if (m.words?.some(has)) hit = true;
      if (m.effects?.some(e => effects.includes(e))) hit = true;
      if (m.amount_over !== undefined && f.amount_usd !== undefined && f.amount_usd > m.amount_over) hit = true;
      if (hit) bump(c.effect, c.text);
    }
    if (f.tainted && !(f.named && !effects.length)) bump("confirm", "this turn read content that tried to give instructions");
    // An agent's tools are judged by what they do, and one that nobody can place is "unclear" already.
    if (f.source !== "owner" && f.source !== "agent" && RISK_WORDS.some(w => hay.includes(w) || seen.includes(w)) && effect === "allow") bump("confirm", "unattended run touching a risky word");
    return { effect, because };
  }
}

/** The owner's words as a rule that code can check: what kind of action, about whom or what, in which app, from which amount on. */
export function ruleFromWords(text: string): { match: Match; effect: Effect } {
  const t = text.toLowerCase().replace(/[’]/g, "'"), effect: Effect = /never ask|don't ask|without asking|just do/.test(t) ? "allow" : /\bask\b/.test(t) ? "confirm" : /\bnever\b|don't ever|do not ever|\bblock\b/.test(t) ? "block" : "confirm";
  const amount = t.match(/\$\s?(\d+(?:\.\d+)?)|(\d+(?:\.\d+)?) (?:dollars|bucks)/), kinds = ([["send", /\b(?:send|text|e-?mail|mail|message|reply|respond|write|contact|dm)(?:s|ing)?\b/], ["post", /\b(?:post|publish|tweet|shar(?:e|ing))(?:s|ing)?\b/], ["delete", /\b(?:delet(?:e|ing)|remov(?:e|ing)|eras(?:e|ing))s?\b/], ["buy", /\b(?:buy|order|pay|purchas(?:e|ing)|spend)(?:s|ing)?\b/]] as [EffectKind, RegExp][]).filter(k => k[1].test(t)).map(k => k[0]);
  const apps = [...t.matchAll(/\b(?:in|on|open(?:ing)?|us(?:e|ing)|touch(?:ing)?) (?:the )?([a-z][a-z0-9 ]{1,20}?)(?: app)?(?= (?:without|over|for|to|and|or|at|when|after|before)\b|[.,!]|$)/g)].map(m => m[1]!.trim()).filter(a => !/^(?:my|the|a|it|anything|something|weekends?|weekdays?|(?:mon|tues|wednes|thurs|fri|satur|sun)days?|public|behalf|line)\b/.test(a)).slice(0, 2);
  const stop = new Set("always never ask me before let you do the a an to in on my any anything rule new over more than and or for app without asking just dont don't ever i it is are be not of with from your please first something everything that this them they him her one all at if when send sending text texting texts email emailing emails e-mail mail mails mailing message messaging messages reply replying respond write writing contact post posting posts publish tweet share sharing delete deleting remove removing erase buy buying order ordering pay paying purchase purchasing spend spending money open opening use using touch touching dollars bucks out online".split(" "));
  const words = t.replace(/\$\s?\d+(\.\d+)?|\d+ (?:dollars|bucks)/g, "").replace(/[^a-z' ]/g, " ").split(/\s+/).filter(x => x.length > 2 && !stop.has(x) && !apps.some(a => a.split(" ").includes(x))).slice(0, 4);
  const match: Match = { every: true, ...(kinds.length ? { effects: kinds } : {}), ...(words.length ? { all: words } : {}), ...(apps.length ? { app: apps } : {}), ...(amount ? { amount_over: Number(amount[1] ?? amount[2]) } : {}) };
  return { match: Object.keys(match).length > 1 ? match : { any_mutation: true }, effect };
}
