// Their calendar and their list, said at once: read from the device through the app, or from Google Calendar when only that is linked.
// Titles are written by other people too. One that looks like orders is not said and not kept.
import { scan } from "../core/firewall.js";
import { span, tellAgenda, tellNext, tellTodos, type Agenda, type Entry, type Todo } from "../core/agenda.js";
import { when } from "../core/when.js";
import { events } from "./brief.js";
import type { Wingman } from "./wingman.js";

const safe = (s: unknown) => { const t = String(s ?? ""), r = scan(t); return r.flagged ? "something with odd words in its name" : r.text; };

export class Day {
  constructor(private w: Wingman) {}
  private get tz() { return this.w.ownerZone() ?? "America/New_York"; }
  /** Can it look at all? Else a model says what is missing. */
  get there(): boolean { return this.w.has("calendar") || this.w.has("reminders") || this.w.linkedApps().includes("calendar"); }
  private async entries(from: number, to: number): Promise<Entry[]> {
    let v: any, why = ""; try { v = await this.w.onDeviceApp("events", { from: new Date(from).toISOString(), to: new Date(to).toISOString() }, 9000, this.w.device.name); this.w.sawDay(v); } catch (e: any) { why = e.message; }
    if (!Array.isArray(v)) { v = this.w.linkedApps().includes("calendar") ? await events(this.w, from, to, 1) : null; if (!v) throw new Error(why || "Your calendar doesn't answer right now."); }
    return v.map((e: any) => ({ title: safe(e.title), start: String(e.start ?? ""), end: e.end ? String(e.end) : undefined, place: e.place ? safe(e.place) : undefined, allDay: e.all_day === true })).filter((e: Entry) => Number.isFinite(Date.parse(e.start)));
  }
  /** Reminders, and what Wingman itself rings for within a day. */
  private async todos(now: number): Promise<Todo[]> {
    const v: any = await this.w.onDeviceApp("todos", {}, 9000, this.w.device.name); if (!Array.isArray(v)) throw new Error("Your list doesn't answer right now."); this.w.sawDay(v);
    const l: Todo[] = v.map((t: any) => ({ title: safe(t.title), due: t.due && Number.isFinite(Date.parse(t.due)) ? String(t.due) : undefined, allDay: t.all_day === true || t.all_day === "true" })).filter((t: Todo) => t.title.trim()), has = new Set(l.map(t => t.title.toLowerCase().trim()));
    for (const r of this.w.reminders()) if (r.kind === "reminder" && !r.schedule && r.at < now + 86_400_000 && !has.has(r.text.toLowerCase().trim())) l.push({ title: r.text[0]!.toUpperCase() + r.text.slice(1), due: new Date(r.at).toISOString() });
    return l.sort((a, b) => (a.due ? Date.parse(a.due) : Infinity) - (b.due ? Date.parse(b.due) : Infinity) || 0);
  }
  /** Null: there is more in it than this can do, and a model hears the whole sentence. */
  async answer(ask: Agenda, task: number | null, now = Date.now()): Promise<string | null> {
    const tz = this.tz, card = (title: string, columns: string[], rows?: string[][]) => { if (rows) this.w.show({ kind: "table", title, columns, rows: rows.slice(0, 40) }, { task }); };
    if (ask.what === "next") return tellNext(await this.entries(now, now + 7 * 86_400_000), tz, now);
    if (ask.what === "todos") { const t = tellTodos(await this.todos(now), tz, now); card("", ["What", "When"], t.rows); return t.say; }
    if (ask.what === "agenda") {
      const s = span(ask, now, tz), [all, todos] = await Promise.all([this.entries(s.from, s.to), ask.todo ? this.todos(now).catch(() => null) : null]), t = tellAgenda(ask, all, s, tz, now, todos && todos.filter(x => !x.due || Date.parse(x.due) < s.to)); card("", ["When", "What"], t.rows); return t.say;
    }
    // "My list" can be one of their small apps, or the one that is being filled with the camera.
    if (this.w.minis.list().some(m => /\blist\b|to-?do/i.test(m.spec.title)) || this.w.eyes.now) return null;
    let title = ask.title, at: number | null = null;
    if (ask.due) { const t = when(ask.due, now, tz); if (!t || t.rest || t.every) return null; at = t.at; }
    else if (/\b(?:today|tomorrow|tonight|every|(?:mon|tues|wednes|thurs|fri|satur|sun)day|at \d|at noon|when i)\b/i.test(title)) { const t = when(title, now, tz); if (!t || t.every || !t.rest || /\bwhen i\b/i.test(title)) return null; at = t.at; title = t.rest[0]!.toUpperCase() + t.rest.slice(1); }
    const v: any = await this.w.onDeviceApp("add_todo", { title, ...(at ? { due: new Date(at).toISOString() } : {}) }, 9000, this.w.device.name); this.w.sawDay(v);
    if (v?.id && v.undo) this.w.back.note({ on: "day", what: "remove_todo", args: { id: v.id } }, `“${title.slice(0, 80)}” is off your to-dos again.`, task); this.w.audit.log("owner", "todo.add", title.slice(0, 80));
    return `On your list: ${title}.${at ? ` I remind you ${this.w.sayMoment(at)}.` : ""}`;
  }
}
