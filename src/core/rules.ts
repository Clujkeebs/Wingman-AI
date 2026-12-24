// Rule cards (after Kestrel rules.rs): the owner says which actions need a double-verify tap or are
// blocked. Everything else executes. Cards match on deterministic facts of an action, never on
// model judgement. Strictest wins: block > confirm > allow. A tainted turn (read flagged content)
// confirms every mutating action.
import { DB } from "./db.js";

export type Effect = "allow" | "confirm" | "block";
export interface Facts { action: string; app?: string; text?: string; amount_usd?: number; recipient?: string; domain?: string; mutates: boolean; tainted?: boolean; source: "owner" | "autopilot" | "standing-job" }
export interface Card { id: number; text: string; match: Match; effect: Effect; active: number }
export interface Match { action?: string[]; app?: string[]; words?: string[]; amount_over?: number; any_mutation?: boolean }

const RISK_WORDS = ["send", "post", "publish", "pay", "purchase", "buy", "delete", "remove", "transfer", "sign in", "log in", "password", "submit", "order", "tweet", "venmo", "cash app"];

export const DEFAULT_CARDS: Omit<Card, "id" | "active">[] = [
  { text: "Money moves always need my double-verify tap", match: { words: ["pay", "purchase", "buy", "transfer", "venmo", "cash app", "checkout", "order"], amount_over: 0 }, effect: "confirm" },
  { text: "Deleting anything needs my double-verify tap", match: { words: ["delete", "remove", "erase"] }, effect: "confirm" },
  { text: "Never type passwords or one-time codes", match: { words: ["password", "passcode", "verification code", "2fa"] }, effect: "block" },
  { text: "Public posts need my tap the first time each day", match: { action: ["post", "publish"] }, effect: "confirm" },
];

export class Rules {
  constructor(private db: DB) {
    const n = (db.prepare("select count(*) n from rules").get() as any).n;
    if (!n) for (const c of DEFAULT_CARDS) this.add(c.text, c.match, c.effect);
  }
  add(text: string, match: Match, effect: Effect) {
    return Number(this.db.prepare("insert into rules(text,match,effect,created) values(?,?,?,?)").run(text, JSON.stringify(match), effect, Date.now()).lastInsertRowid);
  }
  list(): Card[] { return (this.db.prepare("select * from rules where active=1").all() as any[]).map(r => ({ ...r, match: JSON.parse(r.match) })); }
  setActive(id: number, on: boolean) { this.db.prepare("update rules set active=? where id=?").run(on ? 1 : 0, id); }

  decide(f: Facts): { effect: Effect; because: string[] } {
    if (!f.mutates) return { effect: "allow", because: [] };
    const hay = `${f.action} ${f.app ?? ""} ${f.text ?? ""} ${f.recipient ?? ""} ${f.domain ?? ""}`.toLowerCase();
    // Characters nobody sees can split a word, so the words are looked for with and without them.
    const seen = hay.replace(/[\p{Cf}\u034f\ufe00-\ufe0f]/gu, ""), has = (w: string) => { const word = new RegExp(`\\b${w}\\b`, "i"); return word.test(hay) || word.test(seen); };
    let effect: Effect = "allow";
    const because: string[] = [];
    const bump = (e: Effect, why: string) => { because.push(why); if (e === "block" || (e === "confirm" && effect === "allow")) effect = e; };
    for (const c of this.list()) {
      const m = c.match;
      let hit = false;
      if (m.any_mutation) hit = true;
      if (m.action?.some(a => f.action === a || f.action.startsWith(a + "."))) hit = true;
      if (m.app?.some(a => (f.app ?? "").toLowerCase().includes(a.toLowerCase()))) hit = true;
      if (m.words?.some(has)) hit = true;
      if (m.amount_over !== undefined && f.amount_usd !== undefined && f.amount_usd > m.amount_over) hit = true;
      if (hit) bump(c.effect, c.text);
    }
    if (f.tainted) bump("confirm", "this turn read content that tried to give instructions");
    if (f.source !== "owner" && RISK_WORDS.some(w => hay.includes(w) || seen.includes(w)) && effect === "allow") bump("confirm", "unattended run touching a risky word");
    return { effect, because };
  }
}
