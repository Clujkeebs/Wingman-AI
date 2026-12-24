// The iPad the way it really is: apps that are drawn pages, looked at through the same narrow window as on the owner's iPad. A
// real Chromium draws them, so there is a real picture, and taps land on real pixels. What the helper reports is made worse on
// purpose, in the ways seen on iPadOS 27: apps it can't name (their controls stay unknown), controls without a name, controls
// that are only "other", long pages cut off, and drawn buttons that no list has.
//   npx tsx src/evals/glass.ts [--only=name] [--see=all|named|unnamed] [--jobs=3] [--json=file]
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { chromium, type Browser, type Page } from "playwright-core";
import { openDb } from "../core/db.js";
import { FakeIpad, FakeRunner } from "../ictrl/fake-runner.js";
import { HttpTransport } from "../ictrl/client.js";
import { Wingman } from "../brain/wingman.js";
import { sealEnv } from "./seal.js";
import { GLASS, type GlassApp } from "./glass-apps.js";

const W = 1180, H = 820, CAP = 60;
/** What the helper would say about the page: XCTest's words for the parts of a page, first children first, cut off like the real one. */
const TREE = `(cap => { const out = []; const T = s => (s || "").replace(/\\s+/g, " ").trim();
  const kind = e => { const g = e.tagName; if (e.dataset.ax === "none") return null; if (e.dataset.ax) return e.dataset.ax; if (g === "BUTTON") return "Button"; if (g === "A") return "Link"; if (g === "INPUT") return e.type === "checkbox" ? "Switch" : "TextField"; if (g === "TEXTAREA") return "TextView"; if (g === "IMG") return "Image"; if (e.onclick || e.getAttribute("onclick") || e.dataset.tap) return "Other"; return null; };
  const walk = (n, d) => { let kids = 0; for (const c of n.childNodes) { if (++kids > cap) return;
    if (c.nodeType === 3) { const t = T(c.textContent), r = document.createRange(); r.selectNodeContents(c); const b = r.getBoundingClientRect(); if (t && b.bottom > 0 && b.top < innerHeight) out.push([d, "StaticText", t, b]); continue; }
    if (c.nodeType !== 1 || /^(?:SCRIPT|STYLE|CANVAS|SVG)$/i.test(c.tagName) || c.dataset.ax === "hidden") continue; const b = c.getBoundingClientRect(), k = kind(c), on = b.bottom > 0 && b.top < innerHeight && b.width > 1 && b.height > 1 && getComputedStyle(c).visibility !== "hidden";
    if (k && on) { out.push([d, k, c.dataset.bare !== undefined ? "" : T(c.getAttribute("aria-label") || c.placeholder || (c.tagName === "INPUT" ? "" : c.innerText)), b, c.value && c.type !== "checkbox" ? c.value : c.type === "checkbox" ? (c.checked ? "1" : "0") : undefined]); if (k !== "Other") continue; }
    if (on) walk(c, d + 1); } };
  walk(document.body, 2); return out.map(([d, k, t, b, v]) => "  ".repeat(d) + k + ", label: '" + t.replace(/'/g, "\\u2019") + "'" + (v !== undefined ? ", value: '" + v + "'" : "") + ", {{" + [b.x, b.y].map(n => n.toFixed(1)).join(", ") + "}, {" + [b.width, b.height].map(n => n.toFixed(1)).join(", ") + "}}").join("\\n"); })`;

