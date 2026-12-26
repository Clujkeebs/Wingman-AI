// The secure tunnel: the Wingman iPad app holds an outbound WebSocket to the brain and forwards
// runner requests to 127.0.0.1:8200 on the iPad. The runner stays local-only (no LAN exposure, no
// VPN slot used), and the iCTRL envelope keeps requests end-to-end sealed: the relay sees only
// ciphertext. Falls back to direct HTTP (USB forward / LAN / Tailscale) when WINGMAN_RUNNER is set.
import type { WebSocket } from "ws";
import { AsyncLocalStorage } from "node:async_hooks";
import { randomUUID } from "node:crypto";
import { Transport, HttpTransport, RunnerError } from "../ictrl/client.js";
import { redactPrivate } from "../core/redact.js";

/** What happened to a relay socket when it closed, for the log. */
export interface RelayClosed { id: number; ageMs: number; code: number; current: boolean }
/** Times in ms. `graceMs`: how long a new socket may stay silent about its runner before we treat it as an old app build. */
export interface RelayTimes { pingMs: number; graceMs: number; /** How long the helper may take to start. */ startMs?: number }

const fail = (message: string, code: string) => Object.assign(new Error(message), { cause: { code } });
/** The app reached for the runner and nothing was listening, so the request never ran. */
const REFUSED = /could not connect|ECONNREFUSED|connection refused|-1004/i;
let sockets = 0, sessions = 0;
/** Looks that nobody asked for. They never start the helper, and never keep it running. */
const still = new AsyncLocalStorage<boolean>();
export const quietly = <T>(fn: () => Promise<T>): Promise<T> => still.run(true, fn);
/** What came of asking the app to start the helper. behind: Wingman is behind another app, and iOS lets it start the helper
 *  only from the front. off: he turned control off, or stopped it himself in the middle of a job. */
export type Woken = "up" | "behind" | "off" | "failed";
const BUNDLE = /^[A-Za-z0-9.-]{3,155}$/;
/** What the app noted about its own time in the background. Only these fields, short, and never anything private. */
const DIARY = ["at", "phase", "scene", "engine", "silence", "paused", "mode", "bubble", "possible", "note"] as const;
export type DiaryItem = Partial<Record<(typeof DIARY)[number], string | number | boolean>>;
export function diaryItems(raw: unknown): DiaryItem[] {
  const out: DiaryItem[] = [];
  let size = 0;
  for (const it of Array.isArray(raw) ? raw.slice(0, 40) : []) {
    if (!it || typeof it !== "object") continue;
    const item: DiaryItem = {};
    for (const k of DIARY) {
      const v = (it as any)[k];
      if (typeof v === "string") item[k] = redactPrivate(v.slice(0, 80), false); else if (typeof v === "boolean" || Number.isFinite(v)) item[k] = v;
    }
    size += JSON.stringify(item).length;
    if (size > 4096) break;
    if (Object.keys(item).length) out.push(item);
  }
  return out;
}

export class RelayTransport implements Transport {
  private ws: WebSocket | null = null;
  private pending = new Map<string, { socket: WebSocket; resolve: (v: any) => void; reject: (e: Error) => void; timer: NodeJS.Timeout }>();
  private grace?: NodeJS.Timeout;
  private legacy = false;
  lastSeen = 0;
  /** Is the helper on the device running? null: the app has not said (old builds never say "down"). */
  runner: boolean | null = null;
  session = 0;
  /** The app's own bundle id. Sideloading can change it, so the app says what it is. */
  bundle = "";
  /** What the app says about a second display. Null when it has not said (older builds). */
  display: { external: boolean; size?: string; role?: string } | null = null;
  onDisplay?: () => void;
  /** When the helper went away, and whether the socket went with it. Whoever handles onUp clears it. */
  down: { at: number; socket: boolean } | null = null;
  onUp?: () => void;
  onDiary?: (items: DiaryItem[]) => void;
  /** This app can start the helper when it is asked to. Older ones can't. */
  nativeOnly = false;
  starts = false;
  /** The helper was put away because nothing needed it. That is how it should be, not a failure. */
  resting = false;
  /** Wingman itself is what they look at. Null: this build does not say. */
  front: boolean | null = null;
  /** The last request that really used the device, by the clock. */
  usedAt = 0;
  /** How the last try to start the helper went. */
  woke: { how: Woken; at: number } | null = null;
  private waking: { done: Promise<Woken>; tell: (w: Woken) => void } | null = null;
  onClosed?: (c: RelayClosed) => void;
  /** Called when a request has to wait for the screen control to start. */
  onWaking?: () => void;
  /** What ends the request that is asking right now. Starting the helper takes a while, and his stop in between must win. */
  stop?: () => AbortSignal | undefined;
  constructor(private direct: HttpTransport | null = process.env.WINGMAN_RUNNER ? new HttpTransport(process.env.WINGMAN_RUNNER) : null, private times: RelayTimes = { pingMs: 15_000, graceMs: 4_000 }) {}
  get label() { return this.ws ? "relay(ipad-app)" : this.direct ? this.direct.label : "none"; }
  get connected() { return !!this.ws; }

