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
  /** Nothing code can check for sure: it is told to everybody who works for the owner, and matches nothing here. */
  note?: boolean;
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

  decide(f: Facts, review = false): { effect: Effect; because: string[] } {
    if (!f.mutates) return { effect: "allow", because: [] };
    const effects = f.effects ?? (OPS[f.action] ? effectsOf({ op: OPS[f.action]!, text: f.text, control: { kind: "Button", text: f.text ?? "" }, screen: f.app ? { app: f.app, elements: [] } : null }) : toolEffects(f.action)).map(e => e.kind);
    const hay = `${f.action} ${f.app ?? ""} ${f.text ?? ""} ${f.recipient ?? ""} ${f.domain ?? ""}`.toLowerCase();
    // Characters nobody sees can split a word, so the words are looked for with and without them.
    const seen = hay.replace(/[\p{Cf}\u034f\ufe00-\ufe0f]/gu, ""), has = (w: string) => { const word = new RegExp(`\\b${w}\\b`, "i"); return word.test(hay) || word.test(seen); };
    let effect: Effect = "allow";
    const because: string[] = [], first = new Set(DEFAULT_CARDS.map(c => c.text)); let own = false, freed = false;
    const bump = (e: Effect, why: string) => { because.push(why); if (e === "block" || (e === "confirm" && effect === "allow")) effect = e; };
    for (const c of this.list()) {
      const m = c.match;
      let hit = false;
      if (m.note || m.unless_asked && f.asked && !f.tainted) continue;
      if (m.every) {
        const less = m.amount_over !== undefined && f.amount_usd !== undefined && f.amount_usd <= m.amount_over, one = (w: string) => { const x = w.replace(/ies$/, "y").replace(/(?<=\w{3})s$/, "").replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), re = new RegExp(`\\b(?:${x}(?:s|es)?|${x.replace(/y$/, "ies")})\\b`, "i"); return re.test(hay) || re.test(seen); };
        if (!less && m.effects?.some(e => effects.includes(e)) && (!m.app?.length || m.app.some(a => APPS[a]?.test(hay)))  && (m.all ?? []).every(one)) { if (c.effect === "allow") freed = true; else { bump(c.effect, c.text); own = true; } }
        continue;
      }
      if (m.any_mutation) hit = true;
      if (m.action?.some(a => f.action === a || f.action.startsWith(a + "."))) hit = true;
      if (m.app?.some(a => (f.app ?? "").toLowerCase().includes(a.toLowerCase()))) hit = true;
      if (m.words?.some(has)) hit = true;
      if (m.effects?.some(e => effects.includes(e))) hit = true;
      if (m.amount_over !== undefined && f.amount_usd !== undefined && f.amount_usd > m.amount_over) hit = true;
      if (hit) { bump(c.effect, c.text); if (!first.has(c.text)) own = true; }
    }
    // The owner let go of exactly this question. It never covers money, public posts, access, or another rule of theirs.
    if (freed && !own && (effect as Effect) === "confirm" && !f.tainted && effects.length && effects.every(e => e === "send" || e === "delete")) { effect = "allow"; because.length = 0; }
    if (review && effects.length) bump("confirm", "Review actions for this goal");
    if (f.tainted && !(f.named && !effects.length)) bump("confirm", "this turn read content that tried to give instructions");
    // An agent's tools are judged by what they do, and one that nobody can place is "unclear" already.
    if (f.source !== "owner" && f.source !== "agent" && RISK_WORDS.some(w => hay.includes(w) || seen.includes(w)) && effect === "allow") bump("confirm", "unattended run touching a risky word");
    return { effect, because };
  }
}

