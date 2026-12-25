// Pages on the owner's own iPad: a browser inside the Wingman app, out of sight, where they signed in themselves. Sites see their iPad and
// not a server, and know them. Nothing uses the screen, so Apple's label never shows. It is read as the agents' browser is, as numbered lines, and
// every step passes the same gate. Passwords are typed by them into the real page, and never come through here.
import { SECRET_FIELD } from "../core/effects.js";
import type { Element } from "../ictrl/pagesource.js";
import { publicAddress } from "./gate.js";
import { CHANGED, COLLECT, FOCUS, run, type Focus, type Seen, type Told } from "./browser.js";

/** One step in the app. `value` is what a script gave back, as JSON. */
export type OnPad = (args: { op: "open" | "run" | "back" | "shot" | "close" | "ask"; page: string; [more: string]: unknown }, ms: number) => Promise<any>;
interface Leaf { url: string; title: string; seen: Seen | null; spots: { i: number; kind: string; names: string[] }[]; field?: string; at: number }

/** As the app runs it: the answer comes back as words. */
export const wrap = (js: string) => `return JSON.stringify(${js})`;
/** Finds what is used, brings it into sight, and does what a hand would. */
const at = (i: number) => `const e = window.__wm && window.__wm[${i}]; if (!e || !e.isConnected) return "gone"; e.scrollIntoView({ block: "center", inline: "nearest" });`;
export const CLICK = (i: number) => run(`${at(i)} if (e.disabled || e.getAttribute("aria-disabled") === "true") return "off"; const b = e.getBoundingClientRect(), o = { bubbles: true, cancelable: true, composed: true, view: window, clientX: b.x + b.width / 2, clientY: b.y + b.height / 2, button: 0, pointerId: 1, pointerType: "touch", isPrimary: true };
  for (const [T, n] of [[PointerEvent, "pointerover"], [PointerEvent, "pointerdown"], [MouseEvent, "mousedown"], [PointerEvent, "pointerup"], [MouseEvent, "mouseup"]]) e.dispatchEvent(new T(n, o)); if (/^(?:INPUT|TEXTAREA|SELECT)$/.test(e.tagName) || e.isContentEditable) e.focus({ preventScroll: true }); e.click(); return "ok";`);
export const TYPE = (i: number, text: string) => run(`${at(i)} const text = ${JSON.stringify(text)}, tell2 = (n, T = Event, o = {}) => e.dispatchEvent(new T(n, { bubbles: true, composed: true, ...o })); if (e.disabled || e.readOnly) return "off"; e.focus({ preventScroll: true });
  if (e.tagName === "SELECT") { const w = tidy(text).toLowerCase(), o = [...e.options].find(x => tidy(x.text).toLowerCase() === w); if (!o) return "none"; e.value = o.value; tell2("input"); tell2("change"); return "ok"; }
  if (e.isContentEditable) { const r = document.createRange(); r.selectNodeContents(e); const s = getSelection(); s.removeAllRanges(); s.addRange(r); return document.execCommand("insertText", false, text) ? "ok" : "off"; }
  const P = e.tagName === "TEXTAREA" ? HTMLTextAreaElement : e.tagName === "INPUT" ? HTMLInputElement : null; if (!P) { e.click(); return document.execCommand("insertText", false, text) ? "ok" : "off"; }
  Object.getOwnPropertyDescriptor(P.prototype, "value").set.call(e, text); tell2("input", InputEvent, { data: text, inputType: "insertText" }); tell2("change"); return "ok";`);
