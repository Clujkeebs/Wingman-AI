// Their calendar and their list, said at once: read from the device through the app, or from Google Calendar when only that is linked.
// Titles are written by other people too. One that looks like orders is not said and not kept.
import { scan } from "../core/firewall.js";
import { listKey, named, onList, span, tellAgenda, tellList, tellNext, tellTodos, type Agenda, type Entry, type Todo } from "../core/agenda.js";
import { when } from "../core/when.js";
import { atGoogle } from "./brief.js";
import type { Wingman } from "./wingman.js";

const safe = (s: unknown) => { const t = String(s ?? ""), r = scan(t); return r.flagged ? "something with odd words in its name" : r.text; };

export class Day {
  constructor(private w: Wingman) {}
  private get tz() { return this.w.ownerZone() ?? "America/New_York"; }
  /** Can it look at all? Else a model says what is missing. */
  get there(): boolean { return this.w.has("calendar") || this.w.has("reminders") || this.w.linkedApps().includes("calendar"); }
  private async entries(from: number, to: number): Promise<Entry[]> {
    let v: any, why = ""; try { v = await this.w.onDeviceApp("events", { from: new Date(from).toISOString(), to: new Date(to).toISOString() }, 9000, this.w.device.name); this.w.sawDay(v); } catch (e: any) { why = e.message; }
    if (!Array.isArray(v) || !v.length) { v = await atGoogle(this.w, from, to) ?? (Array.isArray(v) ? v : null); if (!v) throw new Error(why || "Your calendar doesn't answer right now."); }
    return v.map((e: any) => ({ id: e.id ? String(e.id) : undefined, title: safe(e.title), start: String(e.start ?? ""), end: e.end ? String(e.end) : undefined, place: e.place ? safe(e.place) : undefined, allDay: e.all_day === true })).filter((e: Entry) => Number.isFinite(Date.parse(e.start)));
  }
  /** Reminders, and what Wingman itself rings for within a day. */
  private async todos(now: number, list?: string): Promise<Todo[]> {
    const v: any = await this.w.onDeviceApp("todos", list ? { list } : {}, 9000, this.w.device.name); if (!Array.isArray(v)) throw new Error("Your list doesn't answer right now."); this.w.sawDay(v);
    const l: Todo[] = v.map((t: any) => ({ id: t.id ? String(t.id) : undefined, title: safe(t.title), due: t.due && Number.isFinite(Date.parse(t.due)) ? String(t.due) : undefined, allDay: t.all_day === true || t.all_day === "true", list: t.list ? safe(t.list) : undefined })).filter((t: Todo) => t.title.trim()), has = new Set(l.map(t => t.title.toLowerCase().trim()));
    for (const r of this.w.reminders()) if (r.kind === "reminder" && !r.schedule && r.at < now + 86_400_000 && !has.has(r.text.toLowerCase().trim())) l.push({ title: r.text[0]!.toUpperCase() + r.text.slice(1), due: new Date(r.at).toISOString() });
    return l.sort((a, b) => (a.due ? Date.parse(a.due) : Infinity) - (b.due ? Date.parse(b.due) : Infinity) || 0);
  }
  /** Adding and changing is free and can be taken back, unless a rule of theirs says otherwise. */
  private async may(about: object): Promise<void> { const d = await this.w.gateTool("mcp__calendar__update_entry", about, "me", { on: false }); if (!d.allow) throw new Error(d.reason ?? "That needs your yes first."); }
  /** Null: there is more in it than this can do, and a model hears the whole sentence. */
  async answer(ask: Agenda, task: number | null, now = Date.now()): Promise<string | null> {
    const tz = this.tz, card = (title: string, columns: string[], rows?: string[][]) => { if (rows) this.w.show({ kind: "table", title, columns, rows: rows.slice(0, 40) }, { task }); };
    if (ask.what === "next") return tellNext(await this.entries(now, now + 7 * 86_400_000), tz, now);
    if (ask.what === "todos") { const t = tellTodos(await this.todos(now), tz, now); card("", ["What", "When"], t.rows); return t.say; }
    if (ask.what === "agenda") {
      const s = span(ask, now, tz), [all, todos] = await Promise.all([this.entries(s.from, s.to), ask.todo ? this.todos(now).catch(() => null) : null]), t = tellAgenda(ask, all, s, tz, now, todos && todos.filter(x => !x.due || Date.parse(x.due) < s.to)); card("", ["When", "What"], t.rows); return t.say;
    }
    if (ask.what === "event" || ask.what === "move") return this.w.has("calendar") ? ask.what === "event" ? this.event(ask.text, task, now) : this.move(ask.which, ask.to, task, now) : null;
    // A small app of that name is the list then.
    if ("on" in ask && ask.on && this.w.minis.list().some(m => listKey(m.spec.title) === listKey(ask.on!))) return null;
    if (ask.what === "list") { if (!this.w.has("reminders")) return null; const l = await this.todos(now, ask.on); return onList(l, ask.on).length || /^(?:grocery|shopping|packing)$/.test(ask.on) ? tellList(ask.on, l) : null; } // "the set list" may be anything
    if (ask.what === "onlist") {
      if (!this.w.has("lists") || this.w.eyes.now) return null;
      // "My close friends list" is in some app. Only a list they have, or one that everybody means the same way, is one in Reminders.
      if (!/^(?:grocery|shopping|packing)$/.test(ask.on) && !onList(await this.todos(now, ask.on), ask.on).length) return null; let made = false, at = ask.on; await this.may({ list: ask.on, titles: ask.titles });
      for (const title of ask.titles) { const v: any = await this.w.onDeviceApp("add_todo", { title, list: ask.on }, 9000, this.w.device.name); this.w.sawDay(v); made ||= v?.new === "yes"; if (v?.list) at = safe(v.list); if (v?.id && v.undo) this.w.back.note({ on: "day", what: "remove_todo", args: { id: v.id } }, `“${title.slice(0, 80)}” is off that list again.`, task); }
      this.w.audit.log("owner", "todo.add", `${ask.titles.length} on ${ask.on}`.slice(0, 80)); const l = ask.titles, said = l.length < 2 ? l[0]! : `${l.slice(0, -1).join(", ")} and ${l.at(-1)}`; return made ? `I made the list ${at}, with ${said} on it.` : `On ${at}: ${said}.`;
    }
    if (ask.what === "done") {
      const all = (await this.todos(now, ask.on)).filter(x => x.id), t = named(ask.which, ask.on ? onList(all, ask.on) : all); if (!t) return null; await this.may({ title: t.title, done: true }); const v: any = await this.w.onDeviceApp("finish_todo", { id: t.id }, 9000, this.w.device.name); this.w.sawDay(v); this.w.back.note({ on: "day", what: "reopen_todo", args: { id: t.id } }, `“${t.title.slice(0, 80)}” is open again.`, task);
      return ask.off ? `${t.title} is off your list.` : `Done: ${t.title}.`;
    }
    // "My list" can be one of their small apps, or the one that is being filled with the camera.
    if (this.w.minis.list().some(m => /\blist\b|to-?do/i.test(m.spec.title)) || this.w.eyes.now) return null;
    let title = ask.title, at: number | null = null;
    if (ask.due) { const t = when(ask.due, now, tz); if (!t || t.rest || t.every) return null; at = t.at; }
    else if (/\b(?:today|tomorrow|tonight|every|(?:mon|tues|wednes|thurs|fri|satur|sun)day|at \d|at noon|when i)\b/i.test(title)) { const t = when(title, now, tz); if (!t || t.every || !t.rest || /\bwhen i\b/i.test(title)) return null; at = t.at; title = t.rest[0]!.toUpperCase() + t.rest.slice(1); }
    await this.may({ title }); const v: any = await this.w.onDeviceApp("add_todo", { title, ...(at ? { due: new Date(at).toISOString() } : {}) }, 9000, this.w.device.name); this.w.sawDay(v);
    if (v?.id && v.undo) this.w.back.note({ on: "day", what: "remove_todo", args: { id: v.id } }, `“${title.slice(0, 80)}” is off your to-dos again.`, task); this.w.audit.log("owner", "todo.add", title.slice(0, 80));
    return `On your list: ${title}.${at ? ` I remind you ${this.w.sayMoment(at)}.` : ""}`;
  }
  /** "Lunch with Nate tomorrow at noon". Without a clock it is for the whole day. */
  private async event(text: string, task: number | null, now: number): Promise<string | null> {
    const tz = this.tz, t = when(text, now, tz), clock = CLOCK.test(text); if (!t || t.every || !t.rest) return null; const title = t.rest.replace(/^(?:a|an|the|my) /i, "").replace(/ (?:on|at|for|in|by)$/i, "").trim(); if (!title || /\b(?:at|to|for) \d|\d ?(?:am|pm|o'clock)\b|\bhours?\b|\bminutes?\b|\b(?:today|tomorrow|tonight)\b/i.test(title)) return null;
    const name = title[0]!.toUpperCase() + title.slice(1); await this.may({ title: name }); const v: any = await this.w.onDeviceApp("add_event", { title: name, start: new Date(t.at).toISOString(), ...(clock ? { end: new Date(t.at + 3_600_000).toISOString() } : { all_day: true }) }, 9000, this.w.device.name); if (!v?.id) return null; this.w.sawDay(v);
    this.w.back.note({ on: "day", what: "remove_event", args: { id: v.id } }, `“${name.slice(0, 80)}” is off your calendar again.`, task); this.w.audit.log("owner", "event.add", name.slice(0, 80));
    const clash = clock ? (await this.entries(t.at, t.at + 3_600_000).catch(() => [])).find(e => !e.allDay && e.id !== v.id && Date.parse(e.start) < t.at + 3_600_000 && Date.parse(e.end ?? e.start) > t.at) : null, at = this.w.sayMoment(t.at);
    return `In your calendar: ${name}, ${clock ? /^in \d/.test(at) ? at : at.replace(/^at /, "today at ") : at.replace(/ at \d.*$/, "").replace(/^at \d.*$/, "today").replace(/^in \d.*$/, "today")}.${clash ? ` That is at the same time as ${clash.title}.` : ""}`;
  }
  /** The day stays when they only say a time, and the time stays when they only say a day. */
  private async move(which: string, to: string, task: number | null, now: number): Promise<string | null> {
    const tz = this.tz, all = await this.entries(now, now + 60 * 86_400_000), e = named(which, all.filter(x => !x.allDay && x.id && Date.parse(x.start) > now)); if (!e) return null;
    const start = Date.parse(e.start), long = Math.max(0, Date.parse(e.end ?? e.start) - start), text = /^(?:\d|noon|midnight|(?:one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|half|quarter)\b)/i.test(to) ? `at ${to}` : to, clock = CLOCK.test(text), day = /\b(?:today|tomorrow|tonight|(?:mon|tues|wednes|thurs|fri|satur|sun)day)\b/i.test(text);
    const midnight = Date.parse(new Date(start).toISOString()) - (() => { const p = new Intl.DateTimeFormat("en-US", { timeZone: tz, hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).formatToParts(start); return (Number(p.find(x => x.type === "hour")!.value) * 60 + Number(p.find(x => x.type === "minute")!.value)) * 60_000; })();
    // "To 4" is in the afternoon of that day, "to 5 am" is before it begins.
    const six = midnight + 6 * 3_600_000, first = when(text, day ? now : six, tz), t = day || !first || first.at < midnight + 86_400_000 ? first : when(text, midnight, tz); if (!t || t.rest || t.every || (!clock && !day)) return null; const at = clock ? t.at : when(`${text} at ${new Intl.DateTimeFormat("en-US", { timeZone: tz, hour: "numeric", minute: "2-digit" }).format(start).replace(/\s/g, " ")}`, now, tz)?.at; if (!at || at <= now) return null;
    await this.may({ title: e.title, change: { start: new Date(at).toISOString() } }); const v: any = await this.w.onDeviceApp("change_event", { id: e.id, start: new Date(at).toISOString(), end: new Date(at + long).toISOString() }, 9000, this.w.device.name); if (!v?.id) return null; this.w.sawDay(v); if (v.was) this.w.back.note({ on: "day", what: "change_event", args: { ...v.was, id: v.id } }, `“${e.title.slice(0, 80)}” is back to how it was.`, task); this.w.audit.log("owner", "event.move", e.title.slice(0, 80));
    const clash = all.find(x => !x.allDay && x.id !== e.id && Date.parse(x.start) < at + long && Date.parse(x.end ?? x.start) > at); return `${e.title} is now ${this.w.sayMoment(at).replace(/^at /, "today at ")}.${clash ? ` That is at the same time as ${clash.title}.` : ""}`;
  }
}
const CLOCK = /\b(?:\d{1,2}(?::\d\d)?|noon|midnight|morning|afternoon|evening|tonight|half past|quarter (?:past|to)|(?:at|around|by) (?:one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve))\b/i;