/** Apps people name in a rule, and how they show up in an action: by name or by the name of their maker's bundle. */
const APPS: Record<string, RegExp> = { tiktok: /tiktok|musically/i, instagram: /instagram|burbn/i, insta: /instagram|burbn/i, twitter: /twitter|tweet|atebits|\bx\.com/i, x: /twitter|tweet|atebits|\bx\.com/i, facebook: /facebook/i, messenger: /messenger/i, whatsapp: /whatsapp/i, slack: /slack|chatlyio|tinyspeck/i, discord: /discord/i, telegram: /telegra(?:m|ph)/i, snapchat: /snapchat|picaboo/i, threads: /threads|barcelona/i, linkedin: /linkedin/i, reddit: /reddit/i, youtube: /youtube/i, pinterest: /pinterest/i, signal: /signal/i, imessage: /mobilesms|imessage/i, messages: /mobilesms|imessage/i, gmail: /gmail/i, ebay: /ebay/i, amazon: /amazon/i, etsy: /etsy/i, mercari: /mercari/i, venmo: /venmo/i, paypal: /paypal/i };
const VERBS: [EffectKind, string][] = [["send", "send|text|e-?mail|mail|message|reply|respond|write|contact|dm"], ["post", "post|publish|tweet|share|sharing"], ["delete", "delete|deleting|remove|removing|erase|erasing"], ["buy", "buy|order|pay|purchase|purchasing|spend"]], SMALL = new Set("a an the any anything anyone anybody my me i to for of on in at with from or and that this it them stuff things something someone somebody people money ever please first app online out else new more than over dollars bucks texts messages emails e-mails mails mail posts orders publicly public".split(" "));
/** The owner's words as a rule. Code checks it only when nothing in the sentence is left over: what kind of action, about whom or what, in
 *  which app, over which amount. "Never text anyone after ten" has a condition, "never give up" no action: such a rule is told, not checked. */
export function ruleFromWords(text: string): { match: Match; effect: Effect } {
  const t = text.toLowerCase().replace(/[’]/g, "'").replace(/\s+/g, " ").replace(/[.!]+$/, "").replace(/^(?:new rule|rule)[: ]+/, "").trim();
  const lets = /^(?:never|don't|do not) ask\b/.test(t) || !/^(?:never|don't|do not)\b/.test(t) && /\bwithout asking\b/.test(t), asks = !lets && (/\bask\b/.test(t) || /\bwithout asking\b/.test(t)), effect: Effect = lets ? "allow" : asks ? "confirm" : /^(?:never|don't|do not|no)\b/.test(t) ? "block" : "confirm";
  let left = ` ${t.replace(/^(?:please |always )*(?:never |don't |do not )?ask(?: me)?(?: first)?(?: (?:before|when(?:ever)?|about|to))?\b/, "").replace(/^(?:never|don't ever|do not ever|don't|do not|always|you may|you can)\b/, "").replace(/\bwithout asking(?: me)?(?: first)?\b/, "").trim()} `;
  const amount = left.match(/ (?:(?:over|more than|above) )?(?:\$ ?(\d+(?:\.\d+)?)|(\d+(?:\.\d+)?) (?:dollars|bucks)) /); if (amount) left = left.replace(amount[0], " ");
  const kinds = VERBS.filter(([, v]) => new RegExp(` (?:${v})(?:s|es|ing|ting)? `).test(left)).map(([k]) => k), apps: string[] = []; for (const [, v] of VERBS) left = left.replace(new RegExp(`(?<= )(?:${v})(?:s|es|ing|ting)? `), "");
  left = left.replace(/ (?:on|in|from|to|with|through|via|using) (?:my |the )?([a-z]+)(?: app)?(?= )/g, (all, a) => { if (!APPS[a]) return all; apps.push(a); return " "; });
  const words = left.trim().split(/\s+/).filter(w => w && !SMALL.has(w)), sure = kinds.length > 0 && words.length <= 3 && words.every(w => /^[a-z][a-z'-]*$/.test(w)) && !words.some(w => /^(?:after|before|until|till|unless|except|when|while|if|during|without|about|because|only|not|no|but|then|so|like|late|early|night|morning|evening|weekends?|weekdays?|\w+day|today|tomorrow|twice|again|before|between|every|who|which|what|where)$/.test(w));
  return sure ? { match: { every: true, effects: kinds, ...(words.length ? { all: words } : {}), ...(apps.length ? { app: apps } : {}), ...(amount ? { amount_over: Number(amount[1] ?? amount[2]) } : {}) }, effect } : { match: { note: true }, effect };
}