/** Return hands in the form a field is in, presses a button, and follows a link, unless the page does something of its own with the key. */
export const KEY = (key: string) => run(`let e = document.activeElement; while (e && e.shadowRoot && e.shadowRoot.activeElement) e = e.shadowRoot.activeElement; e = e || document.body; const key = ${JSON.stringify(key)}, o = { key, code: key, bubbles: true, cancelable: true, composed: true, keyCode: { Enter: 13, Escape: 27, Tab: 9, Backspace: 8, ArrowUp: 38, ArrowDown: 40, ArrowLeft: 37, ArrowRight: 39, PageUp: 33, PageDown: 34 }[key] };
  const free = e.dispatchEvent(new KeyboardEvent("keydown", o)); if (key === "Enter") e.dispatchEvent(new KeyboardEvent("keypress", o)); e.dispatchEvent(new KeyboardEvent("keyup", o)); if (!free) return "ok";
  if (key === "Enter") { if (e.tagName === "TEXTAREA" || e.isContentEditable) return "ok"; const f = e.form || e.closest && e.closest("form"); if (/^(?:BUTTON|A|SUMMARY)$/.test(e.tagName)) e.click(); else if (f) { const b = [...f.elements].find(x => isSubmit(x) && !x.disabled); if (b) b.click(); else if (f.requestSubmit) f.requestSubmit(); } }
  else if (key === "PageDown" || key === "PageUp") scrollBy(0, (key === "PageDown" ? 0.85 : -0.85) * innerHeight); else if (key === "Backspace" && "value" in e) document.execCommand("delete"); return "ok";`);
/** The page itself, or the part of it that scrolls. */
export const SCROLL = (down: boolean) => run(`const d = ${down ? 1 : -1} * 0.85 * innerHeight, was = scrollY; scrollBy(0, d); if (scrollY !== was) return "ok"; let e = document.elementFromPoint(innerWidth / 2, innerHeight / 2); while (e && !(e.scrollHeight > e.clientHeight + 20 && /auto|scroll/.test(getComputedStyle(e).overflowY))) e = e.parentElement; if (e) e.scrollBy(0, d); return "ok";`);

export class PadPages {
  private pages = new Map<string, Leaf>();
  onChange: (scope: string) => void = () => {};
  constructor(private pad: OnPad, private reach: (host: string) => Promise<string | null> = publicAddress) {}
  has(scope: string): boolean { return this.pages.has(scope); }
  where(scope: string): { url: string; title: string } | null { const p = this.pages.get(scope); return p ? { url: p.url, title: p.title } : null; }
  seen(scope: string): Seen | null { return this.pages.get(scope)?.seen ?? null; }
  field(scope: string): string | undefined { return this.pages.get(scope)?.field; }
  private page(scope: string): Leaf { const p = this.pages.get(scope); if (!p) throw new Error("No page is open yet. Open one first."); p.at = Date.now(); return p; }
  /** One step there. Where the page is afterwards comes along with every answer. */
  private async step(scope: string, args: Omit<Parameters<OnPad>[0], "page">, ms = 20_000): Promise<any> {
    const r = await this.pad({ ...args, page: scope } as Parameters<OnPad>[0], ms).catch(e => { if (/^closed$/i.test(e.message)) { this.pages.delete(scope); this.onChange(scope); throw new Error("That page was closed. Open it again."); } throw e; }), p = this.pages.get(scope);
    if (p && typeof r?.url === "string") { p.url = r.url; p.title = String(r.title ?? "").slice(0, 160); } if (r?.value == null) return null;
    try { return JSON.parse(r.value); } catch { throw new Error("The page gave no answer. Read it again."); }
  }
  private script(scope: string, js: string, settle = false) { this.page(scope); return this.step(scope, { op: "run", js: wrap(js), settle }); }
  private async does(scope: string, js: string, no: Record<string, string>): Promise<Seen> { const how = await this.script(scope, js, true); if (how !== "ok") throw new Error(no[how] ?? CHANGED); this.onChange(scope); return this.read(scope); }

