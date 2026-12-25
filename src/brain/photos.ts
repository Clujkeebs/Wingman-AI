// Their own photos and videos, on the device they hold. Finding and showing happens there and nothing leaves it: this server hears how many
// there are and when they were taken. Only a picture they want something done with comes here, and is forgotten after ten minutes like
// one they held up. Deleting is asked by iOS itself, and the photos lie in Recently Deleted for thirty days.
import { randomUUID } from "node:crypto";
import { kindName, type Kind, type Photos as Ask, type Wanted } from "../core/photos.js";
import type { Wingman } from "./wingman.js";

export interface Photo { id: string; at: number; kind: Kind }
interface Found { count: number; items: Photo[]; limited: boolean; /** How many it looked through for what is in them. */ looked?: number; all?: boolean }
const FRESH = 15 * 60_000, MOST = 12, one = (x: unknown, n: number) => String(x ?? "").slice(0, n);

export class PhotoRoll {
  /** `more`: there were more than came along, and all of them are meant with "those". */
  private shown: { at: number; items: Photo[]; more?: Wanted } | null = null;
  private waits = new Map<string, Map<number, Buffer>>();
  constructor(private w: Wingman) {}
  get there() { return this.w.has("photos"); }
  private those(): Record<string, unknown> { const s = this.shown; return s?.more ? this.want(s.more) : { ids: s?.items.map(i => i.id) ?? [] }; }
  /** "Delete those": as long as nothing else was done on the screen since. */
  recent(touched = 0): boolean { return !!this.shown && this.shown.at > touched && Date.now() - this.shown.at < FRESH; }
  private ask(args: Record<string, unknown>, ms: number): Promise<any> { return this.w.onDeviceApp("photos", args, ms, this.w.device.name); }
  private want(a: Wanted, limit = 60) { return { kind: a.kind, from: a.span?.from ? new Date(a.span.from).toISOString() : undefined, to: a.span?.to ? new Date(a.span.to).toISOString() : undefined, last: a.last, about: a.about, limit }; }

  /** What is in them is looked for on the device, which takes a while the first time. */
  async find(a: Wanted, limit = 60): Promise<Found> {
    const r = await this.ask({ do: "find", ...this.want(a, limit) }, a.about ? 40_000 : 60_000), items = (Array.isArray(r?.items) ? r.items : []).slice(0, limit).map((x: any) => ({ id: one(x?.id, 120), at: Number(x?.at) || 0, kind: a.kind })).filter((x: Photo) => x.id);
    const count = Math.max(Number(r?.count) || 0, items.length), more: Wanted | undefined = count > items.length && !a.about ? { ...a, span: { from: a.span?.from, to: a.span?.to ?? Date.now(), said: a.span?.said ?? "" } } : undefined;
    this.shown = items.length ? { at: Date.now(), items, more } : null; return { count, items, limited: r?.limited === true, looked: Number(r?.looked) || undefined, all: r?.all !== false };
  }
  private show(f: Found, task: number | null) { this.w.show({ kind: "photos", ids: f.items.slice(0, 40).map(i => i.id), count: f.count }, { task }); }
  /** The pictures themselves, small enough for a page or a model. They come in one by one over their own way. */
  async get(items: Photo[]): Promise<Buffer[]> {
    if (!items.length) throw new Error("Which photo?"); if (items.length > MOST) throw new Error(`${MOST} at a time at most.`); const ticket = randomUUID(), got = new Map<number, Buffer>(); this.waits.set(ticket, got);
    try { await this.ask({ do: "get", ids: items.map(i => i.id), ticket }, 90_000); } finally { this.waits.delete(ticket); }
    const all = items.map((_, i) => got.get(i)).filter((b): b is Buffer => !!b); if (!all.length) throw new Error("The device didn't hand over that photo. It may only be in iCloud."); this.w.audit.log("owner", "photos.get", `${all.length}`); return all;
  }
  /** From the device, for a ticket that is waiting. */
  take(ticket: string, i: number, jpeg: Buffer): boolean { const w = this.waits.get(ticket); if (!w || !Number.isInteger(i) || i < 0 || i >= MOST) return false; w.set(i, jpeg); return true; }
  async remove(a: Record<string, unknown>): Promise<string> {
    const r = await this.ask({ do: "delete", ...a }, 120_000), n = Number(r?.deleted) || 0; this.w.audit.log("owner", "photos.delete", String(n)); if (!n) return r?.none ? "There is nothing to delete." : "Nothing was deleted.";
    this.shown = null; return `${n === 1 ? "It's" : `${n.toLocaleString("en-US")} are`} deleted. For 30 days ${n === 1 ? "it lies" : "they lie"} in Recently Deleted.`;
  }

