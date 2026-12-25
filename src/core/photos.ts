// "Show me my photos from last weekend", "how many screenshots do I have", "delete my screenshots older than a month", "find the photo of
// the dog": their own pictures, found by the device itself. Which days they mean is worked out here, on their clock.
import { dayOf, todayIn } from "./clock.js";
import { figures } from "./sums.js";
import { moment } from "./when.js";

export type Kind = "photo" | "screenshot" | "video" | "selfie" | "favorite";
export interface Span { from?: number; to?: number; /** "from last weekend", to say it back. */ said: string }
export interface Wanted { kind: Kind; span?: Span; /** Only the newest so many. */ last?: number; /** What is in it, or written in it. */ about?: string }
export type Photos = Wanted & { do: "show" | "count" | "delete"; /** The ones that were shown a moment ago. */ those?: boolean; /** Nothing says that it is one of theirs, so with none found it was not meant. */ maybe?: true };

const DAY = 86_400_000, DAYS = ["sunday", "monday", "tuesday", "wednesday", "thursday", "friday", "saturday"], MONTHS = ["january", "february", "march", "april", "may", "june", "july", "august", "september", "october", "november", "december"];
/** Which days: "yesterday", "last weekend", "the last 3 days", "july", "christmas", "older than a month". Always days that were. */
export function span(words: string, now: number, tz: string): Span | null {
  const w = figures(words.trim().replace(/^(?:from|on|in|of|during|over|taken|since)(?: (?:on|in|during|over))? /, "")).replace(/^the (?=(?:last|past|weekend)\b)/, ""), today = todayIn(tz, now), d = new Date(today), wd = (d.getUTCDay() + 6) % 7, y = d.getUTCFullYear(), mo = d.getUTCMonth(); let m: RegExpMatchArray | null;
  const at = (day: number) => { const x = new Date(day); return moment(x.getUTCFullYear(), x.getUTCMonth() + 1, x.getUTCDate(), 0, 0, tz); }, days = (from: number, to: number, said: string): Span => ({ from: at(from), ...(to > today ? {} : { to: at(to) }), said });
  if (/^since /.test(words.trim())) { const s = span(words.trim().slice(6), now, tz); return s?.from == null ? null : { from: s.from, said: words.trim() }; }
  if (w === "today") return days(today, today + DAY, "from today"); if (w === "yesterday") return days(today - DAY, today, "from yesterday"); if (/^(?:last night|tonight)$/.test(w)) { const from = today - (w === "tonight" ? 0 : DAY); return { from: at(from) + 17 * 3_600_000, to: at(from + DAY) + 4 * 3_600_000, said: `from ${w}` }; }
  if (w === "this week") return days(today - wd * DAY, today + DAY, "from this week"); if (w === "last week") return days(today - (wd + 7) * DAY, today - wd * DAY, "from last week");
  if (/^(?:this |the |last )?weekend$/.test(w)) { const sat = today - ((wd + 2) % 7) * DAY, on = wd >= 5, from = w.startsWith("last") && on ? sat - 7 * DAY : sat; return days(from, from + 2 * DAY, `from ${w.startsWith("last") ? "last" : "the"} weekend`); }
  if (w === "this month") return days(Date.UTC(y, mo, 1), today + DAY, "from this month"); if (w === "last month") return days(Date.UTC(y, mo - 1, 1), Date.UTC(y, mo, 1), "from last month"); if (w === "this year") return days(Date.UTC(y, 0, 1), today + DAY, "from this year"); if (w === "last year") return days(Date.UTC(y - 1, 0, 1), Date.UTC(y, 0, 1), "from last year");
  if ((m = w.match(/^(?:last|past) (\d{1,3}) (day|week|month)s$/))) { const n = Number(m[1]) * ({ day: 1, week: 7, month: 30 } as Record<string, number>)[m[2]!]!; return days(today - (n - 1) * DAY, today + DAY, `from the last ${m[1]} ${m[2]}s`); }
  if ((m = w.match(/^(?:that are )?before (.+)$/))) { const s = span(m[1]!, now, tz); if (s?.from != null) return { to: s.from, said: `from before ${m[1]}` }; }
  if ((m = w.match(/^(?:that are )?(?:older than|more than|over|before) (?:(\d{1,3})|an?) (day|week|month|year)s?(?: (?:old|ago))?$/))) { const n = Number(m[1] ?? 1) * ({ day: 1, week: 7, month: 30, year: 365 } as Record<string, number>)[m[2]!]!; return { to: at(today - n * DAY), said: `older than ${m[1] ?? "a"} ${m[2]}${Number(m[1] ?? 1) > 1 ? "s" : ""}` }; }
  if ((m = w.match(new RegExp(`^(?:last |this )?(${DAYS.join("|")})$`)))) { const back = (new Date(today).getUTCDay() - DAYS.indexOf(m[1]!) + 7) % 7 || 7; return days(today - back * DAY, today - (back - 1) * DAY, `from ${m[1]![0]!.toUpperCase()}${m[1]!.slice(1)}`); }
  if ((m = w.match(new RegExp(`^(?:last )?(${MONTHS.join("|")})(?: (\\d{4}))?$`)))) { const i = MONTHS.indexOf(m[1]!), yr = m[2] ? Number(m[2]) : i <= mo && !w.startsWith("last") ? y : i < mo ? y : y - 1; return days(Date.UTC(yr, i, 1), Date.UTC(yr, i + 1, 1), `from ${m[1]![0]!.toUpperCase()}${m[1]!.slice(1)}${m[2] ? ` ${m[2]}` : ""}`); }
  if ((m = w.match(/^(this |last )?(spring|summer|fall|autumn|winter)$/))) { const first = ({ spring: 2, summer: 5, fall: 8, autumn: 8, winter: 11 } as Record<string, number>)[m[2]!]!, start = Date.UTC(y, first, 1), over = Date.UTC(y, first + 3, 1) <= today, yr = m[1] === "last " ? over ? y : y - 1 : start <= today ? y : y - 1; return days(Date.UTC(yr, first, 1), Date.UTC(yr, first + 3, 1), `from ${m[1] ?? "the "}${m[2]}`); }
  if ((m = w.match(/^((?:19|20)\d\d)$/))) return days(Date.UTC(Number(m[1]), 0, 1), Date.UTC(Number(m[1]) + 1, 0, 1), `from ${m[1]}`);
  // The last time it was that day. "Last Christmas", said in the days after Christmas, is the one a year before.
  const name = w.replace(/^last /, ""); if (/^(?:today|tomorrow)$/.test(w) || DAYS.includes(name)) return null; const inYear = (yr: number) => dayOf(name, Date.UTC(yr, 0, 1));
  let was = inYear(y); if (was && !/\d{4}$/.test(name) && (was.at > today || (name !== w && today - was.at < 14 * DAY))) was = inYear(y - 1); return was && was.at <= today ? days(was.at, was.at + DAY, `from ${was.name}`) : null;
}

