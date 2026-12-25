// What the app on their device does with Apple's own interfaces, so that nothing has to tap for it: alarms that ring through silent mode
// and without a server, their music, their Shortcuts with what comes back, and the screen, but only while they share it themselves.
import { kvGet, kvSet } from "../core/db.js";
import { tuned, type Tune } from "../core/tunes.js";
import type { Wingman } from "./wingman.js";

const DAYS = ["sun", "mon", "tue", "wed", "thu", "fri", "sat"], KEY = "alarms:kept";
type Kept = Record<string, { id: string; at: number; text: string; schedule: string; device: string }>;
/** The device repeats by days of the week. */
export const daysOf = (schedule: string | null): string[] | null => !schedule ? [] : /^daily /.test(schedule) ? DAYS : /^weekdays /.test(schedule) ? DAYS.slice(1, 6) : /^weekly /.test(schedule) ? [schedule.split(" ")[1]!] : null;

export class Native {
  private sharing = new Set<string>();
  private busy?: Promise<void>; private again = false;
  constructor(private w: Wingman) { w.on(e => { if (e.type === "reminders") void this.alarms(); }); }

  // ---------- alarms ----------
  /** Wingman's own alarms, set on the device as real ones too: they ring when it is closed, silent, or can't reach anything. */
  alarms(): Promise<void> { if (this.busy) { this.again = true; return this.busy; } return this.busy = this.settle().catch(e => this.w.log(`alarms: ${e.message}`)).finally(() => { this.busy = undefined; if (this.again) { this.again = false; void this.alarms(); } }); }
  private kept(): Kept { try { return JSON.parse(kvGet(this.w.db, KEY) ?? "{}"); } catch { return {}; } }
  private async settle() {
    const w = this.w, on = w.withCan("alarm"); if (!on) return; const kept = this.kept(), want = w.reminders().filter(r => r.kind === "alarm" && r.at > Date.now() + 5000); if (!want.length && !Object.keys(kept).length) return;
    // An app that was put on anew has none of them any more.
    const there: any = await w.onDeviceApp("alarm", { do: "list" }, 8000, on), ids = Array.isArray(there) ? new Set(there.map((a: any) => a?.id)) : null; if (ids) { for (const [id, k] of Object.entries(kept)) if (k.device === on && !ids.has(k.id)) delete kept[id]; kvSet(w.db, KEY, JSON.stringify(kept)); }
    const same = (k: Kept[string], r: (typeof want)[number]) => k.text === r.text && k.schedule === (r.schedule ?? "") && (r.schedule ? true : k.at === r.at) && k.device === on;
    for (const [id, k] of Object.entries(kept)) { const r = want.find(x => String(x.id) === id); if (r && same(k, r)) continue; if (k.device !== on) continue; await w.onDeviceApp("alarm", { do: "cancel", id: k.id }, 8000, on).catch(() => {}); delete kept[id]; kvSet(w.db, KEY, JSON.stringify(kept)); }
    for (const r of want) { if (kept[r.id]) continue; const days = daysOf(r.schedule); if (!days) continue;
      const a: any = await w.onDeviceApp("alarm", { do: "set", title: r.text || "Alarm", at: new Date(r.at).toISOString(), ...(days.length ? { repeat: days } : {}) }, 30_000, on); if (typeof a?.id !== "string") continue;
      kept[r.id] = { id: a.id, at: r.at, text: r.text, schedule: r.schedule ?? "", device: on }; kvSet(w.db, KEY, JSON.stringify(kept)); w.audit.log("wingman", "alarm.device", String(r.id)); }
  }
  /** The device rings by itself for this one, so Wingman only writes it down. */
  rings(id: number): boolean { return !!this.kept()[id]; }
  /** It rang, once and for all. */
  rang(id: number, more: boolean) { if (more) return; const k = this.kept(); if (k[id]) { delete k[id]; kvSet(this.w.db, KEY, JSON.stringify(k)); } }

  // ---------- music ----------
  async music(t: Tune): Promise<string> { const r = await this.w.onDeviceApp("music", t, t.do === "play" ? 45_000 : 6000, this.w.device.name); this.w.audit.log("wingman", "app.music", t.do); return tuned(t, r); }

  // ---------- their Shortcuts ----------
  /** What it gave back is whatever that shortcut put together, so it is data. */
  async shortcut(name: string, input?: string): Promise<{ how: "ran" | "waits"; result: string }> {
    const r: any = await this.w.onDeviceApp("shortcut", { name, ...(input ? { input } : {}) }, 65_000, this.w.device.name); this.w.audit.log("wingman", "app.shortcut", name.slice(0, 80));
    return { how: r?.how === "waits" ? "waits" : "ran", result: typeof r?.result === "string" ? r.result.trim().slice(0, 8000) : "" };
  }

  // ---------- the screen, while they share it ----------
  shares(device: string, on: boolean) { if (on === this.sharing.has(device)) return; if (on) this.sharing.add(device); else this.sharing.delete(device); this.w.audit.log("owner", on ? "screen.share" : "screen.share.end", device); this.w.refreshWarm(); }
  gone(device: string) { this.sharing.delete(device); }
  shared(device = this.w.device.name) { return this.sharing.has(device) && this.w.has("screen", device); }
  /** The newest picture. Without sharing the button to start it is put in front of them, and that is said. */
  async look(): Promise<Buffer> {
    const w = this.w, on = w.device.name, name = on === "iphone" ? "iPhone" : "iPad"; if (!w.has("screen", on)) throw new Error(w.has("open", on) ? `this ${name} can't share its screen with Wingman; a screenshot they add with the plus works` : `Wingman isn't open on their ${name}`);
    if (!this.shared(on)) { await w.onDeviceApp("screen", { do: "ask" }, 8000, on); throw new Error(`they don't share their screen right now. The button to start is in front of them on the ${name}: they tap it, choose Start Broadcast, and ask again`); }
    const r: any = await w.onDeviceApp("screen", { do: "look" }, 9000, on), jpeg = typeof r?.image === "string" && r.image.length < 600_000 ? Buffer.from(r.image, "base64") : null; if (!jpeg || jpeg.length < 500 || jpeg[0] !== 0xff || jpeg[1] !== 0xd8) throw new Error("no picture came"); w.audit.log("wingman", "screen.look", on); return jpeg;
  }
}
