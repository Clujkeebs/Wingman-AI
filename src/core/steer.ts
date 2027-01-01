// "Stop Scout", "pause it until Monday", "have Scout run every weekday at 7", "what did Scout find?": steering the agents that are there.
// It is done here at once, never on the screen and never by an agent that was only told about it: one can't end or reschedule itself.
import { dayOf, todayIn } from "./clock.js";
import { kindsOf, type Kind } from "./kinds.js";
import { digits, duration, moment, when } from "./when.js";

export type Steer =
  | { do: "stop" | "pause" | "resume" | "run" | "remove" | "open" | "found" | /** It works on and doesn't ring. */ "mute" | "unmute"; who: string[] | "all"; /** A pause that ends by itself. */ until?: number; /** One run, at that moment. */ at?: number }
  | { do: "name"; who: string[]; name: string }
  | { do: "when"; who: string[]; /** Empty: only when they ask for it. */ schedule: string }
  /** What it may do without asking first, or asks about again. */
  | { do: "may"; who: string[] | "all"; kinds: Kind[]; on: boolean }
  | { do: "count"; who: "all" }
  /** "What did everybody get done?" Since that moment. */
  | { do: "roundup"; who: "all"; since: number }
  /** "How often does it check?" */
  | { do: "hours"; who: string[] };
export interface Team { agents: { slug: string; name: string; schedule?: string | null; /** It asked something, so what is said to it is probably the answer. */ waits?: boolean }[]; /** The one the talk was about a moment ago. */ near?: string;
  /** They heard what it found or how it is doing, so "delete it" may well mean what it told. */ loose?: boolean; /** The talk was about all of them. */ those?: boolean; now: number; tz: string; /** A word that means something else too, like the name of an app. */ else?: (name: string) => boolean;
  /** "The price agent": the one those words fit, when only one does. */ find?: (words: string) => string | null; /** It is certain that agents are talked about. */ sure?: boolean }

