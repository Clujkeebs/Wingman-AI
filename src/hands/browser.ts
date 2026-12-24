// An agent's own browser: a real Chromium on this server, one private window for each agent. It reads a page as numbered
// lines, the way the iPad's screen is read, and every step passes the same gate. The owner can watch it live in the app and
// take over, which is also how they sign in: passwords are typed by them and never by an agent.
import { lookup } from "node:dns/promises";
import { existsSync, mkdirSync, readdirSync, rmSync } from "node:fs";
import { isIP } from "node:net";
import { join } from "node:path";
import { chromium, type Browser as Chrome, type BrowserContext, type Frame, type Page } from "playwright-core";
import type { Element } from "../ictrl/pagesource.js";

const SIZE = { width: 1180, height: 820 }, TABS = 3, IDLE = 10 * 60_000;
const PRIVATE = /^(?:10\.|127\.|0\.|169\.254\.|192\.168\.|172\.(?:1[6-9]|2\d|3[01])\.|100\.(?:6[4-9]|[7-9]\d|1[01]\d|12[0-7])\.|::1?$|f[cd]|fe80|::ffff:)/i;
/** Only the public internet: never this server's own network. */
export async function reachable(host: string): Promise<boolean> {
  const h = host.replace(/^\[|\]$/g, ""); if (!h || /(?:^|\.)(?:localhost|internal|local)$/i.test(h)) return false;
  if (isIP(h)) return !PRIVATE.test(h);
  const all = await lookup(h, { all: true }).catch(() => []); return all.length > 0 && all.every(a => !PRIVATE.test(a.address));
}
export interface Seen { url: string; title: string; /** What can be used or read, numbered. */ elements: Element[]; text: string; /** The page goes on below. */ more: boolean }
interface Tab { ctx: BrowserContext; page: Page; at: number; seen: Seen | null; spots: { frame: Frame; i: number }[]; field?: string }

/** Runs in the page: what is there, in reading order. */
const COLLECT = `(() => {
  const out = [], kept = []; const view = { w: innerWidth, h: innerHeight };
  const name = e => { const t = s => (s || "").replace(/\\s+/g, " ").trim(); const by = e.getAttribute("aria-labelledby");
    return t(e.getAttribute("aria-label")) || t(by && by.split(" ").map(i => document.getElementById(i)?.textContent).join(" ")) || t(e.labels && [...e.labels].map(l => l.innerText).join(" ")) || t(e.innerText) || t(e.getAttribute("placeholder")) || t(e.getAttribute("alt")) || t(e.getAttribute("title")) || t(e.querySelector && e.querySelector("img[alt]")?.alt) || t(e.name) };
  const kind = e => { const g = e.tagName, r = e.getAttribute("role"), y = (e.type || "").toLowerCase();
    if (g === "INPUT") return y === "password" ? "SecureTextField" : y === "search" ? "SearchField" : /^(?:checkbox|radio)$/.test(y) ? "Switch" : /^(?:submit|button|image|reset)$/.test(y) ? "Button" : y === "hidden" ? "" : "TextField";
    if (g === "TEXTAREA" || e.isContentEditable && !e.parentElement?.isContentEditable) return "TextView"; if (g === "SELECT") return "PopUpButton";
    if (g === "BUTTON" || g === "SUMMARY" || r === "button" || r === "menuitem" || r === "option") return "Button"; if (r === "tab") return "Tab"; if (r === "checkbox" || r === "switch" || r === "radio") return "Switch"; if (r === "searchbox" ) return "SearchField"; if (r === "textbox" || r === "combobox") return "TextField";
    if (g === "A" && e.href || r === "link") return "Link"; return null };
  const seen = e => { const b = e.getBoundingClientRect(); if (b.width < 2 || b.height < 2) return null; const s = getComputedStyle(e); if (s.visibility === "hidden" || s.display === "none" || +s.opacity < 0.05) return null; return b };
  const walk = n => { if (out.length >= 260) return;
    if (n.nodeType === 3) { const t = n.textContent.replace(/\\s+/g, " ").trim(); if (t.length > 1 && n.parentElement && seen(n.parentElement)) { const last = out[out.length - 1]; if (last && last.k === "StaticText" && last.p === n.parentElement.parentElement && last.t.length < 300) last.t += " " + t; else out.push({ k: "StaticText", t: t.slice(0, 400), p: n.parentElement.parentElement, b: n.parentElement.getBoundingClientRect() }); } return; }
    if (n.nodeType !== 1 || /^(?:SCRIPT|STYLE|NOSCRIPT|TEMPLATE|SVG|IFRAME)$/i.test(n.tagName)) return;
    const k = kind(n); if (k === "") return;
    if (k) { const b = seen(n); if (b || n.type === "checkbox" || n.type === "radio") { const v = k === "SecureTextField" ? (n.value ? "(filled)" : "") : /Field|TextView/.test(k) ? (n.value ?? n.innerText ?? "") : k === "PopUpButton" ? n.selectedOptions?.[0]?.text ?? "" : k === "Switch" ? ((n.checked ?? n.getAttribute("aria-checked") === "true") ? "on" : "off") : "";
      out.push({ k, t: name(n).slice(0, 200), v: String(v).slice(0, 200), off: !!n.disabled || n.getAttribute("aria-disabled") === "true", b: b || { x: 0, y: 0, width: 0, height: 0 }, i: kept.push(n) - 1 }); } return; }
    for (const c of (n.shadowRoot ? [...n.shadowRoot.childNodes, ...n.childNodes] : n.childNodes)) walk(c); };
  walk(document.body || document.documentElement); window.__wm = kept;
  return { items: out.map(({ p, ...x }) => ({ ...x, b: [x.b.x, x.b.y, x.b.width, x.b.height].map(Math.round) })), more: document.documentElement.scrollHeight > scrollY + view.h + 40 };
})()`;

