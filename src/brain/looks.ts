// "Make me three versions of a page for my shop." Two to four finished designs of the same thing, made at the same time and
// each in a direction of its own, so they really differ. They stand side by side under the answer as pictures and open as real
// pages. The owner picks one, has it changed by saying what, puts it online or gets it as a PDF. Each is one file of HTML,
// written from the owner's words and what Wingman knows of them; it is shown in a sandbox and can reach nothing here.
import { randomBytes } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { z } from "zod";
import type { DB } from "../core/db.js";
import { gauge } from "../core/gauge.js";
import { Browsers } from "../hands/browser.js";
import { publishSite, siteName } from "./sites.js";
import type { Kept } from "./shelf.js";
import { discreet, jsonOf, think } from "./think.js";
import type { Wingman } from "./wingman.js";

/** How it is looked at: a page that scrolls, a sheet of paper, a square post, a slide. */
export const SHAPES = { page: { width: 1180, height: 1475 }, sheet: { width: 1000, height: 1414 }, square: { width: 1080, height: 1080 }, slide: { width: 1280, height: 720 } } as const;
export type Shape = keyof typeof SHAPES;
export interface Look { name: string; note: string; state: "making" | "ready" | "failed"; /** Goes up with every change, so an old picture is not shown for a new design. */ v: number; /** Made by an AI that keeps what it reads, so there is nothing about them in it. */ open?: boolean }
export interface Looks { id: string; at: number; title: string; site: string; shape: Shape; what: string; items: Look[]; picked: number | null; online: string | null }
export const Make = z.object({ what: z.string().trim().min(6).max(6000), count: z.number().int().min(1).max(4).default(3), shape: z.enum(["page", "sheet", "square", "slide"]).default("page") });

const WAYS = `You are the design lead of a studio. A client wants to see several finished designs of one thing and pick one. Plan them so that nobody could mistake one for another: a different idea, layout, typeface and colour world for each, and each right for this subject and the people it is for.
Answer with one JSON object and nothing else: {"title":"what it is, at most 5 words","ways":[{"name":"one or two words for its character","note":"what makes it different, at most 9 words, plain","plan":"60 to 110 words for the designer: the idea, what stands first and large, the layout, 4 to 6 colours as hex, the typefaces, the shapes, one thing one remembers"}]}
Take every way from the subject itself: its materials, places, tools, words. These looks are worn out and only allowed when the client asks for them: a cream background with a serif headline and terracotta; near black with one neon colour; a row of equal rounded cards with soft shadows; purple gradients; small capitals above every heading; emoji as icons.`;
const DRAW = `You are a designer who writes HTML and CSS by hand. Make the design exactly in the direction you are given, finished, as one complete HTML file. Answer with the file only, from <!doctype html> to </html>.
- Everything is in this file: CSS in a <style>, drawings as SVG or CSS. No pictures from the web and no invented photos: where a photo belongs, draw something fitting or make the type carry it. You may load at most two typefaces from fonts.googleapis.com, with a good fallback.
- It has to be complete without any script: nothing is hidden until something runs or scrolls.
- Real words from the brief, and what it says is right: use it as it stands. Never invent a price, an address, a date, a review, a number or a name: where a fact is missing, leave the part out, or write a short plain placeholder in square brackets when it cannot be left out.
- Text is readable: enough contrast, body text of at least 16 pixels, lines of at most 75 characters. Nothing overlaps or is cut off. Clear spacing on one scale.
- lang, title and a viewport tag are set.`;
const FIT: Record<Shape, string> = {
  page: "It is a web page. It works from a phone of 390 pixels to a wide screen, the menu folds sensibly, links and buttons are real elements with visible focus. The first screen says what this is and what to do.",
  sheet: "It is a sheet for print, exactly 1000 by 1414 pixels, one page. html and body have that size and overflow hidden. It has to be read from two metres away: one large thing, then the facts.",
  square: "It is a picture for a post, exactly 1080 by 1080 pixels. html and body have that size and overflow hidden. Few words, very large.",
  slide: "It is one slide, exactly 1280 by 720 pixels. html and body have that size and overflow hidden. One thought.",
};
const EDIT = `You are a designer who writes HTML and CSS by hand. You get a finished design as one HTML file and what its owner wants changed. Change exactly that, keep everything else, and keep the rules it was made by: one complete file, no pictures from the web, no invented facts, complete without scripts, nothing cut off or overlapping. Answer with the whole file only, from <!doctype html> to </html>.`;