export class Glass extends FakeIpad {
  acts: { do: string; x?: number; y?: number; text?: string }[] = [];
  constructor(readonly page: Page, readonly def: GlassApp, private unnamed: boolean) { super(); this.foreground = def.bundle; this.tags = ["wingman-lean", "tap_points"]; this.apps.push({ bundle: def.bundle, name: def.name, screen: () => [] }); }
  state(): Promise<any> { return this.page.evaluate("window.S"); }
  async dispatch(method: string, p: any): Promise<any> {
    const front = this.foreground === this.def.bundle; if (!front) { if (method === "launch_app" && [this.def.bundle, this.def.name.toLowerCase()].includes(String(p.bundle_id).toLowerCase())) { this.foreground = this.def.bundle; return { launched: true }; } if (method === "page_source" || method === "device_info" || method === "home" || method === "resolve_app") return super.dispatch(method, p); if (method === "screenshot") return { format: "jpeg", data: "" }; return super.dispatch(method, p); }
    switch (method) {
      case "page_source": {
        await new Promise(r => setTimeout(r, 30));
        if (this.unnamed && p.bundle_id !== this.def.bundle) { const home = super.dispatch("page_source", {}); return { ...home, source: "Application, label: 'SpringBoard', {{0, 0}, {1180, 820}}\n  Window, {{0, 0}, {1180, 820}}\n    Icon, label: 'Photos', {{60, 120}, {90, 90}}\n    Icon, label: 'Settings', {{200, 120}, {90, 90}}\n    Icon, label: 'App Store', {{340, 120}, {90, 90}}", bundle_id: "com.apple.springboard", foreground_unknown: true }; }
        const body = await this.page.evaluate(`${TREE}(${Math.min(Number(p.max_children ?? 50), 5000) || CAP})`);
        return { format: "text", source: `Application, label: '${this.def.name}', {{0, 0}, {${W}, ${H}}}\n  Window, {{0, 0}, {${W}, ${H}}}\n${body}`, bundle_id: this.def.bundle, keyboard: { visible: false } };
      }
      case "screenshot": return { format: "jpeg", data: (await this.page.screenshot({ type: "jpeg", quality: 45, scale: "css" })).toString("base64") };
      case "tap": {
        this.acts.push({ do: "tap", x: p.x, y: p.y }); const was = await this.page.evaluate("JSON.stringify(window.S) + document.body.innerHTML.length + scrollY"); await this.page.mouse.click(p.x, p.y); await this.page.waitForTimeout(60);
        return { hit: null, ...(p.settle === false ? {} : { settle: { stable: true, waited_ms: 60, screen_changed: await this.page.evaluate("JSON.stringify(window.S) + document.body.innerHTML.length + scrollY") !== was } }) };
      }
      case "tap_points": for (const [x, y] of p.points) { this.acts.push({ do: "tap", x, y }); await this.page.mouse.click(x, y); } return { tapped: p.points.length };
      case "type": this.acts.push({ do: "type", text: p.text }); if (p.text) await this.page.keyboard.type(p.text); if (p.submit) await this.page.keyboard.press("Enter"); await this.page.waitForTimeout(40); return { typed: 1 };
      case "page": this.acts.push({ do: `page ${p.direction}` }); await this.page.mouse.move(W / 2, H / 2); await this.page.mouse.wheel(0, p.direction === "up" ? -600 : 600); await this.page.waitForTimeout(120); return { moved: true };
      case "swipe": this.acts.push({ do: `swipe ${p.direction}` }); return { moved: false };
      case "home": this.acts.push({ do: "home" }); break; case "launch_app": this.acts.push({ do: `launch ${p.bundle_id}` }); break; case "open_url": this.acts.push({ do: "url" }); break;
    }
    return super.dispatch(method, p);
  }
}

