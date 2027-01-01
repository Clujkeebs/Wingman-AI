// The night: what agents work on while their person sleeps. Here is what needs no Wingman for it: the words people use for it, the hours on
// their own clock, how much of the AI plan a night may use, which agent fits a job, and the small pieces a phone or tablet does by itself.
import { z } from "zod";
import { digits, moment } from "./when.js";

export interface Hours { /** "23:00": it begins by itself then. */ from: string; /** "07:00": the report comes then, and the first word after it ends the night. */ to: string }
export const HOURS: Hours = { from: "23:00", to: "07:00" };
/** Where a job has to be done: on the server, or on a computer of theirs. */
export type Place = "here" | "computer" | "mac" | "pc";
export type NightAsk =
  | { do: "add"; /** Empty: what they talked about just now. */ what: string; /** One of their agents, by slug. */ who?: string; /** They want a new one. */ fresh?: boolean; /** "All night": there is no end to it before the morning. */ long?: boolean; /** They said good night with it. */ good?: boolean }
  | { do: "list" | "clear" | "told" | "take" }
  | { do: "drop"; /** Empty: the last one. */ which: string }
  | { do: "start" | "end"; /** Good night, or good morning. */ good?: boolean }
  | { do: "hours"; from?: string; to?: string }
  | { do: "share"; share: number }
  | { do: "awake"; on: boolean; which: "mac" | "pc" | null };
export interface NightCtx { agents?: { slug: string; name: string }[]; /** The night is on. */ on?: boolean; /** The last thing said was about the night. */ just?: boolean; /** There is something to tell about a night, not older than a day. */ news?: boolean; /** And they haven't heard it. */ fresh?: boolean; /** What is on the list. */ listed?: string[]; /** Something for tonight was offered a moment ago. */ offered?: boolean }

