// How Wingman should behave, said instead of looked for in Settings: "don't ring at night", "leave me alone for an hour", "send me a brief at 7",
// "stop asking before you send texts", "sign me out of eBay", "forget everything you know about me". Understood here, without a model.
import { kindsOf, type Kind } from "./kinds.js";
import { hours } from "./steer.js";
import { digits, duration, when } from "./when.js";

export type Wish =
  | { what: "night"; /** "22-7", "on" for what it was, or "off". */ hours: string }
  | { what: "hush"; until: number } | { what: "unhush" }
  | { what: "brief"; kind: "morning" | "evening" | "both"; on: boolean; /** "daily 07:00". Left out: as it was. */ at?: string } | { what: "brief"; kind: "now" }
  | { what: "ask"; kinds: Kind[]; on: boolean } | { what: "asking"; more: boolean } | { what: "ahead"; on: boolean }
  | { what: "signout"; from: string; /** They said sign out, and not disconnect, which may mean a speaker. */ out: boolean } | { what: "forget" };

const H = "(\\d{1,2})(?::(\\d{2}))? ?(am|pm|a\\.m\\.?|p\\.m\\.?)?(?: o'?clock)?|(midnight|noon)", RING = "(?:ring(?:ing)?|notify(?:ing)? me|ping(?:ing)? me|bother(?:ing)? me|disturb(?:ing)? me|bug(?:ging)? me|buzz(?:ing)?|wak(?:e|ing) me(?: up)?|mak(?:e|ing) (?:any )?(?:noise|sounds?)|send(?:ing)? me (?:any )?notifications)";
const NIGHT = "(?:at night|overnight|during the night|in the night|when i(?:'m| am) (?:asleep|sleeping)|while i(?:'m| am)? (?:sleep|sleeping|asleep))";
/** The hour of the clock. `late`: a bare number is in the evening. */
function hour(h: string | undefined, mi: string | undefined, ap: string | undefined, word: string | undefined, late: boolean): number {
  if (word) return word === "noon" ? 12 : 0; let n = Number(h); const p = ap?.[0]; if (n > 23) return NaN; if (p === "p" && n < 12) n += 12; else if (p === "a" && n === 12) n = 0; else if (!p && n <= 12) n = late ? n === 12 ? 0 : n >= 5 ? n + 12 : n : n; return (n + (Number(mi ?? 0) >= 30 ? 1 : 0)) % 24;
}

