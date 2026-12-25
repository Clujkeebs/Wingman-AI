// "What's the weather tomorrow", "do I need an umbrella", "where's the nearest post office", "how much battery do I have": asked every
// day, meant in one way only, and answered from facts. No model, no other app, nothing on the screen.
export type Day = "now" | "today" | "tomorrow" | "weekend" | "week" | 0 | 1 | 2 | 3 | 4 | 5 | 6;
export type Part = "morning" | "afternoon" | "evening" | "night";
export interface When { day: Day; part?: Part }
export type Around = ({ what: "weather"; about: "sky" | "rain" | "snow" | "temp" | "wear"; /** Empty: where they are. */ place: string } & When)
  | { what: "near"; of: string; /** Only the closest one counts. */ nearest: boolean; /** And the way there. */ go?: boolean }
  | { what: "device"; of: "battery" | "storage" | "system" }
  | { what: "way"; /** Where to. Empty: the place that was shown last. */ to: string; walk: boolean }
  | { what: "pick"; /** Which one of those that were shown, from 0. */ i: number; call: boolean };

const DAYS = ["sunday", "monday", "tuesday", "wednesday", "thursday", "friday", "saturday"];
export const WHEN = `(?:right now|now|at the moment|currently|outside|out there|out|today|tonight|tomorrow(?: morning| afternoon| evening| night)?|this (?:morning|afternoon|evening|week|weekend)|the (?:week|weekend)|in the (?:morning|afternoon|evening)|(?:on |this |next )?(?:${DAYS.join("|")})(?: morning| afternoon| evening| night)?)`;
/** "tomorrow afternoon", "on friday", "tonight". Null: it is no time of these. */
export function when(s: string): When | null {
  const w = s.toLowerCase().trim(); if (!w) return { day: "today" }; if (!new RegExp(`^(?:for |over |during )?${WHEN}$`).test(w)) return null;
  const part = w.match(/ (morning|afternoon|evening|night)$/)?.[1] as Part | undefined, d = DAYS.findIndex(x => w.includes(x));
  if (d >= 0) return { day: d as Day, ...(part ? { part } : {}) }; if (/weekend/.test(w)) return { day: "weekend" }; if (/week/.test(w)) return { day: "week" };
  if (/tomorrow/.test(w)) return { day: "tomorrow", ...(part ? { part } : {}) }; if (/tonight/.test(w)) return { day: "today", part: "night" }; if (part) return { day: "today", part }; return { day: /today/.test(w) ? "today" : "now" };
}
const BE = "(?:is|will|does|would|do)", SKY = `(?:(?:what(?:'?s| is| will|'?ll)?|how(?:'?s| is| does| will)?|tell me|show me|give me|check|get me|and)(?: about)? )?(?:the |today'?s |tomorrow'?s |tonight'?s )?(?:weather|forecast|weather forecast)(?: (?:look|be|going to be|gonna be|like|looking|supposed to be))*`;
const CORE: [RegExp, (Around & { what: "weather" })["about"]][] = [
  [new RegExp(`^(?:${SKY}|what(?:'?s| is) it like|how(?:'?s| is) it)$`), "sky"],
  [/^(?:(?:is|will) it(?: be)?|it's|does it|is it (?:going to|gonna|supposed to))(?: still)? (?:rain|raining|rainy)$|^(?:do i need|should i (?:take|bring|grab)) (?:an |my )?(?:umbrella|rain ?coat)$|^(?:is there )?(?:any |a )?(?:chance of )?rain$|^(?:when|what time) (?:will it|does it|is it going to|is it gonna) (?:start |stop )?(?:rain|raining)$/, "rain"],
  [/^(?:(?:is|will) it(?: be)?|it's|does it|is it (?:going to|gonna|supposed to))(?: still)? (?:snow|snowing)$|^(?:is there )?(?:any |a )?(?:chance of )?snow$|^(?:when|what time) (?:will it|does it|is it going to|is it gonna) (?:start |stop )?(?:snow|snowing)$/, "snow"],
  [new RegExp(`^how (?:cold|hot|warm|cool) ${BE} it(?: be| get| going to (?:be|get)| gonna (?:be|get))?$|^what(?:'?s| is| will)? (?:the )?(?:temperature|temp)(?: is it| be| going to be| gonna be)?$|^(?:is it|will it be|is it going to be|is it gonna be) (?:cold|hot|warm|nice|freezing|chilly|sunny|cool)$`), "temp"],
  [/^(?:do i need|should i (?:wear|take|bring|grab)|will i need) (?:a |my )?(?:warm |winter |light |rain )?(?:jacket|coat|sweater|hoodie|sweatshirt)$|^what should i wear$/, "wear"],
];
/** What a place can't be: "in the morning", "in my office", "in 5 minutes". */
const PLACE = /^(.+?) (?:in|for|at|over in|around|near) ((?!the |my |our |a |an |here$|there$|this |that |me$|half |\d)[a-z][a-z .,'-]{1,40})$/;
function weather(u: string): Around | null {
  let s = u.replace(/,/g, "").replace(/ (?:please|exactly|do you think|for me)$/, ""), place = "", at: When | null = null; const off = new RegExp(`^(.+?) (?:(?:for|over|during) )?(${WHEN})$`);
  for (let i = 0; i < 4; i++) {
    const t: RegExpMatchArray | null = s.match(off); if (t && (!at || at.day === "now")) { at = when(t[2]!) ?? at; s = t[1]!; continue; }
    const p: RegExpMatchArray | null = place ? null : s.match(PLACE); if (p && !new RegExp(`^${WHEN}$`).test(p[2]!)) { place = p[2]!.trim(); s = p[1]!; continue; } break;
  }
  const own = s.match(/\b(today|tomorrow|tonight)'?s (?:weather|forecast)/); if (own && !at) at = when(own[1]!); const hit = CORE.find(([re]) => re.test(s)); if (!hit) return null;
  // "Is it cold" and "is it raining" are about this moment, "what's the weather" about the day.
  // "How is it" is a greeting unless it says where or when.
  if (/\bit(?: like)?$/.test(s) && hit[1] === "sky" && !at) return null;
  const now = (hit[1] === "temp" && /^(?:is it|how \w+ is it|what)/.test(s)) || /^(?:is it|it's) (?:rain|snow)ing/.test(s);
  return { what: "weather", about: hit[1], place, ...(at ?? { day: now ? "now" as const : "today" as const }) };
}
const NEAR = /^(?:(?:can you |please )?(?:find|show|get|tell)(?: me)?|where(?:'?s| is| are)|what(?:'?s| is| are)|is there|are there|i need|i'm looking for|looking for)? ?(?:some |any |the |a |an )?(.+)$/;
function near(u: string): Around | null {
  const s = u.replace(/,/g, "").replace(/ (?:please|for me)$/, ""), go = s.match(/^(?:how do i get to|take me to|directions to|navigate to|drive me to|get me to|the way to) (?:the |a )?(?:nearest|closest) (.{2,40})$/); if (go) return { what: "near", of: go[1]!, nearest: true, go: true };
  const one = s.match(/^(?:(?:can you |please )?(?:find|show|get|tell)(?: me)?|where(?:'?s| is)|what(?:'?s| is)|how far (?:is|away is))? ?(?:the |a )?(?:nearest|closest) (.{2,40}?)(?: to me| to here| from here| around here| near me| away)?$/); if (one) return clean(one[1]!, true);
  const all = s.match(/^(.+?) (?:near ?by|near (?:me|here)|around here|close by|close to me|in the area|in my area|around me)$/); if (!all) return null;
  return clean(all[1]!.match(NEAR)?.[1] ?? all[1]!, false);
}
/** "Best", "cheap" and "open now" are not in the map, so those are for a model that can look them up. */
const clean = (s: string, nearest: boolean): Around | null => { const of = s.replace(/^(?:(?:can|could) you )?(?:look up|look for|search for) /, "").replace(/^(?:good|nice|some|any|other|the|a|an) /, "").trim(); return !of || /\b(?:weather|forecast|news|locations?|delivery|traffic|radio|(?:rock|pop|jazz|music|news) stations?|jobs?|events?|concerts?|time)$/.test(of) || /^(?:what|something|anything|places?|stuff|things?)|^(?:first|second|last|ones?|dates?|times?|match(?:es)?|versions?|prices?|neighbou?rs?|relatives?|star|planet|galaxy|exit|competitors?)$/.test(of) || of.split(" ").length > 4 || /\b(?:best|good|cheap\w*|rated|open|that|which|who|to|with|for|and|or|events?|people|friends?|jobs?|houses?|apartments?|deals?|buyers?|sellers?|customers?|clients?|collectors?|i|i've|i'm|ever|been|happening|doing|going on|this|it|my|one)\b/.test(of) ? null : { what: "near", of, nearest }; };
const MINE = "(?:my |the |this )?(?:ipad'?s? |iphone'?s? |phone'?s? |device'?s? )?";
function device(u: string): Around | null {
  if (new RegExp(`^how much (?:battery|charge|power|juice)(?: life| power)?(?: (?:do i have|have i got|is there|is|does (?:my|this|the) (?:ipad|iphone|phone) have))?(?: left| remaining)?$|^(?:what(?:'?s| is) |how(?:'?s| is) |check |tell me )?${MINE}battery(?: life| level| percentage| percent| status)?(?: at| like| doing| looking)?$|^is (?:it|my (?:ipad|iphone|phone)|this(?: ipad| phone)?) charging$|^am i charging$`).test(u)) return { what: "device", of: "battery" };
  if (new RegExp(`^how much (?:storage|space|room|free space|storage space)(?: (?:do i have|have i got|is there|is))?(?: left| free| remaining| available)?$|^(?:what(?:'?s| is) |how(?:'?s| is) |check )?${MINE}storage(?: at| like| looking)?$`).test(u)) return { what: "device", of: "storage" };
  if (/^(?:what|which) (?:version of )?(?:ios|ipados|ios version|ipados version)(?: version)?(?: (?:am i on|is this|do i have|am i running|is on this))?$/.test(u)) return { what: "device", of: "system" };
  return null;
}
/** "How long does it take to get to the airport", "how far is Quincy". Not between two other places, and not the moon. */
function way(u: string): Around | null {
  const s = u.replace(/,/g, "").replace(/ (?:please|right now|now|from here|by car|with traffic|in this traffic)(?= |$)/g, ""), walk = /\b(?:walk|walking|on foot|by foot)\b/.test(s), t = s.replace(/ (?:on foot|by foot|walking)$/, "");
  const m = t.match(/^how long (?:does it take|will it take|would it take|is it|is the (?:drive|walk|way|trip)|do i need)(?: me)?(?: to (?:get|drive|walk|go))?(?: over)? (?:to )?(.{2,60})$/) ?? t.match(/^how far (?:away )?(?:is|to|is it to)(?: it)?(?: to)? (.{2,60}?)(?: away)?$/) ?? t.match(/^how (?:long|far) (?:does it take|is it)(?: me)?(?: to (?:get|drive|walk|go))? (there)$/); if (!m) return null;
  const to = m[1]!.replace(/^(?:to )?(?:get|drive|walk|go) (?:to )?/, "").replace(/^to /, "").trim(); if (/\b(?:boil|cook\w*|finish\w*|charge|freeze|dry|grow|load|read|watch)\b/.test(to)) return null; if (/^how long (?:is it|do i need)/.test(t) && !/ (?:to get|to drive|to walk|to go|there)/.test(t)) return null; // "how long is it" has other meanings
  return !to || /\b(?:from|until|till|before|for|moon|sun|christmas|easter|thanksgiving|halloween|birthday|weekend|summer|winter|spring|mars|venus|jupiter|saturn|planet|space|star|galaxy|done|finished|ready|passport|visa|sleep|learn|cook|bake|heal|recover|download|deliver\w*|ship\w*|out|down|up|back pain)\b|^(?:a|an|it|this|that|be|become|make|build|read|write|grow|charge|get|too|along|apart)\b/.test(to) ? null : { what: "way", to: /^(?:there|it)$/.test(to) ? "" : to, walk };
}
/** `u`: lower case, without the full stop. Null: it is not only about one of these. */
export const around = (u: string): Around | null => device(u) ?? weather(u) ?? near(u) ?? way(u);

const NTH = ["first", "second", "third", "fourth", "fifth", "sixth"];
/** "Take me to the second one", "call them": said when places were shown a moment ago. */
export function pick(u: string, shown: number): Around | null {
  const m = u.replace(/,/g, "").match(new RegExp(`^(?:(?:actually|no|ok|okay|and|then|so|yes|yeah|please|now|can you|could you|great|good) )*(?:(?:(?:take|drive|bring|get|walk) me|navigate|directions|show me the way|how do i get|go|let's go) (?:to )?|(call|phone|ring|dial) (?:up )?)(there|them|it|(?=the |that |${NTH.join("|")}|last)(?:the |that )?(?:(${NTH.join("|")}|last|nearest|closest|top) )?(?:one|place|shop|store))(?: (?:please|then|now|instead))*$`)); if (!m) return null;
  const n = m[3], i = !n || /nearest|closest|top/.test(n) ? 0 : n === "last" ? shown - 1 : NTH.indexOf(n); return i < shown ? { what: "pick", i, call: !!m[1] } : null;
}

// ---------- the forecast, in words ----------
export type Sky = "sunny" | "partly sunny" | "cloudy" | "foggy" | "rain" | "snow" | "sleet" | "thunderstorms";
/** One hour. c: Celsius. wet: how likely something falls, 0 to 1. */
export interface Hour { t: number; c: number; sky: Sky; wet: number }
export interface Spot { town: string; region?: string; country?: string; lat: number; lon: number; tz: string }

const FALLS: Sky[] = ["rain", "snow", "sleet", "thunderstorms"];
export const skyOf = (s: string): Sky => { const x = s.toLowerCase(); return /thunder|t-?storm/.test(x) ? "thunderstorms" : /sleet|freezing|ice|wintry/.test(x) ? "sleet" : /snow|flurr|blizzard/.test(x) ? "snow" : /rain|shower|drizzle/.test(x) ? "rain" : /fog|haze|mist|smoke/.test(x) ? "foggy" : /partly|mostly (?:sunny|clear)|fair/.test(x) ? "partly sunny" : /cloud|overcast/.test(x) ? "cloudy" : "sunny"; };
/** The American weather service: hour by hour for a week, with how likely rain is. */
export const fromNws = (d: any): Hour[] => (d?.properties?.periods ?? []).map((p: any) => ({ t: Date.parse(p.startTime), c: p.temperatureUnit === "C" ? p.temperature : (p.temperature - 32) / 1.8, sky: skyOf(String(p.shortForecast ?? "")), wet: Math.min(1, Number(p.probabilityOfPrecipitation?.value ?? 0) / 100) })).filter((h: Hour) => h.t > 0 && Number.isFinite(h.c));
/** The Norwegian one, for everywhere else: two days by the hour, then in steps of six. */
export const fromMet = (d: any): Hour[] => (d?.properties?.timeseries ?? []).flatMap((x: any) => { const n = x.data?.next_1_hours, m = n ?? x.data?.next_6_hours, mm = Number(m?.details?.precipitation_amount ?? 0), c = x.data?.instant?.details?.air_temperature; if (!m || !Number.isFinite(c)) return [];
  const one = { c, sky: skyOf(String(m.summary?.symbol_code ?? "").replace(/_/g, " ").replace(/^clearsky/, "clear").replace(/^partlycloudy/, "partly cloudy")), wet: mm >= 0.2 ? 0.8 : mm > 0 ? 0.35 : 0 }, t = Date.parse(x.time); return (n ? [0] : [0, 1, 2, 3, 4, 5]).map(i => ({ ...one, t: t + i * 3_600_000 })); });

const FAHRENHEIT = /^(?:US|LR|KY|BS|BZ|PW|FM|MH)$/;
const local = (t: number, tz: string) => { const p = Object.fromEntries(new Intl.DateTimeFormat("en-CA", { timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", hourCycle: "h23", weekday: "long" }).formatToParts(t).map(x => [x.type, x.value])); return { date: `${p.year}-${p.month}-${p.day}`, hour: Number(p.hour), name: p.weekday!, day: DAYS.indexOf(p.weekday!.toLowerCase()) }; };
const clock = (h: number) => h % 24 === 0 ? "midnight" : h === 12 ? "noon" : `${h % 12 || 12} ${h % 24 < 12 ? "AM" : "PM"}`;
const PARTS: Record<Part, [number, number]> = { morning: [6, 12], afternoon: [12, 18], evening: [18, 23], night: [18, 30] };
const cap = (s: string) => s[0]!.toUpperCase() + s.slice(1);

interface Stretch { hours: Hour[]; high: number; low: number; sky: Sky; /** When something falls, and what. */ falls?: { kind: Sky; from: number; to: number; most: boolean; now: boolean; later: boolean }; /** The highest chance, when it stays below one half. */ chance: number; maybe?: Sky }
function sum(hours: Hour[], tz: string, now: number): Stretch | null {
  if (!hours.length) return null; const temps = hours.map(h => h.c), light = hours.filter(h => { const x = local(h.t, tz).hour; return x >= 7 && x < 19; }), dry = (light.length ? light : hours).filter(h => !FALLS.includes(h.sky)).map(h => h.sky), often = [...new Set(dry)].sort((a, b) => dry.filter(x => x === b).length - dry.filter(x => x === a).length)[0];
  const wet = hours.filter(h => h.wet >= 0.5 && FALLS.includes(h.sky)), out: Stretch = { hours, high: Math.max(...temps), low: Math.min(...temps), sky: often ?? "cloudy", chance: Math.max(0, ...hours.filter(h => FALLS.includes(h.sky)).map(h => h.wet)), maybe: hours.filter(h => FALLS.includes(h.sky)).sort((a, b) => b.wet - a.wet)[0]?.sky };
  if (wet.length) {
    // One dry hour in between does not end it.
    let to = wet[0]!.t; for (const h of wet) if (h.t - to <= 2 * 3_600_000) to = h.t; const spell = wet.filter(h => h.t <= to), kinds = spell.map(h => h.sky), kind = [...new Set(kinds)].sort((a, b) => kinds.filter(x => x === b).length - kinds.filter(x => x === a).length)[0]!;
    out.falls = { kind, from: wet[0]!.t, to: to + 3_600_000, most: wet.length >= hours.length * 0.7 && hours.length > 3, now: wet[0]!.t <= Math.max(now, hours[0]!.t), later: wet.some(h => h.t > to) };
  }
  return out;
}

/** The answer, and the days of a week as a table. `hours` may start in the past. Null: the forecast doesn't reach that far. */
export function tellWeather(ask: Around & { what: "weather" }, hours: Hour[], spot: Spot, now = Date.now()): { say: string; days?: { name: string; high: string; low: string; sky: string }[] } | null {
  const f = FAHRENHEIT.test(spot.country ?? "US"), deg = (c: number) => String(Math.round(f ? c * 1.8 + 32 : c)), tz = spot.tz, all = hours.filter(h => h.t > now - 3_600_000).sort((a, b) => a.t - b.t), head = all[0]; if (!head) return null;
  const today = local(now, tz), dates = [...new Set(all.map(h => local(h.t, tz).date))], of = (date: string, from: number, to: number) => all.filter(h => { const x = local(h.t, tz), i = dates.indexOf(date); const at = x.date === date ? x.hour : i >= 0 && x.date === dates[i + 1] ? x.hour + 24 : -1; return at >= from && at < to; });
  const where = ask.place ? ` in ${spot.town}` : "", at = (t: number) => clock(local(t, tz).hour);
  const names = (s: Stretch, fall = s.falls!) => fall.most ? `${fall.kind} most of the time` : fall.now ? `${fall.kind} until about ${at(fall.to)}${fall.later ? ", and again later" : ""}` : `${fall.kind} from about ${at(fall.from)}${fall.later ? ", on and off" : ""}`;
  if (ask.day === "week" || ask.day === "weekend") {
    const some = dates.map(d => ({ d, x: local(all.find(h => local(h.t, tz).date === d)!.t, tz), s: sum(of(d, d === today.date ? 0 : 7, 23), tz, now) })).filter(x => x.s && x.s.hours.length >= 4 && (ask.day === "week" || x.x.day === 6 || x.x.day === 0)).slice(0, ask.day === "week" ? 7 : 2); if (!some.length) return null;
    const label = (x: (typeof some)[number]) => x.d === today.date ? "today" : x.d === dates[dates.indexOf(today.date) + 1] ? "tomorrow" : x.x.name, wet = some.filter(x => x.s!.falls), top = [...some].sort((a, b) => b.s!.high - a.s!.high)[0]!;
    if (ask.day === "weekend") return { say: some.map((x, i) => `${cap(label(x))}${i ? "" : where}: ${x.s!.falls ? names(x.s!) : x.s!.sky}, up to ${deg(x.s!.high)}${i ? "" : " degrees"}.`).join(" ") };
    const list = (l: string[]) => l.length < 2 ? l.join("") : `${l.slice(0, -1).join(", ")} and ${l.at(-1)}`;
    if (ask.about === "snow") { const snow = some.filter(x => x.s!.falls?.kind === "snow"); if (!snow.length) return { say: `No snow${where} as far as anyone can see${wet.length ? `, but ${wet[0]!.s!.falls!.kind} ${list(wet.map(x => /^to/.test(label(x)) ? label(x) : `on ${label(x)}`))}` : ""}.` }; }
    return { say: `${wet.length ? `${cap(wet[0]!.s!.falls!.kind)} ${wet.length > 3 ? `on ${wet.length} days` : list(wet.map(x => /^to/.test(label(x)) ? label(x) : `on ${label(x)}`))}${where}` : `It stays dry${where} as far as anyone can see`}. Warmest is ${label(top)}, with ${deg(top.s!.high)} degrees.`,
      days: some.map(x => ({ name: cap(label(x)), high: `${deg(x.s!.high)}°`, low: `${deg(x.s!.low)}°`, sky: cap(x.s!.falls ? x.s!.falls.kind : x.s!.sky) })) };
  }
  const isNow = ask.day === "now", late = today.hour >= 18, d = typeof ask.day === "number" ? dates.find((x, i) => i > 0 && local(all.find(h => local(h.t, tz).date === x)!.t, tz).day === ask.day) ?? (today.day === ask.day ? today.date : undefined) : ask.day === "tomorrow" ? dates[dates.indexOf(today.date) + 1] : today.date; if (!d) return null;
  const night = ask.part === "night" || (d === today.date && !ask.part && late), span = ask.part ? PARTS[ask.part] : d === today.date ? late ? [18, 30] : [0, 24] : [7, 23], s = sum(of(d, span[0]!, ask.about === "wear" && !ask.part && !late ? 20 : span[1]!), tz, now); if (!s) return ask.day === "today" && ask.part ? tellWeather({ ...ask, day: "tomorrow" }, hours, spot, now) : null;
  const day = d === today.date ? night ? "tonight" : ask.part ? `this ${ask.part}` : "today" : `${ask.day === "tomorrow" ? "tomorrow" : `on ${local(all.find(h => local(h.t, tz).date === d)!.t, tz).name}`}${ask.part ? ` ${ask.part}` : ""}`, bare = (x: Sky) => x === "sunny" && night ? "clear" : x === "partly sunny" && night ? "partly cloudy" : x;
  if (ask.about === "rain" || ask.about === "snow") {
    const want = (k: Sky) => ask.about === "snow" ? k === "snow" : k !== "snow";
    if (isNow && !(head.wet >= 0.5 && want(head.sky) && FALLS.includes(head.sky))) return { say: s.falls && want(s.falls.kind) ? `Not right now${where}. ${cap(names(s))}.` : `No, and it stays dry ${late ? "tonight" : "today"}${where}.` };
    // "Yes, rain from about 3 PM tomorrow." Today needs no day in it, unless it falls all the time.
    if (s.falls) return { say: want(s.falls.kind) ? `Yes, ${names(s)}${s.falls.most || !/^(?:today|tonight)$/.test(day) ? ` ${day}` : ""}${where}.` : `No ${ask.about} ${day}${where}, but ${names(s)}.` };
    if (s.chance >= 0.25 && s.maybe && want(s.maybe)) return { say: `Probably not. There is a ${Math.round(s.chance * 10) * 10} percent chance of ${s.maybe} ${day}${where}.` };
    return { say: `No, it stays dry ${day}${where}.` };
  }
  if (ask.about === "wear") {
    const cold = s.low * 1.8 + 32, coat = cold < 32 ? "A warm coat" : cold < 48 ? "A warm jacket" : cold < 62 ? "A light jacket" : "No jacket needed";
    return { say: `${coat}${s.falls ? `${cold < 62 ? " and" : ", but"} something against the ${s.falls.kind === "thunderstorms" ? "rain" : s.falls.kind}` : ""}: it gets down to ${deg(s.low)} degrees ${day}${where}${s.falls ? `, with ${names(s)}` : ""}.` };
  }
  const rest = s.falls ? `, with ${names(s)}` : s.chance >= 0.3 && s.maybe ? `, with a small chance of ${s.maybe}` : "";
  if (d === today.date && !ask.part) {
    const raining = head.wet >= 0.5 && FALLS.includes(head.sky), sky = FALLS.includes(head.sky) ? "cloudy" : late || today.hour < 6 ? head.sky === "sunny" ? "clear" : head.sky === "partly sunny" ? "partly cloudy" : head.sky : head.sky;
    const first = `It's ${deg(head.c)} degrees${raining ? `${where}, with ${s.falls?.now ? names(s) : head.sky}` : ` and ${sky}${where}`}.`, more = raining && s.falls?.now ? "" : rest;
    if (late) return { say: `${first} Down to ${deg(s.low)} tonight${more}.` }; const up = s.high - head.c > 1.5, down = head.c - s.low > 3;
    if (isNow && ask.about === "temp") return { say: `${first}${up ? ` It gets up to ${deg(s.high)} later.` : down ? ` It gets down to ${deg(s.low)} later.` : ""}` };
    return { say: `${first} ${up ? `Up to ${deg(s.high)} today` : down ? `Down to ${deg(s.low)} later` : "It stays about like that"}${more}.` };
  }
  return { say: `${cap(day.replace(/^on /, ""))}${where}: ${bare(s.sky)}, ${ask.part ? night ? `down to ${deg(s.low)} degrees` : `around ${deg((s.high + s.low) / 2)} degrees` : `up to ${deg(s.high)} degrees, down to ${deg(s.low)}`}${rest}.` };
}

/** 640 feet, 0.4 miles; 200 meters, 1.5 kilometers. */
export const far = (m: number, country = "US") => { const mi = /^(?:US|GB|LR)$/.test(country), x = m / (mi ? 1609.34 : 1000), one = (n: number, u: string) => `${n} ${u}${n === 1 ? "" : "s"}`; return mi && m < 160 ? `${Math.max(50, Math.round(m * 3.281 / 50) * 50)} feet` : !mi && m < 950 ? `${Math.max(50, Math.round(m / 50) * 50)} meters` : one(x < 10 ? Math.round(x * 10) / 10 : Math.round(x), mi ? "mile" : "kilometer"); };
export interface Facts { battery?: number; charging?: boolean; saving?: boolean; free?: number; total?: number; model?: string; system?: string }
export function tellDevice(of: "battery" | "storage" | "system", d: Facts): string {
  const gb = (n: number) => { const g = n / 1e9; return g < 10 ? `${Math.round(g * 10) / 10} gigabytes` : `${Math.round(g)} gigabytes`; };
  if (of === "system") return d.system ? `This ${d.model ?? "device"} runs ${d.system}.` : "This device doesn't say.";
  if (of === "storage") return d.free == null ? "This device doesn't say how much is free." : `${gb(d.free)} free${d.total ? ` of ${gb(d.total)}` : ""}.${d.total && d.free / d.total < 0.05 ? " That is getting tight." : ""}`;
  if (d.battery == null) return "This device doesn't say how full its battery is."; const n = Math.round(d.battery * 100);
  return `${n} percent${d.charging ? n >= 100 ? ", fully charged" : ", and it's charging" : n <= 20 ? ". Time to plug it in" : ""}${d.saving && !d.charging ? ", in Low Power Mode" : ""}.`;
}