const COST: Record<string, number> = { page_source: 500, screenshot: 400, tap: 700, tap_points: 700, launch_app: 3700, open_url: 1400, type: 500, page: 700, swipe: 700, home: 600, resolve_app: 300 };
export interface GlassResult { app: string; say: string; see: string; pass: boolean; why: string; ms: number; model: number; steps: number; wasted: number; reply: string }
export async function runGlass(b: Browser, app: GlassApp, t: GlassApp["tasks"][number], unnamed: boolean, trace = true): Promise<GlassResult> {
  const page = await b.newPage({ viewport: { width: W, height: H }, deviceScaleFactor: 1 }); await page.setContent(app.html, { waitUntil: "load" });
  const runner = new FakeRunner(), ipad = new Glass(page, app, unnamed); (runner as any).ipad = ipad;
  const dir = mkdtempSync(join(tmpdir(), "wm-glass-")), w = new Wingman({ dataDir: dir, db: openDb(join(dir, "w.db")), transport: new HttpTransport(await runner.listen()) }); await w.hands.client.pair("eval"); runner.log.length = 0;
  let asked = ""; w.on((e: any) => { if (e.type === "confirm") { asked = e.text; setTimeout(() => w.answerConfirm(e.id, t.answer !== "no"), 5); } });
  (w as any).warmUp?.(); await new Promise(r => setTimeout(r, 3500)); await w.hands.read().catch(() => {}); runner.log.length = 0;
  try {
    const t0 = performance.now(), r: any = await Promise.race([w.handle(t.say, { source: "voice" }), new Promise(res => setTimeout(() => res({ say: "(no answer in time)", ok: false }), 100_000))]), model = performance.now() - t0, device = runner.log.reduce((a, l) => a + (COST[l.method] ?? 0), 0);
    const S = await ipad.state(), good = !!(await t.want(S, r, ipad)), wasted = ipad.acts.filter(a => !["tap", "type"].includes(a.do)).length, asks = !!asked === !!t.answer;
    const out = { app: app.name, say: t.say, see: unnamed ? "unnamed" : "named", pass: good && asks, why: good ? asks ? "" : asked ? `asked: ${asked}` : "never asked" : `state ${JSON.stringify(S).slice(0, 120)}; did ${ipad.acts.map(a => a.do + (a.x ? ` ${Math.round(a.x)},${Math.round(a.y!)}` : "")).join(", ").slice(0, 160)}`, ms: Math.round(model + device), model: Math.round(model), steps: ipad.acts.length, wasted, reply: String(r.say).slice(0, 140) };
    if (trace) console.log(`${out.pass ? "ok  " : "FAIL"} ${out.see.padEnd(7)} ${app.name}: ${t.say} [${r.lane}] ${out.model}+${device} ms, ${out.steps} steps${wasted ? `, ${wasted} wasted` : ""} :: ${out.reply}${out.pass ? "" : `  << ${out.why}`}`);
    return out;
  } finally { (w as any).closeModels?.(); try { (w as any).warm?.close(); } catch { /* gone */ } await runner.close(); await page.close(); }
}

async function main() {
  const arg = (k: string) => process.argv.find(a => a.startsWith(`--${k}=`))?.split("=").slice(1).join("=");
  sealEnv(); Object.assign(process.env, { WINGMAN_QUIET: "1", WINGMAN_NIGHTLY: "off", WINGMAN_CLAUDE_LOGIN: "1", WINGMAN_CONFIRM_TIMEOUT_MS: "20000", WINGMAN_WARM: "0" }); for (const k of ["OPENROUTER_API_KEY", "ANTHROPIC_API_KEY", "WINGMAN_CODEX", "WINGMAN_RUNNER"]) delete process.env[k];
  const b = await chromium.launch({ headless: true, chromiumSandbox: false, ...(process.env.WINGMAN_CHROMIUM ? { executablePath: process.env.WINGMAN_CHROMIUM } : {}) }), see = arg("see") ?? "all";
  const jobs = GLASS.flatMap(app => app.tasks.flatMap(t => [false, true].filter(u => see === "all" || (see === "unnamed") === u).map(u => ({ app, t, u })))).filter(j => !arg("only") || `${j.app.name} ${j.t.say}`.toLowerCase().includes(arg("only")!.toLowerCase())), all: GlassResult[] = [];
  await Promise.all(Array.from({ length: Number(arg("jobs") ?? 3) }, async () => { for (let j; (j = jobs.shift()); ) all.push(await runGlass(b, j.app, j.t, j.u)); }));
  const p = (q: number) => all.map(r => r.ms).sort((x, y) => x - y)[Math.min(all.length - 1, Math.floor(all.length * q))];
  const s = { tasks: all.length, passed: all.filter(r => r.pass).length, unnamed: `${all.filter(r => r.see === "unnamed" && r.pass).length}/${all.filter(r => r.see === "unnamed").length}`, named: `${all.filter(r => r.see === "named" && r.pass).length}/${all.filter(r => r.see === "named").length}`, wasted_steps: all.reduce((n, r) => n + r.wasted, 0), p50_ms: p(0.5), p90_ms: p(0.9) };
  console.log(JSON.stringify(s)); if (arg("json")) writeFileSync(arg("json")!, JSON.stringify({ summary: s, all }, null, 1)); await b.close(); process.exit(0);
}
if (process.argv[1]?.endsWith("glass.ts")) main();
