// wingman-hands: the iPad as a tool. Fastest path first: URL schemes / Shortcuts / app launch,
// then element taps from the accessibility tree; screenshots only when asked.
import { IctrlClient, Transport, RunnerError } from "../ictrl/client.js";
import { parsePageSource, compactElements, renderElements, diffElements, screenFingerprint, Element } from "../ictrl/pagesource.js";
import { KeyRecord } from "../ictrl/crypto.js";
import { redact } from "../core/redact.js";

/** The device did not answer. `sent`: an action left the brain and may have run, so it must never be repeated blindly. */
export class DeviceOffline extends Error {
  constructor(readonly code: string, readonly sent = false) {
    super(code === "RUNNER_DOWN" ? "The iPad helper stopped. Open Wingman and tap Start." : `iPad not reachable: ${code}`);
  }
}
/** Failures that happen before anything reaches the device. */
const NOT_SENT = /^(IPAD_AWAY|RUNNER_DOWN|ECONNREFUSED|ENOTFOUND|EHOSTUNREACH|ENETUNREACH)$/;
/** Reading twice does no harm. */
const READS = new Set(["page_source", "screenshot", "resolve_app", "device_info"]);

export interface Screen { app: string; elements: Element[]; text: string; fingerprint: string; keyboard: boolean; at: number }

export interface HandsStats { calls: number; ms: number; lastLatencyMs: number }

export class Hands {
  client: IctrlClient;
  last: Screen | null = null;
  stats: HandsStats = { calls: 0, ms: 0, lastLatencyMs: 0 };
  /** Actions that ran or may have run. Compare before and after to know if a goal already touched the screen. */
  acts = 0;
  onAction?: (method: string, params: object, ms: number) => void;
  constructor(transport: Transport, record: KeyRecord | null) { this.client = new IctrlClient(transport, record); }

  get paired() { return !!this.client.record; }

  private async rpc<T = any>(method: string, params: object = {}, timeoutMs = 30_000): Promise<T> {
    const t0 = performance.now();
    try {
      const r = await this.client.call<T>(method, params, timeoutMs);
      const ms = performance.now() - t0;
      if (!READS.has(method)) this.acts++;
      this.stats.calls++; this.stats.ms += ms; this.stats.lastLatencyMs = ms;
      this.onAction?.(method, params, ms);
      return r;
    } catch (e: any) {
      if (e instanceof RunnerError) throw e;
      // A relayed failure is a plain Error: its message is the only thing that says what broke.
      const code = String(e?.cause?.code ?? (e?.name === "Error" ? redact(String(e.message)).slice(0, 200) : e?.name) ?? e);
      const sent = !READS.has(method) && !NOT_SENT.test(code);
      if (sent) this.acts++;
      throw new DeviceOffline(code, sent);
    }
  }

  /** Several requests that make one action: once the first ran, a later failure means it half happened. */
  private async rest(calls: (() => Promise<unknown>)[]) {
    for (const [i, call] of calls.entries()) {
      try { await call(); }
      catch (e) { throw e instanceof DeviceOffline && i > 0 ? new DeviceOffline(e.code, true) : e; }
    }
  }

  async online(): Promise<boolean> { try { return !!(await this.client.whoami()); } catch { return false; } }

  /** Compact accessibility read + diff against the previous read. */
  async read(): Promise<{ screen: Screen; diff: ReturnType<typeof diffElements> | null }> {
    const r = await this.rpc<any>("page_source", { visible_only: true, max_children: 60 });
    const nodes = parsePageSource(String(r.source ?? ""));
    const root = nodes.find(n => n.kind === "Application");
    const elements = compactElements(nodes, root?.frame);
    const app = String(r.bundle_id ?? root?.label ?? "");
    const screen: Screen = { app, elements, text: renderElements(elements), fingerprint: screenFingerprint(app, elements), keyboard: !!r.keyboard?.visible, at: Date.now() };
    const diff = this.last && this.last.app === app ? diffElements(this.last.elements, elements) : null;
    this.last = screen;
    return { screen, diff };
  }

  async screenshot(scale = 0.5, quality = 0.5): Promise<{ data: string; mime: string }> {
    const r = await this.rpc<any>("screenshot", { format: "jpeg", scale, quality });
    return { data: String(r.data), mime: "image/jpeg" };
  }

  private elementPoint(n: number): { x: number; y: number } {
    const e = this.last?.elements.find(x => x.n === n);
    if (!e) throw new RunnerError(`element ${n} is not on the last screen read; call screen_read again`);
    return { x: e.x, y: e.y };
  }

  /** Tap one or more elements (by number from the last read) or points, in one request when possible. */
  async tap(targets: Array<number | { x: number; y: number }>): Promise<string> {
    const pts = targets.map(t => (typeof t === "number" ? this.elementPoint(t) : t));
    if (pts.length === 1) { const r = await this.rpc<any>("tap", { ...pts[0], settle: false }); return r?.hit ? `tapped ${r.hit}` : "tapped"; }
    try { await this.rpc("tap_points", { points: pts.map(p => [p.x, p.y]) }); }
    catch (e) { if (!(e instanceof RunnerError)) throw e; await this.rest(pts.map(p => () => this.rpc("tap", { ...p, settle: false }))); }
    return `tapped ${pts.length} points`;
  }

  async type(text: string, submit = false) {
    await this.rest([() => this.rpc("type", { text, settle: false }), ...(submit ? [() => this.rpc("type", { text: "", submit: true, settle: false })] : [])]);
    return `typed ${text.length} chars${submit ? " + return" : ""}`;
  }

  async swipe(direction: "up" | "down" | "left" | "right") {
    if (direction === "up" || direction === "down") await this.rpc("page", { direction: direction === "up" ? "down" : "up", settle: false });
    else await this.rpc("swipe", { direction, settle: false });
    return `swiped ${direction}`;
  }

  async home() { await this.rpc("home"); return "home screen"; }

  async openApp(name: string): Promise<string> {
    let bundle = name.includes(".") ? name : "";
    if (!bundle) {
      const r = await this.rpc<any>("resolve_app", { text: name }).catch(() => ({ apps: [] }));
      const apps: any[] = r?.apps ?? [];
      bundle = (apps.find(a => String(a.name).toLowerCase() === name.toLowerCase()) ?? apps[0])?.bundle_id ?? name;
    }
    await this.rpc("launch_app", { bundle_id: bundle });
    return `opened ${bundle}`;
  }

  async openUrl(url: string) { await this.rpc("open_url", { url }); return `opened ${url}`; }

  async runShortcut(name: string, input?: string) {
    const u = new URL("shortcuts://run-shortcut");
    u.searchParams.set("name", name);
    if (input) { u.searchParams.set("input", "text"); u.searchParams.set("text", input); }
    return this.openUrl(u.toString());
  }

  async info() { return this.rpc<any>("device_info"); }
}