  /** Null: none of theirs, and it may have meant one from somewhere else. */
  async answer(a: Ask, task: number | null): Promise<string | null> {
    if (a.do === "delete") return this.remove(a.those ? this.those() : this.want(a));
    const f = await this.find(a), days = a.span ? ` ${a.span.said}` : "", what = kindName(a.kind, f.count), few = f.limited ? " I only see the photos you picked for me; the Settings app changes that, under Wingman." : "";
    if (a.do === "count") return `${f.count ? `${f.count.toLocaleString("en-US")} ${what}` : `No ${kindName(a.kind, 0)}`}${days}.${few}`;
    if (!f.count && a.maybe) return null; if (!f.count) return a.about ? `I found none with ${a.about}${days}${f.looked && !f.all ? `, in the newest ${f.looked.toLocaleString("en-US")}` : ""}.${few}` : `There are no ${kindName(a.kind, 0)}${days}.${few}`;
    this.show(f, task); return `${f.count === 1 ? "Here it is." : a.about ? `${f.count.toLocaleString("en-US")} could be it.` : a.last ? `The last ${f.count}.` : `${f.count.toLocaleString("en-US")} ${what}${days}.`}${few}`;
  }

  /** "1,3", "2-5", "last 4", "all": which ones of those that were found last. */
  private which(s: string): Photo[] {
    const l = this.shown && Date.now() - this.shown.at < FRESH ? this.shown.items : []; if (!l.length) throw new Error("find them first"); const t = s.toLowerCase().trim(); if (!t || t === "all") return l; const m = t.match(/^(?:last|newest|first) ?(\d+)?$/); if (m) return l.slice(0, Number(m[1] ?? 1));
    const out = new Set<number>(); for (const p of t.split(/[ ,]+/)) { const r = p.match(/^#?(\d+)(?:-(\d+))?$/); if (!r) throw new Error('say which by number: "1,3" or "2-5"'); for (let i = Number(r[1]); i <= Math.min(Number(r[2] ?? r[1]), l.length); i++) out.add(i - 1); }
    const picked = [...out].map(i => l[i]).filter((x): x is Photo => !!x); if (!picked.length) throw new Error(`there are ${l.length}`); return picked;
  }
  /** For the owner's own session. `look` hands the pictures back to be seen. */
  async tool(a: { do: "find" | "look" | "show" | "delete" | "list"; kind?: Kind; from?: string; to?: string; last?: number; about?: string; which?: string; app?: string }): Promise<{ text: string; pictures?: Buffer[] }> {
    if (a.do === "find") {
      const t = (s?: string) => { if (!s) return undefined; const n = Date.parse(s); if (!Number.isFinite(n)) throw new Error("from and to are ISO times"); return n; }, from = t(a.from), to = t(a.to), f = await this.find({ kind: a.kind ?? "photo", last: a.last, about: a.about?.trim() || undefined, ...(from || to ? { span: { from, to, said: "" } } : {}) }, 40);
      return { text: f.count ? `${f.count} found${f.count > f.items.length ? `, the newest ${f.items.length} are` : ""}, newest first:\n${f.items.map((p, i) => `${i + 1}. ${p.kind}, ${this.w.sayDate(new Date(p.at).toISOString())}`).join("\n")}${f.looked && !f.all ? `\n(only the newest ${f.looked} were looked through)` : ""}${f.limited ? "\n(they let you see only some of their photos)" : ""}` : "none" };
    }
    if (a.do === "show") { const l = this.which(a.which ?? "all"); this.show({ count: l.length, items: l, limited: false }, this.w.warmTask); return { text: "they see them now" }; }
    if (a.do === "delete" && !a.which?.trim()) throw new Error("say which of them, or all"); if (a.do === "delete") { const l = this.which(a.which!); return { text: await this.remove(/^\s*all\s*$/i.test(a.which!) ? this.those() : { ids: l.map(i => i.id) }) }; }
    const l = this.which(a.which ?? (a.do === "list" ? "all" : "last")); if (a.do === "look" && l.length > 6) throw new Error("six at a time at most");
    if (a.do === "look") { const all = await this.get(l); this.w.eyes.hold(all); return { text: `${all.length === 1 ? "The picture" : `${all.length} pictures`}. "photo" now means ${all.length === 1 ? "it" : "them"}, for attach and camera keep or give.`, pictures: all }; }
    // Each goes the way of a thing held up to the camera, so it is read, counted and kept with its picture.
    const s = this.w.eyes.start(a.app && !this.w.minis.find(a.app) ? a.app : "", a.app ?? ""); let bad = 0, same = 0; const names: string[] = [];
    for (let i = 0; i < Math.min(l.length, 40); i += 4) { const some = await this.get(l.slice(i, i + 4)); await Promise.all(some.map(jpg => this.w.eyes.show(s.id, jpg).then(r => { names.push(...r.added.map(x => x.name)); same += r.again.length; if (!r.added.length && !r.again.length) bad++; }, e => { bad++; this.w.log(`photos list: ${e.message}`); }))); }
    const slug = this.w.eyes.view(s)?.slug, end = await this.w.eyes.end(s.id); if (slug && names.length) this.w.show({ kind: "mini", slug }, { task: this.w.warmTask }); return { text: `${names.length} written down: ${names.slice(0, 40).join(", ") || "nothing"}.${same ? ` ${same} were there already.` : ""}${bad ? ` ${bad} photo${bad > 1 ? "s" : ""} had nothing to read on ${bad > 1 ? "them" : "it"}.` : ""}${l.length > 40 ? ` Only the first 40 of ${l.length}.` : ""} ${end}` };
  }
}