  attach(ws: WebSocket): number {
    const id = ++sockets, since = Date.now(), old = this.ws;
    this.ws = ws; this.lastSeen = since; this.runner = null; this.legacy = false; this.starts = false; this.nativeOnly = false; this.front = null; this.session = ++sessions;
    // The old socket may be half dead: a polite close would wait for an answer that never comes.
    if (old) { this.dropPending(old); old.terminate(); }
    clearTimeout(this.grace);
    // Silence from an app that can start the helper only means that it has not looked yet.
    this.grace = setTimeout(() => { if (this.ws === ws && this.runner === null && !this.starts) this.onUp?.(); }, this.times.graceMs);
    this.grace.unref();
    let missed = 0;
    const beat = setInterval(() => {
      if (missed >= 2) return ws.terminate();
      missed++;
      if (ws.readyState === ws.OPEN) ws.ping();
    }, this.times.pingMs);
    beat.unref();
    ws.on("pong", () => { missed = 0; if (ws === this.ws) this.lastSeen = Date.now(); });
    ws.on("error", () => {}); // "close" always follows
    ws.on("message", raw => {
      missed = 0;
      if (ws !== this.ws) return;
      this.lastSeen = Date.now();
      let m: any; try { m = JSON.parse(String(raw)); } catch { return; }
      if (!m || typeof m !== "object") return;
      if (typeof m.bundle === "string" && BUNDLE.test(m.bundle) && (m.type === "runner" || m.type === "hello")) this.bundle = m.bundle;
      if (m.type === "display") return this.sawDisplay(m);
      if (m.type === "front") { this.front = m.on === true; return; }
      if (m.type === "hello") { this.nativeOnly = m.nativeOnly === true;
        if (this.nativeOnly) { clearTimeout(this.grace); this.runner = false; }
        this.starts = !this.nativeOnly && m.starts === true; if (typeof m.front === "boolean") this.front = m.front; return; }
      if (m.type === "starting") { if (m.ok !== true) this.waking?.tell(m.why === "behind" || m.why === "off" ? m.why : "failed"); return; }
      if (m.type === "diary") { const items = diaryItems(m.items); if (items.length) this.onDiary?.(items); return ws.send(JSON.stringify({ type: "diary-ok" })); }
      if (m.type === "runner" && typeof m.up === "boolean") { this.legacy = false; return this.setRunner(m.up); }
      if (m.type === "runner-ready") { this.legacy = true; this.runner = null; return this.setRunner(true); }
      if (m.type === "ping") return ws.send(JSON.stringify({ type: "pong" }));
      const p = this.pending.get(m.id);
      if (!p) return;
      this.pending.delete(m.id); clearTimeout(p.timer);
      if (!m.error) return p.resolve({ status: m.status, body: m.body, device: m.device });
      if (!REFUSED.test(String(m.error))) return p.reject(new Error(String(m.error)));
      if (this.legacy) this.runner = null; // an old build said "ready" once and never says "stopped"
      else if (this.runner !== null) this.setRunner(false);
      p.reject(fail(String(m.error), "RUNNER_DOWN"));
    });
    ws.on("close", code => {
      clearInterval(beat);
      const current = this.ws === ws;
      if (current) { this.down ??= { at: Date.now(), socket: true }; this.ws = null; this.runner = null; this.front = null; clearTimeout(this.grace); }
      this.dropPending(ws);
      this.onClosed?.({ id, ageMs: Date.now() - since, code, current });
    });
    return id;
  }

  /** The app says whether a monitor is connected. Numbers and two known words only. */
  sawDisplay(m: any) {
    if (typeof m?.external !== "boolean") return;
    const n = (v: unknown) => Number.isFinite(v) && Number(v) > 0 && Number(v) < 20_000 ? Math.round(Number(v)) : 0;
    this.display = { external: m.external, ...(n(m.w) && n(m.h) ? { size: `${n(m.w)} by ${n(m.h)}` } : {}), ...(m.role === "extended" || m.role === "mirrored" ? { role: m.role } : {}) };
    this.onDisplay?.();
  }

  private setRunner(up: boolean) {
    clearTimeout(this.grace);
    const was = this.runner;
    this.runner = up;
    if (!up) { this.down ??= { at: Date.now(), socket: false }; this.leaving?.over(); }
    if (up) { this.resting = false; this.waking?.tell("up"); }
    if (up && was !== true) { this.usedAt = Date.now(); this.session = ++sessions; this.onUp?.(); }
  }

