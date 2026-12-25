// Small apps of the owner's own, made by asking: "an app for my card inventory". Idea from Kestrel's App Forge (Apache-2.0,
// the owner's own project), done the other way round: there a model writes code for each app and most of the work is
// catching its arithmetic; here an app is only a description. The iPad draws it natively, this file does the sums, and no
// model touches a number. So an app is there in seconds, cannot break, and Wingman and its agents read and change the same
// rows the owner sees.
import { z } from "zod";
import type { DB } from "./db.js";

export const TYPES = ["text", "long", "number", "money", "date", "choice", "check", "link"] as const;
const key = z.string().regex(/^[a-z][a-z0-9_]{0,23}$/);
export const MiniSpec = z.object({
  title: z.string().trim().min(1).max(40), icon: z.string().max(60).optional(), color: z.enum(["blue", "red", "green", "yellow", "purple", "orange", "teal", "pink"]).optional(),
  one: z.string().trim().min(1).max(24), currency: z.string().length(3).optional(),
  fields: z.array(z.object({ key, label: z.string().trim().min(1).max(30), type: z.enum(TYPES), options: z.array(z.string().min(1).max(30)).max(16).optional(), start: z.union([z.string().max(200), z.number(), z.boolean()]).optional(), sum: z.string().max(200).optional(), need: z.boolean().optional() }).strict()).min(1).max(16),
  totals: z.array(z.object({ label: z.string().trim().min(1).max(30), sum: z.string().max(240), type: z.enum(["number", "money"]).default("number") }).strict()).max(6).default([]),
  show: z.object({ title: key, under: z.array(key).max(3).default([]), value: key.optional(), done: key.optional(), group: key.optional(), sort: key.optional(), down: z.boolean().optional() }).strict(),
}).strict();
export type Mini = z.infer<typeof MiniSpec>;
/** How an app is described, for the models that make one. */
export const HOW_APPS = `fields: key (lower case), label, type (text, long, number, money, date, choice, check, link), options for a choice, start for the first value, need when it cannot be empty. A field that is worked out has sum, a formula over the other fields: "price - paid - fees".
totals: up to 6 numbers for the top, worst or most useful first, with sum(value, condition), count(condition), avg, min, max: {"label":"Profit","sum":"sum(profit, status == \"sold\")","type":"money"}, {"label":"To ship","sum":"count(sold && !shipped)"}. Also today(), days(a, b), month(date), round(x, 2), a ? b : c.
show: title (the field that names an entry), under (up to 3 small ones), value (the number on the right), done (a check field), group, sort, down.
one: what one entry is called ("card"). icon: an SF Symbol. Think about what they really need to see each day, keep it to the fields they will fill in, and never invent entries.`;
export interface Row { id: number; at: number; data: Record<string, string | number | boolean> }

// ---------- sums: numbers, fields, + - * / % ( ), comparisons, && || !, a ? b : c, "text", and a few functions ----------
type Val = number | string | boolean;
type Scope = { field: (k: string) => Val; rows?: Record<string, Val>[] ; today: string };
const DAY = 86_400_000, num = (v: Val | undefined): number => typeof v === "number" ? v : typeof v === "boolean" ? Number(v) : Number(String(v ?? "").replace(/[^0-9.-]/g, "")) || 0;
const truth = (v: Val) => typeof v === "string" ? v !== "" && v !== "false" : !!v;
type Node = (s: Scope) => Val;
const AGG = new Set(["sum", "count", "avg", "min", "max"]);