const DAYS = ["sunday", "monday", "tuesday", "wednesday", "thursday", "friday", "saturday"], DAY = `(?:${DAYS.join("|")})s?`;
const COUNT: Record<string, number> = { a: 1, an: 1, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, eight: 8, ten: 10, twelve: 12, fifteen: 15, twenty: 20, thirty: 30, "a couple of": 2, "a couple": 2, "couple of": 2, "a few": 3 };
const two = (n: number) => String(n).padStart(2, "0");
/** The hours they say, in the words of a schedule: "weekdays 07:00". Empty: never by itself. Null: these are no hours. `had`: what it has now, for what they leave out. */
export function hours(said: string, had = ""): string | null {
  // "Every morning at 7 and every evening at 6" are two of them.
  const both = said.toLowerCase().split(/,? and (?=(?:every|each|once|on (?:weekends?|weekdays?))\b)/); if (both.length > 1 && !new RegExp(`^${DAY}$`).test(both[1]!.replace(/^(?:every|each) /, ""))) { const all = both.map(b => hours(b, had)); return all.every(Boolean) ? all.join(", ") : null; }
  let s = ` ${digits(said.toLowerCase().replace(/[’']/g, "'").replace(/(\d\s*)([ap])\.m\.?\b/g, "$1$2m").replace(/[.!?,]+/g, " "))} `.replace(/ (?:only|instead|from now on|now|please|just|automatically|by itself|on its own|again|as well|then)(?= )/g, "").replace(/\s+/g, " ").trim();
  if (/^\d{1,2}(?::\d\d)?(?: ?[ap]\.?m\.?)?(?: |$)/.test(s)) s = `at ${s}`;
  if (/^(?:when|if) (?:i|we) (?:say|ask|tell|want|need)(?: (?:it|to|so|for it|it to))*$|^on (?:request|demand)$|^manually$/.test(s)) return "";
  const each = s.match(/^(?:run )?(?:every|once every|each) (?:(\d+|a couple of|a couple|couple of|a few|[a-z]+) )?(half (?:an )?hour|minutes?|mins?|hours?|days?)$/);
  if (each) {
    const n = each[1] === undefined ? 1 : each[1] === "other" ? 2 : /^\d+$/.test(each[1]) ? Number(each[1]) : COUNT[each[1]] ?? NaN, u = each[2]!;
    if (/^half/.test(u)) return "every 30m"; if (!(n >= 1 && n <= 90)) return null;
    if (/^m/.test(u)) return n >= 10 ? `every ${n}m` : null; if (/^h/.test(u)) return `every ${n}h`; if (n > 1) return `every ${n}d`;
  }
  if (/^(?:hourly|once an hour|every hour)$/.test(s)) return "every 1h";
  // The clock times, wherever they stand. "At 7 and 5 pm" are two.
  const old = [...had.matchAll(/(\d\d?):(\d\d)/g)].map(m => `${two(+m[1]!)}:${m[2]}`), part = s.match(/\b(morning|afternoon|evening|night|nightly)/)?.[1] ?? "";
  const T = "(?:(\\d{1,2})(?::(\\d{2}))? ?(am|pm|a\\.?m\\.?|p\\.?m\\.?|o'?clock)?|(noon|midnight))", times: string[] = []; let bad = false;
  s = ` ${s} `.replace(new RegExp(` (?:at|around|by|to|for) ${T}((?: and(?: at)? (?:\\d{1,2}(?::\\d{2})? ?(?:am|pm|a\\.?m\\.?|p\\.?m\\.?|o'?clock)?|noon|midnight))*)(?= )`), (_a, h, mi, ap, w, more) => {
    const all = [{ h, mi, ap, w }, ...[...String(more ?? "").matchAll(new RegExp(` and(?: at)? ${T}(?= |$)`, "g"))].map(m => ({ h: m[1], mi: m[2], ap: m[3], w: m[4] }))], last = all.map(x => x.ap).filter(Boolean).at(-1);
    for (const x of all) {
      if (x.w) { times.push(x.w === "noon" ? "12:00" : "00:00"); continue; }
      let n = Number(x.h); const m = Number(x.mi ?? 0), half = String(x.ap ?? (all.length > 1 && Number(x.h) > 5 && all.length === 2 && x === all[0] && /^p/.test(last ?? "") ? "am" : last ?? "")).replace(/\./g, "");
      if (n > 23 || m > 59 || ((half === "am" || half === "pm") && (n < 1 || n > 12))) { bad = true; continue; }
      if (half === "pm" && n < 12) n += 12; else if (half === "am" && n === 12) n = 0; else if (half !== "am" && half !== "pm" && n <= 12 && n > 0) n = /night/.test(part) ? n === 12 ? 0 : n < 5 ? n : n + 12 : part === "evening" ? n === 12 ? 0 : n + 12 : part === "afternoon" ? n % 12 + 12 : part ? n % 12 : n < 6 ? n + 12 : n;
      times.push(`${two(n)}:${two(m)}`);
    }
    return " ";
  }).replace(/\s+/g, " ").trim();
  if (bad) return null;
  const usual = /afternoon/.test(part) ? ["14:00"] : /evening/.test(part) ? ["18:00"] : /night/.test(part) ? ["21:00"] : part ? ["08:00"] : null;
  // Another part of the day has other hours: "every evening" doesn't keep the seven in the morning.
  const fits = (t: string) => { const h = Number(t.slice(0, 2)); return !part || (part === "morning" ? h < 12 : part === "afternoon" ? h >= 12 && h < 18 : h >= 17 || /night/.test(part) && h < 5); }, at = times.length ? times : old.length && old.every(fits) ? [...new Set(old)] : usual ?? ["08:00"];
  const on = (kind: string) => [...new Set(at)].map(t => `${kind} ${t}`).join(", ");
  // The part of the day says which hours, and is a day of its own only when no other is named.
  { const bare = ` ${s} `.replace(/ (?:in the |at |on |every |each )?(?:mornings?|afternoons?|evenings?|nights?)(?= )/, "").trim(); if (part && part !== "nightly") s = bare || "daily"; }
  if (!s) return times.length ? on(/^weekdays/.test(had) ? "weekdays" : "daily") : null;
  if (/^(?:daily|nightly|once a day|(?:every|each) (?:single )?day(?: of the week)?)$/.test(s)) return on("daily");
  if (/^(?:twice|two times) (?:a|per|every) day$/.test(s) && times.length !== 1) return times.length ? on("daily") : "daily 08:00, daily 18:00";
  if (/^(?:three times|3 times) (?:a|per|every) day$/.test(s) && !times.length) return "daily 08:00, daily 13:00, daily 18:00";
  if (/^(?:on |every |during |each )?(?:the )?(?:weekdays?|week days?|work ?days?)$|^(?:from )?monday (?:to|through|till|until) friday$|^(?:every |on )?(?:school|business) days?$/.test(s)) return on("weekdays");
  if (/^(?:on |every |at |each )?(?:the )?weekends?$/.test(s)) return ["weekly sat", "weekly sun"].map(on).join(", ");
  if (/^(?:weekly|once a week|every week)$/.test(s)) return on("weekly mon");
  if (new RegExp(`^(?:(?:every|each|on) )?${DAY}(?:(?: and| or)?(?: every| on)? ${DAY})*$`).test(s)) return [...new Set([...s.matchAll(new RegExp(`(${DAYS.join("|")})s?`, "g"))].map(m => m[1]!.slice(0, 3)))].map(d => on(`weekly ${d}`)).join(", ");
  return null;
}
/** "Less often" and "more often", from what it has now. Null: nothing sensible lies there. */
export function oftener(had: string, more: boolean): string | null {
  const all = had.split(",").map(s => s.trim()).filter(Boolean), e = all.length === 1 ? all[0]!.match(/^every (\d+) ?(m|min|h|hr|d)$/) : null; if (!all.length) return null;
  if (e) { const h = Number(e[1]) * (e[2]![0] === "m" ? 1 / 60 : e[2]![0] === "h" ? 1 : 24), to = more ? h / 2 : h * 2; return to > 90 * 24 ? null : to === 168 || to > 72 ? "weekly mon 08:00" : to === 24 ? "daily 08:00" : to > 24 ? `every ${Math.round(to / 24)}d` : to >= 1 ? `every ${Math.round(to)}h` : to >= 0.5 ? "every 30m" : null; }
  const time = all[0]!.match(/\d\d?:\d\d$/)?.[0] ?? "08:00", day = all.every(s => /^daily /.test(s)), wk = all.filter(s => /^weekly /.test(s)).map(s => s.slice(7, 10));
  if (day) return more ? all.length > 1 ? "every 4h" : `daily ${time}, daily ${time < "14:00" ? "18:00" : "08:00"}` : all.length > 1 ? `daily ${time}` : "every 2d";
  if (all.every(s => /^weekdays /.test(s))) return more ? all.length > 1 ? "every 4h" : `weekdays ${time}, weekdays ${time < "14:00" ? "18:00" : "08:00"}` : all.length > 1 ? `weekdays ${time}` : ["mon", "wed", "fri"].map(d => `weekly ${d} ${time}`).join(", ");
  if (wk.length === all.length) return more ? wk.length > 2 ? `daily ${time}` : ["mon", "wed", "fri"].map(d => `weekly ${d} ${time}`).join(", ") : wk.length > 1 ? `weekly ${wk[0]} ${time}` : null; return null;
}
/** Until when a pause lasts. Null: words that name no moment. */
function until(said: string, now: number, tz: string): number | null | undefined {
  const s = said.trim().replace(/^(?:for )?(?:now|the time being|a while|a bit)$/, ""); if (!s || /^until (?:further notice|i (?:say|tell|ask|want|need|get back|come back)\b.*)$/.test(s)) return undefined;
  if (/^(?:for )?(?:today|the day|the rest of the day)$/.test(s)) return when("tomorrow at 8 am", now, tz)?.at ?? null;
  if (/^(?:until next week|for the (?:weekend|week|rest of the week)|until after the weekend|over the weekend)$/.test(s)) return when("on monday at 8 am", now, tz)?.at ?? null;
  const long = s.match(/^for (.+)$/); if (long) return ((ms: number | null) => ms ? now + ms : null)(duration(long[1]!.replace(/^(?:the next|another) /, "").replace(/^(week|day|hour|month)$/, "a $1")));
  const day = s.match(/^until (?:the )?(.+)$/)?.[1]; if (!day) return null;
  const date = dayOf(day, todayIn(tz, now)); if (date && !DAYS.includes(day)) { const d = new Date(date.at), at = moment(d.getUTCFullYear(), d.getUTCMonth() + 1, d.getUTCDate(), 8, 0, tz); if (at > now) return at; } const bare = /\d|noon|midnight|morning|afternoon|evening|tonight/.test(day), t = when(bare ? /^(?:\d|noon|midnight)/.test(day) ? `at ${day}` : day : `${day} at 8 am`, now, tz); return t && !t.rest.replace(/\b(?:on|at|the|next)\b/g, "").trim() ? t.at : null;
}

