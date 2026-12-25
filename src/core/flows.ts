// Automations: "when this happens, do these steps". What one looks like, what has to hold before it is kept, and the engine that runs it.
// Nothing here knows an AI, a mailbox or a network: what a step does is asked of a World (src/brain/flow-steps.ts), so all of it can be tried
// without one. Three things are promised here and nowhere else:
//   - Every run is written down step by step. After a restart it goes on where it was, and what already changed something is not done twice.
//   - What came from outside (a mail, a web page, a form) carries a mark through every variable. It becomes text in a prompt, a mail or a table;
//     a command line, a host, a recipient's yes, an agent's name are always the words of the automation itself.
//   - What an automation may reach is worked out from its steps, shown in words, and checked again at the moment it happens.
import { createHash } from "node:crypto";
import { z } from "zod";
import type { DB } from "./db.js";
import { asData, scan } from "./firewall.js";
import { formula } from "./minis.js";
import { redact } from "./redact.js";
import { nextOf } from "./schedule.js";
import { hours, sayHours } from "./steer.js";
import { duration, moment } from "./when.js";

// ---------- what one looks like ----------
const words = (n: number) => z.string().trim().min(1).max(n), slug = z.string().trim().min(1).max(60), text = (n: number) => z.string().max(n);
export const NAME = /^[a-z][a-z0-9_]{0,23}$/;
const name = z.string().regex(NAME, "a name is a short word in small letters"), vals = z.record(z.string().min(1).max(60), z.union([text(4000), z.number(), z.boolean()])).refine(r => Object.keys(r).length > 0 && Object.keys(r).length <= 30, "1 to 30 of them");
export const On = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("time"), at: words(200) }).strict(),
  z.object({ kind: z.literal("webhook"), signed: z.boolean().default(false) }).strict(),
  z.object({ kind: z.literal("mail"), from: words(100).optional(), subject: words(100).optional(), what: words(200).optional() }).strict(),
  z.object({ kind: z.literal("meeting"), minutes: z.number().int().min(1).max(1440).default(15), what: words(80).optional() }).strict(),
  z.object({ kind: z.literal("file"), name: words(100).optional(), agent: slug.optional(), changed: z.boolean().default(false) }).strict(),
  z.object({ kind: z.literal("number"), app: slug, sum: words(200) }).strict(),
  z.object({ kind: z.literal("agent"), agent: slug }).strict(),
  z.object({ kind: z.literal("flow"), flow: z.union([z.number().int().positive(), slug]), how: z.enum(["done", "failed", "any"]).default("done") }).strict(),
  z.object({ kind: z.literal("event"), what: z.enum(["entry", "row", "notes"]), of: slug.optional() }).strict(),
  z.object({ kind: z.literal("hand"), asks: z.array(z.object({ name, label: words(60) }).strict()).max(6).optional() }).strict(),
]);
export type On = z.infer<typeof On>;
const every = { name: name.optional(), tries: z.number().int().min(1).max(6).optional(), limit: z.number().int().min(1).max(86_400).optional(), fail: z.enum(["stop", "go on", "tell"]).optional() }, st = <T extends z.ZodRawShape>(o: T) => z.object({ ...o, ...every }).strict();
type Every = { name?: string; tries?: number; limit?: number; fail?: "stop" | "go on" | "tell" };
const Leaf = [
  st({ do: z.literal("ask"), text: words(6000), gives: z.record(z.string().regex(NAME), words(120)).refine(r => Object.keys(r).length <= 12, "at most 12").optional() }),
  st({ do: z.literal("agent"), agent: slug.optional(), text: words(6000), file: words(120).optional() }),
  st({ do: z.literal("mail"), to: text(600).optional(), subject: text(300).optional(), text: words(20_000), send: z.boolean().optional() }),
  st({ do: z.literal("doc"), file: words(120), text: words(60_000).optional(), /** A whole table as a spreadsheet, in place of a text. */ app: slug.optional(), agent: slug.optional(), table: words(40).optional(), how: z.enum(["new", "add", "over"]).default("new") }),
  st({ do: z.literal("call"), url: words(2000), way: z.enum(["GET", "POST", "PUT", "PATCH", "DELETE"]).default("GET"), headers: z.record(z.string().regex(/^[A-Za-z][A-Za-z0-9-]{0,60}$/), text(1000)).optional(), body: z.union([text(20_000), z.record(z.string(), z.unknown())]).optional(), key: z.object({ name: words(60), header: z.string().regex(/^[A-Za-z][A-Za-z0-9-]{0,60}$/).optional() }).strict().optional() }),
  st({ do: z.literal("copy"), title: text(80).optional(), text: words(12_000) }),
  st({ do: z.literal("code"), agent: slug, run: words(8000), with: vals.optional() }),
  st({ do: z.literal("table"), way: z.enum(["add", "read"]).default("add"), app: slug.optional(), agent: slug.optional(), table: words(40).optional(), row: vals.optional(), find: text(200).optional(), last: z.number().int().min(1).max(500).optional() }),
  st({ do: z.literal("get"), what: z.enum(["day", "mail", "agents", "reminders", "weather"]), days: z.number().int().min(1).max(31).optional() }),
  st({ do: z.literal("tell"), title: text(90).optional(), text: words(2000), now: z.boolean().optional() }),
  st({ do: z.literal("set"), values: vals }),
  st({ do: z.literal("wait"), for: words(60).optional(), until: words(120).optional(), early: words(60).optional() }),
  st({ do: z.literal("approve"), ask: words(300), text: text(2000).optional(), within: words(60).default("1 day"), no: z.enum(["stop", "go on"]).default("stop") }),
  st({ do: z.literal("run"), flow: z.union([z.number().int().positive(), slug]), with: vals.optional() }),
] as const;
export type LeafStep = z.infer<(typeof Leaf)[number]>;
export type IfStep = Every & { do: "if"; if: string; then: Step[]; else?: Step[] };
export type EachStep = Every & { do: "each"; of: string; most?: number; steps: Step[] };
export type Step = LeafStep | IfStep | EachStep;
export const Step: z.ZodType<Step> = z.lazy(() => z.discriminatedUnion("do", [...Leaf,
  st({ do: z.literal("if"), if: words(400), then: z.array(Step).max(20), else: z.array(Step).max(20).optional() }),
  st({ do: z.literal("each"), of: words(200), most: z.number().int().min(1).max(100).optional(), steps: z.array(Step).min(1).max(20) }),
])) as any;
export type Kind = Step["do"]; export type Of<K extends LeafStep["do"]> = Extract<LeafStep, { do: K }>;
export const FlowSpec = z.object({
  title: words(60), on: On, steps: z.array(Step).min(1).max(40),
  /** At most so many runs a day. */ most: z.number().int().min(1).max(2000).default(100),
  /** Several at the same time. Left out: not for a schedule and a number, else yes. */ several: z.boolean().optional(),
  /** It is paused after so many failures in a row. */ stops: z.number().int().min(1).max(20).default(3),
}).strict();
export type FlowSpec = z.infer<typeof FlowSpec>;

