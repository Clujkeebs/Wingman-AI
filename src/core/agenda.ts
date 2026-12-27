// "What's on my calendar tomorrow", "am I free Friday afternoon", "what do I still have to do", "add milk to my list": read from the owner's
// own calendar and Reminders and said at once. No model. Whatever is more than that goes to one.
import { when as dayWord, WHEN, type When } from "./around.js";
import { moment } from "./when.js";

export type Agenda = ({ what: "agenda"; /** "Am I free", which is answered with yes or no. */ free: boolean; /** And what is on their list. */ todo: boolean } & When) | { what: "next" } | { what: "todos" } | { what: "add"; title: string; /** When to remind them of it, in their words. */ due: string }
  | { what: "event"; /** What and when, in their words. */ text: string } | { what: "move"; which: string; to: string } | { what: "done"; which: string; off: boolean; /** Only on this one of their lists. */ on?: string }
  | { what: "list"; /** "grocery", as they call it. */ on: string } | { what: "onlist"; on: string; titles: string[] };

const LIST = "(?:to-? ?do(?:'?s| list)?|reminders?(?: list)?|tasks?(?: list)?|list)";
const ON = "(?: (?:on|going on|planned|scheduled|coming up|happening|booked))?";
const CORE = [
  new RegExp(`^(?:what(?:'?s| is)|show me|check|read(?: me)?|tell me|how(?:'?s| is| does)|what does) (?:on )?(?:my|the) (?:calendar|schedule|agenda|day)(?: look(?:ing)?(?: like)?| like)?$`), new RegExp(`^what (?:do|have) i (?:have|got)${ON}$`), new RegExp(`^do i have (?:anything|something|any ?thing|(?:any |a )?(?:meetings?|appointments?|plans|events?|classes|class|calls?))${ON}$`),
  new RegExp(`^(?:what(?:'?s| is| are)|are there|any|do i have) (?:any )?(?:my )?(?:plans|appointments|meetings|events)${ON}$`), /^how (?:busy|full) (?:am i|is my (?:day|calendar|schedule))$/,
];
const FREE = /^am i (?:free|busy|available|doing anything)$|^do i have (?:time|any time|free time)$/;
const POLITE = /^(?:(?:please|can you|could you|will you|and|um+|uh+|okay|ok|hey|now|just)[, ]+)+/i;
const TIMES = /\b(?:\d{1,2}(?::\d\d)?|am|pm|a\.m\.?|p\.m\.?|o'?clock|noon|midnight|today|tomorrow|tonight|(?:mon|tues|wednes|thurs|fri|satur|sun)day|next|this|morning|afternoon|evening|night|in|the|on|at|half|quarter|past|to|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|fifteen|thirty|forty[- ]five)\b/gi;
/** Something for the calendar, something in it that moves, something that is done. Whatever has a "from two to four", a date or a "it" in it is for a model. */
function change(said: string): Agenda | null {
  const t = said.replace(/[.!?]+$/, "").replace(/’/g, "'").replace(/\s+/g, " ").trim().replace(POLITE, "").replace(/,? (?:please|for me)$/i, ""); let m: RegExpMatchArray | null;
  if ((m = t.match(/^(?:put|add|schedule|create|enter|write) (.{2,100}?) (?:in|on|to|into|onto) (?:my|the) calendar(?:,? (?:for )?(.{2,60}))?$/i)) || (m = t.match(/^(?:schedule|(?:create|add|make) (?:a |an )?(?:new )?(?:calendar )?(?:event|entry)(?: for| called| named|:)|new (?:calendar )?event(?: for| called| named|:)) (.{4,140})$/i))) return /^(?:this|that|it|these|those|them|everything|all)\b/i.test(m[1]!) || /^(?:a |an |the |my )?(?:\w+ )?(?:post|e-?mail|message|text|tweet|agent|run|job|task|backup|update|release|deploy\w*|reminder|video|story|ad)s?\b/i.test(m[1]!) || /\b(?:from|until|till|every|weekly|daily|monthly|repeat\w*|january|february|march \d|april|may \d|june|july|august|september|october|november|december|\d+(?:st|nd|rd|th)|\d+\/\d+|remind|invite)\b/i.test(t) ? null : { what: "event", text: `${m[1]!} ${m[2] ?? ""}`.trim() };
  if ((m = t.match(/^(?:move|reschedule|push|shift) (?:my |the )?(.{2,60}?) (?:to|until|back to|up to) (.{1,50})$/i))) return /^(?:this|that|it|these|those|them|everything|all|\d.*|(?:one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|noon)\b.*)$/i.test(m[1]!) || m[2]!.replace(TIMES, "").trim() ? null : { what: "move", which: m[1]!, to: m[2]! };
  if ((m = t.match(new RegExp(`^mark (?:the )?(.{2,80}?) (?:as )?(?:done|complete|completed|finished)(?: (?:on|off|from) (?:my |the )?${LIST})?$`, "i"))) || (m = t.match(new RegExp(`^(?:check|tick|cross) (?:the )?(.{2,80}?) off(?: (?:of )?(?:my |the )?${LIST})?$`, "i"))) || (m = t.match(new RegExp(`^(?:(?:check|tick) off|cross (?:off|out)) (?:the )?(.{2,80}?)(?: (?:on|from) (?:my |the )?${LIST})?$`, "i")))) return vague(m[1]!) ? null : { what: "done", which: m[1]!, off: false };
  if ((m = t.match(new RegExp(`^(?:take|remove|delete|drop) (?:the )?(.{2,80}?) (?:off|from|off of) (?:my |the )?${LIST}$`, "i")))) return vague(m[1]!) ? null : { what: "done", which: m[1]!, off: true };
  return null;
}
const OWN = "(?!(?:to-? ?do|task|reminders?|play|check|wait|mailing|contact|guest|friends?|block|price|black|white|e-?mail|email|customer|agent|contacts?)\\b)([a-z][a-z'-]*(?: [a-z][a-z'-]*)?)", NAMED = `(?:my |the |our )${OWN} list`, SHOP = "(?:my |the |our )(groceries|shopping|grocery|shopping list)";
/** Two words with an "and" between them that are one thing. */
const PAIR = /^(?:mac(?:aroni)? and cheese|half and half|salt and (?:vinegar|pepper)\b.*|peanut butter and jelly\b.*|ham and cheese\b.*|fish and chips|bread and butter pickles|head and shoulders|arm and hammer\b.*|ben and jerry'?s\b.*|sweet and sour\b.*|oil and vinegar\b.*|chips and (?:salsa|dip)|cookies and cream\b.*|m and m'?s|q and a\b.*)$/i;
/** "Milk, eggs and bread" is three things, "mac and cheese" is one. Null: it could be either, or it is no thing. */
export function things(s: string): string[] | null {
  const t = s.trim().replace(/^(?:some|a few) /i, ""), bits = t.split(/\s*,\s*(?:and |& )?/).filter(Boolean), one = (x: string): string[] | null => { if (PAIR.test(x) || !/ (?:and|&) /i.test(x)) return [x]; const two = x.split(/ (?:and|&) /i); return two.length === 2 && (bits.length > 1 || two.every(w => w.split(" ").length < 3) && !two[0]!.includes(" ")) ? two : null; };
  const all = bits.map(one); if (all.some(x => !x) || !all.length) return null; const list = (all as string[][]).flat().map(x => x.replace(/^(?:some|a|an|the) /i, "").trim()).filter(Boolean); return list.length && list.length <= 30 && !list.some(x => vague(x) || x.length > 80) ? list.map(x => x[0]!.toUpperCase() + x.slice(1)) : null;
}
/** "Grocery", "the groceries", "Grocery list": all one name. */
export const listKey = (s: string) => s.toLowerCase().replace(/[^\p{L}\p{N} ]/gu, "").replace(/ ?\blist\b/g, "").trim().replace(/ies$/, "y").replace(/(?<=\w{3})s$/, "");
const vague = (s: string) => /^as$|^(?:this|that|it|these|those|them|everything|all|both|the (?:first|last|second) one)\b/i.test(s.trim());
/** Which of these they mean: every word that matters is in its name. Nothing when it could be two. */
export function named<T extends { title: string }>(which: string, all: T[]): T | null {
  const w = (s: string) => (s.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? []).map(x => x.length > 3 ? x.replace(/s$/, "") : x), skip = /^(?:my|the|a|an|with|for|to|of|and|appointment|meeting|event|thing|call|visit|session)$/, key = w(which).filter(x => !skip.test(x)), want = key.length ? key : w(which), hit = all.filter(x => { const t = w(x.title); return want.every(k => t.includes(k)); });
  const same = hit.filter(x => x.title.toLowerCase().trim() === which.toLowerCase().trim()), left = same.length ? same : hit; return left.length === 1 ? left[0]! : null;
}

/** One of their lists by its name: groceries, packing, gifts. Undefined: it is not about one. */
function lists(said: string): Agenda | null | undefined {
  const t = said.replace(/[.!?]+$/, "").replace(/’/g, "'").replace(/\s+/g, " ").trim().replace(POLITE, "").replace(/,? (?:please|for me)$/i, ""), ON = `(?:${NAMED}|${SHOP})`; let m: RegExpMatchArray | null; const name = (a?: string, b?: string) => (a ?? b)!.toLowerCase().replace(/ list$/, "").replace(/^groceries$/, "grocery");
  // List first. A singular item keeps its complete title, including its verb.
  const item = t.match(new RegExp("^" + NAMED + " needs (?:one more|another|a new) item: (.{2,80})$", "i"))
    ?? t.match(new RegExp("^for " + NAMED + ", (?:please )?add (.{2,80})$", "i"));
  if (item) {
    const title = item[2]!;
    if (vague(title) || /\b(?:and|when|every|today|tomorrow|tonight|at \d|in \d|don't|not|instead)\b|[,;!?]/i.test(title)) return null;
    return { what: "onlist", on: name(item[1]), titles: [title[0]!.toUpperCase() + title.slice(1)] };
  }
  const es = t.match(/^(?:apunta|agrega|añade) ([\p{L}-]{2,30}(?: [\p{L}-]{2,30}){0,2}) (?:en|a|bajo) (?:mi|la) lista (?:de|del) ([\p{L}-]{2,30})$/iu);
  if (es && !/\b(?:y|no|esto|eso|mañana|luego|hoy|todo)\b/i.test(es[1]!) && !/^(?:invitados|correo|clientes|contactos|amigos|bloqueados|precios)$/i.test(es[2]!)) {
    const title = es[1]!;
    return { what: "onlist", on: es[2]!.toLowerCase(), titles: [title[0]!.toUpperCase() + title.slice(1)] };
  }
  if ((m = t.match(new RegExp(`^(?:add|put|write|throw|stick) (.{2,160}?) (?:to|on|onto|in|down on) ${ON}$`, "i")))) {
    const on = name(m[2], m[3]);
    // Two short product descriptions on a supply list. Keep known single products intact.
    const pair = /^(?:shopping|grocery|stationery|office supplies|supplies|hardware)$/.test(on)
      && !PAIR.test(m[1]!) && /^[a-z-]+ [a-z-]+ (?:and|&) [a-z-]+ [a-z-]+$/i.test(m[1]!);
    const l = things(pair ? m[1]!.replace(/ (?:and|&) /i, ", ") : m[1]!);
    return l && !/\b(?:remind me|when i|tomorrow|tonight)\b/i.test(m[1]!) ? { what: "onlist", on, titles: l } : null;
  }
  if ((m = t.match(new RegExp(`^(?:what(?:'?s| is| do i have)(?: still| left)? on|show me|read(?: me)?|(?:read(?: back)?|show(?: me)?|list) (?:the )?(?:(?:unfinished|remaining|open) )?(?:items|tasks) (?:on|in)|tell me|check|go over|go through|open) ${ON}$`, "i")))) return /^open/i.test(t) ? null : { what: "list", on: name(m[1], m[2]) };
  if ((m = t.match(new RegExp(`^(?:(?:take|remove|delete|drop) (?:the )?(.{2,80}?) (?:off|from|off of)|(?:cross|check|tick) off (?:the )?(.{2,80}?) (?:from|on)|(?:cross|check|tick) (?:the )?(.{2,80}?) off(?: of)?(?: on)?) ${ON}$`, "i")))) { const which = (m[1] ?? m[2] ?? m[3])!; return vague(which) || / and |,/.test(which) ? null : { what: "done", which, off: true, on: name(m[4], m[5]) }; }
  return undefined;
}

/** `said`: as they said it, for the words that go on the list. */
export function agenda(u: string, said: string): Agenda | null {
  const s = u.replace(/,/g, "").replace(/ (?:please|for me)$/, "");
  if (new RegExp(`^(?:what(?:'?s| is| are)|read(?: me)?|show me|tell me|check|go over|go through) (?:still |left )?(?:on )?(?:my |the )(?:open )?${LIST}(?: (?:for )?today| right now| now)?$`).test(s) || /^what(?: else)? do i (?:still )?(?:have|need|got) (?:left )?to do(?: now| still)?$|^what(?:'?s| is) (?:still )?left to do$/.test(s)) return { what: "todos" };
  if (/^(?:what(?:'?s| is)|when(?:'?s| is)) (?:my )?next (?:meeting|appointment|event|class|call|thing)(?: (?:on|in) my (?:calendar|schedule))?$|^what(?:'?s| is) next (?:on|in) my (?:calendar|schedule)$/.test(s)) return { what: "next" };
  const add = said.replace(/[.!?]+$/, "").replace(/’/g, "'").trim().match(new RegExp(`^(?:(?:please|can you|could you|and|um+|uh+|okay|ok|hey)[, ]+)*(?:add|put|write|throw|stick) (.{2,120}?) (?:to|on|onto|in) (?:my |the )?${LIST}(?: (?:please|for me))?(?:[, ]+(?:and |then )*(?:(?:like|um|uh|just)[, ]+)*remind me(?: (?:about|of) (?:it|that|them))?[, ]*(.{2,60}))?$`, "i"));
  if (add) { const title = add[1]!.trim(); return /^(?:this|that|it|these|those|them|something|a|an|the|everything|all)\b(?: \w+)?$/i.test(title) || /\b(?:to|on) my \w+ list\b/i.test(title) ? null : { what: "add", title: title[0]!.toUpperCase() + title.slice(1), due: (add[2] ?? "").trim() }; }
  // "Remember to buy milk", "don't let me forget the dentist": a thing to do, not a fact to keep.
  const keep = said.replace(/[.!?]+$/, "").replace(/’/g, "'").trim().match(/^(?:(?:please|and|okay|ok|hey|oh)[, ]+)*(?:(?:don't(?: let me)? forget|remember|(?:i|i've) (?:need|have|got|gotta) (?:to )?remember|make sure (?:that )?i (?:remember|don't forget)) to (?!me\b)(.{2,120})|don't let me forget(?: about)? (?:the|my) (.{2,80}))$/i);
  // How Wingman should be, or what belongs into what it is making right now, is nothing for their list.
  if (keep && !/^(?:always|never|not|only|just|include|mention|add|put|write|answer|reply|respond|speak|talk|use|say|explain|show|sign|attach|be|keep|make it|ask|check with|do it)\b|\b(?:you|your|yourself|me|every time|whenever|from now on)\b/i.test((keep[1] ?? keep[2])!.trim())) { const title = (keep[1] ?? keep[2])!.trim(); return /^(?:do |get )?(?:this|that|it|these|those|them)\b(?: \w+)?$/i.test(title) ? null : { what: "add", title: title[0]!.toUpperCase() + title.slice(1), due: "" }; }
  const own = lists(said); if (own !== undefined) return own;
  const more = change(said); if (more) return more;
  const t = s.match(new RegExp(`^(.+?) (?:(?:for|over|during) )?(${WHEN})$`)), at = t ? dayWord(t[2]!) : null, core = t && at ? t[1]! : s, day = at && at.day !== "now" ? at : { ...at, day: "today" as const };
  if (FREE.test(core)) return at ? { what: "agenda", free: true, todo: false, ...day } : null;
  // "What do I have to do today" is about both, the calendar and the list.
  if (at && /^what(?: else)? do i (?:still )?(?:have|need|got) to do$/.test(core)) return { what: "agenda", free: false, todo: true, ...day };
  return CORE.some(re => re.test(core)) && (at || /\b(?:calendar|schedule|agenda|my day|meetings|appointments|plans)\b/.test(core)) ? { what: "agenda", free: false, todo: false, ...day } : null;
}

export interface Entry { id?: string; title: string; start: string; end?: string; place?: string; allDay?: boolean }
export interface Todo { id?: string; title: string; due?: string; allDay?: boolean; list?: string }
const parts = (t: number, tz: string) => { const p = Object.fromEntries(new Intl.DateTimeFormat("en-CA", { timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit", weekday: "long" }).formatToParts(t).map(x => [x.type, x.value])); return { y: Number(p.year), m: Number(p.month), d: Number(p.day), name: p.weekday!, wd: ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"].indexOf(p.weekday!), key: `${p.year}-${p.month}-${p.day}` }; };
const at = (now: number, tz: string, days: number, hour: number) => { const n = parts(now, tz), x = new Date(Date.UTC(n.y, n.m - 1, n.d + days + Math.floor(hour / 24))); return moment(x.getUTCFullYear(), x.getUTCMonth() + 1, x.getUTCDate(), hour % 24, 0, tz); };
const HOURS = { morning: [5, 12], afternoon: [12, 18], evening: [17, 24], night: [18, 28] } as const;
/** From when to when, and what to call it. */
export function span(w: When, now: number, tz: string): { from: number; to: number; name: string } {
  const n = parts(now, tz), week = w.day === "week", days = typeof w.day === "number" ? (w.day - n.wd + 7) % 7 : w.day === "tomorrow" ? 1 : w.day === "weekend" ? (n.wd === 0 ? 0 : 6 - n.wd) : 0, [a, b] = w.part ? HOURS[w.part] : [0, week ? 7 * 24 : w.day === "weekend" && n.wd !== 0 ? 48 : 24];
  const from = at(now, tz, days, a), to = at(now, tz, days, b), name = w.day === "tomorrow" ? `tomorrow${w.part ? ` ${w.part}` : ""}` : week ? "in the next seven days" : w.day === "weekend" ? "this weekend" : days === 0 ? w.part === "night" ? "tonight" : w.part ? `this ${w.part}` : "today" : `on ${parts(from, tz).name}${w.part ? ` ${w.part}` : ""}`;
  return { from: Math.max(from, week || days ? from : Math.min(now, to)), to, name };
}
const NUMBER = ["Nothing", "One thing", "Two things", "Three things", "Four things", "Five things", "Six things", "Seven things", "Eight things", "Nine things", "Ten things"], many = (n: number) => NUMBER[n] ?? `${n} things`;
const list = (l: string[]) => l.length < 2 ? l.join("") : `${l.slice(0, -1).join(", ")} and ${l.at(-1)}`;
const short = (s: string, n = 70) => { const t = s.replace(/\s+/g, " ").trim(); return t.length > n ? `${t.slice(0, n - 1).replace(/\s+\S*$/, "")}…` : t || "something without a name"; };
const time = (iso: string, tz: string) => new Date(iso).toLocaleTimeString("en-US", { timeZone: tz, hour: "numeric", minute: "2-digit" }).replace(":00", "").replace(/\s/g, " ").replace(/^12 PM$/, "noon");
const whole = (e: Entry) => !!e.allDay || !/T/.test(e.start);

export function tellAgenda(ask: Agenda & { what: "agenda" }, all: Entry[], s: { from: number; to: number; name: string }, tz: string, now: number, todos: Todo[] | null = null): { say: string; rows?: string[][] } {
  const day = (e: Entry) => /T/.test(e.start) ? parts(Date.parse(e.start), tz).key : e.start.slice(0, 10), more = s.to - s.from > 26 * 3_600_000, end = (e: Entry) => e.end ? Date.parse(e.end) : Date.parse(e.start) + 1;
  const last = (e: Entry) => !e.end ? day(e) : /T/.test(e.end) ? parts(Date.parse(e.end) - 1, tz).key : new Date(Date.parse(e.end) - 1).toISOString().slice(0, 10);
  const there = all.filter(e => whole(e) ? day(e) <= parts(more ? s.to - 1 : s.from, tz).key && last(e) >= parts(s.from, tz).key : Date.parse(e.start) < s.to && end(e) > s.from).sort((a, b) => Number(whole(b)) - Number(whole(a)) || Date.parse(a.start) - Date.parse(b.start)), timed = there.filter(e => !whole(e));
  const dayOf = (e: Entry) => more ? ` ${parts(Date.parse(/T/.test(e.start) ? e.start : `${e.start.slice(0, 10)}T12:00:00Z`), tz).name}` : "", one = (e: Entry) => `${short(e.title)}${whole(e) ? more ? ` on${dayOf(e)}` : " all day" : `${dayOf(e) ? ` on${dayOf(e)}` : ""} at ${time(e.start, tz)}`}`;
  const left = todos?.length ? ` On your list: ${list(todos.slice(0, 3).map(t => short(t.title, 50)))}${todos.length > 3 ? `, and ${todos.length - 3} more` : ""}.` : todos ? " Your list is empty." : "";
  if (ask.free) { if (!timed.length) return { say: `Yes, ${there.length ? `only ${short(there[0]!.title)}, all day` : `nothing in your calendar ${s.name}`}.` }; return { say: `Not all of it. ${timed.slice(0, 3).map(e => `${short(e.title)}${dayOf(e) ? ` on${dayOf(e)}` : ""} from ${time(e.start, tz)}${e.end ? ` to ${time(e.end, tz)}` : ""}`).join(", ").replace(/^./, c => c.toUpperCase())}${timed.length > 3 ? `, and ${timed.length - 3} more` : ""}.` }; }
  if (!there.length) return { say: `Nothing in your calendar ${s.name}.${left}` };
  const rows = there.length > 1 ? there.map(e => [whole(e) ? `${more ? `${dayOf(e).trim()}, ` : ""}all day` : `${more ? `${dayOf(e).trim()}, ` : ""}${time(e.start, tz)}`, short(e.title, 100) + (e.place ? `, ${short(e.place, 40)}` : "")]) : undefined;
  if (there.length <= 3) return { say: `${many(there.length)} ${s.name}: ${list(there.map(one))}${there.length === 1 && there[0]!.place ? `, ${short(there[0]!.place!, 50)}` : ""}.${left}`, rows: there.length > 2 ? rows : undefined };
  const first = timed.find(e => Date.parse(e.start) >= now) ?? timed[0]; return { say: `${many(there.length)} ${s.name}.${first ? ` ${timed[0] === first ? "The first is" : "Next is"} ${one(first)}${timed.at(-1) !== first ? `, the last ${one(timed.at(-1)!)}` : ""}.` : ""}${left}`, rows };
}
export function tellNext(all: Entry[], tz: string, now: number): string {
  const e = all.filter(x => !whole(x) && Date.parse(x.start) > now).sort((a, b) => Date.parse(a.start) - Date.parse(b.start))[0]; if (!e) return "Nothing in the next seven days."; const t = Date.parse(e.start), min = Math.round((t - now) / 60_000), a = parts(t, tz), n = parts(now, tz), tomorrow = parts(now + 86_400_000, tz).key;
  return `${short(e.title)}${min < 60 ? ` in ${min} minute${min === 1 ? "" : "s"}` : ` ${a.key === n.key ? "today" : a.key === tomorrow ? "tomorrow" : `on ${a.name}`} at ${time(e.start, tz)}`}${e.place ? `, ${short(e.place, 50)}` : ""}.`;
}
/** "Grocery" is one of their lists, or none of them. */
export const onList = (all: Todo[], name: string) => { const k = listKey(name); return all.filter(t => t.list && listKey(t.list) === k); };
export function tellList(name: string, all: Todo[]): string {
  const on = onList(all, name), n = name[0]!.toUpperCase() + name.slice(1); if (!on.length) return `Nothing is on your ${name} list.`;
  return on.length === 1 ? `Only ${short(on[0]!.title)}.` : `${n} list: ${list([...on.slice(0, 12).map(t => short(t.title, 50)), ...(on.length > 12 ? [`${on.length - 12} more`] : [])])}.`;
}
/** What is late or for today comes first. */
export function tellTodos(todos: Todo[], tz: string, now: number): { say: string; rows?: string[][] } {
  if (!todos.length) return { say: "Your list is empty." }; const today = parts(now, tz).key, key = (t: Todo) => t.due ? parts(Date.parse(t.due), tz).key : "9", soon = todos.filter(t => key(t) <= today), first = (soon.length && todos.length > 3 ? soon : todos).slice(0, 3), word = (t: Todo) => !t.due ? "" : key(t) < today ? "late" : key(t) === today ? t.allDay ? "today" : time(t.due, tz) : parts(Date.parse(t.due), tz).name;
  // Three or fewer are said with their day. "At noon" alone would be today.
  const later = (t: Todo) => { const k = key(t); if (todos.length > 3 || !t.due || k <= today) return ""; const at = Date.parse(t.due), day = k === parts(now + 86_400_000, tz).key ? "tomorrow" : at - now < 6 * 86_400_000 ? `on ${parts(at, tz).name}` : `on ${new Date(at).toLocaleDateString("en-US", { timeZone: tz, month: "long", day: "numeric" })}`; return ` ${day}${t.allDay ? "" : ` at ${time(t.due, tz)}`}`; };
  const rows = todos.length > 3 ? todos.slice(0, 20).map(t => [short(t.title, 100), word(t)]) : undefined, names = list(first.map(t => `${short(t.title, 60)}${soon.length && t.due && !t.allDay && key(t) === today ? ` at ${time(t.due, tz)}` : later(t)}`));
  return { say: todos.length <= 3 ? `${many(todos.length)}: ${names}.` : soon.length ? `${many(todos.length)}, ${soon.length === 1 ? "one" : soon.length} for today: ${names}${soon.length > 3 ? ", and more" : ""}.` : `${many(todos.length)}. First ${names}.`, rows };
}