export class Browsers {
  private chrome: Promise<Chrome> | null = null;
  private tabs = new Map<string, Tab>();
  private timer?: NodeJS.Timeout;
  private hosts = new Map<string, { ok: boolean; at: number }>();
  /** Told when a page opens or a window closes. */
  onChange: (scope: string) => void = () => {};
  constructor(private dir: string, private reach: (host: string) => Promise<boolean> = reachable, private zone: () => string | null = () => null) {}
  /** Is a browser installed here? */
  static get here(): boolean {
    if (process.env.WINGMAN_CHROMIUM) return existsSync(process.env.WINGMAN_CHROMIUM);
    try { if (existsSync(chromium.executablePath())) return true; } catch { /* not this one */ }
    // The image has only the part that runs without a window, which executablePath() does not name.
    try { return readdirSync(process.env.PLAYWRIGHT_BROWSERS_PATH || join(process.env.HOME ?? "", ".cache", "ms-playwright")).some(d => /^chromium_headless_shell-\d/.test(d)); } catch { return false; }
  }

  private launch(): Promise<Chrome> {
    return this.chrome ??= chromium.launch({ headless: true, chromiumSandbox: false, ...(process.env.WINGMAN_CHROMIUM ? { executablePath: process.env.WINGMAN_CHROMIUM } : {}), args: ["--disable-dev-shm-usage", "--disable-gpu", "--mute-audio"],
      // It gets nothing of the brain's environment.
      env: Object.fromEntries(["PATH", "HOME", "TMPDIR", "HTTPS_PROXY", "https_proxy", "NO_PROXY"].flatMap(k => process.env[k] ? [[k, process.env[k]!]] : [])), ...(process.env.HTTPS_PROXY ? { proxy: { server: process.env.HTTPS_PROXY, bypass: "127.0.0.1,localhost" } } : {}) })
      .then(b => { b.on("disconnected", () => { this.chrome = null; for (const s of [...this.tabs.keys()]) { this.tabs.delete(s); this.onChange(s); } }); return b; }, e => { this.chrome = null; throw new Error(`The browser didn't start: ${String(e.message).split("\n")[0]}`); });
  }
  private file(scope: string) { return join(this.dir, `${scope.replace(/[^a-z0-9-]/gi, "")}.json`); }
  private async allowed(url: string): Promise<boolean> {
    let u: URL; try { u = new URL(url); } catch { return false; }
    if (/^(?:data|blob|about):$/.test(u.protocol)) return true; if (!/^(?:https?|wss?):$/.test(u.protocol)) return false;
    const had = this.hosts.get(u.hostname); if (had && Date.now() - had.at < 60_000) return had.ok;
    const ok = await this.reach(u.hostname).catch(() => false); this.hosts.set(u.hostname, { ok, at: Date.now() }); if (this.hosts.size > 500) this.hosts.clear(); return ok;
  }
  has(scope: string): boolean { return this.tabs.has(scope); }
  /** Where it is now, for the app. */
  where(scope: string): { url: string; title: string } | null { const t = this.tabs.get(scope); return t ? { url: t.page.url(), title: t.seen?.title ?? "" } : null; }
  private async tab(scope: string): Promise<Tab> {
    const had = this.tabs.get(scope); if (had && !had.page.isClosed()) { had.at = Date.now(); return had; }
    // The one that was idle longest makes room. Its sign-ins are kept.
    while (this.tabs.size >= TABS) await this.close([...this.tabs].sort((a, b) => a[1].at - b[1].at)[0]![0]);
    const chrome = await this.launch(), saved = this.file(scope);
    const ctx = await chrome.newContext({ viewport: SIZE, acceptDownloads: false, serviceWorkers: "block", locale: "en-US", ...(this.zone() ? { timezoneId: this.zone()! } : {}), ...(existsSync(saved) ? { storageState: saved } : {}) });
    await ctx.route("**/*", async r => { if (await this.allowed(r.request().url())) await r.continue().catch(() => {}); else await r.abort().catch(() => {}); });
    const page = await ctx.newPage(), t: Tab = { ctx, page, at: Date.now(), seen: null, spots: [] };
    page.setDefaultTimeout(10_000); page.on("dialog", d => void d.dismiss().catch(() => {}));
    // A link that opens a new window goes on in the same one.
    ctx.on("page", p => { if (p !== page) void p.waitForLoadState("domcontentloaded").catch(() => {}).then(async () => { const u = p.url(); await p.close().catch(() => {}); if (/^https?:/.test(u)) await page.goto(u, { waitUntil: "domcontentloaded" }).catch(() => {}); }); });
    this.tabs.set(scope, t); this.timer ??= setInterval(() => { for (const [s, x] of this.tabs) if (Date.now() - x.at > IDLE) void this.close(s); }, 60_000); this.timer.unref();
    return t;
  }
  private async settle(p: Page) { await p.waitForLoadState("domcontentloaded", { timeout: 8000 }).catch(() => {}); await p.waitForLoadState("networkidle", { timeout: 1500 }).catch(() => {}); }