const flat = (s: string) => s.toLowerCase().replace(/[^\p{L}\p{N}]/gu, "");
const ALL = /^(?:(?:all|every|each)(?: single)?(?: one)?(?: of)?(?: (?:my|the|your|these|those))? (?:agents?|bots?|helpers?)|(?:my|the|these|those) (?:agents|bots|helpers|team)|agents)$/, EVERYONE = /^(?:everyone|everybody)$/, THOSE = /^(?:everyone|everybody|all of them|them all|them|all)$/;
const IT = /^(?:it|him|her|(?:that|this) one)$/, NEAR = /^(?:that|this|the) (?:agent|bot|helper|guy)$/;
/** Words that are something else first. An agent of that name is meant when they say agent. */
const COMMON = /^(?:music|mail|e?mails?|notes?|calendar|reminders?|messages?|texts?|photos?|news|weather|lights?|timers?|alarms?|safari|camera|maps?|home|settings|wingman|files?|clock|phone|youtube|spotify|the? ?music|everything|video|song|page|screen|trips?|inbox|runs?|cards?|sales?|orders?|homework|workouts?|recipes?|tasks?|to-?dos?|chats?|calls?|meetings?|events?|contacts?|groceries|shopping|budget|money|books?|school|work|health|sleep|gym|flights?|bills?|listings?|deals?|games?|movies?|shows?|apps?)$/;