/** The file in an answer, whatever was written around it. Null when it is not a whole one. */
export function pageOf(text: string): string | null {
  const a = text.search(/<!doctype html|<html[\s>]/i), b = text.toLowerCase().lastIndexOf("</html>"); if (a < 0 || b <= a) return null;
  const html = text.slice(a, b + 7); return /<body[\s>]/i.test(html) && html.length > 400 && html.length < 400_000 ? html : null;
}

export class LooksRoom {
  /** Set in tests. */
  think: typeof think = think;
  render: (html: string, shape: Shape, as?: "jpeg" | "pdf") => Promise<Buffer> = (html, shape, as) => this.w.web.render(html, SHAPES[shape], as, shape === "page" ? 800 : undefined);
  /** Words that are cut off, on a wide screen or on a phone. */
  check: (html: string, shape: Shape) => Promise<string[]> = async (html, shape) => {
    const cut = await this.w.web.cutOff(html, SHAPES[shape], shape !== "page"); if (shape !== "page") return cut;
    return [...cut, ...(await this.w.web.cutOff(html, { width: 390, height: 844 }, false)).map(x => `${x} (on a phone)`)];
  };
  private halt = new AbortController();
  /** The last time one was made or changed: "the second one" is about them for a while. */
  touched = 0;
  /** "Stop": nothing more is drawn, and what was not finished never lands. */
  stop() { this.halt.abort(); this.halt = new AbortController(); }
  /** Changes to one design come one after the other, so each builds on the one before. */
  private queue = new Map<string, Promise<unknown>>();
  private async after<T>(key: string, job: () => Promise<T>): Promise<T> {
    const mine = (this.queue.get(key) ?? Promise.resolve()).catch(() => {}).then(job); this.queue.set(key, mine);
    try { return await mine; } finally { if (this.queue.get(key) === mine) this.queue.delete(key); }
  }
  constructor(private w: Wingman) { this.db.exec("create table if not exists looks (id text primary key, at integer not null, title text not null, site text not null, shape text not null, what text not null, items text not null, picked integer, online text)");
    // A restart in the middle: what was there before is there, the rest has to be asked for again.
    for (const r of this.db.prepare("select id, items from looks where items like '%making%'").all() as any[]) this.db.prepare("update looks set items=? where id=?").run(JSON.stringify((JSON.parse(r.items) as Look[]).map((x, i) => x.state === "making" ? { ...x, state: this.html(r.id, i) ? "ready" : "failed" } : x)), r.id);
  }
  private get db(): DB { return this.w.db; }
  private file(id: string, i: number, kind: "html" | "jpg") { return join(this.w.dataDir, "looks", id, `${i}.${kind}`); }
  get(id: string): Looks | null { const r = this.db.prepare("select * from looks where id=?").get(id) as any; return r ? { ...r, items: JSON.parse(r.items) } : null; }
  latest(): Looks | null { const r = this.db.prepare("select id from looks order by at desc, rowid desc limit 1").get() as any; return r ? this.get(r.id) : null; }
  private save(l: Looks) { this.touched = Date.now(); this.db.prepare("insert into looks(id,at,title,site,shape,what,items,picked,online) values(?,?,?,?,?,?,?,?,?) on conflict(id) do update set title=excluded.title, site=excluded.site, items=excluded.items, picked=excluded.picked, online=excluded.online").run(l.id, l.at, l.title, l.site, l.shape, l.what, JSON.stringify(l.items), l.picked, l.online); this.w.emit({ type: "looks", id: l.id }); }
  /** One of them changed while others were being made: only that one is written. */
  private put(id: string, i: number, o: Partial<Look>) { const l = this.get(id); if (!l?.items[i]) return; Object.assign(l.items[i]!, o); this.save(l); }
  html(id: string, i: number): string | null { const f = this.file(id, i, "html"); return /^[\w-]{20,30}$/.test(id) && Number.isInteger(i) && existsSync(f) ? readFileSync(f, "utf8") : null; }
  picture(id: string, i: number): Buffer | null { const f = this.file(id, i, "jpg"); return /^[\w-]{20,30}$/.test(id) && Number.isInteger(i) && existsSync(f) ? readFileSync(f) : null; }

