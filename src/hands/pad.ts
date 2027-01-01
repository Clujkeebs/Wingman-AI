// Pages on the owner's own iPad: a browser inside the Wingman app, out of sight, where they signed in themselves. Sites see their iPad and
// not a server, and know them. Nothing uses the screen, so Apple's label never shows. It is read as the agents' browser is, as numbered lines, and
// every step passes the same gate. Passwords are typed by them into the real page, and never come through here.
import { SECRET_FIELD } from "../core/effects.js";
import type { Element } from "../ictrl/pagesource.js";
import { publicAddress } from "./gate.js";
import { CHANGED, COLLECT, cut, done, filled, FOCUS, LATE, run, type Attached, type Focus, type Seen, type Told } from "./browser.js";

/** One step in the app, on the device that has the page. `value` is what a script gave back, as JSON. `late`: another page is on its way and not there yet. */
export type OnPad = (args: { op: "open" | "run" | "back" | "shot" | "close" | "ask"; page: string; [more: string]: unknown }, ms: number, device?: string) => Promise<any>;
interface Leaf { width?: number; height?: number; device?: string; url: string; title: string; seen: Seen | null; spots: { i: number; kind: string; names: string[] }[]; field?: string; /** The next page is on its way. */ late?: boolean; at: number }

/** Stands in every page from its first moment: what the owner types there themselves is marked, and never read. The app has the same words, in Pages.swift. */
export const EAR = `(() => { if (window.__wmTyped) return; const his = (window.__wmHis ??= new WeakSet()), typed = (window.__wmTyped = new Map()); document.addEventListener("input", e => { if (!e.isTrusted || window.__wmMine) return; const t = e.composedPath()[0] || e.target; his.add(t); typed.set(t, String(t.value ?? t.innerText ?? "").trim()); }, true); })()`;
const FRAME = "The cursor is in a part of the page that comes from another site, where no keys reach from here. Click the button instead.";
const WAIT = "The page is still loading. Read it again in a moment.";
/** As the app runs it: the answer comes back as words. */
export const wrap = (js: string) => `return JSON.stringify(${js})`;
/** A committed document may still contain only its title or part of a form.
 * Wait inside the same read, never retry the preceding gesture. Interactive
 * is enough, so slow images and other subresources do not block collection. */
export const READ = `await (async () => {
  if (document.readyState === "loading") {
    await new Promise(resolve => {
      const ready = () => {
        document.removeEventListener("readystatechange", ready);
        clearTimeout(timer);
        resolve();
      };
      const timer = setTimeout(ready, 800);
      document.addEventListener("readystatechange", ready);
    });
    if (document.readyState === "loading") return null;
  }
  return ${COLLECT};
})()`;
/** Finds what is used, brings it into sight, and does what a hand would. */
const at = (i: number) => `const e = window.__wm && window.__wm[${i}]; if (!e || !e.isConnected) return "gone"; e.scrollIntoView({ block: "center", inline: "nearest" });`;
export const CLICK = (i: number) => run(`${at(i)} if (e.disabled || e.getAttribute("aria-disabled") === "true") return "off"; const b = e.getBoundingClientRect(), o = { bubbles: true, cancelable: true, composed: true, view: window, clientX: b.x + b.width / 2, clientY: b.y + b.height / 2, button: 0, pointerId: 1, pointerType: "touch", isPrimary: true };
  for (const [T, n] of [[PointerEvent, "pointerover"], [PointerEvent, "pointerdown"], [MouseEvent, "mousedown"], [PointerEvent, "pointerup"], [MouseEvent, "mouseup"]]) e.dispatchEvent(new T(n, o)); if (/^(?:INPUT|TEXTAREA|SELECT)$/.test(e.tagName) || e.isContentEditable) e.focus({ preventScroll: true }); e.click(); return "ok";`);
export const TYPE = (i: number, text: string) => run(`${at(i)} const text = ${JSON.stringify(text)}, tell2 = (n, T = Event, o = {}) => e.dispatchEvent(new T(n, { bubbles: true, composed: true, ...o })); if (e.disabled || e.readOnly) return "off"; e.focus({ preventScroll: true });
  if (e.tagName === "SELECT") { const w = tidy(text).toLowerCase(), o = [...e.options].find(x => tidy(x.text).toLowerCase() === w); if (!o) return "none"; e.value = o.value; tell2("input"); tell2("change"); return "ok"; }
  if (e.isContentEditable) { const r = document.createRange(); r.selectNodeContents(e); const s = getSelection(); s.removeAllRanges(); s.addRange(r); window.__wmMine = true; try { return document.execCommand("insertText", false, text) ? "ok" : "off"; } finally { window.__wmMine = false; } }
  const P = e.tagName === "TEXTAREA" ? HTMLTextAreaElement : e.tagName === "INPUT" && kind(e) !== "Button" ? HTMLInputElement : null; if (!P) return "off";
  Object.getOwnPropertyDescriptor(P.prototype, "value").set.call(e, text); tell2("input", InputEvent, { data: text, inputType: "insertText" }); tell2("change"); return "ok";`);