/** Null: nothing about an agent that is there, or not surely. */
export function steer(said: string, t: Team): Steer | null {
  const x = read(said, t), listed = said.replace(/, (?:and )?/gi, " and "); if (x) return x;
  if (listed !== said) { const l = read(listed, t); if (l) return l; } if (t.sure || !t.agents.length) return null; // "Scout, Card Watch and Inbox"
  // "Scout, pause until Monday" and "tell Scout to only run on weekdays" say to it what is done here.
  const N = [...t.agents].sort((a, b) => b.name.length - a.name.length).map(a => a.name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|"), m = said.replace(/[’]/g, "'").match(new RegExp(`^(?:(?:hey|ok|okay|please|can you|could you)[ ,]+)*(?:(?:tell|ask|have|get|make|let) (?:my |the )?(${N})(?: agent| bot)?,? (?:to )?|(${N}), (?:please )?)(.{3,})$`, "i")), a = m && t.agents.find(x => x.name.toLowerCase() === (m[1] ?? m[2])!.toLowerCase());
  return a ? steerHere(m![3]!, { ...t, near: a.slug }) : null;
}
/** A moment, and not hours to keep: "tomorrow at 9", and "at 9" for one that has no hours. */
const ONCE = (s: string, had: string, now: boolean) => !/\b(?:every|each|only|daily|hourly|weekly|nightly|once|twice|times|always|instead|from now on|weekdays?|weekends?|(?:mon|tues|wednes|thurs|fri|satur|sun)days|mornings|evenings|afternoons|nights)\b/.test(s) && (now || !had || /\b(?:today|tomorrow|tonight|this|next|in|(?:mon|tues|wednes|thurs|fri|satur|sun)day)\b/.test(s));
function read(said: string, t: Team): Steer | null {
  const raw = said.replace(/[’]/g, "'").replace(/\s+/g, " ").replace(/[.!?]+\s*$/, "").trim().replace(/^(?:(?:please|can you|could you|will you|would you|i want you to|i need you to|i'd like you to|go ahead and|just|okay|ok|hey|now|then|and)[ ,]+)+/i, "").replace(/(?:,? (?:please|for me|thanks|thank you|instead))+$/i, ""), u = raw.toLowerCase().replace(/,/g, "").replace(/\s+/g, " ").trim();
  // `sharp`: it changes the agent itself. Then "it" has to be the agent beyond doubt, and never while an agent is being spoken to.
  const one = (w: string, sharp = false, listed = false): string | null => {
    const s = w.trim(); if (IT.test(s)) return t.sure || sharp && t.loose ? null : t.near ?? null; if (NEAR.test(s)) return t.near ?? (/ (?:agent|bot|helper)$/.test(s) && t.agents.length === 1 ? t.agents[0]!.slug : null);
    const named = !!t.sure || listed && !/^my /.test(s) || / (?:agent|bot|helper)$/.test(s), k = flat(s.replace(/^(?:my|the|our) /, "").replace(/ (?:agent|bot|helper)$/, "").replace(/'s$/, "")); if (!k) return / (?:agent|bot|helper)$/.test(` ${s}`) && t.agents.length === 1 ? t.agents[0]!.slug : null;
    const hit = t.agents.filter(a => flat(a.name) === k); return hit.length === 1 && (named || !COMMON.test(hit[0]!.name.toLowerCase()) && !t.else?.(hit[0]!.name.toLowerCase())) ? hit[0]!.slug : !hit.length && /^(?:my|the) .*\b(?:agent|bot)\b/.test(s) ? t.find?.(s.replace(/\b(?:my|the|agent|bot|that|which|who)\b/g, " ").replace(/\s+/g, " ").trim()) ?? null : null;
  };
  const who = (w: string | undefined, sharp = false): string[] | "all" | null => {
    const s = (w ?? "").replace(/^both /, "").trim(); if (!s) return null; if (ALL.test(s) || !t.sure && (THOSE.test(s) && t.those || EVERYONE.test(s) && !sharp)) return "all"; const whole = one(s, sharp); if (whole) return [whole];
    const names = s.split(/ and | & |, /); if (names.length < 2 || !names.some(p => one(p, sharp))) return null; // next to one that is surely an agent, an everyday word is one too
    const parts = names.map(p => one(p, sharp, true)); return parts.every(Boolean) ? [...new Set(parts as string[])] : null;
  };
  const m = (re: RegExp, text = u) => text.match(re), some = (d: "stop" | "resume" | "run" | "remove" | "open" | "found" | "pause" | "mute" | "unmute", w: string | undefined): Steer | null => { const x = who(w, /^(?:remove|open|mute|unmute)$/.test(d)); return x ? { do: d, who: x } : null; };
  let r: RegExpMatchArray | null, x: Steer | null = null; const W = "(.{2,60}?)";

  { const r = m(/^(?:(?:so )?(?:what|how) (?:did|have|has) (everybody|everyone|they(?: all)?|my (?:agents|team|flock|bots|helpers)|(?:all )?the (?:agents|team|flock|others)|all (?:of )?my agents|you all|you guys) (?:all )?(?:do|done|get done|got done|gotten done|get up to|been up to|been doing|manage|finish(?:ed)?|find|found)|who (?:did|has done) what|(?:give me|show me) (?:the |a )?(?:round ?up|agent report|team report))(?: (today|overnight|last night|tonight|yesterday|since yesterday|this morning|this week|so far|while i (?:slept|was (?:asleep|sleeping|away|gone|out|at school|at work))))?$/);
    if (r && (!/^they/.test(r[1] ?? "") || t.those || t.sure)) { const H = 3_600_000, hour = Number(new Intl.DateTimeFormat("en-US", { timeZone: t.tz, hour: "2-digit", hourCycle: "h23" }).format(t.now)), w = r[2] ?? ""; return { do: "roundup", who: "all", since: t.now - (/week/.test(w) ? 7 * 24 : /yesterday/.test(w) ? 24 + hour : /today|morning/.test(w) ? Math.max(hour, 1) : /night|slept|asleep|sleeping/.test(w) ? hour + 4 : 24) * H }; } }
  if (m(/^(?:how many|what|which) (?:agents|bots|helpers) (?:do i have|have i got|are there)(?: (?:now|right now|total|in total|so far))?$|^(?:list|name|tell me|read me) (?:all )?(?:of )?my (?:agents|bots|helpers)$|^who(?:'s| is| are)? (?:on )?(?:all )?my (?:agents|bots|team)$/)) return { do: "count", who: "all" };
  // "Let Scout send mails without asking", "Scout should ask me before it posts".
  if ((r = m(new RegExp(`^(?:let|allow|permit) ${W} (?:to )?(.+?) (?:without asking(?: me)?(?: first)?|on its own|by itself)$`)) ?? m(new RegExp(`^(?:allow|permit) ${W} to (.+)$`)) ?? m(new RegExp(`^${W} (?:can|may|is allowed to|are allowed to) (.+?) (?:without asking(?: me)?(?: first)?|on its own|by itself)$`)) ?? m(new RegExp(`^${W} (?:doesn't|does not|don't) (?:have|need) to ask (?:me )?(?:first )?(?:before (?:it |he |she |they )?|to |when (?:it |he |she |they )?)(.+)$`)))) { const w = who(r[1], true), k = kindsOf(r[2]!); if (w && k.length) return { do: "may", who: w, kinds: k, on: true }; }
  if ((r = m(new RegExp(`^(?:make |have |tell )?${W} (?:should |must |has to |have to |needs to |to )?(?:always )?asks? (?:me )?(?:first )?(?:before|when|whenever) (?:it |he |she |they )?(.+)$`)) ?? m(new RegExp(`^(?:don't|do not|never) let ${W} (.+?)(?: without asking(?: me)?(?: first)?| on its own| by itself)?$`)) ?? m(new RegExp(`^${W} (?:can't|cannot|may not|must not|shouldn't) (.+?) (?:without asking(?: me)?(?: first)?|on its own|by itself)$`)))) { const w = who(r[1], true), k = kindsOf(r[2]!); if (w && k.length) return { do: "may", who: w, kinds: k, on: false }; }
  const RING = "(?:notifications?|notices|alerts|pings|updates|messages)";
  if ((r = m(new RegExp(`^(?:mute|silence|quiet|hush) ${W}$`)) ?? m(new RegExp(`^(?:turn off|switch off|stop|disable|no more|mute|i don't want(?: any)?(?: more)?) (?:all )?(?:the |my )?${RING} (?:from|for|by|of) ${W}$`)) ?? m(new RegExp(`^(?:put|set) ${W} (?:on|to) (?:silent|mute|quiet|do not disturb)$`)) ?? m(new RegExp(`^(?:tell |make |have )?${W} (?:to |should )?(?:be quiet|stop (?:notifying|pinging|bothering|bugging) me|not (?:notify|ping|bother|bug) me)$`))) && (x = some("mute", r[1]))) return x;
  if ((r = m(new RegExp(`^(?:unmute|un-mute) ${W}$`)) ?? m(new RegExp(`^(?:turn on|switch on|turn back on|enable) (?:all )?(?:the |my )?${RING} (?:from|for|by|of) ${W}(?: again)?$`)) ?? m(new RegExp(`^${W} (?:can|may|should) (?:notify|ping|tell) me again$`))) && (x = some("unmute", r[1]))) return x;
  // Its hours, before "have Scout …" and "run Scout …" mean something to do now.
  if ((r = m(new RegExp(`^(?:have|make|let|get|tell|ask) ${W} (?:to )?(?:only )?(?:run|work|check|look|go|report|start|post|come back|wake up|do (?:it|that|this|its thing|its job)) (.+)$`)) ?? m(new RegExp(`^${W} should (?:only |now )?(?:run|work|check|look|go|report|start|post|do (?:it|that|this|its thing|its job)) (.+)$`)) ?? m(new RegExp(`^(?:run|schedule|start) ${W} ((?:every|each|once|twice|three times|daily|hourly|weekly|nightly|only|on|at|for|in|tomorrow|tonight|today|this|next)\\b.+)$`)) ?? m(new RegExp(`^(?:make|have) ${W} ((?:every|each|once|twice|three times|daily|hourly|weekly|nightly)\\b.+)$`)) ?? m(new RegExp(`^(?:change|set|switch|move) ${W}(?:'s? (?:schedule|times?|hours))? to (.+)$`)))) {
    const w = who(r[1], true); if (w && w !== "all") {
      const had = t.agents.find(a => a.slug === w[0])?.schedule ?? "", lone = !/\b(?:every|each|daily|hourly|weekly|nightly|only|once|twice|times|weekdays?|weekends?|when|if)\b|days\b/.test(r[2]!); if (lone && (/^schedule /.test(u) || /^(?:change|set|switch|move) /.test(u) && !had)) return null; const once = !/^(?:change|set|switch|move) /.test(u) && ONCE(r[2]!, had, /^(?:run|start) /.test(u)) ? when(r[2]!.replace(/^(?:again|for) /, ""), t.now, t.tz) : null; if (once && !once.every && !once.rest) return { do: "run", who: w, at: once.at };
      const s = hours(r[2]!, had); if (s !== null) return { do: "when", who: w, schedule: s };
    }
  }
  if (r = m(new RegExp(`^(?:have|make|let|get|tell|ask) ${W} (?:to )?(?:(?:run|work|check|look|go|report|start|post|do (?:it|that|this)) )?(?:a (?:bit|little|lot) )?(less|more|not so|not as) often$`)) ?? m(new RegExp(`^${W} (?:should )?(?:runs?|works?|checks?|looks?|reports?) (?:a (?:bit|little|lot) |way |far )?(too|less|more|not so|not) often(?: enough)?$`))) {
    const w = who(r[1], true); if (w && w !== "all") { const s = oftener(t.agents.find(a => a.slug === w[0])?.schedule ?? "", /^more$/.test(r[2]!) || /enough$/.test(u)); if (s) return { do: "when", who: w, schedule: s }; }
  }
  if ((r = m(new RegExp(`^(?:pause|suspend|freeze|disable|deactivate|turn off|switch off|shut off|shut down) ${W}(?: ((?:until|for|over) .+))?$`)) ?? m(new RegExp(`^(?:put) ${W} on (?:hold|pause|ice)(?: ((?:until|for|over) .+))?$`)) ?? m(new RegExp(`^turn ${W} off(?: ((?:until|for|over) .+))?$`)) ?? m(new RegExp(`^(?:give ${W} a break)(?: ((?:until|for|over) .+))?$`)) ?? m(new RegExp(`^(?:stop) ${W} ((?:until|for|over) .+)$`)) ?? m(new RegExp(`^no more ${W} ((?:until|for|over) .+)$`)))) {
    const w = who(r[1]); if (w) { const end = r[2] ? until(r[2], t.now, t.tz) : undefined; return end === null ? null : { do: "pause", who: w, ...(end ? { until: end } : {}) }; }
  }
  if ((r = m(new RegExp(`^(?:stop|halt|cancel|interrupt|abort|kill) ${W}$`)) ?? m(new RegExp(`^(?:tell|make|have|get|ask) ${W} (?:to )?(?:stop|quit|halt)(?: (?:it|that|working|now|right now|everything|what (?:it|he|she|they)(?:'s| is|'re| are) doing))*$`)) ?? m(new RegExp(`^${W} (?:stop|stop it|stop working|stop now|that's enough|that is enough)$`)) ?? m(new RegExp(`^that's enough ${W}$`))) && (x = some("stop", r[1]))) return x;
  if ((r = m(new RegExp(`^(?:resume|unpause|un-pause|reactivate|enable|wake up|wake|continue|turn on|switch on|bring back) ${W}(?: again| back up| back on| up)?$`)) ?? m(new RegExp(`^turn ${W} (?:back )?on(?: again)?$`)) ?? m(new RegExp(`^(?:tell|let|have) ${W} (?:to )?(?:continue|keep going|go on|resume|carry on)(?: again)?$`)) ?? m(new RegExp(`^${W} can (?:continue|go on|keep going|resume|carry on|start again|work again|come back)(?: now)?$`))) && (x = some("resume", r[1]))) return x;
  if ((r = m(new RegExp(`^(?:run|start|launch|kick off|fire up|trigger|restart) ${W}(?: (?:now|right now|right away|once|again|once more|one more time|back up|today))*$`)) ?? m(new RegExp(`^(?:have|make|let|get|tell|ask) ${W} (?:to )?(?:run|go|work|check|look|do (?:it|its thing|its job))(?: (?:now|right now|again|once more|one more time|right away))+$`))) && (x = some("run", r[1]))) return x;
  if ((r = m(new RegExp(`^(?:delete|remove|fire|dismiss|get rid of|ditch|erase|trash|scrap|retire|let go of) ${W}(?: (?:for good|completely|forever|again))?$`)) ?? m(new RegExp(`^i (?:don't|do not) (?:need|want) ${W} (?:anymore|any more|any longer)$`)) ?? m(new RegExp(`^${W} (?:is|are) (?:fired|not needed anymore|no longer needed)$`))) && !(/^i /.test(u) && IT.test(r[1]!)) && (x = some("remove", r[1]))) return x;
  // The new name in the letters they gave it.
  if ((r = m(new RegExp(`^rename ${W} (?:to|as|into) (.{2,40})$`, "i"), raw) ?? m(new RegExp(`^change ${W}(?:'s?)? name (?:to|into) (.{2,40})$`, "i"), raw) ?? m(new RegExp(`^change the name of ${W} (?:to|into) (.{2,40})$`, "i"), raw) ?? m(new RegExp(`^(?:call|name) ${W} (.{2,40}?) from now on$`, "i"), raw))) {
    const w = who(r[1]!.toLowerCase(), true), name = r[2]!.replace(/^["“]|["”]$/g, "").trim(); if (w && w !== "all" && w.length === 1 && name && !NEAR.test(name.toLowerCase()) && !IT.test(name.toLowerCase())) return { do: "name", who: w, name: name === name.toLowerCase() ? name.replace(/(^|\s)\p{L}/gu, c => c.toUpperCase()) : name };
  }
  if ((r = m(/^call it (?!(?:an?|off|in|quits|even|done|good|back|up|out|whatever|the)\b)(.{2,40}?)(?: from now on| instead)?$/i, raw)) && t.near && !t.loose && !t.sure) return { do: "name", who: [t.near], name: r[1]! === r[1]!.toLowerCase() ? r[1]!.replace(/(^|\s)\p{L}/gu, c => c.toUpperCase()) : r[1]! };
  const LATE = "(?: (?:so far|today|yet|last|last time|for me|this morning|tonight|last night|yesterday|new|good))*";
  if ((r = m(new RegExp(`^(?:when(?:'s| is)|what(?:'s| is| are)) ${W} (?:next (?:run|check|turn)|schedule|hours|timing)$`)) ?? m(new RegExp(`^(?:how often|when|what time|at what time|how many times a (?:day|week)|which days|what days) (?:does|do|will|is) ${W} (?:going to )?(?:run|runs|running|check|checking|work|working|look|looking|report|come back|start|go|post)(?: (?:again|next|for (?:it|that|them|new ones|anything)|on|it|that|every day))*$`)))) { const x = who(r[1], true); if (x && x !== "all") return { do: "hours", who: x }; }
  if ((r = m(new RegExp(`^what(?:'s| has| did| does| is)? ${W} (?:find|found|find out|found out|say|said|come up with|got|get|do|done|report|reported|have for me)${LATE}$`)) ?? m(new RegExp(`^(?:did|has|does) ${W} (?:find|found|find out|found out|come up with|get|got|say|said|report|reported|have) (?:anything|something)${LATE}$`)) ?? m(new RegExp(`^(?:any |is there any |what's the )?(?:news|new|latest|results?|updates?|word|report)(?: yet)? (?:from|with|on|by) ${W}${LATE}$`)) ?? m(new RegExp(`^what's (?:new|the latest|the news) (?:from|with) ${W}$`)) ?? m(new RegExp(`^ask ${W} (?:what (?:it|he|she|they) (?:found|has|have|got|came up with|did)|(?:if|whether) (?:it|he|she|they) (?:found|has|have|got) (?:anything|something))${LATE}$`)) ?? m(new RegExp(`^(?:show|give|read|tell|get) me (?:(?:again )?what ${W} (?:did|found|has found|has|said|wrote|got|came up with)|(?:the |any )?(?:results?|report|findings|news|updates?) (?:from|of|by) (.{2,60}?)|(.{2,60}?)'s? (?:results?|report|findings|last message|last answer|answer|news|work))${LATE}$`))) && (x = some("found", r[1] ?? r[2] ?? r[3]))) return x.who === "all" ? null : x;
  if ((r = m(new RegExp(`^(?:open up|open|show me|show|go to|take me to|pull up|bring up|switch to|let me see|let me talk to|i want to (?:see|talk to)|talk to) ${W}(?:'s)?(?: (?:page|chat|talk|room))?$`))) && (x = some("open", r[1])) && x.who !== "all") return x;
  return null;
}
/** Said on the page of one agent, where its name is left out: "pause until Monday", "only run on weekdays", "call yourself Price Hawk". */
export function steerHere(said: string, t: Team): Steer | null {
  const me = t.agents.find(a => a.slug === t.near); if (!me) return null; const N = me.name, s = said.replace(/\s+/g, " ").trim().replace(/[.!?]+$/, "").replace(/^(?:(?:please|can you|could you|will you|would you|i want you to|i need you to|okay|ok|hey|now)[ ,]+)+/i, "");
  // "It" is what the talk is about, never the agent itself: "delete it" is a mail.
  const own = s.replace(/\b(?:yourself|you)\b/gi, N), verb = s.replace(/^(stop|pause)(?: it| that| this)?(?= (?:until|for|over|now)\b|$)/i, `$1 ${N}`).replace(/^(resume|unpause|run|start|restart|continue)\b(?! (?:the|my|a|an|this|that|it)\b)/i, `$1 ${N}`), have = /^(?:only |now )?(?:run|work|check|look|report|post)\b/i.test(s) ? `have ${N} ${s}` : "", itself = new RegExp(`\\b(?:yourself|${N.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")})\\b`, "i").test(s);
  for (const x of [s, own, verb, have]) { if (!x) continue; const r = steer(x, { ...t, near: undefined, loose: undefined, those: undefined, sure: true }); if (r && me.waits && !itself && r.do !== "stop" && r.do !== "pause") return null; if (r && r.do !== "found" && r.do !== "open" && r.do !== "count" && r.do !== "roundup" && r.do !== "hours" && r.who !== "all" && r.who.length === 1 && r.who[0] === me.slug) return r; } return null;
}

/** A schedule in words: "every weekday at 7 AM". */
export function sayHours(schedule: string | null | undefined): string {
  const clock = (t: string) => { const [h, m] = t.split(":").map(Number); return !m && h === 12 ? "noon" : !m && !h ? "midnight" : `${h! % 12 || 12}${m ? `:${two(m)}` : ""} ${h! < 12 ? "AM" : "PM"}`; }, and = (l: string[]) => l.length < 2 ? l.join("") : `${l.slice(0, -1).join(", ")} and ${l.at(-1)}`;
  const every: string[] = [], at = new Map<string, string[]>(), day = (d: string) => ({ sun: "Sunday", mon: "Monday", tue: "Tuesday", wed: "Wednesday", thu: "Thursday", fri: "Friday", sat: "Saturday" } as Record<string, string>)[d] ?? "week";
  for (const s of (schedule ?? "").split(",").map(s => s.trim().toLowerCase()).filter(Boolean)) {
    const e = s.match(/^every (\d+) ?(m|min|h|hr|d)$/); if (e) { const n = Number(e[1]), u = e[2]![0] === "m" ? "minute" : e[2]![0] === "h" ? "hour" : "day"; every.push(n === 1 ? `every ${u}` : n === 2 && u === "day" ? "every other day" : `every ${n} ${u}s`); continue; }
    const f = s.match(/^(daily|weekdays|weekly (\w{3})) (\d\d?:\d\d)$/); if (!f) continue; const k = f[1] === "daily" ? "day" : f[1] === "weekdays" ? "weekday" : day(f[2]!); at.set(k, [...at.get(k) ?? [], f[3]!]);
  }
  const same = new Map<string, string[]>(); for (const [k, t] of at) { const key = t.join(" "); same.set(key, [...same.get(key) ?? [], k]); }
  return [...every, ...[...same].map(([t, days]) => `every ${and(days)} at ${and(t.split(" ").map(clock))}`)].join(", and ");
}