  async open(scope: string, url: string): Promise<Seen> {
    const u = /^[a-z][\w+.-]*:/i.test(url) ? url : `https://${url}`; if (!/^https?:/i.test(u) || !(await this.allowed(u))) throw new Error("That address can't be opened from here.");
    const t = await this.tab(scope);
    await t.page.goto(u, { waitUntil: "domcontentloaded", timeout: 25_000 }).catch(e => { throw new Error(`The page didn't open: ${String(e.message).split("\n")[0]!.replace(/^page\.goto: /, "").slice(0, 120)}`); });
    await this.settle(t.page); this.onChange(scope); return this.read(scope);
  }
  async read(scope: string): Promise<Seen> {
    const t = this.tabs.get(scope); if (!t) throw new Error("No page is open yet. Open one first.");
    t.at = Date.now(); const elements: Element[] = [], lines: string[] = []; t.spots = []; let more = false, size = 0;
    for (const frame of t.page.frames().slice(0, 8)) {
      const got = await Promise.race([frame.evaluate(COLLECT) as Promise<any>, new Promise(r => setTimeout(() => r(null), 5000))]).catch(() => null) as any; if (!got) continue;
      if (frame === t.page.mainFrame()) more = got.more; else if (got.items.length) lines.push("(inside a frame)");
      for (const x of got.items) {
        const n = elements.length + 1, text = `${x.t}${x.v ? ` = ${x.v}` : ""}`; if (!text.trim() && x.k === "StaticText") continue;
        if ((size += text.length) > 14_000) { more = true; break; }
        elements.push({ n, kind: x.k, text, x: Math.round(x.b[0] + x.b[2] / 2), y: Math.round(x.b[1] + x.b[3] / 2), w: x.b[2], h: x.b[3] }); t.spots.push({ frame, i: x.i ?? -1 });
        lines.push(x.k === "StaticText" ? text : `[${n}] ${x.k} ${text || "(no name)"}${x.off ? " (off)" : ""}`);
      }
    }
    return t.seen = { url: t.page.url(), title: (await t.page.title().catch(() => "")).slice(0, 160), elements, text: lines.join("\n"), more };
  }
  /** What the number stands for on the page that was read last. */
  spot(scope: string, n: number): { element: Element; seen: Seen } { const t = this.tabs.get(scope), e = t?.seen?.elements[n - 1]; if (!t?.seen || !e || t.spots[n - 1]!.i < 0) throw new Error(`There is nothing to use at ${n}. Read the page again.`); return { element: e, seen: t.seen }; }
  seen(scope: string): Seen | null { return this.tabs.get(scope)?.seen ?? null; }
  field(scope: string): string | undefined { return this.tabs.get(scope)?.field; }
  private async handle(scope: string, n: number) {
    this.spot(scope, n); const t = this.tabs.get(scope)!, s = t.spots[n - 1]!, h = (await s.frame.evaluateHandle(`window.__wm && window.__wm[${s.i}]`)).asElement() as any;
    if (!h || !(await h.evaluate((e: any) => e.isConnected).catch(() => false))) throw new Error("The page changed. Read it again."); return { t, h };
  }
  async click(scope: string, n: number): Promise<Seen> { const { t, h } = await this.handle(scope, n), kind = this.spot(scope, n).element; await h.click({ timeout: 6000 }).catch(async () => { await h.evaluate((e: any) => e.click()); }); t.field = /Field|TextView/.test(kind.kind) ? kind.text.split(" = ")[0] : undefined; await this.settle(t.page); this.onChange(scope); return this.read(scope); }
  async type(scope: string, n: number, text: string): Promise<Seen> {
    const { t, h } = await this.handle(scope, n), e = this.spot(scope, n).element; t.field = e.text.split(" = ")[0];
    if (e.kind === "PopUpButton") await h.selectOption({ label: text }).catch(() => { throw new Error(`"${text}" is not one of the choices.`); });
    else await h.fill(text).catch(async () => { await h.click(); await t.page.keyboard.type(text); });
    await this.settle(t.page); return this.read(scope);
  }
  async key(scope: string, key: string): Promise<Seen> { const t = await this.tab(scope); await t.page.keyboard.press(key); await this.settle(t.page); this.onChange(scope); return this.read(scope); }
  async scroll(scope: string, down: boolean): Promise<Seen> { const t = await this.tab(scope); await t.page.mouse.wheel(0, down ? 700 : -700); await new Promise(r => setTimeout(r, 400)); return this.read(scope); }
  async back(scope: string): Promise<Seen> { const t = await this.tab(scope); await t.page.goBack({ waitUntil: "domcontentloaded" }).catch(() => {}); await this.settle(t.page); return this.read(scope); }