// ---------- words ----------
const SLEEP = "(?:(?:while|when|as long as) (?:i(?:'m| am)?|we(?:'re| are)?) ?(?:both )?(?:sleep(?:ing)?|asleep|in bed)|overnight|over night|during the night|through the night|(?:for )?(?:all|the whole|the entire) night(?: long)?|(?:on|in|for) the night ?shift)";
/** They want to find it done. */
const WAKE = "(?:by the time (?:i|we)(?:'m| am)? ?(?:wake up|get up|up|awake)|(?:before|until|till) (?:i|we) (?:wake|get) up|until (?:the )?morning)";
/** What nobody works on for a night: the house, the device, what rings, what is said to people now, and questions. */
const NOT_WORK = /^(?:(?:don't|do not|never|stop|quit|no|not|play|switch|dim|set(?! up)|remind|wake|ring|call|text|message|notify|buzz|mute|silence|lock|unlock|open|close|shut|charge|record|leave|be|stay|let me|let us|let (?:my|the) (?:mac|pc|computer|laptop|phone|ipad)|put (?:on|my|the)|show|good|thanks|thank you|yes|yeah|ok|okay|sure|because|if|but|so|and|or)\b|turn (?:(?:the|my|our|all) (?:\w+ ){1,3})?(?:on|off|up|down)\b|keep (?:the|my|our) (?:lights?|lamps?|screen|doors?|windows?|tv|music|sound|fan|heat(?:ing)?|heater|ac|mac(?:book)?|pc|computer|laptop|phone|ipad)\b|(?:what|when|where|who|why|how|which|whose)(?:'s|'re)?\b|(?:is|are|am|was|were|does|did|can|could|should|will|would|has|had|may|might)\b|do (?:i|you|we|they)\b|have (?!.+ (?:ready|done|finished)$)|(?:i|i'm|i've|i'll|my|it|it's|there|we|we're|he|she|they|you|you're|the|this|that)\b|tell me\b|watch (?:a|the|some) (?:movie|film|show|series|game)\b)/i;
/** With only "tonight" it could as well be about the evening: "find a place to eat tonight". These are work, whenever they are said. */
const WORK = /^(?:work(?:ing)? on|go(?:ing)? on(?: with)?|keep (?:working|going|at)|carry on(?: with)?|continue|finish|research|compare|build|collect|gather|go through|clean up|tidy(?: up)?|sort(?: out)?|organi[sz]e|prepare|translate|summari[sz]e|analy[sz]e|put together|design|code|fix|improve|look into|find out|figure out|dig into|scan|rename|back ?up|convert|rewrite|refactor|(?:write|draft|make|create)(?: me| us| up)? (?:a|an|the|my|our|all)\b|(?:check|list|test|read|collect|find) (?:all|every|each)\b|get (?:the|my|our|all) .+ (?:done|ready|finished)$)\b/i;
const THAT = /^(?:do |work on |finish |go on with |keep (?:working )?(?:on|at) |continue(?: with)? |carry on(?: with)? |handle |take care of |look into |figure out )?(?:this|that|it|these|those|them|this one|that one|all of (?:it|that|this))$/i;
const POLITE = /^(?:(?:please|can you|could you|will you|would you|i want you to|i need you to|i'd like you to|go ahead and|just|okay|ok|alright|hey|now|then|and|also|so|well|um+|uh+)[ ,]+)+/i;
const up1 = (s: string) => s ? s[0]!.toUpperCase() + s.slice(1) : s, esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const MACHINE = "(mac(?:book)?(?: pro| air| mini)?|imac|pc|computer|laptop|desktop|windows (?:pc|laptop|computer))", kind = (s: string): "mac" | "pc" | null => /mac/i.test(s) ? "mac" : /pc|windows/i.test(s) ? "pc" : null;
const CLOCK = "(?:(\\d{1,2})(?::(\\d{2}))? ?(am|pm|a\\.m\\.?|p\\.m\\.?|o'?clock)?|(midnight|noon))";
/** "23:00". A bare number is in the evening for the start, and in the morning for the end. */
function hm(h: string | undefined, mi: string | undefined, ap: string | undefined, word: string | undefined, late: boolean): string | null {
  if (word) return word.toLowerCase() === "noon" ? "12:00" : "00:00"; let n = Number(h); const m = Number(mi ?? 0), p = ap?.[0]?.toLowerCase(); if (!(n >= 0 && n < 24) || m > 59) return null;
  if (p === "p" && n < 12) n += 12; else if (p === "a" && n === 12) n = 0; else if ((!p || p === "o") && late && n <= 12) n = n === 12 ? 0 : n >= 6 ? n + 12 : n; return `${String(n).padStart(2, "0")}:${String(m).padStart(2, "0")}`;
}
/** The agent it is said to, and what is left of the sentence. */
function meant(s: string, agents: NightCtx["agents"] = []): { who?: string; fresh?: boolean; what: string } {
  const N = [...agents].sort((a, b) => b.name.length - a.name.length).map(a => esc(a.name)).join("|"); let m: RegExpMatchArray | null;
  if (N && (m = s.match(new RegExp(`^(?:(?:have|let|get|tell|ask|make) (?:my |the )?(${N})(?: agent| bot)?,? (?:to )?|(?:hey )?(${N})(?:[,:] (?:please )?| (?:should|could|can|has to|must) ))(.+)$`, "i")))) { const n = (m[1] ?? m[2])!.toLowerCase(); return { who: agents.find(a => a.name.toLowerCase() === n)!.slug, what: m[3]! }; }
  if ((m = s.match(/^(?:have|let|get) (?:an?|another|a new|one of my) (?:new )?(?:agents?|bot|helper) (?:to )?(.+)$/i))) return { fresh: true, what: m[1]! }; return { what: s };
}
const same = (a: string, b: string) => { const w = (s: string) => new Set((s.toLowerCase().match(/[\p{L}\p{N}]{3,}/gu) ?? []).filter(x => !/^(?:the|and|for|one|thing|job|with|that|this|from|about)$/.test(x)).map(x => x.slice(0, 6))), x = w(a), y = w(b); return x.size > 0 && [...x].every(k => y.has(k)); };
/** Which of those on the list they mean. */
export const whichOf = (said: string, titles: readonly string[]): number => { const n = ({ first: 0, second: 1, third: 2, fourth: 3, last: titles.length - 1 } as Record<string, number>)[said.toLowerCase().match(/^(?:the )?(first|second|third|fourth|last)(?: (?:one|thing|job))?$/)?.[1] ?? ""]; if (n !== undefined) return n < titles.length ? n : -1; const hit = titles.map((t, i) => same(said, t) ? i : -1).filter(i => i >= 0); return hit.length === 1 ? hit[0]! : -1; };

/** Null: it is not about the night, or not surely. Then everything else hears it. */
export function nightWords(said: string, c: NightCtx = {}): NightAsk | null {
  const raw = said.replace(/[’‘]/g, "'").replace(/\s+/g, " ").trim().replace(/[.!?]+$/, "").trim(); if (!raw || raw.length > 1200) return null;
  const s = raw.replace(POLITE, "").replace(/(?:,? (?:please|thanks|thank you|for me|okay|ok))+$/i, "").trim(), u = s.toLowerCase(); let m: RegExpMatchArray | null; const is = (re: string) => new RegExp(`^(?:${re})$`).test(u), TO = "(?:[, ]+(?:wingman|buddy|everybody|everyone|all|guys|bro|man|team|to you(?: too)?))*";
  // A bare follow-up can refer to the list or an offer. Otherwise every supported
  // form below needs a sleep/time cue, getting up, or "stop keeping" a machine on.
  // Use substrings so overnight, bedtime, awake and compact spellings still enter.
  if (!c.just && !c.offered && !/night|sleep|slept|bed|wake|up|morning|rise|keep/.test(u)) return null;
  // ---------- going to bed, getting up ----------
  const BED = "(?:good ?night|night[- ]?night|nighty[- ]?night|sleep (?:well|tight)|i(?:'m| am) (?:going|off|heading)(?: off)? to (?:bed|sleep)|i(?:'m| am) (?:going to|gonna) (?:sleep|go to (?:bed|sleep))|(?:it's )?time (?:for bed|to (?:sleep|go to bed))|off to (?:bed|sleep)|(?:going|heading) to (?:bed|sleep))(?: now)?";
  if (is(`${BED}${TO}(?: (?:now|then))?`)) return { do: "start", good: true };
  if ((m = s.match(new RegExp(`^${BED}${TO}[,.!;]+ (?:please |and |oh,? (?:and )?)*(.{6,})$`, "i")))) { const rest = m[1]!, x = nightWords(rest, c); if (x?.do === "add") return { ...x, good: true }; const y = meant(rest.replace(POLITE, "").trim(), c.agents); if (!x && !NOT_WORK.test(y.what) && y.what.split(" ").length > 1) return { do: "add", ...y, what: up1(y.what), good: true }; return null; }
  if ((c.on || c.fresh) && is(`(?:good morning|morning|rise and shine|i(?:'m| am) (?:up|awake|back up)(?: now)?)${TO}`)) return { do: "end", good: true };
  if (is("(?:end|stop|finish|call off|cancel) (?:the |tonight's |your )?night ?shift(?: now| already)?") || c.on && is("(?:end|stop|call off) the night(?: now)?")) return { do: "end" };
  if (is("(?:start|begin|kick off|go)(?: with)? (?:the |tonight's |your )?(?:night ?shift|night list|list for tonight|work for tonight)(?: now| already| early| right away)*|(?:start|begin) (?:tonight's list|the night)(?: now| already| early| right away)+") || c.just && is("start (?:it |that |them )?(?:now|already|right away|right now)")) return { do: "start" };
  // ---------- what came of it ----------
  const SLEPT = "(?:last night|overnight|during the night|while (?:i|we)(?: was| were|'ve been| have been)? ?(?:slept|sleeping|asleep|in bed))";
  if (is(`(?:what happened|what(?:'s| is) new|anything new|what(?:'s| is| has) (?:been )?done|what (?:did|have|has) (?:you(?: guys| all)?|they|everybody|everyone|my agents|the agents|the night ?shift)(?: all)? (?:do|done|get done|got done|gotten done|work on|worked on|find|found|finish(?:ed)?|manage(?:d)?)) ${SLEPT}`) && (c.news || c.on || /while |night ?shift/.test(u) || /^what(?:'s| is| has) .*done|^what (?:did|have) you/.test(u))) return { do: "told" };
  if (is(`(?:how (?:was|did|went) (?:the|your|last) night ?shift(?: go)?|(?:(?:give|read|show|tell) me |what(?:'s| is) (?:in )?)?(?:the |my |your |last night's )?(?:night ?shift|night|overnight) (?:report|results?)|while (?:i|you) (?:slept|were sleeping|was sleeping|was asleep))`) || (c.news || c.on) && is("(?:(?:give|read|show|tell) me )?(?:the |my )?morning report|how (?:was|did) (?:the|your) night(?: go)?")) return { do: "told" };
  // ---------- the list ----------
  if (is(`(?:what(?:'s| is)(?: there)? (?:on |up |planned |lined up |next )?(?:for|on|in) (?:tonight's (?:list|night ?shift)|the (?:night ?shift|night list|list for tonight))|what(?:'s| is) on for (?:tonight|the night)|(?:show|read|tell|give|open)(?: me)? (?:tonight's list|the (?:night list|list for tonight|night ?shift)|what(?:'s| is) on for tonight)|tonight's list|(?:the )?night ?(?:shift|list)|what (?:are|will|do) (?:you|my agents|they|your agents|the agents|everybody|everyone)(?: all)?(?: be)? (?:do|doing|going to do|work on|working on) (?:tonight|overnight|while (?:i|we)(?:'m| am|'re| are)? ?(?:sleep|sleeping|asleep)))`)) return { do: "list" };
  if (is("(?:clear|empty|wipe) (?:tonight's list|the (?:night list|list for tonight|night ?shift))|(?:no|cancel (?:the )?) ?night ?shift (?:tonight|today)|nothing (?:for |on for )?tonight|(?:you (?:can|may) |everybody (?:can|may) )?take (?:tonight|the night) off")) return { do: "clear" };
  const LIST = "(?:tonight's (?:list|night ?shift)|the (?:night list|list for tonight|night ?shift))";
  if ((m = s.match(new RegExp(`^(?:take|leave|cross|strike) (.+?) (?:off|out)(?: of| from)? ${LIST}$|^(?:remove|drop|delete|cancel|leave out|skip) (.+?) (?:from|on|of) ${LIST}$`, "i")))) return { do: "drop", which: THAT.test((m[1] ?? m[2])!) ? "" : (m[1] ?? m[2])!.replace(/^the /i, "") };
  if (c.just && c.listed?.length && is("(?:leave|take|cross) (?:that|it|this|the last (?:one|thing)) (?:out|off)(?: again| for tonight| tonight)?|(?:not that(?: one)?|skip that(?: one)?|drop (?:that|it)|leave out the last (?:one|thing))(?: tonight)?")) return { do: "drop", which: "" };
  if (c.listed?.length && (m = s.match(/^(?:leave|take) (.+?) (?:out|off)(?: (?:for )?tonight| again)?$|^(?:not|skip|leave out|drop|cancel) (.+?)(?: (?:for )?tonight| again)?$/i))) { const which = (m[1] ?? m[2])!; if ((c.just || /tonight/i.test(u)) && whichOf(which.replace(/^the /i, ""), c.listed) >= 0) return { do: "drop", which: which.replace(/^the /i, "") }; }
  if (c.offered && is("(?:yes|yeah|yep|sure|ok|okay|do (?:it|that|both)|put (?:it|that|them|both) on(?: the list)?|both(?: of them)?|sounds good|go ahead|good idea)(?:,? (?:please|do (?:it|that|both)|put (?:it|that|them|both) on(?: the list)?))?")) return { do: "take" };
  // ---------- how it goes, every night ----------
  const d = digits(u), w = (re: string) => d.match(new RegExp(`^(?:${re})$`)), NIGHT = "(?:the |my |your )?night(?: ?shift)?";
  if ((m = w(`(?:(?:set|change|move|make) )?${NIGHT}(?: (?:is|goes|runs|lasts|should be|to be|to))?(?: (?:from|between))? ${CLOCK} (?:to|until|till|and|through) ${CLOCK}(?: every night)?`))) { const from = hm(m[1], m[2], m[3], m[4], true), to = hm(m[5], m[6], m[7], m[8], false); return from && to ? { do: "hours", from, to } : null; }
  if ((m = w(`(?:start|begin) ${NIGHT} (?:every (?:day|night) )?(?:at|around) ${CLOCK}(?: (?:every night|from now on|tonight))?|${NIGHT} (?:starts|begins|should start) (?:at|around) ${CLOCK}`))) { const a = m[1] || m[4] ? 1 : 5, from = hm(m[a], m[a + 1], m[a + 2], m[a + 3], true); return from ? { do: "hours", from } : null; }
  if ((m = w(`(?:end|finish) ${NIGHT} (?:every (?:day|night) )?(?:at|around) ${CLOCK}(?: (?:every night|every morning|from now on))?|${NIGHT} (?:ends|is over|should end) (?:at|around) ${CLOCK}`))) { const a = m[1] || m[4] ? 1 : 5, to = hm(m[a], m[a + 1], m[a + 2], m[a + 3], false); return to ? { do: "hours", to } : null; }
  if ((m = u.match(new RegExp(`^(?:use|spend|take) (?:at most |only |up to |no more than |not more than |as much as )?(?:(a (?:little|bit)|(?:a |one )?quarter|(?:a |one )?half|all|everything|(?:you|they|it) needs?)|(\\d{1,3}) ?(?:%|percent))(?: of)?(?: (?:my|the))?(?: ai)?(?: (?:limits?|plan|usage|allowance))? (?:at night|every night|tonight|for the night|${SLEEP})$`)))) return { do: "share", share: m[2] ? Math.min(100, Math.max(5, Number(m[2]))) : /half/.test(m[1]!) ? 50 : /little|bit|quarter/.test(m[1]!) ? 25 : 100 };
  if ((m = u.match(new RegExp(`^(?:keep|leave) (?:my |the )?${MACHINE} (?:on|awake|running|up)(?: and running)? (?:at night|every night|tonight|${SLEEP})$|^(?:my|the) ${MACHINE} (?:can|may|should) stay (?:on|awake|up|running) (?:at night|every night|tonight|${SLEEP})$`)))) return { do: "awake", on: true, which: kind((m[1] ?? m[2])!) };
  if ((m = u.match(new RegExp(`^let (?:my|the) ${MACHINE} (?:go to )?sleep (?:at night|again|every night|tonight|${SLEEP})$|^(?:don't|do not|stop) keep(?:ing)? (?:my |the )?${MACHINE} (?:on|awake|up|running)(?: (?:at night|tonight|any ?more|${SLEEP}))*$`)))) return { do: "awake", on: false, which: kind((m[1] ?? m[2])!) };
  // ---------- one more for the list ----------
  const long = /\ball night\b|\bthe (?:whole|entire) night\b|\buntil (?:the )?morning\b/i.test(s), add = (rest: string, sure: boolean): NightAsk | null => {
    const x = meant(rest.replace(/^[,:;\s]+|[,:;\s]+$/g, "").replace(POLITE, "").trim(), c.agents), what = x.what.replace(/^[,:;\s]+|[,:;\s]+$/g, "").trim(); if (!what) return null; const it = THAT.test(what);
    if (!it && (NOT_WORK.test(what) || !sure && !x.who && !x.fresh && !WORK.test(what) || what.split(" ").length < 2)) return null; if (/\b(?:movie|dinner|restaurant|table|date|party|concert|game)\b/i.test(what) && !sure && !x.who) return null;
    return { do: "add", what: it ? "" : up1(what), ...(x.who ? { who: x.who } : {}), ...(x.fresh ? { fresh: true } : {}), ...(long ? { long: true } : {}) }; };
  if ((m = s.match(/^(?:the |a |for the )?night ?shift ?[:,-] ?(.+)$/i) ?? s.match(/^(?:for )?tonight ?: ?(.+)$/i) ?? s.match(new RegExp(`^(?:put|add|write|note) (.+?) (?:on|to|onto|down for|down on) ${LIST}$`, "i")) ?? s.match(/^put (.+?) on for (?:tonight|the night)$/i))) { const it = m[1]!; return THAT.test(it) ? { do: "add", what: "" } : add(it, true) ?? (/^(?:the|my|our) \S+/i.test(it) ? { do: "add", what: up1(it) } : null); }
  const AT = `(?:tonight,? )?(?:${SLEEP}|${WAKE})`; if ((m = s.match(new RegExp(`^${AT},? (.+)$`, "i")) ?? s.match(new RegExp(`^(.+?),? ${AT}$`, "i")))) return add(m[1]!, true);
  if ((m = s.match(/^tonight,? (.+)$/i) ?? s.match(/^(.+?),? tonight$/i))) return / for$/i.test(m[1]!) ? null : add(m[1]!, false);
  return null;
}
/** Said in the talk with one agent: "go on with it tonight". It is meant itself. */
export function nightHere(said: string, me: { slug: string; name: string }): NightAsk | null { const x = nightWords(said, { agents: [me] }); return x?.do === "add" ? { ...x, who: me.slug } : null; }
/** Something in it goes to other people, costs money or can't be undone, so a yes will be needed. */
export const needsYes = (what: string): boolean => /\b(?:send|mail|e-?mail|text|message|reply|answer|post|publish|buy|order|pay|book|reserve|delete|remove|cancel|unsubscribe|sell|list (?:it|them|everything) on|submit|apply)\b/i.test(what);
/** On a computer of theirs, when the words say so. */
export function placeOf(what: string): Place { const m = what.match(new RegExp(`\\b(?:on|from|in|to|of) (?:my|the|our) ${MACHINE}\\b|\\bmy ${MACHINE}'?s?\\b`, "i")), w = m?.[1] ?? m?.[2]; return !w ? "here" : kind(w) ?? "computer"; }

/** The agent whose job this is, when one clearly fits. A single word in common is no reason. */
export function fits(what: string, agents: { slug: string; name: string; role: string }[]): string | null {
  const COMMON = /^(?:about|after|agent|again|also|anything|because|before|being|best|check|every|everything|find|from|have|into|just|keep|list|look|make|more|most|need|night|only|other|over|owner|please|research|should|some|something|tell|than|that|their|them|then|there|these|they|thing|things|this|those|through|tonight|very|want|when|where|which|while|with|work|working|would|write|your)$/, words = (s: string) => new Set((s.toLowerCase().match(/[\p{L}\p{N}]{4,}/gu) ?? []).filter(x => !COMMON.test(x)).map(x => x.slice(0, 6))), want = words(what); if (!want.size) return null;
  const l = agents.map(a => { const has = words(`${a.name} ${a.role}`), named = [...words(a.name)].filter(x => want.has(x)).length; return { slug: a.slug, n: [...want].filter(x => has.has(x)).length + named }; }).sort((a, b) => b.n - a.n), best = l[0];
  return best && best.n >= 2 && best.n >= Math.min(3, want.size * .4) && best.n > (l[1]?.n ?? 0) ? best.slug : null;
}

// ---------- the clock ----------
export const goodClock = (s: string): boolean => /^(?:[01]\d|2[0-3]):[0-5]\d$/.test(s);
const day = (at: number, tz: string) => { const p = Object.fromEntries(new Intl.DateTimeFormat("en-US", { timeZone: tz, year: "numeric", month: "numeric", day: "numeric" }).formatToParts(at).map(x => [x.type, x.value])); return { y: +p.year!, m: +p.month!, d: +p.day! }; };
const clocks = (t: string, at: number, tz: string): number[] => { const [h, mi] = t.split(":").map(Number), p = day(at, tz); return [-1, 0, 1, 2].map(d => { const x = new Date(Date.UTC(p.y, p.m - 1, p.d + d)); return moment(x.getUTCFullYear(), x.getUTCMonth() + 1, x.getUTCDate(), h!, mi!, tz); }); };
/** The next time that clock shows it where they are, right across a change of the clocks. */
export const clockAfter = (t: string, at: number, tz: string): number => clocks(t, at, tz).find(x => x > at)!;
export const clockBefore = (t: string, at: number, tz: string): number => clocks(t, at, tz).filter(x => x <= at).at(-1)!;
/** The night the clock is in right now, or null by day. */
export function inNight(h: Hours, now: number, tz: string): { from: number; to: number } | null { const from = clockBefore(h.from, now, tz), to = clockAfter(h.to, from, tz); return now < to ? { from, to } : null; }
/** When it ends for somebody who went to bed at that moment. Who does so just before their usual morning sleeps on. */
export function endOf(h: Hours, began: number, tz: string): number { const to = clockAfter(h.to, began, tz); return to - began < 2 * 3_600_000 ? began + 6 * 3_600_000 : to; }
/** What is wrong with these hours, in words. Null: nothing. */
export function badHours(h: Hours): string | null { if (!goodClock(h.from) || !goodClock(h.to)) return "Say the times like 23:00 and 07:00."; const m = (s: string) => { const [a, b] = s.split(":").map(Number); return a! * 60 + b!; }, long = (m(h.to) - m(h.from) + 1440) % 1440; return long < 120 ? "A night is at least two hours long." : long > 14 * 60 ? "That is more than fourteen hours. Say it the other way round?" : null; }

// ---------- how much of the AI plan ----------
export interface Win { used: number; resets: number | null }
export interface Plan { day: Win | null; week: Win | null }
const DAY = 86_400_000;
/** How far the night may go in each window. The short one that is still running when they get up keeps what is not the night's share; one that starts
 *  again before that may be used nearly up. Of the week a night gets its share of one day's part. `over`: how many points it is past that. */
export function budget(now: Plan | null, began: Plan | null, o: { share: number; at: number; ends: number }): { ok: boolean; over: number; /** When there is room again, if that is known. */ until: number | null; known: boolean } {
  if (!now || !now.day && !now.week) return { ok: true, over: 0, until: null, known: false }; if (o.share >= 100) return { ok: true, over: 0, until: null, known: true };
  let over = -Infinity, until: number | null = null; const see = (used: number, most: number, resets: number | null) => { const x = used - most; if (x >= 0 && x >= over) until = resets; over = Math.max(over, x); };
  if (now.day) see(now.day.used, now.day.resets && now.day.resets <= o.ends ? 90 : o.share, now.day.resets);
  if (now.week) { const anew = !!began?.week?.resets && !!now.week.resets && now.week.resets > began.week.resets + 3_600_000, had = anew ? 0 : Math.min(began?.week?.used ?? now.week.used, now.week.used), nights = now.week.resets ? Math.max(1, Math.ceil((now.week.resets - o.at) / DAY)) : 7; see(now.week.used, Math.max(had + 1, had + (100 - had) / nights * o.share / 100), now.week.resets); }
  return { ok: over < 0, over: Math.max(0, over), until, known: true };
}

// ---------- what a phone or tablet does by itself ----------
// iPadOS gives an app some minutes at night, while it charges and when it likes. So each piece is small, has an end, and may be done twice without harm.
const iso = z.string().max(40).refine(s => Number.isFinite(Date.parse(s)), "a time"), line = (n: number) => z.string().trim().min(1).max(n);
export const PIECES = {
  /** Read the day for the morning. */
  day: z.object({ from: iso, to: iso }).strict(),
  /** Write one entry into the calendar, or one reminder. `mark` goes into its address field: an entry that has it already is this one. */
  event: z.object({ title: line(300), start: iso, end: iso.optional(), all_day: z.boolean().optional(), place: z.string().max(300).optional(), notes: z.string().max(2000).optional(), remind_minutes: z.number().min(0).max(20160).optional(), mark: line(80) }).strict(),
  todo: z.object({ title: line(300), due: iso.optional(), list: z.string().max(60).optional(), notes: z.string().max(2000).optional(), mark: line(80) }).strict(),
  /** Put things into groups with the small model that lies on the device. */
  sort: z.object({ about: line(200), groups: z.array(z.object({ key: line(20), means: line(120) }).strict()).min(2).max(5), items: z.array(z.object({ id: line(40), text: line(200) }).strict()).min(2).max(60) }).strict(),
  /** Fetch a finished file, so that it is there without a connection. */
  file: z.object({ file: z.number().int(), name: line(120), size: z.number().int(), url: line(200) }).strict(),
} as const;
export type PieceKind = keyof typeof PIECES;
export const KINDS = Object.keys(PIECES) as PieceKind[];
const text = (n: number) => z.string().max(n * 4).transform(s => s.replace(/[\u0000-\u001f\u007f]+/g, " ").trim().slice(0, n)), when = z.string().max(40).refine(s => !s || Number.isFinite(Date.parse(s))).optional().nullable();
/** What may come back for each. Anything else in it is thrown away. */
export const BACK = {
  day: z.object({ events: z.array(z.object({ id: text(200).optional(), title: text(200), start: z.string().max(40).refine(s => Number.isFinite(Date.parse(s))), end: when, place: text(200).optional().nullable(), all_day: z.boolean().optional() })).max(80), todos: z.array(z.object({ id: text(200).optional(), title: text(200), due: when, all_day: z.boolean().optional(), list: text(60).optional().nullable() })).max(200) }),
  event: z.object({ id: text(200), new: z.boolean() }), todo: z.object({ id: text(200), new: z.boolean() }),
  sort: z.object({ groups: z.record(z.string().max(40), z.string().max(20)) }), file: z.object({ size: z.number().int() }),
} as const;
/** How long one may take, in seconds. */
export const TAKES: Record<PieceKind, number> = { day: 10, event: 10, todo: 10, sort: 40, file: 120 };
export interface PieceOut { id: number; do: PieceKind; args: unknown; /** Seconds it may take. */ secs: number; /** It is not worth doing after that. */ until: number }

// ---------- the morning ----------
export interface Did { id: number; what: string; agent: string | null; name: string; /** What it said last, in its own words. */ said: string; /** What shows that it is done. */ proof: string; links: string[]; files: { id: number; name: string; size: number }[]; at: number | null; rounds: number }
export interface Waits { /** For /v1/confirm. Null: it is a question with words for an answer. */ id: string | null; text: string; more: string[]; agent: string | null; name: string; options?: string[]; always?: string; /** The job it belongs to, and what is done of it so far. */ job?: string; said?: string }
export interface Missed { id: number; what: string; agent: string | null; name: string; why: string; /** It isn't over yet. */ still?: boolean; said?: string }
export interface Report { id: number; from: number; to: number; /** They are up. */ over: boolean; /** Why nothing ran at all. */ none: string; done: Did[]; waits: Waits[]; missed: Missed[]; usage: { /** Percent of the week, before and after. */ week: [number, number] | null; day: [number, number] | null; tokens: number; rounds: number; /** The night's share was used up then. */ full: number | null }; devices: { name: string; did: string[] }[]; day: { events: { title: string; start: string }[]; first: string[] } | null; say: string; /** For the notification: a line for each kind of thing. */ short: string }

const n = (k: number, one: string, more = `${one}s`) => `${["No", "One", "Two", "Three", "Four", "Five", "Six", "Seven", "Eight", "Nine"][k] ?? k} ${k === 1 ? one : more}`, first = (s: string, most: number) => { const t = s.replace(/\*\*|^#+ /gm, "").replace(/\s+/g, " ").trim(), one = t.match(/^.{12,}?[.!?](?= |$)/)?.[0] ?? t, k = one.length <= most ? one : t; return k.length > most ? `${k.slice(0, most).replace(/\s+\S*$/, "")}…` : k; }, dot = (s: string) => /[.!?…]$/.test(s) ? s : `${s}.`;
/** The report in a few sentences, made of what is in it and nothing else. */
export function tellReport(r: Omit<Report, "say" | "short">): { say: string; short: string } {
  if (r.none && !r.done.length && !r.waits.length) return { say: r.none, short: r.none };
  const bad = r.missed.filter(m => !m.still), still = r.missed.filter(m => m.still), head = [r.done.length ? `${n(r.done.length, "thing is", "things are")} done` : "", r.waits.length ? `${n(r.waits.length, "thing waits", "things wait")} for you`.replace(/^[A-Z]/, c => r.done.length ? c.toLowerCase() : c) : "", bad.length ? `${n(bad.length, "didn't work", "didn't work")}`.replace(/^[A-Z]/, c => r.done.length || r.waits.length ? c.toLowerCase() : c) : "", still.length ? `${n(still.length, "is still being worked on", "are still being worked on")}`.replace(/^[A-Z]/, c => r.done.length || r.waits.length || bad.length ? c.toLowerCase() : c) : ""].filter(Boolean), and = (l: string[]) => l.length < 2 ? l.join("") : `${l.slice(0, -1).join(", ")} and ${l.at(-1)}`;
  const top = head.length ? `${and(head)}.` : "Nothing got done last night.", lines = [...r.done.slice(0, 3).map(d => `${d.name}: ${dot(first(d.said || d.proof || d.what, 170))}`), ...(r.done.length > 3 ? [`${n(r.done.length - 3, "more is", "more are")} in the report.`] : []), ...bad.slice(0, 2).map(m => `Not done: ${dot(first(m.what, 80))} ${dot(first(m.why, 150))}`)];
  return { say: [top, ...lines].join(" "), short: [top, ...r.done.slice(0, 3).map(d => `${d.name}: ${first(d.said || d.what, 90)}`), ...r.waits.slice(0, 1).map(w => `Waits: ${first(w.text, 90)}`)].join("\n") };
}