/** How one is described, for the models that make them. */
export const HOW_FLOWS = `{"title": a few words, "on": what starts it, "steps": [...], "most"?: runs a day (100), "several"?: true to let runs overlap}
on, one of: {"kind":"time","at":"weekdays 07:30"} (also "daily 08:00", "weekly mon 09:00", "every 2h", or five cron fields; their own time zone) | {"kind":"mail","what":"an invoice"} (which mail in plain words; or from / subject: words that have to be in it, which costs no AI) | {"kind":"meeting","minutes":15,"what"?:words in its title} | {"kind":"webhook","signed"?:true} (gets an address of its own) | {"kind":"file","name"?:"*.pdf"} (a new file with their files; with "agent": a file in that agent's folder, "changed":true also when one changes) | {"kind":"number","app":small app,"sum":"sum(profit) >= 500"} | {"kind":"agent","agent":name} (it is done) | {"kind":"flow","flow":title,"how":"done"|"failed"|"any"} | {"kind":"event","what":"entry"} (somebody left an entry on a page of theirs that is online; "of": the page) | {"kind":"event","what":"row"} (a new entry in a small app; "of": the app) | {"kind":"event","what":"notes"} (the notes of a meeting are ready) | {"kind":"hand","asks"?:[{"name":"topic","label":"About what?"}]} (only when they press or say it).
steps, each {"do":…, "name"?: a short word to use its result by}:
ask {text, gives?:{"amount":"the total as a number"}}: one quick AI answer, result .text, with gives one field each. agent {agent?, text, file?:"{{start.id}}"}: an agent does a whole job and the automation waits for what it says (.text); it tells them itself when it is done. mail {text, to?, subject?, send?}: a DRAFT, never sent; without to it answers the mail that started it; send:true asks them each time. doc {file:"Week {{today.date}}.md", text, how:"new"|"add"|"over"}; a whole table as a spreadsheet: {file:"Sales {{today.date}}.csv", app} or {file, agent, table}. call {url:"https://…", way?, headers?, body?, key?:{"name":a key they keep under Logins,"header"?}}: result .text .json .status; a page comes as its words. copy {text, title?}: ready to copy. code {agent, run, with?:{"NAME":"{{…}}"}}: a command in that agent's own folder; values go in only through with, as "$NAME"; result .text. table {way:"add",app,row} or {way:"add",agent,table,row}; {way:"read",…,find?,last?}: result .rows .text .count. get {what:"day"|"mail"|"agents"|"reminders"|"weather",days?}: their calendar, mails that need an answer, what their agents did, … result .text .count. tell {text, title?}. set {values:{"x":"…","sum":"= start.body.a * 2"}}: used as {{set.x}}. if {if:"price.amount < 100 && !empty(before.price.text)", then:[…], else?:[…]}. each {of:"read.rows", steps:[…], most?}: inside it {{item.…}}. wait {for:"2 hours"} or {until:"{{bill.due}}", early?:"3 days"} (a date they or a step gave). approve {ask:"Post this?", text?, within:"1 day"}: they say yes or no. run {flow:title, with?}.
Any step also: tries (1-6), limit (seconds), fail:"stop"|"go on"|"tell".
Variables {{start.…}} (what started it: mail has from, name, subject, text; meeting title, start, place; file id, name, text; webhook body.…, text; entry and row entry.…; agent and flow text; notes title, text; hand what was asked), {{name.text}}, {{today.date}} {{today.day}}, {{before.name.text}} (the same step in the last run that went well), {{item.…}}. Filters: {{x | short 200}}, line, or "none", lower, upper, list, date, time, round 2, json. Conditions: == != < > && || ! and contains(a,"b"), starts(a,"b"), empty(a), length(a), days(a,b), today().
Keys and passwords never go into it. Use only agents, apps and automations that are there.`;