/** Reads one formula. Throws in plain words, so whoever wrote it can fix it. */
export function formula(src: string, known: Set<string>, inTotal: boolean): Node {
  const t = src.match(/\d+(?:\.\d+)?|"[^"]*"|'[^']*'|[a-z_][a-z0-9_]*|&&|\|\||[<>!=]=|[-+*/%()<>!?:,]|\S/gi) ?? []; let i = 0, depth = 0, inside = 0;
  const eat = (x: string) => { if (t[i] !== x) throw new Error(`"${src}": expected ${x}${t[i] ? ` before ${t[i]}` : " at the end"}`); i++; };
  const left = (next: () => Node, ops: Record<string, (a: Val, b: Val) => Val>): Node => { let a = next(); while (t[i] !== undefined && Object.hasOwn(ops, t[i]!)) { const f = ops[t[i++]!]!, l = a, r = next(); a = s => f(l(s), r(s)); } return a; };
  const expr = (): Node => { if (++depth > 40) throw new Error("that formula is too deep"); const c = or(); if (t[i] === "?") { i++; const a = expr(); eat(":"); const b = expr(); depth--; return s => truth(c(s)) ? a(s) : b(s); } depth--; return c; };
  const or = (): Node => { let a = and(); while (t[i] === "||") { i++; const l = a, r = and(); a = s => truth(l(s)) || truth(r(s)); } return a; };
  const and = (): Node => { let a = cmp(); while (t[i] === "&&") { i++; const l = a, r = cmp(); a = s => truth(l(s)) && truth(r(s)); } return a; };
  const same = (a: Val, b: Val) => typeof a === "string" || typeof b === "string" ? String(a).toLowerCase() === String(b).toLowerCase() : a === b || num(a) === num(b);
  const ord = (a: Val, b: Val) => typeof a === "string" && typeof b === "string" ? (a < b ? -1 : a > b ? 1 : 0) : num(a) - num(b);
  const cmp = () => left(add, { "==": same, "!=": (a, b) => !same(a, b), "<": (a, b) => ord(a, b) < 0, ">": (a, b) => ord(a, b) > 0, "<=": (a, b) => ord(a, b) <= 0, ">=": (a, b) => ord(a, b) >= 0 });
  const add = () => left(mul, { "+": (a, b) => num(a) + num(b), "-": (a, b) => num(a) - num(b) });
  const mul = () => left(un, { "*": (a, b) => num(a) * num(b), "/": (a, b) => num(b) === 0 ? 0 : num(a) / num(b), "%": (a, b) => num(b) === 0 ? 0 : num(a) % num(b) });
  const un = (): Node => { if (t[i] === "-") { i++; const a = un(); return s => -num(a(s)); } if (t[i] === "!") { i++; const a = un(); return s => !truth(a(s)); } return atom(); };
  const atom = (): Node => {
    const x = t[i++]; if (x === undefined) throw new Error(`"${src}" stops too early`);
    if (x === "(") { const e = expr(); eat(")"); return e; }
    if (/^\d/.test(x)) { const n = Number(x); return () => n; }
    if (/^["']/.test(x)) { const s = x.slice(1, -1); return () => s; }
    if (!/^[a-z_]/i.test(x)) throw new Error(`"${src}": ${x} is not allowed`);
    if (t[i] !== "(") { if (x === "true" || x === "false") return () => x === "true"; if (!known.has(x)) throw new Error(`"${src}": there is no field ${x}`); if (inTotal && !inside) throw new Error(`"${src}": in a total, ${x} has to be inside sum(), count() or the like`); return s => s.field(x); }
    i++; const args: Node[] = [], agg = inTotal && !inside && AGG.has(x); if (agg) inside++;
    if (t[i] !== ")") for (;;) { args.push(expr()); if (t[i] !== ",") break; i++; } eat(")"); if (agg) inside--;
    if (agg) return s => {
      const [a, when] = x === "count" ? [undefined, args[0]] : [args[0], args[1]]; const vals: number[] = [];
      for (const r of s.rows ?? []) { const one: Scope = { field: k => r[k] ?? "", today: s.today }; if (when && !truth(when(one))) continue; vals.push(a ? num(a(one)) : 1); }
      return x === "count" || x === "sum" ? vals.reduce((p, c) => p + c, 0) : !vals.length ? 0 : x === "avg" ? vals.reduce((p, c) => p + c, 0) / vals.length : x === "min" ? Math.min(...vals) : Math.max(...vals);
    };
    const n = (k: number, d: Val = 0) => (s: Scope) => args[k] ? args[k]!(s) : d;
    switch (x) {
      case "round": return s => { const p = 10 ** Math.min(6, Math.max(0, num(n(1)(s)))); return Math.round(num(n(0)(s)) * p) / p; };
      case "abs": return s => Math.abs(num(n(0)(s)));
      case "min": return s => Math.min(...args.map(a => num(a(s)))); case "max": return s => Math.max(...args.map(a => num(a(s))));
      case "today": return s => s.today;
      /** Whole days from the first date to the second. */
      case "days": return s => { const a = Date.parse(String(n(0, "")(s)).slice(0, 10)), b = Date.parse(String(n(1, "")(s)).slice(0, 10)); return Number.isFinite(a) && Number.isFinite(b) ? Math.round((b - a) / DAY) : 0; };
      /** The month of a date, as 2026-12: month(day) == month(today()). */
      case "month": return s => String(n(0, "")(s)).slice(0, 7);
      // About words, for automations (flows.ts) and for fields alike. Small and capital letters are the same.
      case "contains": return s => String(n(0, "")(s)).toLowerCase().includes(String(n(1, "")(s)).toLowerCase()); case "starts": return s => String(n(0, "")(s)).trim().toLowerCase().startsWith(String(n(1, "")(s)).toLowerCase());
      case "empty": return s => String(n(0, "")(s)).trim() === ""; case "length": return s => String(n(0, "")(s)).trim().length;
      default: throw new Error(`"${src}": there is no ${x}()`);
    }
  };
  if (!t.length) throw new Error("a formula is empty"); if (t.length > 300) throw new Error("that formula is too long");
  const e = expr(); if (i < t.length) throw new Error(`"${src}": ${t[i]} is in the wrong place`); return e;
}

/** Everything that has to hold before an app is shown. Throws in plain words. */
export function checkMini(raw: unknown): Mini {
  const p = MiniSpec.safeParse(raw); if (!p.success) throw new Error(p.error.issues.slice(0, 4).map(i => `${i.path.join(".") || "app"}: ${i.message}`).join("; "));
  const m = p.data, keys = new Set(m.fields.map(f => f.key)); if (keys.size !== m.fields.length) throw new Error("two fields have the same key");
  for (const f of m.fields) { if (f.type === "choice" && !f.options?.length) throw new Error(`${f.label}: a choice needs options`); if (f.sum) formula(f.sum, new Set([...keys].filter(k => k !== f.key)), false); }
  for (const t of m.totals) formula(t.sum, keys, true);
  for (const k of [m.show.title, ...m.show.under, m.show.value, m.show.done, m.show.group, m.show.sort]) if (k && !keys.has(k)) throw new Error(`show: there is no field ${k}`);
  if (m.show.done && m.fields.find(f => f.key === m.show.done)!.type !== "check") throw new Error("show.done has to be a check field");
  return m;
}
/** A value as the field wants it, from whatever a person or a model wrote. */
export function asField(f: Mini["fields"][number], v: unknown, today: string): Val {
  if (v === null || v === undefined || v === "") return f.type === "check" ? false : "";
  if (f.type === "check") return v === true || /^(?:true|yes|1|done|x)$/i.test(String(v));
  if (f.type === "number" || f.type === "money") { const n = typeof v === "number" ? v : Number(String(v).replace(/[^0-9.,-]/g, "").replace(/,(?=\d{3}(?:\D|$))/g, "").replace(",", ".")); if (!Number.isFinite(n) || typeof v === "string" && !/\d/.test(v)) throw new Error(`${f.label} has to be a number`); return n; }
  if (f.type === "date") { const s = String(v).trim(); if (/^today$/i.test(s)) return today; const d = s.match(/^\d{4}-\d\d-\d\d/)?.[0] ?? (Number.isFinite(Date.parse(s)) ? new Date(Date.parse(s)).toISOString().slice(0, 10) : ""); if (!d) throw new Error(`${f.label} has to be a date`); return d; }
  if (f.type === "choice") { const o = f.options!.find(x => x.toLowerCase() === String(v).trim().toLowerCase()); if (!o) throw new Error(`${f.label} is one of ${f.options!.join(", ")}`); return o; }
  return String(v).slice(0, f.type === "long" ? 4000 : 300);
}

export interface MiniApp { id: number; slug: string; spec: Mini; made: number; at: number; rows: number; undo: boolean }
export class Minis {
  constructor(private db: DB, private today: () => string) {
    db.exec(`create table if not exists minis (id integer primary key, slug text unique not null, spec text not null, before text, made integer not null, at integer not null);
      create table if not exists mini_rows (id integer primary key, app integer not null, at integer not null, data text not null); create index if not exists mini_rows_by on mini_rows(app, id);
      create table if not exists mini_pics (app integer not null, row integer not null, file text not null, box text, primary key(app, row));`);
    if (!(db.prepare("pragma table_info(minis)").all() as any[]).some(c => c.name === "gone")) db.exec("alter table minis add column gone integer");
  }
  private one(r: any): MiniApp | null { return r ? { id: r.id, slug: r.slug, spec: JSON.parse(r.spec), made: r.made, at: r.at, undo: !!r.before, rows: Number((this.db.prepare("select count(*) n from mini_rows where app=?").get(r.id) as any).n) } : null; }
  list(): MiniApp[] { return (this.db.prepare("select * from minis where gone is null order by at desc").all() as any[]).map(r => this.one(r)!); }
  get(slug: string): MiniApp | null { return this.one(this.db.prepare("select * from minis where slug=? and gone is null").get(slug)); }
  /** By its name, however it was said. */
  find(said: string): MiniApp | null { const flat = (s: string) => s.toLowerCase().replace(/\b(?:my|the|app|list)\b/g, "").replace(/[^a-z0-9]/g, ""), k = flat(said), all = this.list(); return this.get(said) ?? all.find(a => flat(a.spec.title) === k) ?? all.find(a => k.length > 2 && (flat(a.spec.title).includes(k) || k.includes(flat(a.spec.title)))) ?? null; }
  /** Makes an app, or changes the one with this name. What the rows already hold stays. */
  save(raw: unknown, slug?: string): MiniApp {
    const spec = checkMini(raw), was = slug ? this.get(slug) : this.list().find(a => a.spec.title.toLowerCase() === spec.title.toLowerCase()) ?? null, now = Date.now();
    if (was) { this.db.prepare("update minis set spec=?, before=?, at=? where id=?").run(JSON.stringify(spec), JSON.stringify(was.spec), now, was.id); return this.get(was.slug)!; }
    if (this.list().length >= 40) throw new Error("There are 40 apps already. Remove one first.");
    let s = spec.title.toLowerCase().normalize("NFKD").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 30) || "app"; const base = s; for (let i = 2; this.get(s); i++) s = `${base}-${i}`;
    this.db.prepare("insert into minis(slug,spec,made,at) values(?,?,?,?)").run(s, JSON.stringify(spec), now, now); return this.get(s)!;
  }
  /** One from somebody else: always a new one, never over an app of the owner's that has the same name. */
  bring(raw: unknown): MiniApp { const spec = checkMini(raw), names = new Set(this.list().map(a => a.spec.title.toLowerCase())), base = spec.title.slice(0, 36); let t = base; for (let i = 2; names.has(t.toLowerCase()); i++) t = `${base} ${i}`; return this.save({ ...spec, title: t }); }
  /** The app as it was before the last change. Rows are not touched. */
  undo(slug: string): MiniApp { const r = this.db.prepare("select id, spec, before from minis where slug=?").get(slug) as any; if (!r?.before) throw new Error("There is nothing to go back to."); this.db.prepare("update minis set spec=before, before=spec, at=? where id=?").run(Date.now(), r.id); return this.get(slug)!; }
  /** Out of sight, with everything in it, for a day: until then it can come back. */
  put_away(slug: string, now = Date.now()): MiniApp | null { const a = this.get(slug); if (a) this.db.prepare("update minis set gone=?, slug=slug||'~'||id where id=?").run(now, a.id); return a; }
  revive(id: number): MiniApp { const r = this.db.prepare("select slug from minis where id=? and gone is not null").get(id) as any; if (!r) throw new Error("That app is gone for good."); const base = String(r.slug).split("~")[0]!; let s = base; for (let i = 2; this.db.prepare("select 1 from minis where slug=?").get(s); i++) s = `${base}-${i}`; this.db.prepare("update minis set gone=null, slug=? where id=?").run(s, id); return this.get(s)!; }
  /** Those that were put away more than a day ago. */
  clear(now = Date.now()) { for (const r of this.db.prepare("select id from minis where gone < ?").all(now - 86_400_000) as any[]) this.erase(r.id); }
  remove(slug: string) { const a = this.get(slug); if (a) this.erase(a.id); }
  private erase(id: number) { const a = { id }; this.db.prepare("delete from mini_rows where app=?").run(a.id); this.db.prepare("delete from mini_pics where app=?").run(a.id); this.db.prepare("delete from minis where id=?").run(a.id); }

  /** Rows with every worked-out field filled in. */
  rows(a: MiniApp): Row[] {
    const today = this.today(), keys = new Set(a.spec.fields.map(f => f.key)), sums = a.spec.fields.filter(f => f.sum).map(f => ({ f, run: formula(f.sum!, new Set([...keys].filter(k => k !== f.key)), false) }));
    return (this.db.prepare("select * from mini_rows where app=? order by id desc limit 5000").all(a.id) as any[]).map(r => {
      const data: Row["data"] = { ...JSON.parse(r.data) };
      // Two rounds: a sum may build on another one written after it.
      for (let i = 0; i < 2; i++) for (const s of sums) { const v = s.run({ field: k => data[k] ?? "", today }); data[s.f.key] = s.f.type === "money" ? Math.round(num(v) * 100) / 100 : typeof v === "number" ? Math.round(v * 1e6) / 1e6 : v; }
      return { id: r.id, at: r.at, data };
    });
  }
  totals(a: MiniApp, rows = this.rows(a)): { label: string; value: number; type: "number" | "money" }[] {
    const keys = new Set(a.spec.fields.map(f => f.key)), today = this.today();
    return a.spec.totals.map(t => { const v = num(formula(t.sum, keys, true)({ field: () => "", rows: rows.map(r => r.data), today })); return { label: t.label, type: t.type, value: t.type === "money" ? Math.round(v * 100) / 100 : Math.round(v * 100) / 100 }; });
  }
  /** One sum over all entries, for whoever waits until it is true. */
  work(a: MiniApp, sum: string): boolean { return truth(formula(sum, new Set(a.spec.fields.map(f => f.key)), true)({ field: () => "", rows: this.rows(a).map(r => r.data), today: this.today() })); }
  private clean(a: MiniApp, d: Record<string, unknown>, whole: boolean): Row["data"] {
    const today = this.today(), out: Row["data"] = {}, by = new Map(a.spec.fields.map(f => [f.key, f] as const));
    for (const [k, v] of Object.entries(d)) { const f = by.get(k) ?? a.spec.fields.find(x => x.label.toLowerCase() === k.toLowerCase()); if (!f) throw new Error(`${a.spec.title} has no field ${k}. It has ${a.spec.fields.map(x => x.key).join(", ")}.`); if (!f.sum) out[f.key] = asField(f, v, today); }
    if (whole) for (const f of a.spec.fields) { if (f.sum) continue; if (out[f.key] === undefined || out[f.key] === "") { if (f.start !== undefined) out[f.key] = asField(f, f.start, today); else if (f.need) throw new Error(`${f.label} is missing`); } }
    return out;
  }
  private touch(a: MiniApp) { this.db.prepare("update minis set at=? where id=?").run(Date.now(), a.id); }
  add(a: MiniApp, d: Record<string, unknown>): Row { const data = this.clean(a, d, true); if (!Object.values(data).some(v => v !== "" && v !== false)) throw new Error("There is nothing in it."); if (a.rows >= 5000) throw new Error("This app is full."); const id = Number(this.db.prepare("insert into mini_rows(app,at,data) values(?,?,?)").run(a.id, Date.now(), JSON.stringify(data)).lastInsertRowid); this.db.prepare("delete from mini_pics where app=? and row=?").run(a.id, id); this.touch(a); return this.rows(a).find(r => r.id === id)!; }
  set(a: MiniApp, id: number, d: Record<string, unknown>): Row { const r = this.db.prepare("select data from mini_rows where app=? and id=?").get(a.id, id) as any; if (!r) throw new Error("That entry is gone."); this.db.prepare("update mini_rows set data=? where id=?").run(JSON.stringify({ ...JSON.parse(r.data), ...this.clean(a, d, false) }), id); this.touch(a); return this.rows(a).find(x => x.id === id)!; }
  drop(a: MiniApp, id: number): Row | null { const r = this.rows(a).find(x => x.id === id) ?? null; this.db.prepare("delete from mini_rows where app=? and id=?").run(a.id, id); this.touch(a); return r; }
  /** An entry exactly as it is kept, to put it back later. */
  raw(a: MiniApp, id: number): string | null { return (this.db.prepare("select data from mini_rows where app=? and id=?").get(a.id, id) as any)?.data ?? null; }
  /** Puts an entry back to `was`, when it still is as it was left (`now`). Its number may have gone to another entry since: that one is never touched. */
  put(a: MiniApp, id: number, was: string | null, now: string | null) {
    if (this.raw(a, id) !== now) { if (now !== null || was === null) throw new Error(`That entry in ${a.spec.title} was changed since.`); this.db.prepare("insert into mini_rows(app,at,data) values(?,?,?)").run(a.id, Date.now(), was); return this.touch(a); }
    if (was === null) this.db.prepare("delete from mini_rows where app=? and id=?").run(a.id, id); else this.db.prepare("insert into mini_rows(id,app,at,data) values(?,?,?,?) on conflict(id) do update set data=excluded.data where app=excluded.app").run(id, a.id, Date.now(), was); this.touch(a);
  }
  /** What an entry looks like: a file, and where in it the thing is. It stays when the entry goes, so that bringing it back brings the picture too. */
  picture(a: MiniApp, row: number, file: string, box: number[] | null) { this.db.prepare("insert into mini_pics(app,row,file,box) values(?,?,?,?) on conflict(app,row) do update set file=excluded.file, box=excluded.box").run(a.id, row, file, box ? JSON.stringify(box) : null); }
  pictureOf(a: MiniApp, row: number): { file: string; box: number[] | null } | null { const r = this.db.prepare("select file, box from mini_pics where app=? and row=?").get(a.id, row) as any; return r ? { file: r.file, box: r.box ? JSON.parse(r.box) : null } : null; }
  /** Every picture an entry that is there has. */
  pictures(): Set<string> { return new Set((this.db.prepare("select p.file from mini_pics p join mini_rows r on r.app=p.app and r.id=p.row").all() as any[]).map(r => r.file)); }
  /** The rows a few words mean, best first. */
  match(a: MiniApp, words: string): Row[] { const w = words.toLowerCase().match(/[a-z0-9]{2,}/g) ?? []; if (!w.length) return this.rows(a); return this.rows(a).map(r => { const text = Object.values(r.data).join(" ").toLowerCase(); return { r, n: w.filter(x => text.includes(x)).length }; }).filter(x => x.n).sort((x, y) => y.n - x.n || y.r.id - x.r.id).map(x => x.r); }
  /** Every entry as a spreadsheet (CSV), oldest first, as Numbers, Excel and shop uploads read it. */
  sheet(a: MiniApp): string {
    // A name that starts like a formula stays a name.
    const cell = (v: Val | undefined): string => { const s = typeof v === "boolean" ? (v ? "Yes" : "No") : typeof v === "number" ? String(v) : String(v ?? "").replace(/^[=+\-@\t\r]/, "'$&"); return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
    return "\ufeff" + [a.spec.fields.map(f => cell(f.label)), ...this.rows(a).reverse().map(r => a.spec.fields.map(f => cell(f.type === "check" ? r.data[f.key] === true : r.data[f.key])))].map(l => l.join(",")).join("\r\n") + "\r\n";
  }
  view(a: MiniApp, all = true) { const rows = this.rows(a), pics = all ? new Map((this.db.prepare("select row, file, box from mini_pics where app=?").all(a.id) as any[]).map(p => [p.row, { pic: String(p.file).slice(0, 8), box: p.box ? JSON.parse(p.box) : null }])) : null; return { slug: a.slug, ...a.spec, at: a.at, undo: a.undo, count: rows.length, totals: this.totals(a, rows), ...(pics ? { rows: rows.map(r => pics.has(r.id) ? { ...r, ...pics.get(r.id) } : r) } : {}) }; }
}
