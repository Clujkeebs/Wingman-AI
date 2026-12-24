// A fake iCTRL runner: same HTTP + envelope protocol as the real one on the iPad, with a tiny
// simulated iPad behind it. Used by tests, evals and `wingman-hands --fake` demos. Not a mock of
// the transport: requests are really sealed, opened and answered with the iCTRL v1 envelope.
import { createServer, Server } from "node:http";
import { randomBytes } from "node:crypto";
import { KeyRecord, recordFromKey, openRequest, sealResponse, x25519Keypair, x25519Shared, hmac, LABEL_PAIR, LABEL_WRAP } from "./crypto.js";

interface El { kind: string; label: string; value?: string; x: number; y: number; w: number; h: number; onTap?: () => void }
interface App { bundle: string; name: string; screen: () => El[] }

export class FakeIpad {
  foreground = "com.apple.springboard";
  notes: string[] = [];
  draft: string | null = null;
  calc = "0";
  url = "";
  ranShortcuts: string[] = [];
  taps = 0;
  /** What device_info reports; older runners have no tap_points. */
  tags: string[] = [];
  tapPoints = true;
  /** A system prompt on top of the app, and what the runner says when it cannot read a page. */
  alert = "";
  warning = "";
  /** Runs after each tap, for screens that change late or not at all. */
  afterTap?: () => void;
  apps: App[];
  constructor() {
    const icon = (name: string, bundle: string, i: number): El => ({ kind: "Icon", label: name, x: 40 + (i % 6) * 130, y: 120 + Math.floor(i / 6) * 140, w: 90, h: 90, onTap: () => { this.foreground = bundle; } });
    const homeApps: [string, string][] = [["Notes", "com.apple.mobilenotes"], ["Calculator", "com.apple.calculator"], ["Safari", "com.apple.mobilesafari"], ["Shortcuts", "com.apple.shortcuts"], ["Mail", "com.apple.mobilemail"], ["Messages", "com.apple.MobileSMS"]];
    this.apps = [
      { bundle: "com.apple.springboard", name: "Home Screen", screen: () => homeApps.map(([n, b], i) => icon(n, b, i)) },
      { bundle: "com.apple.mobilenotes", name: "Notes", screen: () => [
        { kind: "Button", label: "New Note", x: 1000, y: 60, w: 44, h: 44, onTap: () => { this.draft = ""; } },
        ...(this.draft !== null ? [{ kind: "TextView", label: "Note", value: this.draft, x: 300, y: 120, w: 800, h: 600 } as El,
          { kind: "Button", label: "Done", x: 1100, y: 60, w: 60, h: 44, onTap: () => { if (this.draft) this.notes.push(this.draft); this.draft = null; } } as El] : []),
        ...this.notes.map((n, i) => ({ kind: "Cell", label: n.split("\n")[0].slice(0, 40), x: 0, y: 120 + i * 60, w: 300, h: 60 } as El)),
      ] },
      { bundle: "com.apple.calculator", name: "Calculator", screen: () => [
        { kind: "StaticText", label: "Result", value: this.calc, x: 200, y: 200, w: 600, h: 80 },
        ...["1", "2", "3", "4", "5", "6", "7", "8", "9", "0"].map((d, i) => ({ kind: "Key", label: d, x: 200 + (i % 3) * 120, y: 400 + Math.floor(i / 3) * 100, w: 100, h: 80, onTap: () => { this.calc = this.calc === "0" ? d : this.calc + d; } } as El)),
        { kind: "Key", label: "Multiply", x: 560, y: 400, w: 100, h: 80, onTap: () => { this.calc += "×"; } },
        { kind: "Key", label: "Equals", x: 560, y: 700, w: 100, h: 80, onTap: () => { try { this.calc = String(Function(`return (${this.calc.replace(/×/g, "*")})`)()); } catch { this.calc = "Error"; } } },
        { kind: "Key", label: "All Clear", x: 200, y: 300, w: 100, h: 80, onTap: () => { this.calc = "0"; } },
      ] },
      { bundle: "com.apple.mobilesafari", name: "Safari", screen: () => [{ kind: "TextField", label: "Address", value: this.url, x: 200, y: 40, w: 800, h: 40 }] },
      { bundle: "com.apple.shortcuts", name: "Shortcuts", screen: () => [{ kind: "StaticText", label: "Shortcuts", x: 100, y: 60, w: 300, h: 40 }] },
      { bundle: "com.apple.mobilemail", name: "Mail", screen: () => [{ kind: "Button", label: "Compose", x: 1000, y: 60, w: 44, h: 44 }, { kind: "Button", label: "Send", x: 1100, y: 60, w: 44, h: 44 }] },
      { bundle: "com.apple.MobileSMS", name: "Messages", screen: () => [{ kind: "TextField", label: "iMessage", x: 200, y: 900, w: 800, h: 40 }, { kind: "Button", label: "Send", x: 1020, y: 900, w: 40, h: 40 }] },
    ];
  }
  app() { return this.apps.find(a => a.bundle === this.foreground)!; }
  elements() { return this.app().screen(); }
  pageSource(): string {
    const lines = [`Application, label: '${this.app().name}', {{0, 0}, {1180, 820}}`, `  Window, {{0, 0}, {1180, 820}}`];
    for (const e of this.elements()) lines.push(`    ${e.kind}, label: '${e.label}'${e.value !== undefined ? `, value: '${e.value}'` : ""}, {{${e.x}, ${e.y}}, {${e.w}, ${e.h}}}`);
    return lines.join("\n");
  }
  tapAt(x: number, y: number): { label: string; element_type: string } | null {
    this.taps++;
    const hit = this.elements().find(e => x >= e.x && x <= e.x + e.w && y >= e.y && y <= e.y + e.h);
    hit?.onTap?.();
    this.afterTap?.();
    return hit ? { label: hit.label, element_type: hit.kind } : null;
  }
  resolve(text: string) {
    const q = text.toLowerCase();
    return this.apps.filter(a => a.bundle !== "com.apple.springboard" && a.name.toLowerCase().includes(q)).map(a => ({ name: a.name, bundle_id: a.bundle }));
  }
  dispatch(method: string, p: any): any {
    switch (method) {
      case "device_info": return { model: "iPad (fake)", name: "Wingman Fake iPad", screen: { width: 1180, height: 820 }, point_width: 1180, point_height: 820, capabilities: this.tags, ios: "27.0" };
      case "page_source": return { format: "text", source: this.pageSource(), bundle_id: this.foreground, keyboard: { visible: this.draft !== null }, ...(this.warning ? { warning: this.warning } : {}), ...(this.alert ? { system_alert: true, system_alert_title: this.alert } : {}) };
      case "screenshot": return { format: "jpeg", data: Buffer.from(`fake-jpeg:${this.foreground}`).toString("base64"), width: 1180, height: 820 };
      case "tap": {
        const before = this.pageSource() + this.foreground, hit = this.tapAt(p.x, p.y);
        return { hit, ...(p.settle === false ? {} : { settle: { stable: true, waited_ms: 0, screen_changed: this.pageSource() + this.foreground !== before } }) };
      }
      case "config": return { ok: true };
      case "tap_points": if (!this.tapPoints) throw Object.assign(new Error("unknown method tap_points"), { code: -32601 }); for (const [x, y] of p.points) this.tapAt(x, y); return { tapped: p.points.length };
      case "type": if (this.draft !== null) this.draft += p.text ?? ""; else if (this.foreground === "com.apple.mobilesafari") this.url += p.text ?? ""; return { typed: (p.text ?? "").length };
      case "home": this.foreground = "com.apple.springboard"; return { ok: true };
      case "swipe": case "page": case "scroll": return { moved: false };
      case "resolve_app": return { apps: this.resolve(p.text ?? "") };
      case "launch_app": {
        const a = this.apps.find(x => x.bundle === p.bundle_id || x.name.toLowerCase() === String(p.bundle_id ?? p.name ?? "").toLowerCase());
        if (!a) throw Object.assign(new Error(`no app ${p.bundle_id}`), { code: -32000 });
        this.foreground = a.bundle; return { bundle_id: a.bundle, foreground_app: a.bundle, launched: true };
      }
      case "open_url": {
        const url = String(p.url);
        if (url.startsWith("shortcuts://run-shortcut")) { this.ranShortcuts.push(new URL(url).searchParams.get("name") ?? ""); this.foreground = "com.apple.shortcuts"; }
        else if (/^https?:/.test(url)) { this.url = url; this.foreground = "com.apple.mobilesafari"; }
        return { opened: url, foreground_app: this.foreground };
      }
      case "is_locked": return { locked: false };
      case "screen_text": return { items: this.elements().map(e => ({ text: e.label, x: e.x + e.w / 2, y: e.y + e.h / 2 })) };
      default: throw Object.assign(new Error(`unknown method ${method}`), { code: -32601 });
    }
  }
}