  /** Set by Wingman: they let it tap in other apps. Without that nothing here ever starts the helper. */
  may: () => boolean = () => true;
  /** Asks the app to start the helper and waits until it answers. Everyone who needs it meanwhile waits for the same start. */
  wake(why = ""): Promise<Woken> {
    const ws = this.ws;
    // On its way out it still counts as running. Looking after that is how the app notices that it is gone.
    if (this.nativeOnly) return Promise.resolve("off");
    if (this.leaving) return this.leaving.done.then(() => this.send("GET", "/whoami", undefined, 2000)).then(() => {}, () => {}).then(() => this.wake(why));
    if (this.runner === true) return Promise.resolve("up");
    if (!this.may()) { this.woke = { how: "off", at: Date.now() }; return Promise.resolve("off"); }
    if (!ws || ws.readyState !== ws.OPEN || !this.starts) return Promise.resolve("failed");
    if (this.waking) return this.waking.done;
    let tell!: (w: Woken) => void;
    const done = new Promise<Woken>(resolve => {
      const over = (how: Woken) => { clearTimeout(limit); ws.off("close", gone); this.waking = null; this.woke = { how, at: Date.now() }; resolve(how); };
      const limit = setTimeout(() => over("failed"), this.times.startMs ?? 40_000), gone = () => over("failed");
      limit.unref(); ws.on("close", gone);
      tell = over;
    });
    this.waking = { done, tell };
    ws.send(JSON.stringify({ type: "start", why: why.slice(0, 120) }));
    return done;
  }
  /** The app is told first, so it does not take this for a failure. */
  putAway() { this.resting = true; if (this.ws?.readyState === this.ws?.OPEN) this.ws?.send(JSON.stringify({ type: "resting" })); }

  private leaving: { done: Promise<void>; over: () => void } | null = null;
  /** `said`: its answer that it will end. It is gone a second later and cuts off what runs then, so a request that comes in between waits and starts it again. */
  ending(said: Promise<unknown>) {
    let gone!: () => void;
    const mine = this.leaving = { done: new Promise<void>(r => { gone = r; }), over: () => { if (this.leaving === mine) this.leaving = null; gone(); } };
    said.then(() => setTimeout(mine.over, 1200), mine.over);
  }

  private dropPending(ws: WebSocket) {
    for (const [id, p] of this.pending) {
      if (p.socket !== ws) continue;
      clearTimeout(p.timer);
      p.reject(fail("relay closed", "RELAY_CLOSED"));
      this.pending.delete(id);
    }
  }

  private async send(method: "GET" | "POST", path: string, body: unknown, timeoutMs: number): Promise<{ status: number; body: any; device?: string }> {
    const ws = this.ws;
    if (this.nativeOnly) throw fail("native actions only", "TAPS_OFF");
    if (!ws) {
      if (this.direct) return method === "GET" ? this.direct.get(path, timeoutMs) : this.direct.post(path, body, timeoutMs);
      throw fail("no relay", "IPAD_AWAY");
    }
    if (ws.readyState !== ws.OPEN) throw fail("relay closing", "IPAD_AWAY"); // nothing was sent
    const quiet = still.getStore() === true || method === "GET";
    const stop = quiet ? undefined : this.stop?.(), stopped = () => { if (stop?.aborted) throw new RunnerError("Stopped."); };
    stopped();
    if (!quiet) this.usedAt = Date.now();
    if (!quiet && this.leaving) { await this.leaving.done; stopped(); }
    // The app looks every few seconds, so "down" can be out of date. Ask the runner itself before refusing.
    // Health checks (GET /whoami) always go through; an answer marks it as up again.
    if (this.runner === false && method === "POST") {
      let up = await this.send("GET", "/whoami", undefined, 2000).then(r => r.status === 200, () => false);
      stopped();
      if (!up && !quiet) { this.onWaking?.(); up = await this.wake() === "up"; stopped(); }
      if (!up && !this.may()) throw fail("they keep the screen", "TAPS_OFF");
      if (!up || this.ws !== ws || ws.readyState !== ws.OPEN) throw fail("runner stopped", "RUNNER_DOWN");
    }
    try {
      const r = await this.once(ws, method, path, body, timeoutMs);
      if (!quiet) this.usedAt = Date.now();
      return r;
    } catch (e: any) {
      // It had gone and nobody had noticed. Nothing reached it, so the same request can go once it is back.
      if (quiet || e?.cause?.code !== "RUNNER_DOWN" || this.ws !== ws || await this.wake() !== "up" || this.ws !== ws) throw e;
      stopped();
      return this.once(ws, method, path, body, timeoutMs);
    }
  }
  private async once(ws: WebSocket, method: "GET" | "POST", path: string, body: unknown, timeoutMs: number): Promise<{ status: number; body: any; device?: string }> {
    const id = randomUUID();
    const r = await new Promise<{ status: number; body: any; device?: string }>((resolve, reject) => {
      const timer = setTimeout(() => { this.pending.delete(id); reject(fail("relay timeout", "RELAY_TIMEOUT")); }, timeoutMs);
      this.pending.set(id, { socket: ws, resolve, reject, timer });
      ws.send(JSON.stringify({ id, method, path, body }));
    });
    if (r.status === 200 && this.runner === false && this.ws === ws) this.setRunner(true); // it just answered
    return r;
  }
  post(path: string, body: unknown, timeoutMs: number) { return this.send("POST", path, body, timeoutMs); }
  get(path: string, timeoutMs: number) { return this.send("GET", path, undefined, timeoutMs); }
}