/** A file comes in pieces, because one message to the app holds a megabyte at most. Then all of it goes into the field, as if it had been picked. */
export const PIECE = (k: number, part: string) => run(`const all = (window.__wmFile ??= {}); all[${k}] = (all[${k}] || "") + ${JSON.stringify(part)}; return "ok";`);
export const ATTACH = (i: number, files: { name: string; type: string }[]) => run(`${at(i)} if (e.disabled || e.type !== "file") return "off"; const files = ${JSON.stringify(files)}; if (files.length > 1 && !e.multiple) return "one"; const all = window.__wmFile || {}, box = new DataTransfer(); window.__wmFile = {};
  for (const [k, f] of files.entries()) { if (!all[k]) return "lost"; const s = atob(all[k]), b = new Uint8Array(s.length); for (let j = 0; j < s.length; j++) b[j] = s.charCodeAt(j); box.items.add(new File([b], f.name, { type: f.type })); }
  e.files = box.files; for (const n of ["input", "change"]) e.dispatchEvent(new Event(n, { bubbles: true, composed: true })); return "ok";`);
/** Return hands in the form a field is in, presses a button, and follows a link, unless the page does something of its own with the key. */
export const KEY = (key: string) => run(`let e = document.activeElement; while (e && e.shadowRoot && e.shadowRoot.activeElement) e = e.shadowRoot.activeElement; e = e || document.body; if (/^I?FRAME$/.test(e.tagName)) return "frame"; const key = ${JSON.stringify(key)}, o = { key, code: key, bubbles: true, cancelable: true, composed: true, keyCode: { Enter: 13, Escape: 27, Tab: 9, Backspace: 8, ArrowUp: 38, ArrowDown: 40, ArrowLeft: 37, ArrowRight: 39, PageUp: 33, PageDown: 34 }[key] };
  const free = e.dispatchEvent(new KeyboardEvent("keydown", o)); if (key === "Enter") e.dispatchEvent(new KeyboardEvent("keypress", o)); e.dispatchEvent(new KeyboardEvent("keyup", o)); if (!free) return "ok";
  if (key === "Enter") { const p = pushes(e); if (p && p.tagName === "FORM") { if (p.requestSubmit) p.requestSubmit(); } else if (p) p.click(); }
  else if (key === "PageDown" || key === "PageUp") scrollBy(0, (key === "PageDown" ? 0.85 : -0.85) * innerHeight); else if (key === "Backspace" && "value" in e) { window.__wmMine = true; try { document.execCommand("delete"); } finally { window.__wmMine = false; } } return "ok";`);
/** The page itself, or the part of it that scrolls. */
export const SCROLL = (down: boolean) => run(`const d = ${down ? 1 : -1} * 0.85 * innerHeight, was = scrollY; scrollBy(0, d); if (scrollY !== was) return "ok"; let e = document.elementFromPoint(innerWidth / 2, innerHeight / 2); while (e && !(e.scrollHeight > e.clientHeight + 20 && /auto|scroll/.test(getComputedStyle(e).overflowY))) e = e.parentElement; if (e) e.scrollBy(0, d); return "ok";`);