export interface FakeRunnerOpts { autoApprove?: boolean; latencyMs?: number; deviceId?: string }

export class FakeRunner {
  ipad = new FakeIpad();
  keys = new Map<string, KeyRecord>();
  server: Server;
  calls: string[] = [];
  log: { method: string; params: any }[] = [];
  deviceId: string;
  constructor(private opts: FakeRunnerOpts = {}) {
    this.deviceId = opts.deviceId ?? "fake-" + randomBytes(4).toString("hex");
    this.server = createServer((req, res) => {
      let data = "";
      req.on("data", c => (data += c));
      req.on("end", async () => {
        const send = (status: number, body: unknown) => { res.writeHead(status, { "content-type": "application/json", "x-ictrl-device": this.deviceId }); res.end(JSON.stringify(body)); };
        try {
          if (this.opts.latencyMs) await new Promise(r => setTimeout(r, this.opts.latencyMs));
          if (req.method === "GET" && req.url === "/whoami") return send(200, { device_id: this.deviceId, name: "Wingman Fake iPad", server: "fake-ictrl 1.0" });
          if (req.method === "POST" && req.url === "/pair") return send(200, this.pair(JSON.parse(data)));
          if (req.method === "POST" && req.url === "/rpc") return send(...await this.rpc(JSON.parse(data)));
          send(404, { error: { message: "not found" } });
        } catch (e: any) { send(400, { error: { message: e.message } }); }
      });
    });
  }
  pair(body: any) {
    if (this.opts.autoApprove === false) throw new Error("pairing denied");
    const key = randomBytes(32);
    const rec = recordFromKey(key, body.client_name);
    this.keys.set(rec.tok, rec);
    if (body.plain) return { token: key.toString("hex"), expires: null };
    const { priv, pub } = x25519Keypair();
    const clientPub = Buffer.from(body.pub, "base64");
    const shared = x25519Shared(priv, clientPub);
    const pad = hmac(hmac(shared, Buffer.concat([LABEL_PAIR, clientPub, pub])), LABEL_WRAP);
    return { pub: pub.toString("base64"), token_ct: Buffer.from(key.map((b, i) => b ^ pad[i])).toString("hex"), expires: null };
  }
  async rpc(env: any): Promise<[number, unknown]> {
    const rec = this.keys.get(env.tok);
    if (!rec) return [401, { error: { message: "unknown key" } }];
    const { body, nonce } = openRequest(rec, env);
    this.calls.push(body.method); this.log.push({ method: body.method, params: body.params ?? {} });
    let resp: object;
    try { resp = { jsonrpc: "2.0", id: body.id, result: await this.ipad.dispatch(body.method, body.params ?? {}) }; }
    catch (e: any) { resp = { jsonrpc: "2.0", id: body.id, error: { code: e.code ?? -32000, message: e.message } }; }
    return [200, sealResponse(rec, nonce, resp)];
  }
  listen(port = 0): Promise<string> {
    return new Promise(res => this.server.listen(port, "127.0.0.1", () => { const a = this.server.address() as any; res(`127.0.0.1:${a.port}`); }));
  }
  close() { return new Promise<void>(r => this.server.close(() => r())); }
}
