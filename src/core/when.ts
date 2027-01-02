// Times people say out loud: "in 20 minutes", "at 7", "tomorrow at 9:30 am", "for an hour and a half", "tonight".
// Only what is certain is taken; anything else goes to a model. Everything is in the owner's own time zone.
// Any number said out loud up to ninety-nine, with a half, a quarter or a decimal on it: "three and a half", "twenty two", "2 1/2", "three point five".
const ONES = ["zero", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten", "eleven", "twelve", "thirteen", "fourteen", "fifteen", "sixteen", "seventeen", "eighteen", "nineteen"];
const TENS: Record<string, number> = { twenty: 20, thirty: 30, forty: 40, fifty: 50, sixty: 60, seventy: 70, eighty: 80, ninety: 90 };
const WORD = `(?:(?:${Object.keys(TENS).join("|")})(?: (?:${ONES.slice(1, 10).join("|")}))?|${[...ONES].reverse().join("|")})`;
const BASE = `(?:\\d+(?:\\.\\d+)?|${WORD})`, FRAC = "(?: and (?:a )?(?:half|quarter|three quarters?)| 1/2| point (?:\\d+|(?:" + ONES.slice(0, 10).join("|") + ")(?: (?:" + ONES.slice(0, 10).join("|") + "))*))";
const NUM = `(?:${BASE}${FRAC}?|a couple(?: of)?|(?:a )?half(?: an?)?|(?:a )?quarter(?: of an?)?|three quarters of an?|an?)`;
const UNIT = "(?:seconds?|secs?|minutes?|mins?|hours?|hrs?|days?|weeks?)";
const word = (s: string) => { const [t, o] = s.split(" "); return t! in TENS ? TENS[t!]! + (o ? ONES.indexOf(o) : 0) : ONES.indexOf(s); };
const num = (s: string): number => {
  let m = s.match(/^(.+?) and (?:a )?(half|quarter|three quarters?)$/) ?? s.match(/^(.+?) (1\/2)$/);
  if (m) return num(m[1]!) + (/half|1\/2/.test(m[2]!) ? 0.5 : /three/.test(m[2]!) ? 0.75 : 0.25);
  if ((m = s.match(/^(.+?) point (.+)$/))) return num(m[1]!) + Number("0." + m[2]!.split(" ").map(d => /^\d+$/.test(d) ? d : ONES.indexOf(d)).join(""));
  if (/^\d/.test(s)) return Number(s);
  if (/^(?:a )?half/.test(s)) return 0.5;
  if (/^three quarters/.test(s)) return 0.75;
  if (/^(?:a )?quarter/.test(s)) return 0.25;
  if (/couple/.test(s)) return 2;
  if (/^an?$/.test(s)) return 1;
  const n = word(s); return n >= 0 ? n : NaN;
};
const unit = (u: string) => /^s/.test(u) ? 1000 : /^m/.test(u) ? 60_000 : /^h/.test(u) ? 3_600_000 : /^d/.test(u) ? 86_400_000 : 604_800_000;
const DAYS = ["sunday", "monday", "tuesday", "wednesday", "thursday", "friday", "saturday"];

/** "10 minutes", "an hour and a half", "1 hour 20 minutes" in ms, or null. */
export function duration(text: string): number | null {
  const t = text.toLowerCase().replace(/[-,]/g, " ").replace(/\s+/g, " ").trim();
  const m = t.match(new RegExp(`^(${NUM}) (${UNIT})(?: and a (half|quarter))?(?:(?: and)? (${NUM}) (${UNIT}))?$`)) ?? t.replace(/(\d)([hms])\b/g, "$1 $2").match(/^(\d+) (h|m|s)()$/);
  if (!m) return null;
  let ms = num(m[1]!) * unit(m[2]!);
  if (m[3]) ms += unit(m[2]!) * (m[3] === "half" ? 0.5 : 0.25);
  if (m[4]) ms += num(m[4]) * unit(m[5]!);
  return Number.isFinite(ms) && ms > 0 && ms <= 366 * 86_400_000 ? Math.round(ms) : null;
}

// A single calculation can try several instants. Reuse the formatter, never the computed offset.
const civilClock = (tz: string) => new Intl.DateTimeFormat("en-US", { timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit", weekday: "long", hourCycle: "h23" });
function local(at: number, tz: string, clock = civilClock(tz)) {
  const p = Object.fromEntries(clock.formatToParts(at).map(x => [x.type, x.value]));
  return { y: +p.year!, mo: +p.month!, d: +p.day!, h: +p.hour!, mi: +p.minute!, wd: DAYS.indexOf(p.weekday!.toLowerCase()) };
}
/** That clock time on that day, as a moment. Right across a change of the clocks too. */
export function moment(y: number, mo: number, d: number, h: number, mi: number, tz: string): number {
  return wallTime(y, mo, d, h, mi, tz, civilClock(tz));
}
function wallTime(y: number, mo: number, d: number, h: number, mi: number, tz: string, clock: Intl.DateTimeFormat) {
  const want = Date.UTC(y, mo - 1, d, h, mi);
  let at = want;
  for (let i = 0; i < 3; i++) {
    const l = local(at, tz, clock);
    const delta = want - Date.UTC(l.y, l.mo - 1, l.d, l.h, l.mi);
    if (delta === 0) break;
    at += delta;
  }
  return at;
}

const CLOCK = "(?:(\\d{1,2})(?::(\\d{2}))?(?: ?(am|pm|a\\.m\\.?|p\\.m\\.?|o'?clock))?|(noon|midnight))";
const DAY = "(today|tonight|tomorrow|this (?:morning|afternoon|evening)|(?:next |on |this )?(?:" + DAYS.join("|") + "))(?: (morning|afternoon|evening|night))?";
const HOUR = `(?:\\d{1,2}|${ONES.slice(1, 13).reverse().join("|")})`, MIN = `(?:oh ?(?:${ONES.slice(1, 10).join("|")})|(?:twenty|thirty|forty|fifty)(?: (?:${ONES.slice(1, 10).join("|")}))?|${ONES.slice(10, 20).reverse().join("|")})`;
// What may follow a bare "at six" when it is a clock and not a number of things: "at six tomorrow", but not "look at six listings".
const AFTER = `(?= (?:$|am|pm|a\\.m|p\\.m|o'?clock|today|tonight|tomorrow|this |on |every |in the |to |that |about |for |and |then |so |please|sharp|or so|i |i'm |${DAYS.join("|")}|next ))`;
/** Clock times in words, as digits: "half past seven" is "at 7:30", "at six thirty" is "at 6:30", "an hour and fifteen" is "an hour and fifteen minutes". */
export function digits(text: string): string {
  const two = (n: number) => String(n).padStart(2, "0"), n = (s: string) => /^\d/.test(s) ? Number(s) : word(s), re = (s: string) => new RegExp(s, "gi");
  const min = (s: string) => n(s.toLowerCase().replace(/^oh ?/, "")), at = (p: string | undefined, h: number, m: number) => ` ${p ?? "at"} ${h}:${two(m)}`;
  return ` ${text.replace(new RegExp(`\\b(${HOUR})-(${MIN})\\b`, "gi"), "$1 $2").replace(new RegExp(`\\b(${Object.keys(TENS).join("|")})-(${ONES.slice(1, 10).join("|")})\\b`, "gi"), "$1 $2").replace(/\s+/g, " ").trim()} `
    .replace(re(` (?:(at|around|by) )?(?:a )?(half|quarter) (past|after|to|till|before) (${HOUR})(?= )`), (all, p, q, way, h) => { const x = n(h.toLowerCase()), back = /to|till|before/i.test(way), m = /half/i.test(q) ? 30 : back ? 45 : 15; return x > 12 || x < 1 || back && /half/i.test(q) ? all : at(p, back ? (x === 1 ? 12 : x - 1) : x, m); })
    .replace(re(` (at|around|by) (\\d{1,2}|${MIN}|${ONES.slice(1, 10).join("|")})(?: minutes?)? (past|after|to|till|before) (${HOUR})(?= )`), (all, p, q, way, h) => { const x = n(h.toLowerCase()), m = min(q), back = /to|till|before/i.test(way); return x > 12 || x < 1 || !(m > 0 && m < 60) ? all : at(p, back ? (x === 1 ? 12 : x - 1) : x, back ? 60 - m : m); })
    .replace(re(` (?:(at|around|by) )?(${ONES.slice(1, 13).reverse().join("|")}) (${MIN}) ?(am|pm|a\\.m\\.?|p\\.m\\.?)(?= )`), (_all, p, h, m, ap) => `${at(p, n(h.toLowerCase()), min(m))} ${ap}`)
    .replace(re(` (at|around|by) (${HOUR}) (${MIN})${AFTER}`), (all, p, h, m) => min(m) > 59 ? all : at(p, n(h.toLowerCase()), min(m)))
    .replace(re(` (at|around|by) (${ONES.slice(1, 13).reverse().join("|")})${AFTER}`), (_all, p, h) => ` ${p} ${n(h.toLowerCase())}`)
    .replace(re(` (${ONES.slice(1, 13).reverse().join("|")}) ?(am|pm|a\\.m\\.?|p\\.m\\.?|o'?clock)(?= )`), (_all, h, ap) => ` ${n(h.toLowerCase())} ${ap}`)
    .replace(re(` (hours?) and (\\d{1,2}|${WORD})(?= (?:$|to |that |from now))`), " $1 and $2 minutes").trim();
}
/** "At 7 in the morning" is "at 7 am", "tomorrow in the evening" is "tomorrow evening". */
const dayPart = (text: string): string => ` ${text} `
  .replace(new RegExp(` ((?:at|around|by|for) |(?:${DAYS.join("|")}|today|tomorrow) )?(\\d{1,2})(:\\d{2})?(?: o'?clock)? (?:in the (morning|afternoon|evening)|at (night))(?= )`, "gi"), (all, lead, h, m, part, night) => {
    const x = Number(h); if (!lead && !m || x < 1 || x > 12) return all;
    return ` ${lead ?? ""}${h}${m ?? ""} ${night ? (x >= 6 && x < 12 ? "pm" : "am") : /morning/i.test(part) ? "am" : "pm"}`; })
  .replace(new RegExp(` (${DAYS.join("|")}|today|tomorrow) in the (morning|afternoon|evening)(?= )`, "gi"), " $1 $2").trim();
// Recognize the day in "on Mondays" but keep "read the daily news" in a reminder title.
const repeatDay = "(?:weekday|" + DAYS.join("|") + ")";
const pluralDay = new RegExp("\\bon (" + repeatDay + ")s\\b", "ig");
const eachDay = new RegExp("\\beach (" + repeatDay + "|day|morning|evening|night)\\b", "ig");
const repeatWords = new RegExp("\\b(?:every|each|weekdays|weekends|daily|weekly|monthly|on " + repeatDay + "s)\\b", "i");
export const mentionsRepeat = (text: string) => repeatWords.test(text);
function repeatPhrases(text: string, alarm: boolean) {
  return text.replace(eachDay, "every $1").replace(pluralDay, "every $1")
    .replace(alarm ? /\bweekdays\b/ig : /^weekdays(?= (?:at|around|by) )/ig, "every weekday")
    .replace(/\bdaily(?= (?:at|around|by) |$)/ig, "every day");
}
// A bare number is a second hour only in a clock phrase. Durations and quantities in
// "1 hour and 20 minutes" and "buy 2 eggs and 3 apples" must survive intact.
const moreTimes = new RegExp(
  "\\b(?:and|or) (?:then |again )?(?:on |at )?(?:" + repeatDay + "s?|noon|midnight)\\b" +
  "|\\b(?:and|or) (?:then |again )?at " + HOUR + "\\b" +
  "|\\b(?:at|by|around|for) " + HOUR + "(?::\\d\\d)?(?: ?[ap]\\.?m\\.?)? (?:and|or) " + HOUR + "(?::\\d\\d)?(?: ?[ap]\\.?m\\.?)?\\b", "i");
const limitedRepeat = new RegExp("\\bfor (?:the )?(?:next )?" + NUM + " (?:days?|weeks?|months?|years?|times?)\\b", "i");
/** A shortened proposal must not erase a restriction on the actual alarm. */
export function scheduleQuestion(said: string, alarm: boolean): string | null {
  if (/(?:^|[^\d:])(?:0{1,2}|1[3-9]|[2-9]\d)(?::\d\d)?\s*[ap]\.?\s?m\b/i.test(said))
    return "Which time did you mean? Use a 24-hour time or an hour from 1 to 12 with AM or PM.";
  const repeated = mentionsRepeat(said);
  // In a reminder, the infinitive introduces its content. "To skip ..." and
  // "to check if ..." describe what to remember. A trailing date restriction still counts.
  const condition = alarm ? said : said.replace(/\bto (?:skip|(?:check|see|ask|verify|find out|confirm) if)\b/ig, " ");
  if (repeated && (/\b(?:except|excluding|unless|skip|skipping|only (?:on|in|when|if)|until|every other|but not|starting|if)\b/i.test(condition) || limitedRepeat.test(said)))
    return "I can't apply that repeat condition. Which single day and time should I use?";
  if (alarm || repeated) {
    if (/\b(?:weekends?|every other|every two|biweekly|monthly|weekly|(?:every|each) (?:week|month|year|hour|\d+ (?:days?|hours?|weeks?)))\b/i.test(said))
      return "Which day and time should I use? I can repeat daily, on weekdays, or on one named day.";
    if (moreTimes.test(said.replace(/\s+/g, " ")))
      return "I heard more than one day or time. Which one should I use?";
  }
  return null;
}

/** A time in a sentence and the sentence without it, or null when no time is certain. */
/** `alarm`: one that rings every day at 6:30 wakes somebody. */
export function when(text: string, now: number, tz: string, alarm = false): { at: number; rest: string; every?: "day" | "weekday" | "week" } | null {
  const spoken = repeatPhrases(text, alarm);
  const t = ` ${dayPart(digits(spoken))} `, low = t.toLowerCase();
  // "Look at 3 listings", "in an hour and two people": a number that is not surely a time is for the model.
  if (new RegExp(` (?:in|after) ${NUM} ${UNIT} and ${NUM}(?= )(?! ${UNIT})(?!${AFTER.replace("(?= ", "(?: ")})`).test(low) && !/ and (?:a )?(?:half|quarter)(?= )/.test(low)) return null;
  const cut = (m: RegExpMatchArray) => (t.slice(0, m.index!) + " " + t.slice(m.index! + m[0].length)).replace(/\s+/g, " ").trim();
  let m = low.match(new RegExp(` (?:in|after) (${NUM} ${UNIT}(?: and a (?:half|quarter))?(?:(?: and)? ${NUM} ${UNIT})?)(?: from now)?(?= )`));
  if (m) { const ms = duration(m[1]!); return ms ? { at: now + ms, rest: cut(m) } : null; }
  const every = / every (?:day|morning|evening|night)(?= )/.test(low) ? "day" as const : / every weekday(?= )/.test(low) ? "weekday" as const : new RegExp(` every (?:${DAYS.join("|")})(?= )`).test(low) ? "week" as const : undefined;
  const e = every ? low.match(new RegExp(` every (day|morning|evening|night|weekday|${DAYS.join("|")})(?= )`))! : null;
  const src = e ? low.replace(e[0], every === "week" ? ` on ${e[1]}` : / (?:evening|night)$/.test(e[0]) ? " tonight" : e[0].endsWith("morning") ? " tomorrow morning" : " ") : low;
  // Day and clock in either order, or a clock alone, or a day alone with its usual hour.
  const dc = src.match(new RegExp(` ${DAY}(?: at| around| by)? ${CLOCK}(?= )`)), cd = src.match(new RegExp(`(?: at| around| by) ${CLOCK} (?:on )?${DAY}(?= )`)) ?? src.match(new RegExp(` (?:at |for )?(\\d{1,2})(?::(\\d{2}))? ?(am|pm|a\\.m\\.?|p\\.m\\.?)() (?:on )?${DAY}(?= )`));
  const c = src.match(new RegExp(`(?: at| around| by| for) ${CLOCK}(?= )`)) ?? src.match(/ (\d{1,2})(?::(\d{2}))? ?(am|pm|a\.m\.?|p\.m\.?)()(?= )/) ?? src.match(/ (\d{1,2}):(\d{2})()()(?= )/), day = src.match(new RegExp(` ${DAY}(?= )`));
  type Pick = { m: RegExpMatchArray; day?: string; part?: string; h?: string; mi?: string; ap?: string; w?: string };
  const pick: Pick | null = dc ? { m: dc, day: dc[1], part: dc[2], h: dc[3], mi: dc[4], ap: dc[5], w: dc[6] } : cd ? { m: cd, day: cd[5], part: cd[6], h: cd[1], mi: cd[2], ap: cd[3], w: cd[4] } : c ? { m: c, day: undefined, part: undefined, h: c[1], mi: c[2], ap: c[3], w: c[4] } : day ? { m: day, day: day[1], part: day[2], h: undefined, mi: undefined, ap: undefined, w: undefined } : null;
  if (!pick) return null;
  if (pick.h && !pick.mi && !pick.ap && !new RegExp("^" + AFTER).test(low.slice(low.indexOf(pick.m[0]) < 0 ? low.length - 1 : low.indexOf(pick.m[0]) + pick.m[0].length) || " ")) return null;
  const clock = civilClock(tz), n = local(now, tz, clock), part = pick.part ?? (/tonight/.test(pick.day ?? "") ? "night" : pick.day?.match(/morning|afternoon|evening/)?.[0]);
  let h: number, mi = Number(pick.mi ?? 0), guess = false;
  if (pick.w) { h = pick.w === "noon" ? 12 : 24; }
  else if (pick.h) {
    h = Number(pick.h);
    if (h > 23 || mi > 59) return null;
    const ap = pick.ap?.replace(/\./g, "");
    if ((ap === "am" || ap === "pm") && (h === 0 || h > 12)) return null;
    if (ap === "pm" && h < 12) h += 12; else if (ap === "am" && h === 12) h = 0;
    else if (ap !== "am" && ap !== "pm" && h <= 12) { if (part && /afternoon|evening|night/.test(part)) h = h === 12 ? (part === "night" ? 24 : 12) : h + 12; else if (part !== "morning") guess = true; }
  } else h = part === "morning" ? 9 : part === "afternoon" ? 15 : part === "evening" ? 18 : part === "night" ? 20 : 9;
  // What comes again and again has its usual half of the day, whatever the clock says now: every day at 9 is the morning, at 5 the afternoon.
  if (every && guess) { guess = false; if (h! < (alarm || / (?:wake|run|gym|jog|breakfast|get up|work ?out|walk the dog)\b/.test(low) ? 4 : 7)) h = h! + 12; }
  let add = 0;
  const d = pick.day ?? "";
  if (/tomorrow/.test(d) && e?.[1] !== "morning") add = 1;
  else { const wd = DAYS.findIndex(x => d.includes(x)); if (wd >= 0) { add = (wd - n.wd + 7) % 7; if (add === 0 && (/next/.test(d) || h * 60 + mi <= n.h * 60 + n.mi)) add = 7; } }
  const at = (hh: number, dd: number) => { const x = new Date(Date.UTC(n.y, n.mo - 1, n.d + dd + Math.floor(hh / 24))); return wallTime(x.getUTCFullYear(), x.getUTCMonth() + 1, x.getUTCDate(), hh % 24, mi, tz, clock); };
  let when: number;
  // "At 7" is the next seven o'clock there is, except that nobody means the middle of the night.
  if (guess && h > 0 && h <= 12) { const o = [at(h % 12, add), at(h % 12 + 12, add)].filter(x => x > now + 30_000); const sane = o.filter(x => { const l = local(x, tz, clock); return l.h >= 6 || add === 0 && n.h < 5; }); when = (sane.length ? sane : o)[0] ?? at(h % 12 + (h < 6 ? 12 : 0), add + 1); }
  else {
    when = at(h, add);
    if ((!pick.day || every === "day") && when <= now) when = at(h, ++add);
    if (every === "weekday") {
      // The first occurrence must be on a permitted local date, even across a DST change.
      for (let i = 0; i < 3; i++) {
        const wd = local(when, tz, clock).wd;
        if (wd >= 1 && wd <= 5) break;
        when = at(h, ++add);
      }
    }
  }
  if (when <= now) return null;
  const at0 = low.indexOf(pick.m[0].trim());
  let rest = at0 >= 0 ? (t.slice(0, at0) + " " + t.slice(at0 + pick.m[0].trim().length)) : t;
  if (e) rest = ` ${rest} `.replace(new RegExp(` every ${e[1]}(?= )`, "i"), " ").replace(new RegExp(` (?:at|around|by) ${CLOCK}(?= )`, "i"), " ");
  return { at: when, rest: rest.replace(/\s+/g, " ").trim(), ...(every ? { every } : {}) };
}
/** There is a clock in it, not only a day. */
export const CLOCKED = /\b(?:\d{1,2}(?::\d\d)?|noon|midnight|morning|afternoon|evening|tonight|half past|quarter (?:past|to)|(?:at|around|by) (?:one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve))\b/i;
/** The same thing at another time: the day stays when they only say a clock, the clock stays when they only say a day. Null when more than a time is said, or it is over.
 *  `half`: a bare "six" stays in the half of the day it was in, as for an alarm. `clock`: only a clock will do. */
export function moved(was: number, to: string, now: number, tz: string, o: { half?: boolean; clock?: boolean } = {}): number | null {
  const text = /^(?:\d|noon|midnight|(?:one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|half|quarter)\b)/i.test(to) ? `at ${to}` : to, clock = CLOCKED.test(text), day = /\b(?:today|tomorrow|tonight|this (?:morning|afternoon|evening)|(?:mon|tues|wednes|thurs|fri|satur|sun)day)\b/i.test(text);
  if (!clock && !day || o.clock && (day || !clock)) return null;
  const p = local(was, tz), midnight = moment(p.y, p.mo, p.d, 0, 0, tz), six = midnight + 6 * 3_600_000;
  // "To 4" is in the afternoon of that day, "to 5 am" is before it begins.
  const first = when(text, day ? now : six, tz), t = day || !first || first.at < midnight + 86_400_000 ? first : when(text, midnight, tz); if (!t || t.rest || t.every) return null;
  let at = clock ? t.at : (() => { const d = local(t.at, tz); return moment(d.y, d.mo, d.d, p.h, p.mi, tz); })();
  if (o.half && clock && /^at \d{1,2}(?::\d\d)?$/.test(text.trim())) { const l = local(at, tz); if (l.h >= 12 !== p.h >= 12) at = moment(p.y, p.mo, p.d, (l.h + 12) % 24, l.mi, tz); }
  return at > now ? at : null;
}
/** "at 7:00 PM", "tomorrow at 9 AM", "in 10 minutes", for saying it back. With `clock` the time itself, also when it is soon. */
export function sayWhen(at: number, now: number, tz: string, clock = false): string {
  const mins = (at - now) / 60_000;
  if (!clock && mins < 59.5) return `in ${Math.max(1, Math.round(mins))} minute${Math.round(mins) <= 1 ? "" : "s"}`;
  const time = new Date(at).toLocaleTimeString("en-US", { timeZone: tz, hour: "numeric", minute: "2-digit" }).replace(":00", "");
  const a = local(at, tz), n = local(now, tz), days = Math.round((Date.UTC(a.y, a.mo - 1, a.d) - Date.UTC(n.y, n.mo - 1, n.d)) / 86_400_000);
  return days === 0 ? `at ${time}` : days === 1 ? `tomorrow at ${time}` : `${new Date(at).toLocaleDateString("en-US", { timeZone: tz, weekday: "long", ...(days > 6 ? { month: "long", day: "numeric" } : {}) })} at ${time}`;
}