const KINDS: [RegExp, Kind][] = [[/^screen ?shots?$/, "screenshot"], [/^(?:videos?|video clips?|clips?|recordings?)$/, "video"], [/^selfies?$/, "selfie"], [/^favou?rite (?:photos?|pictures?|pics?)$/, "favorite"], [/^(?:photos?|pictures?|pics?|images?)$/, "photo"]];
const KIND = "(screen ?shots?|video clips?|videos?|selfies?|favou?rite (?:photos?|pictures?|pics?)|photos?|pictures?|pics?|images?)", kind = (s: string) => KINDS.find(k => k[0].test(s))![1], ROLL = "(?:photos?|pictures?|camera roll|photo library|gallery|photo album|library)";
export const kindName = (k: Kind, n: number) => ({ photo: "photo", screenshot: "screenshot", video: "video", selfie: "selfie", favorite: "favorite photo" } as const)[k] + (n === 1 ? "" : "s");
/** What stands behind the kind: whose they are, which days, what is in them. Null: something was left over. */
function rest(s: string, now: number, tz: string): { span?: Span; about?: string; mine: boolean } | null {
  let t = s.trim(), mine = false; const cut = (re: RegExp) => { const m = t.match(re); if (m) t = `${t.slice(0, m.index)} ${t.slice(m.index! + m[0].length)}`.replace(/\s+/g, " ").trim(); return !!m; };
  while (cut(/^(?:that |which )?(?:i(?:'ve| have)?|we(?:'ve| have)?) (?:just )?(?:took|taken|made|shot)\b/) || cut(/^(?:on|from|in) (?:my|this) (?:ipad|iphone|phone|camera roll|library|device)\b/)) mine = true; cut(/^taken(?= )/); if (!t) return { mine };
  const all = span(t, now, tz); if (all) return { span: all, mine };
  const m = t.match(/^(?:of|with|showing|where (?:you can see|there(?:'s| is| are))|that (?:show|shows|has|have|says?)|about|for) (?:my |the |a |an |our |some )?(.{2,60})$/); if (!m) return null;
  // "of the dog from last summer": the days stand at the end.
  const words = m[1]!.replace(/ (?:in|on) (?:it|them)$/, "").split(" "); for (let i = 1; i < words.length; i++) { const when = span(words.slice(i).join(" "), now, tz); if (when && /^(?:from|on|in|since|yesterday|today|last|this)$/.test(words[i]!)) return { about: words.slice(0, i).join(" "), span: when, mine }; }
  if (/\b(?:from|since|last|this|ago)\b/.test(m[1]!)) return null; // days that were not understood are not what is in it
  return { about: words.join(" "), mine: mine || /^(?:of|with|showing) (?:my|our) /.test(t) };
}
/** `u`: lower case, without the full stop. `shown`: some were shown a moment ago. Null: not only about their pictures. */
export function photos(u: string, now: number, tz: string, shown = false): Photos | null {
  const s = figures(u.replace(/[,]/g, "").replace(/ (?:please|for me|now)$/, "").replace(/^(?:please|can you|could you|go) /, "")); let m: RegExpMatchArray | null;
  if (shown && (m = s.match(/^(?:delete|remove|get rid of|trash|erase) (?:(?:all (?:of )?)?(?:those|these|them)|(?:all )?(?:those|these) (?:photos|pictures|screenshots|videos|selfies))$/))) return { do: "delete", kind: "photo", those: true };
  if ((m = s.match(new RegExp(`^(?:search|look|go)(?: through| in)? (?:my|our) ${ROLL}(?: and (?:find|look))? for (?:a |an |the |my |some )?(.{2,60})$`)))) { const r = rest(`of ${m[1]!}`, now, tz); return { do: "show", kind: "photo", about: r?.about ?? m[1]!, ...(r?.span ? { span: r.span } : {}) }; }
  if ((m = s.match(new RegExp(`^how many (?:of (?:my|the) )?${KIND}(?: (?:do i have|have i got|are there|have i|did i take|have i taken|did i make|are on (?:my|this) (?:ipad|iphone|phone)))?((?: .+)?)$`)))) { const r = rest(m[2]!.replace(/^ (?:taken|took)\b/, ""), now, tz); return r && !r.about && (m[0].length > m[1]!.length + 9) ? { do: "count", kind: kind(m[1]!), ...(r.span ? { span: r.span } : {}) } : null; }
  const OF = "(?:all (?:of )?)?(?:(my|our) |the |every )?(?:(?:(last|latest|newest|most recent|recent) )(?:(\\d{1,3}) )?|(\\d{1,3}) (?:last|latest|newest|most recent) )?";
  if ((m = s.match(new RegExp(`^(delete|remove|get rid of|clear(?: out)?|clean up|trash|erase|throw away) ${OF}${KIND}((?: .+)?)$`)))) {
    const k = kind(m[6]!), one = !/s$/.test(m[6]!), r = rest(m[7]!, now, tz); if (!r || r.about) return null; const last = Number(m[4] ?? m[5]) || (m[3] ? one ? 1 : 0 : 0); if (m[3] && !last) return null;
    // Without a day and without a number only screenshots go: nobody means every photo they have.
    return k === "screenshot" || r.span || last ? one && !last ? null : { do: "delete", kind: k, ...(r.span ? { span: r.span } : {}), ...(last ? { last } : {}) } : null;
  }
  if ((m = s.match(new RegExp(`^(show me|show|let me see|pull up|find|bring up|search for|look for|get me|where(?:'s| is| are)) ${OF}${KIND}((?: .+)?)$`)))) {
    const one = !/s$/.test(m[6]!), k = kind(m[6]!), r = rest(m[7]!, now, tz); if (!r) return null; const last = Number(m[4] ?? m[5]) || (m[3] ? one ? 1 : 12 : 0), seek = /^(?:find|search|look|where)/.test(m[1]!) && /\b(?:the|that|my) /.test(s.slice(0, s.indexOf(m[6]!)));
    // "Show me pictures of Paris" is about the world. "My photos" alone opens the Photos app.
    const own = !!(m[2] || r.mine || k === "screenshot" || k === "selfie" || k === "favorite" || (!r.about && k === "photo" && (r.span || (last && m[3] === "last")))); if (!own && !(r.about && seek && k === "photo" && !last)) return null; if (!r.span && !r.about && !last && k === "photo") return null;
    return { do: "show", kind: k, ...(r.span ? { span: r.span } : {}), ...(last ? { last } : {}), ...(r.about ? { about: r.about } : {}), ...(own ? {} : { maybe: true as const }) };
  }
  return null;
}
