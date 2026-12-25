// "Undo that." Wingman does small things without asking first, so each of them can be taken back: entries in the owner's
// calendar and Reminders, in their small apps, their agents, and Wingman's own reminders and rules. What one answer did goes back together,
// the newest part first, for a day, and once. What was sent to somebody can't be taken back, and is never listed here.
import { kvSet, type DB } from "../core/db.js";
import type { Was } from "./crew.js";
import type { Wingman } from "./wingman.js";

export type Act =
  /** One call to the app on their device that turns it around. */
  | { on: "day"; what: string; args: Record<string, unknown>; /** An entry in the calendar as it is now, so that it can still be given another time. */ set?: { title: string; at: number; long: number } }
  /** A reminder, timer or alarm: gone again, or set again. */
  | { on: "job"; id: number; active: boolean }
  /** One of those that rang at another time. */
  | { on: "time"; id: number; at: number; schedule: string | null; long?: number }
  /** An entry of a small app as it was, and as it was left. Null: there was none. */
  | { on: "row"; app: string; id: number; was: string | null; now: string | null }
  | { on: "when"; id: number }
  /** An automation: away again, back again, or as it was in that version. */
  | { on: "flow"; id: number; to: "away" | "back" | number }
  /** Settings as they were: what is kept under a name (null: nothing), and rule cards that were on or off. */
  | { on: "set"; kv: [string, string | null][]; rules: [number, boolean][] }
  /** A small app with all that is in it. */
  | { on: "mini"; id: number }
  /** An agent as it was: its name, its hours, its pause, or that it was there. */
  | { on: "agent"; id: number; was: Was }
  /** Files on their Mac or PC that were moved or renamed, the way back. */
  | { on: "files"; door: number; moves: { from: string; to: string }[]; clear: string[] };
interface Row { id: number; ts: number; task: number | null; acts: string }
interface Part { act: Act; say: string }
const DAY = 24 * 3_600_000;

export class Back {
  constructor(private w: Wingman, private db: DB = w.db) { db.exec("create table if not exists back (id integer primary key, ts integer not null, task integer, acts text not null)"); }
  /** Keeps how to turn one thing around. `say` is the sentence once that is done. */
  note(act: Act, say: string, task: number | null = this.w.warmTask) {
    const part: Part = { act, say: say.slice(0, 200) }, same = task == null ? undefined : this.db.prepare("select * from back where task=?").get(task) as Row | undefined;
    if (same) this.db.prepare("update back set acts=?, ts=? where id=?").run(JSON.stringify([...JSON.parse(same.acts), part].slice(-60)), Date.now(), same.id);
    else this.db.prepare("insert into back(ts,task,acts) values(?,?,?)").run(Date.now(), task, JSON.stringify([part]));
    this.db.prepare("delete from back where ts<?").run(Date.now() - DAY); if (task != null) this.w.emit({ type: "back", task, id: this.ofTask(task) });
  }
  private row(where: string, ...a: (number | null)[]) { return this.db.prepare(`select * from back where ts>? and ${where} order by ts desc, id desc limit 1`).get(Date.now() - DAY, ...a) as Row | undefined; }
  /** The newest thing that can go back, not older than this. */
  last(ms = 3_600_000): { id: number; ts: number; task: number | null } | null { const r = this.row("ts>?", Date.now() - ms); return r ? { id: r.id, ts: r.ts, task: r.task } : null; }
  /** The one thing with a time that the newest step set. Null when it was something else, or more than one. */
  timed(): Act | null { const r = this.row("ts>?", Date.now() - 3_600_000), l = r ? (JSON.parse(r.acts) as Part[]).map(p => p.act).filter(a => a.on === "time" || a.on === "job" && !a.active || a.on === "day" && !!a.set) : []; return l.length === 1 ? l[0]! : null; }
  /** What could go back, each with what would be said then. */
  recent(): { id: number; say: string }[] { return (this.db.prepare("select * from back where ts>? order by ts desc limit 8").all(Date.now() - DAY) as unknown as Row[]).map(r => ({ id: r.id, say: (JSON.parse(r.acts) as Part[]).map(p => p.say).join(" ") })); }
  ofTask(task: number): number | null { return this.row("task=?", task)?.id ?? null; }
  private taking = new Set<number>();
  /** Turns it around. What does not work stays, so it can be tried again. */
  async take(id = this.last()?.id): Promise<{ ok: boolean; say: string }> {
    const r = id == null ? undefined : this.row("id=?", id); if (!r) return { ok: false, say: "There is nothing I can take back." };
    // Two taps, or a tap and a word, are one wish.
    if (this.taking.has(r.id)) return { ok: false, say: "I'm already on it." }; this.taking.add(r.id);
    try { return await this.turnAll(r); } finally { this.taking.delete(r.id); }
  }
  private async turnAll(r: Row): Promise<{ ok: boolean; say: string }> {
    const left = JSON.parse(r.acts) as Part[], said: string[] = [], buts: string[] = []; let why = "";
    while (left.length) { const p = left.at(-1)!; let but: string | void; try { but = await this.turn(p.act); } catch (e: any) { why = String(e?.message ?? e); break; } if (but) buts.push(but); said.push(but || p.say); left.pop(); }
    if (left.length) this.db.prepare("update back set acts=? where id=?").run(JSON.stringify(left), r.id); else this.db.prepare("delete from back where id=?").run(r.id);
    this.w.audit.log("owner", "undo", said.join(" ").slice(0, 300) || why.slice(0, 200)); if (r.task != null) this.w.emit({ type: "back", task: r.task, id: left.length ? r.id : null });
    const did = said.length === 1 ? said[0]! : said.length ? [`${buts.length ? "The rest is" : `All ${said.length} are`} taken back.`, ...buts].reverse().join(" ") : "";
    return left.length ? { ok: false, say: `${said.length ? `${said.length} of ${said.length + left.length} are taken back. ` : "I couldn't take that back. "}${why}` } : { ok: true, say: did };
  }
  /** A sentence when it isn't all as it was. */
  private async turn(a: Act): Promise<string | void> {
    const w = this.w;
    if (a.on === "day") { w.sawDay(await w.onDeviceApp(a.what, a.args)); return; }
    if (a.on === "files") return w.computers.putBack(a); if (a.on === "when") return w.whens.remove(a.id); if (a.on === "flow") { if (a.to === "away") w.flows.flows.remove(a.id); else if (a.to === "back") w.flows.flows.revive(a.id); else w.flows.restore(a.id, a.to); return; } if (a.on === "agent") return w.crew.restore(a.id, a.was); if (a.on === "set") { for (const [k, v] of a.kv) if (v === null) w.db.prepare("delete from kv where k=?").run(k); else kvSet(w.db, k, v); for (const [id, on] of a.rules) w.rules.setActive(id, on); return; } if (a.on === "mini") { w.minis.revive(a.id); w.emit({ type: "minis" }); return; }
    if (a.on === "row") { const app = w.minis.get(a.app); if (!app) throw new Error("That app is gone."); w.minis.put(app, a.id, a.was, a.now); w.emit({ type: "minis" }); return; }
    if (a.on === "time") { if (!w.reschedule(a.id, a.at, a.schedule, a.long)) throw new Error("Its time has passed."); return; }
    if (!a.active) return w.cancelReminder(a.id);
    if (!w.reinstate(a.id)) throw new Error("Its time has passed.");
  }
}