// ---------- times ----------
const DAYS = ["sun", "mon", "tue", "wed", "thu", "fri", "sat"], MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"], DAY = 86_400_000, two = (n: number) => String(n).padStart(2, "0");
interface Cron { mi: number[]; h: number[]; d: number[]; mo: number[]; wd: number[]; /** Any day of the month, any day of the week. */ anyD: boolean; anyWd: boolean }
/** Five fields: minute, hour, day of the month, month, day of the week. Null: that is not one. */
export function cron(src: string): Cron | null {
  const f = src.trim().toLowerCase().split(/\s+/); if (f.length !== 5 || !f.every(x => /^[\d*,/a-z-]+$/.test(x))) return null;
  const one = (s: string, lo: number, hi: number, names: string[] = [], from = 0): number[] | null => {
    const out = new Set<number>(), num = (x: string) => /^\d+$/.test(x) ? Number(x) : names.includes(x) ? names.indexOf(x) + from : NaN;
    for (const p of s.split(",")) { const m = p.match(/^(\*|[\da-z]+)(?:-([\da-z]+))?(?:\/(\d+))?$/); if (!m) return null; const a = m[1] === "*" ? lo : num(m[1]!), b = m[2] ? num(m[2]) : m[1] === "*" || m[3] ? hi : a, step = m[3] ? Number(m[3]) : 1; if (!(a >= lo && b <= hi && a <= b && step >= 1)) return null; for (let i = a; i <= b; i += step) out.add(i); }
    return [...out].sort((a, b) => a - b);
  };
  const mi = one(f[0]!, 0, 59), h = one(f[1]!, 0, 23), d = one(f[2]!, 1, 31), mo = one(f[3]!, 1, 12, MONTHS, 1), wd = one(f[4]!, 0, 7, DAYS); if (!mi || !h || !d || !mo || !wd) return null;
  return { mi, h, d, mo, wd: [...new Set(wd.map(x => x % 7))].sort(), anyD: f[2]!.startsWith("*"), anyWd: f[4]!.startsWith("*") };
}
const localDay = (at: number, tz: string) => { const p = Object.fromEntries(new Intl.DateTimeFormat("en-US", { timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(at).map(x => [x.type, x.value])); return { y: +p.year!, mo: +p.month!, d: +p.day! }; };
function cronNext(c: Cron, from: number, tz: string): number {
  const n = localDay(from, tz);
  for (let i = 0; i < 366 * 5; i++) {
    const day = new Date(Date.UTC(n.y, n.mo - 1, n.d + i)), d = day.getUTCDate(), mo = day.getUTCMonth() + 1, inD = c.d.includes(d), inWd = c.wd.includes(day.getUTCDay());
    // When both days are named either one counts, as cron has always done it.
    if (!c.mo.includes(mo) || !(c.anyD ? inWd : c.anyWd ? inD : inD || inWd)) continue;
    for (const h of c.h) for (const mi of c.mi) { const at = moment(day.getUTCFullYear(), mo, d, h, mi, tz); if (at > from) return at; }
  }
  return 8.64e15;
}
const PLAIN = /^(?:(?:daily|weekdays|weekly (?:sun|mon|tue|wed|thu|fri|sat)) \d\d?:\d\d|every \d+ ?(?:m|min|h|hr|d))$/i;
/** Hours however they were written, in one of the two ways they are kept. Throws in plain words. */
export function timeOf(said: string, tz = "America/New_York"): string {
  const s = said.trim().replace(/\s+/g, " "), c = cron(s), all = s.split(",").map(x => x.trim().toLowerCase()); let out: string;
  if (c) out = s.toLowerCase(); else if (all.every(x => PLAIN.test(x))) out = all.join(", "); else { const h = hours(s); if (!h) throw new Error(`I don't know when “${s}” is. Say it like “every weekday at 7:30”, “every Monday at 9”, “every 2 hours”, or with five cron fields.`); out = h; }
  for (let at = Date.now(), i = 0; i < 4; i++) { const n = nextTime(out, at, tz); if (i && n - at < 5 * 60_000 - 1000) throw new Error("Every five minutes is the most often it can run by itself."); at = n; } return out;
}
export const nextTime = (at: string, from: number, tz: string): number => { const c = cron(at); return c ? cronNext(c, from, tz) : nextOf(at, from, tz); };
const clock = (h: number, m: number) => !m && h === 12 ? "noon" : !m && !h ? "midnight" : `${h % 12 || 12}${m ? `:${two(m)}` : ""} ${h < 12 ? "AM" : "PM"}`, and = (l: string[]) => l.length < 2 ? l.join("") : `${l.slice(0, -1).join(", ")} and ${l.at(-1)}`;
/** "every weekday at 7:30 AM", "on the 1st of the month at 9 AM". */
export function sayTime(at: string): string {
  const c = cron(at); if (!c) return sayHours(at); const long = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"], step = (l: number[]) => l.length > 1 && l[0] === 0 && l.every((x, i) => x === i * l[1]!) ? l[1]! : 0, nth = (n: number) => `${n}${n % 10 === 1 && n !== 11 ? "st" : n % 10 === 2 && n !== 12 ? "nd" : n % 10 === 3 && n !== 13 ? "rd" : "th"}`;
  const time = c.h.length * c.mi.length <= 6 ? `at ${and(c.h.flatMap(h => c.mi.map(m => clock(h, m))))}` : `every ${step(c.mi) ? `${step(c.mi)} minutes` : c.mi.length === 1 ? step(c.h) > 1 ? `${step(c.h)} hours` : c.h.length === 24 ? "hour" : "hour" : `hour at ${and(c.mi.map(m => `:${two(m)}`))}`}${c.h.length < 24 && !step(c.h) ? ` from ${clock(c.h[0]!, 0)} to ${clock(c.h.at(-1)!, 0)}` : ""}`;
  const wd = c.wd.join() === "1,2,3,4,5" ? "every weekday" : c.wd.length === 7 ? "" : `every ${and(c.wd.map(x => long[x]!))}`, d = c.anyD ? "" : `on the ${and(c.d.map(nth))}${c.mo.length === 12 ? " of the month" : ""}`, mo = c.mo.length === 12 ? "" : `in ${and(c.mo.map(m => new Date(Date.UTC(2024, m - 1, 1)).toLocaleString("en-US", { month: "long", timeZone: "UTC" })))}`;
  const days = [c.anyWd ? "" : wd, d].filter(Boolean).join(" and "); return [days || (/^at/.test(time) ? "every day" : ""), mo, time].filter(Boolean).join(" ");
}

// ---------- variables ----------
/** 0: their own words, or made here. 1: from outside. 2: from outside, and it reads like orders to an assistant. */
export type Mark = 0 | 1 | 2;
export interface Val { v: unknown; mark: Mark; /** Nothing private is in it, so any AI may read it. */ open?: boolean; /** Made up for a test. */ sample?: boolean }
export type Scope = Map<string, Val>;
export interface Filled { text: string; mark: Mark; open: boolean; sample: boolean }
type Part = string | { path: string; filters: [string, string][] };
const FILTERS = new Set(["short", "line", "or", "lower", "upper", "trim", "list", "date", "time", "round", "json", "first"]), CUT = 20_000;
/** A text with its {{…}} taken apart. Throws in plain words. */
export function partsOf(t: string): Part[] {
  const out: Part[] = []; let i = 0;
  for (const m of t.matchAll(/\{\{([^{}]*)\}\}/g)) {
    if (m.index > i) out.push(t.slice(i, m.index)); i = m.index + m[0].length; const [path, ...fs] = (m[1]!.match(/(?:"[^"]*"|[^|"])+/g) ?? [""]).map(x => x.trim());
    if (!/^[a-z][\w]*(?:\.[\w-]+)*$/i.test(path!)) throw new Error(`“${m[0]}” can't be read. A variable looks like {{start.subject}}.`);
    out.push({ path: path!, filters: fs.map(f => { const x = f.match(/^([a-z]+)(?: +(?:"([^"]*)"|(\S+)))?$/i); if (!x || !FILTERS.has(x[1]!)) throw new Error(`“${m[0]}”: there is no “${f.split(" ")[0]}”. There are ${[...FILTERS].join(", ")}.`); return [x[1]!, x[2] ?? x[3] ?? ""]; }) });
  }
  if (i < t.length) out.push(t.slice(i)); if (out.some(p => typeof p === "string" && /\{\{|\}\}/.test(p))) throw new Error(`There is a {{ without its }} in “${t.slice(0, 60)}”.`); return out;
}
/** Only what a value has itself: no names that every object carries. */
export function dig(v: unknown, path: string[]): unknown { for (const k of path) { if (v === null || v === undefined) return undefined; if (typeof v !== "object") { if (k === "text") continue; return undefined; } if (!Object.hasOwn(v, k)) return undefined; v = (v as any)[k]; } return v; }
export function look(s: Scope, path: string): Val { const [root, ...rest] = path.split("."), b = s.get(root!); return b ? { ...b, v: dig(b.v, rest) } : { v: undefined, mark: 0, open: true }; }
/** A value as words: rows as lines, a result as what it says. */
export function sayVal(v: unknown): string {
  if (v === null || v === undefined) return ""; if (typeof v !== "object") return String(v); if (Array.isArray(v)) return v.map(x => x && typeof x === "object" ? Object.entries(x).filter(([k]) => k !== "id").map(([k, y]) => `${k}: ${sayVal(y)}`).join(", ") : String(x)).join("\n");
  return typeof (v as any).text === "string" ? (v as any).text : JSON.stringify(v);
}
const short = (s: string, n: number) => s.length > n ? `${s.slice(0, n - 1).replace(/\s+\S*$/, "")}…` : s;
function filter(v: unknown, [f, arg]: [string, string], tz: string): unknown {
  const s = sayVal(v);
  switch (f) {
    case "short": return short(s.trim(), Math.max(2, Number(arg) || 200)); case "line": return s.replace(/\s+/g, " ").trim(); case "lower": return s.toLowerCase(); case "upper": return s.toUpperCase(); case "trim": return s.trim(); case "or": return s.trim() ? v : arg;
    case "first": return Array.isArray(v) ? v[0] : s.split("\n").find(l => l.trim()) ?? ""; case "list": return (Array.isArray(v) ? v.map(x => sayVal(x)) : s.split("\n")).filter(l => l.trim()).map(l => `- ${l.replace(/^\s*[-*•] /, "").replace(/\s+/g, " ").trim()}`).join("\n"); case "json": return JSON.stringify(v ?? null);
    case "round": { const n = Number(s.replace(/[^0-9.-]/g, "")), p = 10 ** Math.min(6, Math.max(0, Number(arg) || 0)); return Number.isFinite(n) ? Math.round(n * p) / p : ""; }
    case "date": case "time": { const at = typeof v === "number" ? v : Date.parse(s); return Number.isFinite(at) ? new Date(at).toLocaleString("en-US", { timeZone: /^\d{4}-\d\d-\d\d$/.test(s) ? "UTC" : tz, ...(f === "date" ? { weekday: "short", month: "short", day: "numeric" } : { hour: "numeric", minute: "2-digit" }) }) : s; }
    default: return v;
  }
}
/** Puts the values into a text. plain: as they are. url: made safe for an address. prompt: what is from outside stands apart, wrapped and scanned, and the text only names it. */
export function fill(t: string, s: Scope, how: "plain" | "url" | "prompt" = "plain", tz = "America/New_York"): Filled {
  const out: Filled = { text: "", mark: 0, open: true, sample: false }, data = new Map<string, { n: number; body: string }>(); let room = 60_000;
  for (const p of partsOf(t)) {
    if (typeof p === "string") { out.text += p; continue; } const x = look(s, p.path), v = p.filters.reduce((v, f) => filter(v, f, tz), x.v), say = sayVal(v).slice(0, CUT);
    out.mark = Math.max(out.mark, x.mark) as Mark; out.open &&= !!x.open || !say; out.sample ||= !!x.sample;
    if (how !== "prompt" || !x.mark) { out.text += how === "url" ? encodeURIComponent(say) : say; continue; }
    const key = `${p.path}|${p.filters.flat().join()}`; let d = data.get(key); if (!d) { d = { n: data.size + 1, body: asData(p.path, say.slice(0, Math.max(0, room)) || "(nothing)").text }; room -= say.length; data.set(key, d); } out.text += `[data ${d.n}: ${p.path}]`;
  }
  if (data.size) out.text += `\n\n${[...data.values()].map(d => `Data ${d.n}:\n${d.body}`).join("\n\n")}`; return out;
}
/** A condition or a sum in the small language of minis.ts, over variables. `run` works it out, `paths` are the ones it looks at. */
export function sum(src: string): { paths: string[]; run: (s: Scope, today?: string) => { v: string | number | boolean; sample: boolean; mark: Mark; open: boolean } } {
  const paths: string[] = [], FN = /^(?:contains|starts|empty|length|round|abs|min|max|today|days|month)$/;
  const plain = src.replace(/"[^"]*"|'[^']*'|[A-Za-z_][\w]*(?:\.\w+)*(\s*\()?/g, (m, fn) => { if (/^["']/.test(m)) return m; if (fn) { const f = m.replace(/\s*\($/, ""); if (!FN.test(f)) throw new Error(`“${src}”: there is no ${f}(). There are contains, starts, empty, length, round, abs, min, max, today, days and month.`); return m; }
    if (m === "true" || m === "false") return m; if (/^and$/i.test(m)) return "&&"; if (/^or$/i.test(m)) return "||"; if (/^not$/i.test(m)) return "!"; let i = paths.indexOf(m); if (i < 0) i = paths.push(m) - 1; return `v${i}`; });
  let f: ReturnType<typeof formula>; try { f = formula(plain, new Set(paths.map((_, i) => `v${i}`)), false); } catch (e: any) { throw new Error(e.message.replaceAll(plain, src).replace(/\bv(\d+)\b/g, (_: string, i: string) => paths[Number(i)] ?? _)); }
  return { paths, run: (s, today = new Date().toISOString().slice(0, 10)) => { const l = paths.map(p => look(s, p)); return { v: f({ field: k => { const v = l[Number(k.slice(1))]!.v; return typeof v === "number" || typeof v === "boolean" ? v : sayVal(v).slice(0, CUT); }, today }), sample: l.some(x => x.sample), mark: Math.max(0, ...l.map(x => x.mark)) as Mark, open: l.every(x => x.open) }; } };
}
export const yes = (v: unknown) => typeof v === "string" ? v !== "" && v !== "false" : !!v;
const HIDE = "(?:[\\w.-]*[_.-])?(?:pass(?:word|code|phrase)?|secret|token|api[_-]?key|cvc|cvv|otp|pin|authorization)", HIDDEN = new RegExp(`^${HIDE}$`, "i"), INTEXT = new RegExp(`("${HIDE}"\\s*:\\s*)("(?:[^"\\\\]|\\\\.)*"?|-?\\d+)`, "gi");
/** Everything that is written down or shown goes through this: no keys, no codes, nothing endless. A field with such a name goes too, also inside of a text. */
export function clean(v: unknown, cut = CUT, deep = 0): any {
  if (typeof v === "string") return redact((v.length > cut ? `${v.slice(0, cut)}…` : v).replace(INTEXT, '$1"[redacted]"')); if (v === null || typeof v === "boolean" || typeof v === "number" && Number.isFinite(v)) return v; if (typeof v !== "object" || deep > 8) return null;
  if (Array.isArray(v)) return v.slice(0, 500).map(x => clean(x, cut, deep + 1)); return Object.fromEntries(Object.entries(v as object).slice(0, 200).filter(([k]) => !/^(?:__proto__|constructor|prototype)$/.test(k)).map(([k, x]) => [k.slice(0, 80), HIDDEN.test(k) && x !== null && typeof x !== "object" ? "[redacted]" : clean(x, cut, deep + 1)]));
}

// ---------- what has to hold before one is kept ----------
/** What each step leaves behind. "*": anything may be in it. */
export const GIVES: Record<Kind, string[]> = { ask: ["text"], agent: ["text", "agent"], mail: ["text", "to", "subject", "sent"], doc: ["id", "file", "text"], call: ["text", "json", "status", "ok"], copy: ["text"], code: ["text", "code"], table: ["rows", "text", "count", "id", "entry"], get: ["text", "count", "items", "known"], tell: ["text"], set: [], if: ["yes"], each: ["text", "count"], wait: ["at"], approve: ["yes", "how"], run: ["text", "state"] };
export const COMES: Record<On["kind"], string[] | "*"> = { time: ["at", "late"], webhook: ["body", "text"], mail: ["from", "name", "address", "subject", "text", "thread", "id", "at"], meeting: ["title", "start", "place", "minutes", "text"], file: ["id", "name", "size", "from", "text", "path"], number: ["app", "text", "totals"], agent: ["agent", "name", "text"], flow: ["title", "state", "text"], event: ["page", "app", "entry", "id", "title", "text", "tasks"], hand: "*" };
const SECRET = /\[(?:key|jwt|private-key|bot-token)\]/;
const isLeaf = (s: Step): s is LeafStep => s.do !== "if" && s.do !== "each";
export const inside = (s: Step): Step[] => s.do === "if" ? [...s.then, ...s.else ?? []] : s.do === "each" ? s.steps : [];
export const all = (l: Step[]): Step[] => l.flatMap(s => [s, ...all(inside(s))]);
export const hostOf = (url: string): string => new URL(url.replace(/\{\{[^{}]*\}\}/g, "x")).hostname.toLowerCase();
/** Every text of a step that values are put into, with what it is called. */
const texts = (s: Step): [string, string][] => { switch (s.do) {
  case "ask": case "agent": return [["text", s.text], ...(s.do === "agent" && s.file ? [["file", s.file] as [string, string]] : [])]; case "mail": return [["to", s.to ?? ""], ["subject", s.subject ?? ""], ["text", s.text]]; case "doc": return [["file", s.file], ["text", s.text ?? ""]]; case "wait": return [["until", s.until ?? ""]]; case "copy": return [["title", s.title ?? ""], ["text", s.text]]; case "tell": return [["title", s.title ?? ""], ["text", s.text]]; case "approve": return [["ask", s.ask], ["text", s.text ?? ""]];
  case "call": { const out: [string, string][] = [["url", s.url], ...Object.entries(s.headers ?? {}).map(([k, v]) => [k, v] as [string, string])], walk = (v: unknown, d = 0) => { if (typeof v === "string") out.push(["body", v]); else if (v && typeof v === "object" && d < 8) for (const x of Object.values(v)) walk(x, d + 1); }; walk(s.body); return out; }
  case "code": case "run": return Object.entries(s.with ?? {}).map(([k, v]) => [k, String(v)]); case "table": return [["find", s.find ?? ""], ...Object.entries(s.row ?? {}).map(([k, v]) => [k, String(v)] as [string, string])]; case "set": return Object.entries(s.values).map(([k, v]) => [k, String(v)]); default: return []; } };
/** Checks all of it and gives every step a name. Throws one sentence that says what to change. */
export function checkFlow(raw: unknown): FlowSpec {
  const p = FlowSpec.safeParse(raw); if (!p.success) { const i = p.error.issues[0]!, path = i.path.map((x, n) => typeof x === "number" ? `step ${x + 1}` : i.path[n + 1] !== undefined && typeof i.path[n + 1] === "number" ? "" : String(x)).filter(Boolean).join(", "); throw new Error(`${path ? `${path[0]!.toUpperCase()}${path.slice(1)}` : "The automation"}: ${i.message}.`); }
  const f = p.data, list = all(f.steps), names = new Set<string>(); if (list.length > 60) throw new Error("That are more than 60 steps. Make two automations of it.");
  if (SECRET.test(redact(JSON.stringify(raw))) && !SECRET.test(JSON.stringify(raw))) throw new Error("There is a key or a password in it. Keep it under Settings, Logins, and name it in the step instead.");
  if (f.on.kind === "time") f.on.at = timeOf(f.on.at); if (f.on.kind === "mail" && !f.on.from && !f.on.subject && !f.on.what) throw new Error("Say which mail: who it is from, what stands in the subject, or what it is about.");
  const count = new Map<string, number>(); for (const s of list) if (s.name) names.add(s.name); for (const s of list) if (!s.name) { let n = count.get(s.do) ?? 0, k: string; do k = `${s.do}${++n > 1 ? n : ""}`; while (names.has(k)); count.set(s.do, n); names.add(k); s.name = k; }
  const RESERVED = /^(?:start|today|flow|before|set|item)$/;
  const walk = (steps: Step[], known: Map<string, string[] | "*">, at: string, deep: number) => {
    if (deep > 4) throw new Error("Steps inside steps go four deep at most.");
    steps.forEach((s, i) => {
      const here = `Step ${at}${i + 1} (${s.do})`, bad = (why: string): never => { throw new Error(`${here}: ${why}`); }, has = (path: string) => {
        const [root, next, more] = path.split("."), k = known.get(root!); if (k === undefined) bad(`there is no ${root}. ${names.has(root!) ? "It comes later." : `There are ${[...known.keys()].join(", ")}.`}`); if (root === "before") { const l = names.has(next ?? "") ? list.find(x => x.name === next) : null; if (!l) bad(`before.${next ?? ""}: name a step of this automation, like before.${[...names][0]}.text`); return; }
        if (k !== "*" && next !== undefined && !k!.includes(next)) bad(root === "start" && f.on.kind !== "hand" ? `start has no ${next}. It has ${(k as string[]).join(", ")}.` : `${root} has no ${next}. It has ${(k as string[]).join(", ") || "nothing yet"}.`); void more; };
      if (RESERVED.test(s.name!) && s.do !== "set") bad(`it can't be called ${s.name}`); if (known.has(s.name!) && s.do !== "set") bad(`there are two steps called ${s.name}`);
      try { for (const [, t] of texts(s)) { if (s.do === "set" && t.startsWith("=")) for (const x of sum(t.slice(1)).paths) has(x); else for (const x of partsOf(t)) if (typeof x !== "string") has(x.path); } if (s.do === "if") for (const x of sum(s.if).paths) has(x); } catch (e: any) { if (String(e.message).startsWith("Step ")) throw e; bad(e.message); }
      if (s.do === "each") { const m = s.of.match(/^(?:\{\{\s*)?([a-z]\w*(?:\.[\w-]+)*)(?:\s*\}\})?$/i); if (!m) bad("of names a list, like read.rows"); s.of = m![1]!; has(s.of); }
      if (s.do === "call") { let u: URL | null = null; try { u = new URL(s.url.replace(/\{\{[^{}]*\}\}/g, "x")); } catch { /* said below */ } if (!u) bad("that is no address"); if (u!.protocol !== "https:") bad("the address has to begin with https://"); if (u!.username || u!.password) bad("a name and a password don't go into an address; keep the key under Logins"); if (/\{\{/.test(s.url.replace(/^https:\/\/[^/?#]*/, m => { if (m.includes("{{")) bad("which server it asks is always written out, never a variable"); return ""; })) && !/^https:\/\/[^/?#]+[/?#]/i.test(s.url)) bad("that is no address");
        if (s.key?.header && /^(?:host|content-length|transfer-encoding|connection|cookie|proxy-.*)$/i.test(s.key.header)) bad("That header is set by itself"); if (s.way === "GET" && s.body !== undefined) bad("a GET carries no body"); for (const [k, v] of Object.entries(s.headers ?? {})) { if (/^(?:host|content-length|transfer-encoding|connection|cookie|proxy-.*)$/i.test(k)) bad(`${k} is set by itself`); if (/authorization|api-?key|token|secret/i.test(k)) bad(`${k} holds a key. Keep it under Settings, Logins, and name it with key`); void v; } }
      if (s.do === "code" && /\{\{/.test(s.run)) bad("a command never has {{…}} in it. Put the value under with, like {\"SUBJECT\": \"{{start.subject}}\"}, and write \"$SUBJECT\" in the command"); if (s.do === "code") for (const k of Object.keys(s.with ?? {})) if (!/^[A-Z][A-Z0-9_]{0,30}$/.test(k) || /^(?:PATH|HOME|IFS|ENV|LD_.*|NODE_.*|PYTHON.*|BASH_.*|SHELL|USER|GIT_.*|NPM_.*)$/.test(k)) bad(`${k} can't be used as a name there. Take capital letters, like SUBJECT`);
      if (s.do === "table") { if (!s.app === !s.agent) bad("say app for one of their small apps, or agent and table for an agent's"); if (s.agent && !s.table) bad("say which table of the agent"); if (s.way === "add" && !s.row) bad("say what goes in: row"); }
      if (s.do === "doc") { const t = !!s.app || !!s.agent; if (t === (s.text !== undefined)) bad("say what goes in: text, or app for a whole table"); if (s.app && s.agent || !!s.agent !== !!s.table) bad("say app, or agent and table"); if (t && s.how === "add") bad("a whole table can't be added to a file; make a new one or write it anew"); }
      if (s.do === "wait" && !s.for === !s.until) bad("say for how long, or until which day");
      for (const d of s.do === "wait" ? [s.for, s.early] : s.do === "approve" ? [s.within] : []) { const ms = d === undefined ? 1 : duration(d); if (!ms || ms > 30 * DAY) bad(`“${d}” is no length of time up to 30 days. Say “2 hours” or “3 days”`); }
      if (s.do === "mail" && !s.to && f.on.kind !== "mail") bad("say who it goes to: to. Only an automation that starts with a mail can answer it without");
      if (s.do === "agent" && s.file && !/^\{\{[^{}]+\}\}$|^\d+$/.test(s.file)) bad("file is a variable with the number of a file, like {{start.id}}");
      if (s.do === "agent" && f.on.kind === "agent" && s.agent === f.on.agent) bad(`it starts when ${s.agent} is done, so it can't give ${s.agent} work: that would never end`); if (s.do === "set") { for (const k of Object.keys(s.values)) if (!NAME.test(k)) bad(`${k} is no name for a value; take a short word in small letters`); known.set("set", [...(known.get("set") as string[] | undefined) ?? [], ...Object.keys(s.values)]); return; }
      if (s.do === "if") { const a = new Map(known), b = new Map(known); walk(s.then, a, `${at}${i + 1}.`, deep + 1); walk(s.else ?? [], b, `${at}${i + 1}.else.`, deep + 1); for (const m of [a, b]) for (const [k, v] of m) if (k !== "item") known.set(k, k === "set" && Array.isArray(v) ? [...new Set([...(known.get("set") as string[] | undefined) ?? [], ...v])] : v); }
      if (s.do === "each") { const a = new Map(known); a.set("item", "*"); walk(s.steps, a, `${at}${i + 1}.`, deep + 1); }
      known.set(s.name!, s.do === "call" ? ["text", "json", "status", "ok", "error"] : [...GIVES[s.do], ...(s.do === "ask" ? Object.keys(s.gives ?? {}) : []), "error"]);
    });
  };
  const comes = COMES[f.on.kind]; walk(f.steps, new Map<string, string[] | "*">([["start", comes === "*" ? "*" : [...comes, "how"]], ["today", ["date", "day", "time", "week", "month"]], ["flow", ["title", "run"]], ["before", "*"]]), "", 1); return f;
}
/** One starts another, which starts the first: those that are part of such a circle with this one. */
export function circle(id: number, spec: FlowSpec, others: { id: number; spec: FlowSpec }[]): number[] | null {
  const to = new Map<number, Set<number>>(), add = (a: number, b: unknown) => { if (typeof b === "number") to.set(a, (to.get(a) ?? new Set()).add(b)); };
  for (const o of [...others.filter(x => x.id !== id), { id, spec }]) { if (o.spec.on.kind === "flow") add(Number(o.spec.on.flow), o.id); for (const s of all(o.spec.steps)) if (s.do === "run") add(o.id, s.flow); }
  const go = (at: number, seen: number[]): number[] | null => { for (const n of to.get(at) ?? []) { if (n === id) return seen; if (!seen.includes(n)) { const r = go(n, [...seen, n]); if (r) return r; } } return null; }; return go(id, [id]);
}

// ---------- in words, and what it may reach ----------
export type Names = (kind: "agent" | "app" | "flow", id: string | number) => string;
export interface Reach { key: string; say: string; /** It needs their word the first time, unless they switched it on on the page. */ ask: boolean }
export const codeKey = (s: Of<"code">) => `code:${s.agent}:${createHash("sha256").update(JSON.stringify([s.run, s.with])).digest("hex").slice(0, 12)}`;
/** Everything it can touch, worked out from its steps. What isn't in here is refused when it runs. */
export function reach(f: FlowSpec, n: Names = (_k, x) => String(x)): Reach[] {
  const out = new Map<string, Reach>(), add = (key: string, say: string, ask = false) => { if (!out.has(key)) out.set(key, { key, say, ask }); }, on = f.on;
  if (on.kind === "mail") add("on:mail", "Looks at your new mail"); if (on.kind === "meeting") add("on:day", "Looks at your calendar"); if (on.kind === "file") add("on:file", on.agent ? `Looks at the files of ${n("agent", on.agent)}` : "Looks at your files"); if (on.kind === "webhook") add("on:web", "Hears from outside through its own address");
  for (const s of all(f.steps)) switch (s.do) {
    case "ask": add("ai", "Asks an AI"); break; case "agent": add(`agent:${s.agent ?? ""}`, `Gives work to ${s.agent ? n("agent", s.agent) : "a helper"}`); if (s.file) add("files:read", "Hands over files of yours"); break;
    case "mail": add("draft", "Writes drafts"); if (s.send) add("send", "Sends mail, after your yes each time"); break; case "doc": add("files", "Makes and changes files of yours"); if (s.app) add(`read:app:${s.app}`, `Reads ${n("app", s.app)}`); if (s.agent) add(`read:table:${s.agent}/${s.table!.toLowerCase()}`, `Reads ${n("agent", s.agent)}’s table ${s.table}`); break;
    case "call": { const h = hostOf(s.url); add(`call:${s.way} ${h}`, s.way === "GET" ? `Reads from ${h}` : `Sends to ${h}`, s.way !== "GET"); if (s.key) add(`key:${s.key.name}@${h}`, `Uses your key “${s.key.name}” there`, true); break; }
    case "copy": add("copy", "Puts text ready to copy"); break; case "code": add(codeKey(s), `Runs a command in ${n("agent", s.agent)}’s own folder`, true); break;
    case "table": { const t = s.app ? `app:${s.app}` : `table:${s.agent}/${s.table!.toLowerCase()}`, what = s.app ? n("app", s.app) : `${n("agent", s.agent!)}’s table ${s.table}`; add(`${s.way}:${t}`, s.way === "add" ? `Adds to ${what}` : `Reads ${what}`); break; }
    case "get": add(`get:${s.what}`, { day: "Reads your calendar", mail: "Reads which mails need an answer", agents: "Reads what your agents did", reminders: "Reads your reminders", weather: "Reads the weather where you are" }[s.what]); break; case "tell": case "approve": add("tell", "Tells you things"); break; case "run": add(`flow:${s.flow}`, `Starts “${n("flow", s.flow)}”`); break;
  }
  return [...out.values()];
}
export function sayOn(on: On, n: Names = (_k, x) => String(x)): string {
  switch (on.kind) {
    case "time": { const t = sayTime(on.at); return `${t[0]!.toUpperCase()}${t.slice(1)}`; } case "webhook": return `When something is sent to its own address${on.signed ? ", signed" : ""}`; case "mail": return `When a mail comes${on.from ? ` from ${on.from}` : ""}${on.subject ? ` with “${on.subject}” in its subject` : ""}${on.what ? ` that fits “${on.what}”` : ""}`;
    case "meeting": return `${on.minutes >= 60 && on.minutes % 60 === 0 ? `${on.minutes / 60} hour${on.minutes > 60 ? "s" : ""}` : `${on.minutes} minute${on.minutes > 1 ? "s" : ""}`} before ${on.what ? `“${on.what}”` : "anything in your calendar"}`; case "file": return `When a file${on.name ? ` like “${on.name}”` : ""} is added${on.changed ? " or changed" : ""}${on.agent ? ` in ${n("agent", on.agent)}’s folder` : ""}`; case "number": return `When in ${n("app", on.app)} ${sayIf(on.sum)}`;
    case "agent": return `When ${n("agent", on.agent)} is done`; case "flow": return `When “${n("flow", on.flow)}” ${on.how === "failed" ? "goes wrong" : on.how === "any" ? "is over" : "is done"}`; case "event": return on.what === "entry" ? `When somebody leaves an entry on ${on.of ? `your page ${on.of}` : "a page of yours"}` : on.what === "row" ? `When there is a new entry in ${on.of ? n("app", on.of) : "one of your small apps"}` : "When the notes of a meeting are ready"; case "hand": return "When you start it";
  }
}
/** A condition as somebody would say it: "amount is under 100 and due is there". The exact one stands in the step. */
export function sayIf(src: string): string {
  const kept: string[] = [], keep = (t: string) => `\u0001${kept.push(t) - 1}\u0001`, back = (t: string): string => /\u0001/.test(t) ? back(t.replace(/\u0001(\d+)\u0001/g, (_, i: string) => kept[Number(i)]!)) : t, two2 = (a: string, how: string, b: string) => keep(`${a.trim()} ${how} ${b.trim()}`);
  const one = (p: string): string => { const was = p.startsWith("before."), l = (was ? p.slice(7) : p).split("."), end = l.at(-1)!.replace(/_/g, " "), root = l[0]!.replace(/_/g, " "); return `${l.length < 2 ? root : root === "start" ? `the ${end}` : /^(?:text|yes)$/.test(end) ? root : end === "count" ? `the number of ${root}` : end}${was ? " last time" : ""}`; };
  let t = src.replace(/"([^"]*)"|'([^']*)'/g, (_, a?: string, b?: string) => keep(`“${a ?? b ?? ""}”`)).replace(/(!\s*)?\b([a-z]\w*)\.yes\b(?!\s*[=!<>])/gi, (_, no: string | undefined, r: string) => keep(`${r.replace(/_/g, " ")} is ${no ? "no" : "yes"}`)).replace(/\b(?:[a-z]\w*)(?:\.[\w-]+)+/gi, m => keep(one(m)));
  for (let i = 0; i < 6; i++) t = t.replace(/(!\s*)?\b(empty|contains|starts|length|sum|avg|min|max|count|days|today|round|abs|month)\(([^()]*)\)/g, (_, no: string | undefined, f: string, args: string) => { const [a = "", b = ""] = args.split(",").map(x => x.trim()); switch (f) { case "empty": return keep(`${a} is ${no ? "there" : "empty"}`); case "contains": return keep(`${a} ${no ? "doesn’t have" : "has"} ${b} in it`); case "starts": return keep(`${a} ${no ? "doesn’t start" : "starts"} with ${b}`); case "length": return keep(`the length of ${a}`); case "sum": return keep(`the sum of ${a}`); case "avg": return keep(`the average of ${a}`); case "min": return keep(b ? `the smaller of ${a} and ${b}` : `the smallest ${a}`); case "max": return keep(b ? `the larger of ${a} and ${b}` : `the largest ${a}`); case "count": return "the number of entries"; case "days": return two2("the days from", a, `to ${b}`); case "today": return "today"; case "month": return keep(`the month of ${a}`); default: return keep(`${a}${f === "round" ? " rounded" : ""}`); } });
  t = t.replace(/\s*(?:&&)\s*/g, " and ").replace(/\s*\|\|\s*/g, " or ").replace(/\s*(==|!=|>=|<=|>|<)\s*/g, (_, o: string) => ` ${({ "==": "is", "!=": "is not", ">=": "is at least", "<=": "is at most", ">": "is over", "<": "is under" } as Record<string, string>)[o]} `).replace(/!\s*(?=[\u0001(a-z])/gi, "not "); return back(t).replace(/\s+/g, " ").trim();
}
const q = (s: string, k = 60) => `“${short(s.replace(/\{\{\s*([^{}|]+?)\s*(?:\|[^{}]*)?\}\}/g, "($1)").replace(/\s+/g, " ").trim(), k)}”`;
export function sayStep(s: Step, n: Names = (_k, x) => String(x)): string {
  switch (s.do) {
    case "ask": return `Asks the AI: ${q(s.text)}`; case "agent": return `${s.agent ? n("agent", s.agent) : "A helper"} does: ${q(s.text)}`; case "mail": return `${s.send ? "Writes a mail and sends it after your yes" : "Writes a draft"}${s.to ? ` to ${q(s.to, 40)}` : " as the answer"}`; case "doc": return `${{ new: "Makes the file", add: "Adds to the file", over: "Writes the file anew:" }[s.how]} ${q(s.file, 50)}`; case "call": return `${s.way === "GET" ? "Reads" : `Sends (${s.way}) to`} ${s.url.replace(/^https:\/\//, "").replace(/\{\{[^{}]*\}\}/g, "…").slice(0, 70)}`;
    case "copy": return `Puts ${q(s.text, 40)} ready to copy`; case "code": return `Runs ${q(s.run, 50)} in ${n("agent", s.agent)}’s folder`; case "table": return `${s.way === "add" ? "Adds an entry to" : "Reads"} ${s.app ? n("app", s.app) : `${n("agent", s.agent!)}’s table ${s.table}`}`; case "get": return { day: "Looks at your calendar", mail: "Looks which mails need an answer", agents: "Looks what your agents did", reminders: "Looks at your reminders", weather: "Looks at the weather" }[s.what];
    case "tell": return `Tells you: ${q(s.text)}`; case "set": return `Keeps ${and(Object.keys(s.values))}`; case "wait": return s.for ? `Waits ${s.for}` : `Waits until ${s.early ? `${s.early} before ` : ""}${q(s.until!, 40)}`; case "approve": return `Asks you: ${q(s.ask)}`; case "run": return `Starts “${n("flow", s.flow)}” and waits for it`; case "if": return `If ${short(sayIf(s.if), 110)}`; case "each": return `For each of ${s.of}, ${s.most ?? 20} at most`;
  }
}
/** The whole of it in one sentence. */
export function sayFlow(f: FlowSpec, n?: Names): string {
  const few = (l: Step[]) => `${l.slice(0, 2).map(one).join(" and ")}${l.length > 2 ? ` and ${l.length - 2} more` : ""}`, one = (s: Step): string => { if (s.do === "if") return `if ${short(sayIf(s.if), 110)}, ${s.then.length ? few(s.then) : "nothing"}${s.else?.length ? `, else ${few(s.else)}` : ""}`; if (s.do === "each") return `for each of ${s.of} ${few(s.steps)}`; const t = sayStep(s, n); return s.do === "agent" ? s.agent ? t : `${t[0]!.toLowerCase()}${t.slice(1)}` : `it ${t[0]!.toLowerCase()}${t.slice(1)}`; };
  return `${sayOn(f.on, n)}: ${f.steps.slice(0, 6).map(one).join(", then ")}${f.steps.length > 6 ? `, and ${f.steps.length - 6} more steps` : ""}.`;
}