export function wish(said: string, now: number, tz: string): Wish | null {
  const u = digits(said.toLowerCase().replace(/[’]/g, "'").replace(/[!?,]+/g, " ").replace(/\.(?=\s|$)/g, " ").replace(/\s+/g, " ").trim()).replace(/^(?:(?:please|can you|could you|will you|would you|i want you to|i need you to|i'd like you to|okay|ok|hey|now|and|just) )+/, "").replace(/(?: (?:please|anymore|any more|any longer|from now on|thanks|thank you|again))+$/, "").trim();
  let m: RegExpMatchArray | null; const re = (s: string) => u.match(new RegExp(`^(?:${s})$`));
  // ---------- quiet ----------
  const OFF = `(?:don't|do not|never|stop|no more|quit) ${RING}`, SILENT = `(?:${OFF}|(?:no|no more|turn off|stop|silence|mute) (?:the |all |my )?(?:notifications?|alerts|sounds?)|be (?:quiet|silent)|stay (?:quiet|silent)|do not disturb(?: me)?|leave me alone|(?:set |turn on |make it )?quiet(?: hours| time)?(?: (?:to|from|at|be))?)`;
  if (re(`${SILENT} ${NIGHT}|(?:turn|switch) on (?:the )?quiet (?:hours|at night)|only ring (?:during the day|in the daytime)`)) return { what: "night", hours: "on" };
  if (re(`(?:you (?:can|may)|it(?:'s| is) (?:ok|okay|fine) to) (?:ring|notify me|ping me|bother me|buzz)(?: also| even)? ${NIGHT}|(?:turn|switch) off (?:the )?quiet (?:hours|at night|time)|no (?:more )?quiet hours|ring ${NIGHT}(?: too)?`)) return { what: "night", hours: "off" };
  if ((m = re(`${SILENT}(?: (?:after|from|between|starting at|at))? (?:${H})(?: (?:until|till|to|and|before|through) (?:${H}))`)) && (/ (?:after|from|between) |quiet hours/.test(u))) {
    // Every night, and not "from 2 to 3" this afternoon: they say so, or it goes over midnight with an am or pm to it.
    const always = /quiet hours|every night/.test(u), day = !m[3] && !m[4] && /^p/.test(m[7] ?? "") && Number(m[1]) <= Number(m[5]), a = hour(m[1], m[2], m[3] ?? (day ? "pm" : undefined), m[4], true), b = hour(m[5], undefined, m[7], m[8], false); if (a >= 0 && b >= 0 && a !== b && (always || a > b && (m[3] || m[7] || m[4] || m[8]))) return { what: "night", hours: `${a}-${b}` }; }
  if ((m = re(`${SILENT} (?:after|past) (?:${H})(?: at night| in the evening)?`))) { const a = hour(m[1], m[2], m[3], m[4], true); if (a >= 0 && a !== 8) return { what: "night", hours: `${a}-` }; }
  if ((m = re(`${SILENT} before (?:${H})(?: in the morning)?`))) { const b = hour(m[1], m[2], m[3], m[4], false); if (b > 0) return { what: "night", hours: `-${b}` }; }
  if ((m = re(`${SILENT} ((?:for|until|till) .+)`))) {
    const long = m[1]!.match(/^for (?:the next |another )?(.+)$/), ms = long ? duration(long[1]!.replace(/^(hour|day|minute)$/, "an $1")) : null; if (ms && ms <= 7 * 86_400_000) return { what: "hush", until: now + ms }; const t = long ? null : m[1]!.replace(/^(?:until|till) /, ""), at = t ? when(/^\d|^noon|^midnight/.test(t) ? `at ${t}` : /^tomorrow$/.test(t) ? "tomorrow at 8 am" : t, now, tz) : null; if (at && !at.rest && at.at - now <= 7 * 86_400_000) return { what: "hush", until: at.at };
  }
  if (re(`(?:you can|you may) (?:ring|notify me|ping me|bother me|disturb me)(?: now)?|(?:turn|switch) (?:the )?notifications (?:back )?on|(?:turn|switch) (?:back )?on (?:the |my |all )?notifications|stop being (?:quiet|silent)`)) return { what: "unhush" };
  // ---------- the brief ----------
  const B = "(?:(?:my|the|an?|your|this) )?(?:(?:daily|short|little) )?(?:(morning|evening|nightly|daily) )?(?:brief(?:ing)?s?|rundown)", part = (w?: string) => w === "evening" || w === "nightly" ? "evening" as const : w === "morning" ? "morning" as const : null;
  const timed = (words: string, p: "morning" | "evening" | null): Wish | null => { const s = hours(p && !/morning|evening|night|\d ?[ap]\.?m/.test(words) ? `${words} in the ${p}` : words); if (!s || /,/.test(s) || !/^(?:daily|weekdays) /.test(s)) return null; const h = Number(s.match(/(\d\d?):\d\d$/)?.[1] ?? 7); return { what: "brief", kind: p ?? (h < 15 ? "morning" : "evening"), on: true, at: s }; };
  if ((m = re(`(?:turn off|switch off|stop|cancel|disable|end|no|no more|i don't (?:want|need)|don't (?:send|give|read) me|stop (?:sending|giving|reading) me) (?:any )?${B}|(?:turn|switch) ${B} off`))) return { what: "brief", kind: part(m[1] ?? m[2]) ?? "both", on: false };
  if ((m = re(`(?:send|give|read|get|do) me ${B} ((?:every|each|daily|only|(?:on )?weekdays|(?:at|in the) .*\\b(?:every|each|daily|weekdays)) ?.*)`) ?? re(`(?:turn on|switch on|start|enable|i want|i'd like|set up) ${B} ((?:every|each|daily|on|at|in the|only|weekdays) ?.*)`) ?? re(`(?:move|change|set|put|push) (?!(?:the |my )?briefing)${B} (?:to|at) (.+)`))) return timed(m[2]!.replace(/^(\d)/, "at $1"), part(m[1]));
  if ((m = re(`brief me ((?:every|each|daily|at|in the|on) ?.*)`))) return timed(m[1]!, null);
  if ((m = re(`(?:turn on|switch on|start|enable|i want|i'd like|set up|bring back) ${B}|(?:turn|switch) ${B} (?:back )?on`))) return { what: "brief", kind: part(m[1] ?? m[2]) ?? "morning", on: true };
  if (re(`(?:(?:send|give|read|get) me |what(?:'s| is) |show me )?${B}|brief me(?: now)?`) && !/^(?:my|the|a|your|this)? ?(?:briefs|rundown)$/.test(u)) return { what: "brief", kind: "now" };
  // ---------- what needs a yes ----------
  if ((m = re(`(?:stop asking|don't ask|do not ask|you don't (?:have|need) to ask|no need to ask|never ask|quit asking) (?:me )?(?:for (?:permission|my ok) )?(?:first )?(?:anymore )?(?:before|when|whenever|every time) (?:you(?:'re| are)? )?(?:want to )?(.+)`) ?? re(`(?:you (?:can|may)|feel free to) (.+?) without asking(?: me)?(?: first)?`))) { const k = kindsOf(m[1]!); if (k.length) return { what: "ask", kinds: k, on: false }; }
  if ((m = re(`(?:from now on )?ask me (?:first )?(?:before|when|whenever|every time) (?:you(?:'re| are)? )?(?:want to )?(.+)`) ?? re(`(?:don't|do not|never) (.+?) without asking(?: me)?(?: first)?`))) { if (/^(?:(?:do|touch|change|start) )?(?:anything|everything)$|^do (?:anything|everything)(?: at all)?$/.test(m[1]!)) return { what: "asking", more: true }; const k = kindsOf(m[1]!); if (k.length) return { what: "ask", kinds: k, on: true }; }
  if (re("(?:stop|quit) asking me (?:so (?:much|many (?:questions|things)|often)|for (?:everything|permission)(?: all the time)?|about everything|all the time|every time|questions all the time)|ask me less(?: often)?|ask less|(?:don't|do not) ask me (?:so (?:much|many (?:questions|things)|often)|about everything|for everything)|only ask me (?:about|for) (?:the )?(?:big|important) (?:things|stuff)")) return { what: "asking", more: false };
  // ---------- by itself ----------
  if (re("(?:look|think) ahead for me|be (?:more )?proactive|start (?:suggesting|offering) (?:things|stuff|ideas)|(?:turn|switch) on (?:suggestions|looking ahead)")) return { what: "ahead", on: true };
  if (re("(?:stop|quit) (?:suggesting|offering) (?:me )?(?:things|stuff|ideas|anything)|(?:don't|do not) (?:suggest|offer) (?:me )?(?:things|stuff|ideas|anything)|no more suggestions|(?:turn|switch) off (?:suggestions|looking ahead)|stop (?:being proactive|looking ahead)")) return { what: "ahead", on: false };
  // ---------- out ----------
  if (!/ (?:of|from|disconnect|unlink) (?:this|that|it|here|there|all|every\w*|the app|my account|wingman|(?:my |the )?(?:other |all )?(?:devices?|accounts?|apps?))\b/.test(` ${u}`) && (m = re("(?:sign|log) me out (?:of|from) (?:my )?(.{2,40}?)(?: account)?") ?? re("(?:sign|log) ?out (?:of|from) (?:my )?(.{2,40}?)(?: account)?") ?? re("(?:disconnect|unlink) (?:my )?(.{2,40}?)(?: account| from wingman)?"))) return { what: "signout", from: m[1]!, out: !/^(?:disconnect|unlink)/.test(u) };
  if (re("(?:forget|erase|delete|clear|wipe) (?:(?:everything|all)(?: (?:that )?(?:you|we|i)(?:'ve| have)? (?:ever )?(?:know|knew|remember|learned|told you|said)(?: about me)?| about me)|(?:your|the whole|all your) memor(?:y|ies)(?: (?:of|about) me)?)")) return { what: "forget" };
  return null;
}
