// The timers, alarms and reminders that are set, asked about and taken off without a model. And what only takes a coin or a die.
import { randomInt } from "node:crypto";
import { duration } from "./when.js";

type Kind = "timer" | "alarm" | "reminder";
export type Rings = { what: "list"; kind?: Kind } | { what: "left"; kind?: Kind; name?: string } | { what: "off"; kind: Kind; all: boolean; about: string };
export interface Ringing { id: number; at: number; text: string; kind: string; schedule?: string | null; /** How long a timer was set for. */ long?: number | null }
const one = (s: string | undefined) => s?.replace(/s$/, "") as Kind | undefined, K = "(timers?|alarms?|reminders?)";

/** `null`: not about them. "How much time is left" alone counts only while a timer runs, which the caller knows. */
export function rings(u: string): Rings | null {
  const s = u.replace(/[?,.!]/g, "").replace(/ (?:please|right now|now)$/, "").replace(/\s+/g, " ").trim(); let m: RegExpMatchArray | null;
  if ((m = s.match(new RegExp(`^(?:(?:what|which) ${K}(?: (?:do i have|are|have i))(?: (?:got|set|on|running|there|coming up|today))*|(?:show me|list|read me|tell me|what are) (?:all )?(?:of )?my ${K}|(?:do i have|are there|is there) (?:any|an|a) ${K}(?: (?:set|on|running))?|when(?:'?s| is) my (?:next )?${K}|what time(?:'?s| is) my ${K}(?: (?:set )?for)?)$`)))) return { what: "list", kind: one(m.slice(1).find(Boolean)) };
  if ((m = s.match(/^how (?:much (?:time|longer)|long|many (?:minutes|seconds))(?:'?s| is| are| do i have)?(?: left| remaining)? (?:on|in|for|till|until) (?:my |the )?(?:(.+?) )?timer(?: (?:is )?(?:done|over|goes off|rings|left))?$/))) return { what: "left", kind: "timer", ...(m[1] ? { name: m[1] } : {}) };
  if (/^(?:how much time(?:'?s| is)? left|how much longer|time left)$/.test(s)) return { what: "left" };
  if ((m = s.match(new RegExp(`^(?:cancel|stop|turn off|delete|remove|kill|clear|end|get rid of|shut off) (?:(all|both|every)(?: of)? )?(?:(?:my|the|that|this) )?(?:(.{1,40}?) )?${K}(?: (?:for|about|to|called|at|set for) (.{2,60}))?$`)))) {
    const about = (m[4] ?? m[2] ?? "").trim(); if (/\b(?:app|sound|notifications?|from)\b/.test(about)) return null;
    return { what: "off", kind: one(m[3])!, all: !!m[1] || (/s$/.test(m[3]!) && !about), about: about === "all" ? "" : about };
  }
  return null;
}

const span = (ms: number) => { const s = Math.max(1, Math.round(ms / 1000)); if (s < 90) return `${s} second${s === 1 ? "" : "s"}`; const min = Math.round(s / 60); if (min < 90) return `${min} minutes`; const h = Math.floor(min / 60), rest = min % 60; return `${h} hour${h === 1 ? "" : "s"}${rest ? ` and ${rest} minute${rest === 1 ? "" : "s"}` : ""}`; };
const low = (s: string) => /^[A-Z][a-z]/.test(s) ? s[0]!.toLowerCase() + s.slice(1) : s, list = (a: string[]) => a.length < 2 ? a.join("") : `${a.slice(0, -1).join(", ")} and ${a.at(-1)}`;
/** One of them, named so that they know which. `say`: the moment in words. */
export const nameRing = (r: Ringing, say: (at: number) => string, now: number) => r.kind === "timer" ? `a timer${r.text ? ` for ${low(r.text)}` : ""} with ${span(r.at - now)} left` : r.kind === "alarm" ? `an alarm ${say(r.at)}` : `“${r.text}” ${say(r.at)}`;
const repeats = (r: Ringing) => !r.schedule ? "" : /^daily/.test(r.schedule) ? ", every day" : /^weekdays/.test(r.schedule) ? ", every weekday" : ", every week";

/** What is said, or null when somebody else knows better. `off`: these are taken off. */
export function tellRings(ask: Rings, all: Ringing[], say: (at: number) => string, now: number, clock: (at: number) => string = say): { say: string; off?: number[] } | null {
  const of = ask.kind ? all.filter(r => r.kind === ask.kind) : all, cap = (s: string) => s[0]!.toUpperCase() + s.slice(1);
  if (ask.what === "left") {
    const t = all.filter(r => r.kind === "timer"), named = ask.name ? t.filter(r => r.text.toLowerCase().includes(ask.name!)) : t, use = named.length ? named : t;
    if (!t.length) return ask.kind ? { say: "No timer is running." } : null;
    return { say: use.length === 1 ? `${cap(span(use[0]!.at - now))} left${use[0]!.text ? ` for ${low(use[0]!.text)}` : ""}.` : `${cap(list(use.slice(0, 4).map(r => `${span(r.at - now)}${r.text ? ` for ${low(r.text)}` : ""}`)))}.` };
  }
  if (ask.what === "list") {
    if (!of.length) return ask.kind === "reminder" ? null : { say: `No ${ask.kind ?? "timer"} is ${ask.kind === "alarm" ? "set" : "running"}.` }; // their reminders can also be in Apple's app
    const some = of.slice(0, 4).map(r => nameRing(r, say, now) + repeats(r)); return { say: `${cap(list(some))}${of.length > 4 ? `, and ${of.length - 4} more` : ""}.` };
  }
  const clockOf = (t: string) => { const m = t.match(/\b(\d{1,2})(?::(\d{2}))?(?: ?(am|pm))?\b/i); return m ? { h: Number(m[1]) % 12, m: Number(m[2] ?? 0), half: m[3]?.toLowerCase() } : null; };
  const about = ask.about.replace(/\b(?:a\.m\.|p\.m\.)/g, x => x.replace(/\./g, "")).replace(/(\d)(am|pm)\b/g, "$1 $2").replace(/\bo'clock\b/g, "").trim(), words = about.split(/\s+/).filter(w => w.length > 2 || /\d/.test(w));
  // A time names an alarm by its time, a length a timer by its length. Words are looked for as whole words.
  const len = ask.kind === "timer" ? duration(about) : null, time = !len && /^(?:(?:the|at|my) )?\d{1,2}(?::\d{2})?(?: ?(?:am|pm))?(?: (?:one|in the (?:morning|evening|afternoon)))?$/i.test(about) ? clockOf(about) : null;
  const hit = !about ? of : len ? of.filter(r => r.long == null ? of.length === 1 : Math.abs(r.long - len) < 1000) : time ? of.filter(r => { const c = clockOf(clock(r.at)); return !!c && c.h === time.h && c.m === time.m && (!time.half || c.half === time.half); }) : of.filter(r => { const t = `${r.text} ${say(r.at)}`.toLowerCase(); return words.length > 0 && words.every(w => new RegExp(`(?<![a-z0-9])${w.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?![a-z0-9])`).test(t)); });
  if (!hit.length) return ask.kind === "reminder" || about ? null : { say: `No ${ask.kind} is ${ask.kind === "alarm" ? "set" : "running"}.` };
  if (hit.length > 1 && !ask.all) return { say: `Which one: ${list(hit.slice(0, 4).map(r => nameRing(r, say, now))).replace(/ and (?=[^,]*$)/, " or ")}?` };
  return { off: hit.map(r => r.id), say: hit.length > 1 ? `${hit.length === 2 ? "Both" : `All ${hit.length}`} ${ask.kind}s are off.` : hit[0]!.kind === "reminder" ? `“${hit[0]!.text}” is gone.` : `The ${ask.kind} ${hit[0]!.kind === "alarm" ? `${say(hit[0]!.at)} ` : ""}is off.` };
}

/** "Flip a coin", "roll two dice", "pick a number between 1 and 10". */
export function chance(u: string, draw: (n: number) => number = n => randomInt(n)): string | null {
  const s = u.replace(/[?,.!]/g, "").replace(/ (?:for me|please)$/, "").trim(), NUM: Record<string, number> = { a: 1, one: 1, the: 1, two: 2, three: 3, four: 4, five: 5, six: 6 }; let m: RegExpMatchArray | null;
  if (/^(?:(?:flip|toss) (?:a|the) coin|heads or tails|coin (?:flip|toss))$/.test(s)) return draw(2) ? "Heads." : "Tails.";
  if ((m = s.match(/^(?:roll|throw) (?:(a|the|one|two|three|four|five|six|\d) )?(?:die|dice|d(\d{1,3}))$/))) { const n = NUM[m[1] ?? "a"] ?? Number(m[1]), sides = m[2] ? Number(m[2]) : 6; if (n < 1 || sides < 2) return null; const got = Array.from({ length: n }, () => draw(sides) + 1); return n === 1 ? `${got[0]}.` : `${list(got.map(String))}, that's ${got.reduce((x, y) => x + y, 0)}.`; }
  if ((m = s.match(/^(?:pick|give me|choose|say|think of|name|tell me) (?:a|any) (?:random )?number (?:between|from) (\d{1,9}) (?:and|to) (\d{1,9})$/)) || (m = s.match(/^(?:random )?number (?:between|from) (\d{1,9}) (?:and|to) (\d{1,9})$/))) { const [a, b] = [Number(m[1]), Number(m[2])].sort((x, y) => x - y) as [number, number]; return `${a + draw(b - a + 1)}.`; }
  return null;
}
/** They want to hear the last answer once more. */
export const AGAIN = /^(?:(?:can|could) you )?(?:(?:please )?(?:say (?:that|it) (?:again|once more|one more time)|repeat (?:that|it)(?: (?:again|once more|one more time))?)|say (?:that|it) again|repeat yourself|what did you (?:just )?say|come again|pardon(?: me)?|what was that(?: again)?|i didn'?t (?:hear|catch) (?:that|you|it)|sorry what)(?: please)?$/;