  // ---- the owner, watching and helping ----
  async shot(scope: string): Promise<Buffer | null> { const t = this.tabs.get(scope); if (!t) return null; return t.page.screenshot({ type: "jpeg", quality: 55, timeout: 5000 }).catch(() => null); }
  /** What he does in it himself: a place from 0 to 1, words, or a key. Nothing of it is logged or shown to a model. */
  async hand(scope: string, o: { tap?: [number, number]; text?: string; key?: string; scroll?: number }): Promise<void> {
    const t = this.tabs.get(scope); if (!t) throw new Error("That window is closed."); t.at = Date.now();
    if (o.tap) await t.page.mouse.click(o.tap[0] * SIZE.width, o.tap[1] * SIZE.height); if (o.text) await t.page.keyboard.type(o.text); if (o.key) await t.page.keyboard.press(o.key); if (o.scroll) await t.page.mouse.wheel(0, o.scroll * SIZE.height);
    await this.settle(t.page); t.seen = null; await this.keep(scope);
  }
  /** Its sign-ins stay for next time. */
  private async keep(scope: string) { const t = this.tabs.get(scope); if (!t) return; mkdirSync(this.dir, { recursive: true, mode: 0o700 }); await t.ctx.storageState({ path: this.file(scope) }).catch(() => {}); }
  async close(scope: string): Promise<void> {
    const t = this.tabs.get(scope); if (!t) return; await this.keep(scope); this.tabs.delete(scope); await t.ctx.close().catch(() => {}); this.onChange(scope);
    if (!this.tabs.size) { clearInterval(this.timer); this.timer = undefined; const c = this.chrome; this.chrome = null; await c?.then(b => b.close()).catch(() => {}); }
  }
  /** The agent is gone: so are its sign-ins. */
  async forget(scope: string): Promise<void> { await this.close(scope); rmSync(this.file(scope), { force: true }); }
  async closeAll(): Promise<void> { for (const s of [...this.tabs.keys()]) await this.close(s); }
}