  async open(scope: string, url: string): Promise<Seen> {
    const u = /^[a-z][\w+.-]*:/i.test(url) ? url : `https://${url}`; let to: URL | null = null; try { to = new URL(u); } catch { /* no address */ }
    if (!to || !/^https?:$/.test(to.protocol) || !await this.reach(to.hostname.replace(/^\[|\]$/g, ""))) throw new Error("That address can't be opened from here.");
    const had = this.pages.get(scope); this.pages.set(scope, { url: u, title: "", seen: null, spots: [], at: Date.now() });
    try { await this.step(scope, { op: "open", url: u }, 35_000); } catch (e) { if (!had) this.pages.delete(scope); throw e; }
    this.onChange(scope); return this.read(scope);
  }
  async read(scope: string): Promise<Seen> {
    const g: any = await this.script(scope, COLLECT), p = this.page(scope), elements: Element[] = [], lines: string[] = []; p.spots = []; let more = !!g?.more, size = 0;
    for (const x of g?.items ?? []) {
      const words = x.k === "StaticText" ? x.t : /Field|TextView|PopUpButton/.test(x.k) ? x.names[0] ?? "" : x.names.join(" / "), v = x.v && x.v !== "(filled)" && /Field|TextView/.test(x.k) && SECRET_FIELD.test(x.names.join(" ")) ? "(filled)" : x.v, text = `${words}${v ? ` = ${v}` : ""}`; if (!text.trim() && x.k === "StaticText") continue;
      if ((size += text.length) > 14_000) { more = true; break; } const n = elements.length + 1;
      elements.push({ n, kind: x.k, text: x.guessed ? "" : text, x: Math.round(x.b[0] + x.b[2] / 2), y: Math.round(x.b[1] + x.b[3] / 2), w: x.b[2], h: x.b[3] }); p.spots.push({ i: x.i ?? -1, kind: x.k, names: x.names ?? [] });
      lines.push(x.k === "StaticText" ? text : `[${n}] ${x.k} ${x.guessed ? `(an icon, probably ${words})` : text || "(no name)"}${x.off ? " (off)" : ""}`);
    }
    return p.seen = { url: p.url, title: p.title, elements, text: lines.join("\n"), more };
  }
  spot(scope: string, n: number): { element: Element; seen: Seen } { const p = this.pages.get(scope), e = p?.seen?.elements[n - 1]; if (!p?.seen || !e || !(p.spots[n - 1]!.i >= 0)) throw new Error(`There is nothing to use at ${n}. Read the page again.`); return { element: e, seen: p.seen }; }
  async look(scope: string, n: number): Promise<Told> {
    this.spot(scope, n); const s = this.page(scope).spots[n - 1]!, flat = (x: string[]) => x.join("|").toLowerCase().replace(/\d+/g, "#"), now: Told | null = await this.script(scope, run(`const e = window.__wm && window.__wm[${s.i}]; return e && e.isConnected ? tell(e) : null;`));
    if (!now || now.kind !== s.kind || flat(now.names) !== flat(s.names)) throw new Error(CHANGED); return now;
  }
  async focus(scope: string): Promise<Focus> { const f = await this.script(scope, FOCUS); return f?.on === "frame" || !f ? { on: "nothing" } : f; }
  async click(scope: string, n: number): Promise<Seen> { const e = this.spot(scope, n).element, p = this.page(scope); await this.look(scope, n); p.field = /Field|TextView/.test(e.kind) ? e.text.split(" = ")[0] : undefined; return this.does(scope, CLICK(p.spots[n - 1]!.i), { off: "That is switched off right now." }); }
  async type(scope: string, n: number, text: string): Promise<Seen> { const e = this.spot(scope, n).element, p = this.page(scope); await this.look(scope, n); p.field = e.text.split(" = ")[0]; return this.does(scope, TYPE(p.spots[n - 1]!.i, e.kind === "TextView" ? text : text.replace(/[\r\n]+/g, " ").trimEnd()), { none: `"${text}" is not one of the choices.`, off: "Nothing can be typed there." }); }
  async key(scope: string, key: string): Promise<Seen> { return this.does(scope, KEY(key), {}); }
  async scroll(scope: string, down: boolean): Promise<Seen> { return this.does(scope, SCROLL(down), {}); }
  async back(scope: string): Promise<Seen> { this.page(scope).field = undefined; await this.step(scope, { op: "back" }); return this.read(scope); }
  async shot(scope: string): Promise<Buffer | null> { this.page(scope); const r = await this.pad({ op: "shot", page: scope }, 6000).catch(() => null); return typeof r?.jpeg === "string" ? Buffer.from(r.jpeg, "base64") : null; }
  async close(scope: string): Promise<void> { if (!this.pages.delete(scope)) return; await this.pad({ op: "close", page: scope }, 4000).catch(() => {}); this.onChange(scope); }
  /** The owner does something there themselves: a sign-in, or proving that they are human. */
  async hand(scope: string, who: string, why: string): Promise<string> { const p = this.page(scope); await this.pad({ op: "ask", page: scope, who, why }, 6000); p.seen = null; return new URL(p.url).hostname.replace(/^www\./, ""); }
  /** The app is gone, and its pages with it. */
  gone() { const all = [...this.pages.keys()]; this.pages.clear(); for (const s of all) this.onChange(s); }
}
