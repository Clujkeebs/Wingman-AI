// wingman-hands: the iPad as a tool. Fastest path first: URL schemes / Shortcuts / app launch,
// then element taps from the accessibility tree; screenshots only when asked.
import { IctrlClient, Transport, RunnerError } from "../ictrl/client.js";
import { parsePageSource, compactElements, renderElements, diffElements, screenFingerprint, Element } from "../ictrl/pagesource.js";
import { KeyRecord } from "../ictrl/crypto.js";
import { redact } from "../core/redact.js";
import { quietly } from "./relay.js";
import { scan } from "../core/firewall.js";
import { builtIn, appKey, isBundle, matchApp } from "./apps.js";
import { appLinks, mayOpen } from "./links.js";

/** For the model that tried: they keep the screen to themselves, and there are other ways. */
export const TAPS_OFF = "Not done: tapping inside their other apps is off, because they don't want Apple's notice on their screen. Use a link that opens the right page, their calendar and lists, their connected accounts, one of their Shortcuts, or the browser tool on their iPad. If nothing of that can do it, say in one sentence what they have to tap themselves.";
/** The device did not answer. `sent`: an action left the brain and may have run, so it must never be repeated blindly. */
export class DeviceOffline extends Error {
  constructor(readonly code: string, readonly sent = false) {
    super(code === "RUNNER_DOWN" ? "I couldn't get hold of the screen. In Wingman open Settings, More, Screen control, and tap Start." : code === "TAPS_OFF" ? TAPS_OFF : `iPad not reachable: ${code}`);
  }
}
/** Failures that happen before anything reaches the device. */
const NOT_SENT = /^(IPAD_AWAY|RUNNER_DOWN|TAPS_OFF|ECONNREFUSED|ENOTFOUND|EHOSTUNREACH|ENETUNREACH)$/;
/** Reading twice does no harm. */
const READS = new Set(["page_source", "screenshot", "resolve_app", "device_info", "config"]);
/** These act on whatever is in front, so after a wait it must still be the screen they were meant for. */
const ON_SCREEN = new Set(["tap", "tap_points", "type", "page", "swipe"]);
const HOME = "com.apple.springboard", DAY = 86_400_000;
/** iPadOS 27 names the app in front only by its process. Then it goes by what it calls itself, and can't be opened by an id. */
const unnamed = (name: string) => `unnamed.${name.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, "-").replace(/^-|-$/g, "") || "app"}`;
const openable = (app: string) => app.includes(".") && !app.startsWith("unnamed.") && app !== HOME;
/** What a link is about, in words: a site by its name, a call or a text as that. */
const hostOf = (url: string) => { const m = url.match(/^https?:\/\/(?:www\.|m\.)?([^/?#:]+)/i); return m ? m[1]! : /^sms:/i.test(url) ? "the text" : /^(?:tel|facetime)/i.test(url) ? "the call" : /^maps:/i.test(url) ? /[?&]daddr=/i.test(url) ? "the way there" : "Maps with that search" : /^mailto:/i.test(url) ? "the mail" : "it"; };
const sleep = (ms: number) => new Promise<void>(r => setTimeout(r, ms));

/** The screen as it looks, in points: a place in the picture is a place on the screen. */
export interface Picture { data: string; mime: string; w: number; h: number; at: number }
/** Width and height of a JPEG, from its own header. */
export function jpegSize(b: Buffer): { w: number; h: number } | null {
  for (let i = 2; i + 9 < b.length && b[i] === 0xff; i += 2 + b.readUInt16BE(i + 2)) { const m = b[i + 1]!; if (m >= 0xc0 && m <= 0xcf && m !== 0xc4 && m !== 0xc8 && m !== 0xcc) return { h: b.readUInt16BE(i + 5), w: b.readUInt16BE(i + 7) }; }
  return null;
}
export interface Screen { app: string; /** What the app calls itself. */ name?: string; elements: Element[]; text: string; fingerprint: string; keyboard: boolean; at: number;
  /** The title of a system prompt on top of the app. */
  alert?: string;
  /** Only the browser's own controls could be read, not the page. */
  chromeOnly?: boolean;
  /** The controls of the app in front could not be read at all. Only the picture shows what is there. */
  blind?: boolean;
  /** Something the model has to know about this read. Wingman's words, not the screen's. */
  note?: string }
type Point = { x: number; y: number };
/** Where Wingman acts, in points on a screen of w by h. */
/** `on`: what lies on the screen that is being tapped. */
export interface Aim { x: number; y: number; w: number; h: number; phase: "move" | "press"; on?: Element[] }
export const same = (a: Screen, b: Screen) => a.app === b.app && a.fingerprint === b.fingerprint && a.keyboard === b.keyboard && a.alert === b.alert;
/** The app is not on this device, or nothing carries that name. */
export class NoSuchApp extends RunnerError {}
/** Small lasting notes by key: which app a name opens, and which sites have no app here. */
export interface Notes { get(key: string): string | undefined | null; set(key: string, value: string | null): void }
const inMemory = (): Notes => { const m = new Map<string, string>(); return { get: k => m.get(k), set: (k, v) => { if (v === null) m.delete(k); else m.set(k, v); } }; };

/** What opening something comes to when they are in another app: iPadOS lets nobody but them change apps then. */
export const ONE_TAP = "waits for one tap: they are in another app, so there is a notification that opens it";
export interface HandsStats { calls: number; ms: number; lastLatencyMs: number }

export class Hands {
  client: IctrlClient;
  last: Screen | null = null;
  stats: HandsStats = { calls: 0, ms: 0, lastLatencyMs: 0 };
  /** Actions that ran or may have run. Compare before and after to know if a goal already touched the screen. */
  acts = 0;
  /** When something was last done, so a read from before it is never taken for the screen now. */
  private actedAt = 0;
  /** The last read, if nothing was done since and it is at most this old. */
  fresh(ms: number): Screen | null { return this.last && this.last.at > this.actedAt && Date.now() - this.last.at < ms ? this.last : null; }
  /** Something was done after the last read, so its numbers and places may be wrong now. */
  get stale() { return !!this.last && this.acts > this.readActs; }
  private readActs = 0;
  onAction?: (method: string, params: object, ms: number) => void;
  onAim?: (a: Aim) => void;
  /** Called once just before another app, a link or the Home Screen comes to the front. */
  onLeaving?: () => void;
  /** The Wingman app opens an address by itself, without anything taking over the screen. Undefined while the screen is in use anyway, or when
   *  the app is not there or too old. "none": nothing on the device answers to any of them. */
  /** The app runs a shortcut of theirs and hears what it gives back. */
  runs?: () => ((name: string, input?: string) => Promise<{ how: "ran" | "waits"; result: string }>) | undefined;
  byApp?: () => ((urls: string[], name: string) => Promise<"opened" | "waits" | "none">) | undefined;
  /** Asks the app to hide (false) its floating window for the rest of the job. */
  onBubble?: (show: boolean) => void;
  /** Waits while a question to the owner is open, and says whether it had to. Every action waits for it; looking does not. */
  hold?: () => Promise<boolean>;
  /** Wingman's own bundle id, as its app reported it. */
  ownBundle: () => string = () => "";
  notes: Notes = inMemory();
  /** What each app seen here calls itself. */
  names = new Map<string, string>();
  /** Bundle ids in the order they came to the front, the newest last. */
  fronts: string[] = [];
  private front(app: string) { if (app && app !== "unknown" && !app.startsWith("unnamed.") && app !== this.fronts.at(-1) && app !== this.ownBundle()) { this.fronts.push(app); if (this.fronts.length > 12) this.fronts.shift(); } }
  /** How the screen answered the last single tap, when it was asked to watch. */
  settled?: { stable?: boolean; changed?: boolean };

  // What is known about this connection. A new session forgets it.
  private session?: number;
  private tags?: Set<string>;
  private asking?: Promise<Record<string, unknown> | undefined>;
  private size?: { w: number; h: number };
  /** On a computer each app can be on another display, and its places are counted from that one. */
  protected manyScreens = false;
  private noTapPoints = false;
  /** The screen before something was opened: if the next read still shows it, the app was slow. */
  private before: Screen | null = null;
  private opening: { key: string; bundle: string } | null = null;
  /** The app a tap was meant for, until the next read. */
  private tappedIn = "";
  private freed = false;
  constructor(transport: Transport, record: KeyRecord | null) { this.client = new IctrlClient(transport, record); }

  get paired() { return !!this.client.record; }
  /** A new job: the floating window may be asked to move away once more. */
  newJob() { this.freed = false; this.tappedIn = ""; }

  /** Ask for what the runner can do as soon as it is there, so the first command already goes the fast way. */
  prepare() { return this.paired ? this.learn() : undefined; }

  /** Share one discovery result within this connection. A reconnect must not
   * wait for an older helper or let that old request clear a newer one. */
  private learn(): Promise<Record<string, unknown> | undefined> | undefined {
    const now = this.client.transport.session, paired = this.client.record;
    if (now !== this.session) {
      this.session = now; this.tags = undefined; this.size = undefined;
      this.noTapPoints = false; this.asking = undefined;
    }
    if (this.tags || this.asking) return this.asking;
    const pending = quietly(() => this.client.call<Record<string, unknown>>("device_info", {}, 5000)).then(r => {
      if (this.client.transport.session !== now || this.client.record !== paired) return;
      this.tags = new Set((Array.isArray(r?.capabilities) ? r.capabilities : []).map(String));
      const w = Number(r?.point_width), h = Number(r?.point_height);
      if (w > 0 && h > 0) this.size = { w, h };
      return r;
    }, () => undefined).finally(() => {
      if (this.asking === pending) this.asking = undefined; // a failed read can be tried later
    });
    this.asking = pending;
    return pending;
  }
  private get lean() { return !!this.tags?.has("wingman-lean") && this.session === this.client.transport.session; }

  private async rpc<T = any>(method: string, params: object = {}, timeoutMs = 30_000): Promise<T> {
    // Again after each wait: another card may have opened while it looked.
    while (!READS.has(method) && await this.hold?.())
      if (ON_SCREEN.has(method) && this.last && !same(this.last, await this.look())) throw new RunnerError("The screen changed while I waited, so I did nothing.");
    const t0 = performance.now();
    try {
      const r = await this.client.call<T>(method, params, timeoutMs);
      const ms = performance.now() - t0;
      if (!READS.has(method)) { this.acts++; this.actedAt = Date.now(); }
      this.stats.calls++; this.stats.ms += ms; this.stats.lastLatencyMs = ms;
      this.onAction?.(method, params, ms);
      return r;
    } catch (e: any) {
      if (e instanceof RunnerError) throw e;
      // A relayed failure is a plain Error: its message is the only thing that says what broke.
      const code = String(e?.cause?.code ?? (e?.name === "Error" ? redact(String(e.message)).slice(0, 200) : e?.name) ?? e);
      const sent = !READS.has(method) && !NOT_SENT.test(code);
      if (sent) { this.acts++; this.actedAt = Date.now(); }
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

  /** Only which app is in front: a look at one element. It changes nothing that a task remembers. */
  async inFront(): Promise<{ app: string; name?: string }> {
    const r = await quietly(() => this.rpc<any>("page_source", { visible_only: true, max_children: 1, lean: true })), seen = r.foreground_unknown === true ? "" : String(r.bundle_id ?? "");
    const name = parsePageSource(String(r.source ?? "")).find(n => n.kind === "Application")?.label.replace(/\p{Cf}/gu, "").trim().slice(0, 40);
    const app = seen || (r.front_unnamed === true && name ? unnamed(name) : "");
    return { app, ...(name ? { name } : {}) };
  }

  async online(): Promise<boolean> { try { return !!(await this.client.whoami()); } catch { return false; } }
  /** Like online, for work that is about to use the device: a helper that was put away is started first. */
  async ready(why = ""): Promise<boolean> { return await this.online() || await this.client.transport.wake?.(why) === "up"; }
  /** Ends the helper, so the notice Apple shows while it runs goes away. Pairing is kept. */
  async putAway() { await this.client.call("config", { stop_server: true }, 5000); }

  private async look(): Promise<Screen> {
    const asked = Date.now(), r = await this.rpc<any>("page_source", { visible_only: true, max_children: 60, ...(this.lean ? { lean: true } : {}) });
    const nodes = parsePageSource(String(r.source ?? ""));
    const root = nodes.find(n => n.kind === "Application")?.frame;
    if (root && this.manyScreens) this.size = { w: root.w, h: root.h };
    // After a turn the screen has the same sides the other way round.
    if (root && this.size && root.w === this.size.h && root.h === this.size.w) this.size = { w: root.w, h: root.h };
    if (root && this.size) { const now = `${Math.round(root.w)}x${Math.round(root.h)}+${Math.round(root.x)}+${Math.round(root.y)} of ${this.size.w}x${this.size.h}`; if (now !== this.window) { this.window = now; this.onWindow?.(now); } }
    let elements = compactElements(nodes, root);
    const warning = String(r.warning ?? "");
    // The runner names the Home Screen when it cannot tell which app is in front.
    const unknown = r.foreground_unknown === true || /could not determine the foreground app/i.test(warning);
    const app = unknown ? "unknown" : String(r.bundle_id ?? (r.front_unnamed === true ? unnamed(String(r.front_name ?? "")) : nodes.find(n => n.kind === "Application")?.label ?? ""));
    // What came back then are the Home Screen's controls, behind the app he is looking at. They would only mislead.
    const blind = unknown && !r.system_alert; if (blind) elements = [];
    const alert = r.system_alert ? String(r.system_alert_title ?? "").replace(/\s+/g, " ").slice(0, 120) : undefined;
    const text = (alert === undefined ? "" : `A system prompt is on top${alert ? `: ${alert}` : ""}\n`) + renderElements(elements);
    const title = nodes.find(n => n.kind === "Application")?.label.replace(/\p{Cf}/gu, "").trim().slice(0, 40);
    if (title && app && !unknown) this.names.set(app, title);
    return { app, ...(title && !unknown ? { name: title } : {}), elements, text, fingerprint: screenFingerprint(app, elements), keyboard: !!r.keyboard?.visible, at: Math.max(asked, this.actedAt < asked ? Date.now() : 0), alert, chromeOnly: /browser chrome only/i.test(warning) || undefined, ...(blind ? { blind } : {}) };
  }

  /** Compact accessibility read + diff against the previous read. */
  async read(): Promise<{ screen: Screen; diff: ReturnType<typeof diffElements> | null }> {
    const prev = this.last, { before, tappedIn, opening } = this;
    this.readActs = this.acts;
    this.before = null; this.tappedIn = ""; this.opening = null;
    let screen = await this.look();
    this.learn();
    if (before && same(before, screen)) { await sleep(400); screen = await this.look(); }
    if (opening && screen.app === opening.bundle) this.notes.set(`app:${opening.key}`, opening.bundle);
    const own = this.ownBundle();
    if (own && screen.app === own && tappedIn && tappedIn !== own && !this.freed) {
      // Only the floating window brings Wingman up after a tap in another app. Go back; the tap needs a new decision.
      this.freed = true;
      this.onBubble?.(false);
      await this.rpc("launch_app", { bundle_id: tappedIn });
      screen = await this.look();
      if (screen.app === own) { await sleep(400); screen = await this.look(); }
      screen = { ...screen, note: "The floating window was in the way. Nothing was tapped. Choose again." };
    }
    const diff = prev && prev.app === screen.app ? diffElements(prev.elements, screen.elements) : null;
    this.last = screen; this.front(screen.app);
    return { screen, diff };
  }

  /** The numbers these picks have on another read of the same screen, or null when it is not the same or not certain. */
  private match(was: Screen, now: Screen, picks: Array<number | Point>): number[] | null {
    if (!same(was, now)) return null;
    const out: number[] = [];
    for (const p of picks) {
      const old = typeof p === "number" ? was.elements.find(e => e.n === p)
        : was.elements.filter(e => Math.abs(p.x - e.x) * 2 <= e.w && Math.abs(p.y - e.y) * 2 <= e.h).sort((a, b) => a.w * a.h - b.w * b.h)[0];
      // Same number, same thing, same place: certain, also when another control has the same words.
      const there = typeof p === "number" && old ? now.elements.find(e => e.n === old.n) : undefined;
      if (old && there && there.kind === old.kind && there.text === old.text && Math.hypot(there.x - old.x, there.y - old.y) <= 2) { out.push(there.n); continue; }
      const found = old?.text ? now.elements.filter(e => e.kind === old.kind && e.text === old.text) : [];
      if (found.length !== 1) return null;
      out.push(found[0]!.n);
    }
    return out;
  }

  /** After the owner answered a card: back to the screen it was about. Null means it is not that screen any more, so do nothing. */
  async backTo(was: Screen, picks: Array<number | Point>, reopen = true): Promise<number[] | null> {
    this.tappedIn = ""; // he may have opened Wingman himself, to answer
    let { screen } = await this.read();
    if (screen.app !== was.app) {
      if (!reopen || !openable(was.app)) return null;
      this.before = screen;
      this.onLeaving?.();
      await this.rpc("launch_app", { bundle_id: was.app });
      ({ screen } = await this.read());
    }
    return this.match(was, screen, picks);
  }

  /** What he sees, one pixel for each point. Null when it can't be taken: then the list of controls has to do. */
  async picture(): Promise<Picture | null> {
    try {
      const at = Date.now(), r = await this.rpc<any>("screenshot", { format: "jpeg", scale: 1, quality: 0.45 }, 8000), data = String(r?.data ?? ""), size = jpegSize(Buffer.from(data.slice(0, 200_000), "base64"));
      return data && size ? { data, mime: "image/jpeg", ...size, at } : null;
    } catch (e) { if (e instanceof DeviceOffline) throw e; return null; }
  }
  /** A place in a picture as a place on the screen. */
  place(p: Point, on: Picture): Point { const k = this.size ? this.size.w / on.w : 1; return { x: Math.round(p.x * k), y: Math.round(p.y * k) }; }

  async screenshot(scale = 0.5, quality = 0.5): Promise<{ data: string; mime: string }> {
    const r = await this.rpc<any>("screenshot", { format: "jpeg", scale, quality });
    return { data: String(r.data), mime: "image/jpeg" };
  }

  /** What lies at a point of the last screen read, and the words on it. */
  elementAt(p: Point): Element | undefined {
    return this.last?.elements.filter(e => e.text && Math.abs(p.x - e.x) * 2 <= e.w && Math.abs(p.y - e.y) * 2 <= e.h).sort((a, b) => a.w * a.h - b.w * b.h)[0];
  }
  textAt(p: Point): string | undefined { return this.elementAt(p)?.text; }
  /** The name of the field that was tapped last, while it is still in use. */
  field?: string;

  private elementPoint(n: number): Point {
    const e = this.last?.elements.find(x => x.n === n);
    if (!e) throw new RunnerError(`element ${n} is not on the last screen read; read the screen again`);
    return { x: e.x, y: e.y };
  }

  private aim(p: Point, phase: Aim["phase"]) { if (this.size && p.x >= 0 && p.y >= 0 && p.x <= this.size.w && p.y <= this.size.h) this.onAim?.({ x: p.x, y: p.y, ...this.size, phase, ...(phase === "move" && this.last?.elements.length ? { on: this.last.elements } : {}) }); }

  private async tapOne(p: Point, how: object = { settle: false }) {
    this.aim(p, "move");
    const r = await this.rpc<any>("tap", { x: p.x, y: p.y, ...how });
    this.aim(p, "press");
    return r;
  }

  /** Tap one or more elements (by number from the last read) or points, in one request when possible.
   *  `watch`: seconds to wait for the screen to answer. `fresh`: the caller has just read the screen, so the runner need not check it again. */
  async tap(targets: Array<number | Point>, opts: { watch?: number; fresh?: boolean; /** On a computer. */ how?: "double" | "right" } = {}): Promise<string> {
    const pts = targets.map(t => (typeof t === "number" ? this.elementPoint(t) : t));
    this.settled = undefined; this.learn();
    const into = pts.length === 1 ? this.elementAt(pts[0]!) : undefined;
    this.field = into && /^(?:TextField|TextView|SecureTextField|SearchField)$/.test(into.kind) ? (into.kind === "SecureTextField" ? "password " : "") + into.text.split(" = ")[0]! || into.kind : undefined;
    const app = this.last?.app ?? "";
    this.tappedIn = openable(app) ? app : ""; // the Home Screen has Wingman's own icon
    if (pts.length === 1) {
      const r = await this.tapOne(pts[0]!, opts.watch ? { settle: true, settle_timeout: opts.watch, ...(opts.how ? { how: opts.how } : {}) } : { settle: false, ...(opts.fresh && this.lean ? { lean: true } : {}) });
      if (r?.settle) this.settled = { stable: r.settle.stable, changed: r.settle.screen_changed };
      // The label comes from the screen, so it is data like the rest of it.
      const hit = scan(String((typeof r?.hit === "string" ? r.hit : r?.hit?.label) ?? "").replace(/\s+/g, " "));
      return hit.text.trim() && !hit.flagged ? `tapped ${hit.text.trim().slice(0, 80)}` : "tapped";
    }
    if (!this.noTapPoints) {
      this.aim(pts[0]!, "move");
      try {
        await this.rpc("tap_points", { points: pts.map(p => [p.x, p.y]) });
        this.aim(pts.at(-1)!, "press");
        return `tapped ${pts.length} points`;
      } catch (e) {
        // Only a runner that does not know the method has certainly tapped nothing.
        if (!(e instanceof RunnerError) || (e.data as any)?.code !== -32601) throw e;
        this.noTapPoints = true;
      }
    }
    await this.rest(pts.map(p => () => this.tapOne(p)));
    return `tapped ${pts.length} points`;
  }

  /** Shows or hides the runner's own pointer on the device. Runners without one ignore it. */
  async pointer(on: boolean) { await this.rpc("config", { pointer: on }); }

  async type(text: string, submit = false) {
    await this.rest([() => this.rpc("type", { text, settle: false }), ...(submit ? [() => this.rpc("type", { text: "", submit: true, settle: false })] : [])]);
    return `typed ${text.length} chars${submit ? " + return" : ""}`;
  }

  async swipe(direction: "up" | "down" | "left" | "right") {
    if (direction === "up" || direction === "down") await this.rpc("page", { direction: direction === "up" ? "down" : "up", settle: false });
    else await this.rpc("swipe", { direction, settle: false });
    return `swiped ${direction}`;
  }

  async home() { this.onLeaving?.(); await this.rpc("home"); return "home screen"; }

  /** Size and place of the app in front, against the iPad's own screen. Tells a window, or one on a monitor, from a full screen. */
  window = ""; onWindow?: (now: string) => void;

  /** Which app a name means. The device searches its own list and the App Store. */
  private async resolve(name: string): Promise<string> {
    const r = await this.rpc<any>("resolve_app", { text: name });
    const id = matchApp(name, Array.isArray(r?.apps) ? r.apps : []);
    if (!id) throw new NoSuchApp(`I couldn't find an app called ${name.trim().slice(0, 60)}.`);
    return id;
  }

  /** The app this name opens here, when that is already known: it came with the device, or it was opened before. */
  knows(name: string): string | undefined { return builtIn(name) ?? (this.notes.get(`app:${appKey(name)}`) || undefined); }

  private async launch(name: string): Promise<string> {
    this.field = undefined;
    const key = appKey(name), sure = isBundle(name.trim());
    const known = sure ? name.trim() : builtIn(name) ?? this.notes.get(`app:${key}`);
    let bundle = known || await this.resolve(name);
    const go = async () => {
      this.before = this.last && this.last.app !== bundle ? this.last : null;
      this.tappedIn = "";
      try { return await this.rpc<any>("launch_app", { bundle_id: bundle, ...(this.lean ? { settle: false } : {}) }); }
      catch (e) { this.before = null; throw e instanceof RunnerError && /could not open|not installed|no app/i.test(e.message) ? new NoSuchApp(e.message, e.status, e.data) : e; }
    };
    let r: any;
    try { r = await go(); }
    catch (e) {
      if (!(e instanceof NoSuchApp) || !known || sure) throw e;
      this.notes.set(`app:${key}`, null);
      const again = await this.resolve(name);
      if (again === bundle) throw e;
      bundle = again; r = await go();
    }
    const front = typeof r?.foreground_app === "string" ? r.foreground_app : "";
    this.front(bundle);
    if (!sure && !builtIn(name)) this.opening = { key, bundle };
    // A launch that did not wait cannot know yet what ends up in front; the next read does.
    return front && front !== bundle && !this.lean ? `opened ${bundle}, but ${front} is in front` : `opened ${bundle}`;
  }

  /** Opens it with the app alone. Null: the screen has to do it. */
  private async light(urls: string[], name: string): Promise<string | null> {
    const open = this.byApp?.(), fine = urls.filter(mayOpen); if (!open || !fine.length) return null;
    const how = await open(fine, name); if (how === "none") return null;
    if (how === "opened") { this.before = null; this.last = null; this.tappedIn = ""; } // what was read before is not what is there now
    return how === "opened" ? `opened ${name}` : ONE_TAP;
  }

  private async go(url: string) {
    this.before = this.last; this.tappedIn = "";
    await this.rpc("open_url", { url, settle: false });
    return `opened ${url}`;
  }

  /** Bring back the app that was in front before this one. Null when there was none. */
  async previousApp(): Promise<string | null> {
    const now = this.last?.app ?? this.fronts.at(-1), was = [...this.fronts].reverse().find(a => a !== now && a !== HOME);
    if (!was) return null;
    this.onLeaving?.();
    await this.launch(was);
    return was;
  }

  async openApp(name: string): Promise<string> { this.onLeaving?.(); return await this.light(appLinks(name), name) ?? this.launch(name); }
  async openUrl(url: string) { this.onLeaving?.(); return await this.light([url], hostOf(url)) ?? this.go(url); }

  /** Opens a site's own app, or the site when the device does not have the app. */
  async openSite(name: string, url: string): Promise<string> {
    this.onLeaving?.();
    const light = await this.light([...appLinks(name).filter(l => !/^https?:/.test(l)), url], name); if (light) return light;
    const key = `site:${appKey(name)}`;
    if (Date.now() - Number(this.notes.get(key) ?? 0) > DAY) {
      try { return await this.launch(name); }
      catch (e) {
        if (!(e instanceof RunnerError)) throw e; // it may have opened: never try a second way
        if (e instanceof NoSuchApp) this.notes.set(key, String(Date.now()));
      }
    }
    return this.go(url);
  }

  async runShortcut(name: string, input?: string) {
    const run = this.runs?.(); if (run) { this.onLeaving?.(); const r = await run(name, input); this.before = null; this.last = null; return r.how === "waits" ? ONE_TAP : `“${name}” ran.${r.result ? `\nIt gave back:\n${r.result}` : " It gave nothing back."}`; }
    const u = new URL("shortcuts://run-shortcut");
    u.searchParams.set("name", name);
    if (input) { u.searchParams.set("input", "text"); u.searchParams.set("text", input); }
    this.onLeaving?.();
    const by = await this.light([u.toString()], name); if (!by) return this.go(u.toString());
    return by.startsWith("opened") ? `Shortcuts was asked to run "${name}". Whether they have one by that name, and what it did, can't be seen from here: say it that way.` : by;
  }

  async info() { return quietly(() => this.rpc<any>("device_info")); }
}
