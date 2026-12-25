// The hands on their Mac or PC. What works an iPad's screen works this one too: the same list of controls with numbers, the same picture, the
// same judgement of what a tap does before it happens. Only the way there differs: the program on the computer (helper/) says what is in the
// app in front and does the clicking and typing.
import { IctrlClient, RunnerError } from "../ictrl/client.js";
import { Hands, NoSuchApp } from "./hands.js";

export interface Pc { ask(what: string, args?: object, ms?: number): Promise<any>; there(): boolean; session(): number }
interface Thing { kind: string; text?: string; value?: string; x: number; y: number; w: number; h: number; depth?: number; focus?: boolean }
interface Scene { app: string; title?: string; display: number; w: number; h: number; things?: Thing[] | null; more?: boolean }
const one = (s: unknown) => String(s ?? "").replace(/[\u0000-\u001f\u007f\u2028\u2029]+/g, " ").trim(), num = (n: unknown) => Number.isFinite(n) ? Math.round(n as number) : 0;
const KIND = /^[A-Z][A-Za-z]{2,24}$/, FIELDS = /^(?:TextField|TextView|SecureTextField|SearchField)$/;
export const appId = (name: string) => `computer.${one(name).toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 60) || "app"}`;

/** Speaks to the program in place of the helper on an iPad. */
export class ComputerClient extends IctrlClient {
  private seen: { scene: Scene; at: number } | null = null; private names = new Map<string, string>();
  constructor(private pc: Pc) { super({ label: "computer", get session() { return pc.session(); }, post: async () => { throw new Error("not a runner"); }, get: async () => { throw new Error("not a runner"); } }, { client: "computer" } as any); }
  override async whoami() { return this.pc.there() ? { device_id: "computer" } : null; }
  private async scene(old = 0): Promise<Scene> {
    if (this.seen && Date.now() - this.seen.at < old) return this.seen.scene;
    const s = await this.pc.ask("scene", {}, 15_000) as Scene; if (!s?.app) throw new RunnerError("I can't tell what is on that screen right now."); this.names.set(appId(s.app), one(s.app)); this.seen = { scene: s, at: Date.now() }; return s;
  }
  private print(s: Scene): string {
    const line = (d: number, kind: string, label: string, value: string, x: number, y: number, w: number, h: number) => `${"  ".repeat(Math.min(d, 40))}${kind}, label: '${label}'${value ? `, value: '${value}'` : ""}, {{${x}, ${y}}, {${w}, ${h}}}`;
    return [line(0, "Application", one(s.app).slice(0, 60), "", 0, 0, num(s.w), num(s.h)), ...(s.things ?? []).filter(t => KIND.test(t.kind)).slice(0, 500).map(t => line(1 + num(t.depth), t.kind, one(t.text).slice(0, 300), one(t.value).slice(0, 300), num(t.x), num(t.y), num(t.w), num(t.h)))].join("\n");
  }
  private marks(s: Scene) { return `${s.app}|${s.title}|${(s.things ?? []).map(t => `${t.kind}${t.text}${t.value}${t.x},${t.y}`).join("|")}`; }
  override async call<T = any>(method: string, p: any = {}, ms = 60_000): Promise<T> {
    const act = async (what: string, args: object, wait = 20_000) => { this.seen = null; await this.pc.ask(what, args, wait); return { ok: true }; };
    const go = async (): Promise<any> => { switch (method) {
      case "page_source": { const s = await this.scene(150), closed = s.things == null; return { format: "text", source: this.print(s), bundle_id: appId(s.app), keyboard: { visible: (s.things ?? []).some(t => t.focus && FIELDS.test(t.kind)) }, ...(closed ? { closed: true } : {}) }; }
      case "device_info": { const s = await this.scene(5000); return { model: "computer", name: "computer", capabilities: ["wingman-lean"], point_width: s.w, point_height: s.h }; }
      case "screenshot": return { format: "jpeg", data: String((await this.pc.ask("shot", {}, 20_000))?.picture ?? "") };
      case "tap": {
        const was = this.seen ? this.marks(this.seen.scene) : null; await act("click", { points: [[num(p.x), num(p.y)]], ...(p.how === "right" ? { button: "right" } : {}), times: p.how === "double" ? 2 : 1 }); if (!p.settle || was === null) return { ok: true };
        await new Promise(r => setTimeout(r, 350)); const now = this.marks(await this.scene().catch(() => ({ app: "", display: 0, w: 0, h: 0 }))); return { ok: true, settle: { stable: true, screen_changed: now !== was } };
      }
      case "tap_points": return act("click", { points: (p.points as [number, number][]).map(([x, y]) => [num(x), num(y)]) });
      case "type": return !p.text && !p.submit ? { ok: true } : act("type", { text: String(p.text ?? ""), enter: p.submit === true });
      case "key": return act("key", { name: p.name, with: p.with ?? [] });
      case "page": case "scroll": return act("scroll", { what: p.direction === "up" ? "up" : "down" });
      case "swipe": return act("scroll", { what: p.direction === "left" ? "right" : p.direction === "right" ? "left" : p.direction === "up" ? "down" : "up" });
      case "launch_app": { const r = await this.open(this.names.get(String(p.bundle_id)) ?? String(p.bundle_id)); return { ok: true, foreground_app: r }; }
      case "open_url": return act("open", { url: p.url });
      case "resolve_app": return { apps: [] }; case "config": return { ok: true }; case "is_locked": return { locked: false };
      default: throw new RunnerError(`${method}: a computer has no such thing.`); } };
    try { return await go() as T; }
    catch (e: any) {
      if (e instanceof RunnerError) throw e;
      // It didn't answer or went away: what was asked may have been done all the same.
      if (/didn't answer in time|went away|isn't there|one line to paste/.test(e.message)) throw Object.assign(new Error(e.message), { cause: { code: e.message } }); throw new RunnerError(`${e.message[0].toUpperCase()}${e.message.slice(1)}${/[.!?]$/.test(e.message) ? "" : "."}`);
    }
  }
  /** Brings an app to the front by its name and waits until it is there. */
  async open(name: string): Promise<string> {
    this.seen = null; let got = ""; try { got = one((await this.pc.ask("open", { app: name }, 45_000))?.opened) || name; } catch (e: any) { if (/no app called|can't be done/.test(e.message)) throw new NoSuchApp(`There is no app called ${name.slice(0, 60)} there.`); throw e; }
    for (let i = 0; i < 14; i++) { await new Promise(r => setTimeout(r, i ? 350 : 500)); const s = await this.scene().catch(() => null), a = appId(s?.app ?? ""), b = appId(got); if (s && (a === b || a.includes(b.slice(9)) || b.includes(a.slice(9))) && (s.things?.length || s.things == null)) break; } return got;
  }
  /** Where nothing is shown and nothing may be done: Terminal, password managers. */
  get closed(): string | null { return this.seen && this.seen.scene.things == null ? one(this.seen.scene.app) : null; }
}

export class ComputerHands extends Hands {
  private pc: ComputerClient;
  protected override manyScreens = true;
  constructor(pc: Pc) { const c = new ComputerClient(pc); super(c.transport, c.record); this.pc = c; this.client = c; }
  override async openApp(name: string): Promise<string> { this.field = undefined; this.onLeaving?.(); if (await this.hold?.()) { /* a question was open; now it isn't */ } this.acts++; return `opened ${await this.pc.open(name)}`; }
  override async openUrl(url: string) { this.onLeaving?.(); await this.hold?.(); this.acts++; await this.pc.call("open_url", { url }); await new Promise(r => setTimeout(r, 1200)); return `opened ${url}`; }
  override async openSite(_name: string, url: string) { return this.openUrl(url); }
  override async previousApp(): Promise<string | null> { return null; }
  override async home(): Promise<string> { throw new RunnerError("A computer has no home screen."); }
  override async runShortcut(): Promise<string> { throw new RunnerError("There are no shortcuts to run there."); }
  /** Keys pressed together: "cmd+f". cmd is Ctrl on a PC. */
  async press(keys: string[]) { await this.hold?.(); this.acts++; await this.pc.call("key", { name: keys.at(-1), with: keys.slice(0, -1) }); return `pressed ${keys.join("+")}`; }
}