export class PadPages {
  private pages = new Map<string, Leaf>();
  point?: (scope: string, x: number, y: number, action: "click" | "type") => void;
  onChange: (scope: string) => void = () => {};
  /** Is the app open on that device? Its pages stay while it is away for a moment. */
  there: (device: string) => boolean = () => true;
  constructor(private pad: OnPad, private reach: (host: string) => Promise<string | null> = publicAddress) {}
  has(scope: string): boolean { const p = this.pages.get(scope); return !!p?.device && this.there(p.device); }
  where(scope: string): { url: string; title: string } | null { const p = this.pages.get(scope); return p ? { url: p.url, title: p.title } : null; }
  seen(scope: string): Seen | null { return this.pages.get(scope)?.seen ?? null; }
  field(scope: string): string | undefined { return this.pages.get(scope)?.field; }
  private page(scope: string): Leaf { const p = this.pages.get(scope); if (!p) throw new Error("No page is open yet. Open one first."); p.at = Date.now(); return p; }
  /** One step there. Where the page is afterwards comes along with every answer. */
  private async step(scope: string, args: Omit<Parameters<OnPad>[0], "page">, ms = 20_000): Promise<any> {
    const r = await this.pad({ ...args, page: scope } as Parameters<OnPad>[0], ms, args.op === "open" ? undefined : this.pages.get(scope)?.device).catch(e => { if (/^closed$/i.test(e.message)) { this.pages.delete(scope); this.onChange(scope); throw new Error("That page was closed. Open it again."); } throw e; }), p = this.pages.get(scope);
    if (p && typeof r?.url === "string") { p.url = r.url; p.title = String(r.title ?? "").slice(0, 160); p.device = r.device ?? p.device; p.late = !!r.late; }
    // Navigation may have begun after evaluation. An acknowledgement
    // belongs to the completed gesture, but the old controls are stale.
    if (p && r?.late) {
      p.late = true; p.spots = []; p.seen = null; p.field = undefined;
      if (args.op === "run" && !args.settle) return null;
    }
    if (r?.value == null) return null;
    try { return JSON.parse(r.value); } catch { throw new Error("The page gave no answer. Read it again."); }
  }
  /** The app waits for the page that a step led to, which can take a while. */
  private script(scope: string, js: string, settle = false) { this.page(scope); return this.step(scope, { op: "run", js: wrap(js), settle }, settle ? 45_000 : 20_000); }
  private async does(scope: string, js: string, no: Record<string, string>): Promise<Seen> {
    const how = await this.script(scope, js, true), p = this.page(scope); if (how !== "ok") throw new Error(how == null && p.late ? WAIT : no[how] ?? CHANGED); this.onChange(scope); if (p.late) return this.later(p, LATE);
    // It happened, whatever comes of reading on: they tapped into the page, or it closed itself.
    // Navigation can start between the acknowledged gesture and collection.
    // Keep the acknowledgement for this step alone, never for a later plain read.
    return this.read(scope).then(seen => p.late ? this.later(p, LATE) : seen, e => this.later(p, done(e.message)));
  }
  /** What is there still is the page before, so nothing of it is shown or used. */
  private later(p: Leaf, say: string): Seen { p.spots = []; return p.seen = { url: p.url, title: p.title, elements: [], text: say, more: false }; }