  /** Starts them and gives back at once where they will appear. */
  async make(o: z.infer<typeof Make>, signal?: AbortSignal): Promise<{ looks: Looks; done: Promise<Looks> }> {
    const stop = signal ? AbortSignal.any([signal, this.halt.signal]) : this.halt.signal, drawing = this.halt.signal;
    const open = !discreet(this.w) && !gauge(o.what).personal, about = open ? "" : this.w.aboutMe().slice(0, 5000), brief = `The client wants: ${o.what}\n\nWhat is known about the client. Use what belongs to this, and nothing private:\n${about || "nothing"}`; // open: only the free AI is there, and it hears nothing about them
    const j = jsonOf(await this.think(this.w, WAYS, `${brief}\n\nMake ${o.count} way${o.count === 1 ? "" : "s"}. ${FIT[o.shape]}`, 60_000, stop, undefined, [], open)), ways = (Array.isArray(j?.ways) ? j.ways : []).filter((x: any) => typeof x?.plan === "string" && x.plan.length > 20).slice(0, o.count);
    stop.throwIfAborted(); if (!ways.length) throw new Error("the designs could not be planned; try again");
    const id = randomBytes(16).toString("base64url"), title = String(j.title ?? "").trim().slice(0, 60) || "Designs", s = (v: unknown, n: number) => String(v ?? "").replace(/\s+/g, " ").trim().slice(0, n);
    const l: Looks = { id, at: Date.now(), title, site: siteName(title) || "page", shape: o.shape, what: o.what, picked: null, online: null, items: ways.map((x: any, i: number) => ({ name: s(x.name, 30) || `Version ${i + 1}`, note: s(x.note, 90), state: "making", v: 1, ...(open ? { open } : {}) })) };
    mkdirSync(join(this.w.dataDir, "looks", id), { recursive: true, mode: 0o700 }); this.save(l); this.trim();
    const done = Promise.all(ways.map((x: any, i: number) => this.draw(id, i, DRAW, `${brief}\n\nThe direction for this one: ${x.plan}\n\n${FIT[o.shape]}`, drawing, open))).then(() => { drawing.throwIfAborted(); return this.get(id) ?? l; });
    return { looks: l, done };
  }
  /** Writes one, looks at it, and shows it. A second try when the first was no whole page. */
  private async draw(id: string, i: number, how: string, ask: string, stop: AbortSignal, open = false): Promise<boolean> {
    for (let n = 0; n < 2 && !stop.aborted; n++) try {
      let html = pageOf(await this.think(this.w, how, ask, 240_000, stop, 16_000, [], open)); const l = this.get(id); if (!l) return false; if (!html) throw new Error("the answer was no whole page");
      // Looked over before the owner sees it. What is cut off goes back once, and the better of the two is shown.
      const cut = await this.check(html, l.shape).catch(() => []);
      if (cut.length) try {
        const fixed = pageOf(await this.think(this.w, EDIT, `These words are cut off by an edge: ${cut.map(x => `“${x}”`).join(", ")}. Make them fit: smaller type, another line or more room. Nothing else changes.\n\nThe design now:\n${html}`, 240_000, stop, 16_000, [], open));
        if (fixed && (await this.check(fixed, l.shape).catch(() => cut)).length < cut.length) html = fixed;
      } catch (e: any) { this.w.log(`looks fix: ${e.message}`); }
      const jpg = await this.render(html, l.shape); stop.throwIfAborted(); writeFileSync(this.file(id, i, "html"), html, { mode: 0o600 }); writeFileSync(this.file(id, i, "jpg"), jpg, { mode: 0o600 });
      this.put(id, i, { state: "ready", v: (this.get(id)?.items[i]?.v ?? 0) + 1 }); return true;
    } catch (e: any) { if (!stop.aborted) this.w.log(`looks: ${e.message}`); }
    // One that was there before stays as it was.
    this.put(id, i, { state: this.html(id, i) ? "ready" : "failed" }); return false;
  }
  private one(id: string, i: number): { l: Looks; html: string } { const l = this.get(id), html = this.html(id, i); if (!l || !l.items[i]) throw new Error("Those designs are gone."); if (!html) throw new Error(l.items[i]!.state === "making" ? "That one isn't finished yet." : "That one didn't work out."); return { l, html }; }
  /** "Darker, and the prices first." It changes in its place. */
  async change(id: string, i: number, say: string): Promise<Looks> {
    const stop = this.halt.signal; this.one(id, i);
    return this.after(`${id}/${i}`, async () => {
      stop.throwIfAborted(); const { l: was, html } = this.one(id, i); this.put(id, i, { state: "making" });
      if (!await this.draw(id, i, EDIT, `What the owner wants changed: ${say.trim().slice(0, 2000)}\n\nThe design now:\n${html}`, stop, !!was.items[i]!.open && !gauge(say).personal)) throw new Error(stop.aborted ? "Stopped. The design is as it was." : "That change didn't work, so it is as it was. Say it another way.");
      const l = this.get(id)!; if (l.online && l.picked === i) await publishSite(this.w.dataDir, l.online, { html: this.html(id, i)! }); return l;
    });
  }
  /** Their tap, or their clear word: from here on anyone with the address can see it. */
  async online(id: string, i: number, name?: string): Promise<{ url: string; looks: Looks }> {
    const { l, html } = this.one(id, i); if (l.shape !== "page") throw new Error("Only a page can go online. Take this one as a PDF.");
    const want = siteName(name?.trim() || l.online || l.site) || "page"; let site = want; for (let n = 2; site !== l.online && existsSync(join(this.w.dataDir, "sites", site)); n++) site = `${want.slice(0, 44).replace(/-+$/, "")}-${n}`; // never over a page that is there
    await publishSite(this.w.dataDir, site, { html }); this.save({ ...l, picked: i, online: site }); this.w.online.published(site, "me"); this.w.audit.log("owner", "site.publish", site, "from a design"); return { url: `${this.w.publicUrl}/s/${site}/`, looks: this.get(id)! };
  }
  /** As a file to print or send: a PDF, or a picture for a post. */
  async paper(id: string, i: number): Promise<Kept> {
    const { l, html } = this.one(id, i), pic = l.shape === "square", f = this.w.shelf.take(`${l.title}${l.items.length > 1 ? ` (${l.items[i]!.name})` : ""}.${pic ? "jpg" : "pdf"}`, pic ? await this.render(html, l.shape) : await this.render(html, l.shape, "pdf"), true);
    const now = this.get(id)!; this.save({ ...now, picked: now.online ? now.picked : i }); return f; // the one that is online stays the one
  }
  view(l: Looks) { const { what, ...rest } = l; return { ...rest, items: l.items.map((x, i) => ({ ...x, page: x.state === "failed" ? null : `${this.w.publicUrl}/l/${l.id}/${i}` })), url: l.online ? `${this.w.publicUrl}/s/${l.online}/` : null }; }
  /** Which one they mean: "the second", "the dark one", its name. */
  which(l: Looks, said: string | number): number {
    if (typeof said === "number") return said - 1; const t = said.toLowerCase().trim(), named = l.items.findIndex(x => t.includes(x.name.toLowerCase())); if (named >= 0) return named; const n = ["first", "second", "third", "fourth"].findIndex(x => t.includes(x)); if (n >= 0) return n; if (/^\d$/.test(t)) return Number(t) - 1; if (/\blast\b/.test(t)) return l.items.length - 1;
    return l.items.findIndex(x => t.includes(x.name.toLowerCase()) || x.name.toLowerCase().includes(t));
  }
  /** The set and the one they mean. A name can be from an older set, a number is about the newest. */
  mean(said?: string): { l: Looks; i: number } | null {
    const l = this.latest(); if (!l) return null; if (!said) return { l, i: l.picked ?? (l.items.length === 1 ? 0 : -1) };
    const t = said.toLowerCase(), all = (this.db.prepare("select id from looks order by at desc, rowid desc limit 10").all() as any[]).map(r => this.get(r.id)!), old = all.find(x => x.items.some(y => t.includes(y.name.toLowerCase()))) ?? l; return { l: old, i: this.which(old, said) };
  }
  private trim() { for (const r of this.db.prepare("select id from looks order by at desc, rowid desc limit -1 offset 40").all() as any[]) this.drop(r.id); }
  drop(id: string) { this.db.prepare("delete from looks where id=?").run(id); rmSync(join(this.w.dataDir, "looks", id), { recursive: true, force: true }); }
  /** A fresh start. */
  empty() { for (const r of this.db.prepare("select id from looks").all() as any[]) this.drop(r.id); }
  static get here() { return Browsers.here; }
}