  async open(scope: string, url: string): Promise<Seen> {
    const u = /^[a-z][\w+.-]*:/i.test(url) ? url : `https://${url}`; let to: URL | null = null; try { to = new URL(u); } catch { /* no address */ }
    if (!to || !/^https?:$/.test(to.protocol) || !await this.reach(to.hostname.replace(/^\[|\]$/g, ""))) throw new Error("That address can't be opened from here.");
    const had = this.pages.get(scope), p: Leaf = { url: u, title: "", seen: null, spots: [], at: Date.now() }; this.pages.set(scope, p);
    try { await this.step(scope, { op: "open", url: u }, 50_000); } catch (e: any) { if (had) this.pages.set(scope, { ...had, seen: null, spots: [] }); else if (!e.silent) this.pages.delete(scope); throw e; }
    // It is on the device that knows them there. One left on another device is of no use now.
    if (had?.device && p.device && had.device !== p.device) void this.pad({ op: "close", page: scope }, 4000, had.device).catch(() => {});
    this.onChange(scope); return p.late ? this.later(p, `(${WAIT})`) : this.read(scope);
  }
  async read(scope: string): Promise<Seen> {
    const g: any = await this.script(scope, READ), p = this.page(scope), elements: Element[] = [], lines: string[] = [];
    if (!g) { p.late = true; return this.later(p, `(${WAIT})`); }
    p.spots = []; let more = !!g?.more, size = 0;
    for (const x of g?.items ?? []) {
      const words = x.k === "StaticText" ? x.t : /Field|TextView|PopUpButton/.test(x.k) ? x.names[0] ?? "" : x.names.join(" / "), v = x.v && x.v !== "(filled)" && /Field|TextView/.test(x.k) && SECRET_FIELD.test(x.names.join(" ")) ? "(filled)" : cut(String(x.v ?? "")), text = `${words}${v ? ` = ${v}` : ""}`; if (!text.trim() && x.k === "StaticText") continue;
      if ((size += text.length) > 14_000) { more = true; break; } const n = elements.length + 1;
      elements.push({ n, kind: x.k, text: x.guessed ? "" : text, x: Math.round(x.b[0] + x.b[2] / 2), y: Math.round(x.b[1] + x.b[3] / 2), w: x.b[2], h: x.b[3] }); p.spots.push({ i: x.i ?? -1, kind: x.k, names: x.names ?? [] });
      lines.push(x.k === "StaticText" ? text : `[${n}] ${x.k} ${x.guessed ? `(an icon, probably ${words})` : text || "(no name)"}${x.off ? " (off)" : ""}`);
    }
    p.width = g.width; p.height = g.height;
    return p.seen = { url: p.url, title: p.title, elements, text: lines.join("\n"), more, filled: filled(g.items ?? []) };
  }
  spot(scope: string, n: number): { element: Element; seen: Seen } { const p = this.pages.get(scope), e = p?.seen?.elements[n - 1]; if (!p?.seen || !e || !(p.spots[n - 1]!.i >= 0)) throw new Error(`There is nothing to use at ${n}. Read the page again.`); return { element: e, seen: p.seen }; }
  async look(scope: string, n: number): Promise<Told> {
    this.spot(scope, n); const s = this.page(scope).spots[n - 1]!, flat = (x: string[]) => x.join("|").toLowerCase().replace(/\d+/g, "#"), now: Told | null = await this.script(scope, run(`const e = window.__wm && window.__wm[${s.i}]; return e && e.isConnected ? tell(e) : null;`));
    if (!now && this.page(scope).late) throw new Error(WAIT); if (!now || now.kind !== s.kind || flat(now.names) !== flat(s.names)) throw new Error(CHANGED); return now;
  }
  async focus(scope: string): Promise<Focus> { const f = await this.script(scope, FOCUS); if (!f && this.page(scope).late) throw new Error(WAIT); if (f?.on === "frame") throw new Error(FRAME); return f ?? { on: "nothing", button: null }; }
  async click(scope: string, n: number): Promise<Seen> { const e = this.spot(scope, n).element, p = this.page(scope); await this.look(scope, n); if (p.width && p.height) this.point?.(scope, e.x / p.width, e.y / p.height, "click"); p.field = /Field|TextView/.test(e.kind) ? e.text.split(" = ")[0] : undefined; return this.does(scope, CLICK(p.spots[n - 1]!.i), { off: "That is switched off right now." }); }
  async type(scope: string, n: number, text: string): Promise<Seen> { const e = this.spot(scope, n).element, p = this.page(scope); await this.look(scope, n); if (p.width && p.height) this.point?.(scope, e.x / p.width, e.y / p.height, "type"); p.field = e.text.split(" = ")[0]; return this.does(scope, TYPE(p.spots[n - 1]!.i, e.kind === "TextView" ? text : text.replace(/[\r\n]+/g, " ").trimEnd()), { none: `"${text}" is not one of the choices.`, off: "Nothing can be typed there." }); }
  async attach(scope: string, n: number, files: Attached[]): Promise<Seen> {
    await this.look(scope, n); await this.script(scope, run(`window.__wmFile = {}; return "ok";`));
    for (const [k, f] of files.entries()) { const all = f.data.toString("base64"); for (let i = 0; i < all.length; i += 480_000) if (await this.script(scope, PIECE(k, all.slice(i, i + 480_000))) !== "ok") throw new Error(CHANGED); }
    return this.does(scope, ATTACH(this.page(scope).spots[n - 1]!.i, files.map(f => ({ name: f.name, type: f.type }))), { off: "No file goes in there.", one: "Only one file goes in there.", lost: "The page changed while the file was on its way. Read it and try again." });
  }
  async key(scope: string, key: string): Promise<Seen> { return this.does(scope, KEY(key), { frame: FRAME }); }
  async scroll(scope: string, down: boolean): Promise<Seen> { return this.does(scope, SCROLL(down), {}); }
  async back(scope: string): Promise<Seen> { const p = this.page(scope); p.field = undefined; await this.step(scope, { op: "back" }, 45_000); return p.late ? this.later(p, `(${WAIT})`) : this.read(scope); }
  /** The pages that are really open there, as the app says when it comes back. The others went with it. */
  keep(device: string, open: string[]) { for (const [s, p] of this.pages) if (p.device === device && !open.includes(s)) { this.pages.delete(s); this.onChange(s); } }
  async shot(scope: string): Promise<Buffer | null> { const p = this.page(scope), r = await this.pad({ op: "shot", page: scope }, 6000, p.device).catch(e => { if (/^closed$/i.test(e.message)) { this.pages.delete(scope); this.onChange(scope); } return null; }); return typeof r?.jpeg === "string" ? Buffer.from(r.jpeg, "base64") : null; }
  async close(scope: string): Promise<void> { const p = this.pages.get(scope); if (!this.pages.delete(scope)) return; await this.pad({ op: "close", page: scope }, 4000, p!.device).catch(() => {}); this.onChange(scope); }
  /** The owner does something there themselves: a sign-in, or proving that they are human. */
  async hand(scope: string, who: string, why: string): Promise<string> { const p = this.page(scope), r = await this.pad({ op: "ask", page: scope, who, why }, 20_000, p.device); if (typeof r?.url === "string") p.url = r.url; p.seen = null; return new URL(p.url).hostname.replace(/^www\./, ""); }
}
