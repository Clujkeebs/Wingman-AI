// The secure tunnel: the Wingman iPad app holds an outbound WebSocket to the brain and forwards
// runner requests to 127.0.0.1:8200 on the iPad. The runner stays local-only (no LAN exposure, no
// VPN slot used), and the iCTRL envelope keeps requests end-to-end sealed: the relay sees only
// ciphertext. Falls back to direct HTTP (USB forward / LAN / Tailscale) when WINGMAN_RUNNER is set.
import type { WebSocket } from "ws";
import { randomUUID } from "node:crypto";
import { Transport, HttpTransport } from "../ictrl/client.js";

export class RelayTransport implements Transport {
  private ws: WebSocket | null = null;
  private pending = new Map<string, { socket: WebSocket; resolve: (v: any) => void; reject: (e: Error) => void; timer: NodeJS.Timeout }>();
  lastSeen = 0;
  onUp?: () => void;
  constructor(private direct: HttpTransport | null = process.env.WINGMAN_RUNNER ? new HttpTransport(process.env.WINGMAN_RUNNER) : null) {}
  get label() { return this.ws ? "relay(ipad-app)" : this.direct ? this.direct.label : "none"; }
  get connected() { return !!this.ws; }

  attach(ws: WebSocket) {
    this.ws?.close();
    this.ws = ws; this.lastSeen = Date.now();
    ws.on("message", raw => {
      if (ws !== this.ws) return;
      this.lastSeen = Date.now();
      let m: any; try { m = JSON.parse(String(raw)); } catch { return; }
      if (m.type === "runner-ready") { this.onUp?.(); return; }
      if (m.type === "ping") return ws.send(JSON.stringify({ type: "pong" }));
      const p = this.pending.get(m.id);
      if (!p) return;
      this.pending.delete(m.id); clearTimeout(p.timer);
      m.error ? p.reject(new Error(m.error)) : p.resolve({ status: m.status, body: m.body, device: m.device });
    });
    ws.on("close", () => {
      if (this.ws === ws) this.ws = null;
      for (const [id, p] of this.pending) {
        if (p.socket !== ws) continue;
        clearTimeout(p.timer);
        p.reject(new Error("relay closed"));
        this.pending.delete(id);
      }
    });
    this.onUp?.();
  }

  private send(method: "GET" | "POST", path: string, body: unknown, timeoutMs: number): Promise<{ status: number; body: any; device?: string }> {
    if (!this.ws) {
      if (this.direct) return method === "GET" ? this.direct.get(path, timeoutMs) : this.direct.post(path, body, timeoutMs);
      return Promise.reject(Object.assign(new Error("no relay"), { cause: { code: "IPAD_AWAY" } }));
    }
    const id = randomUUID();
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => { this.pending.delete(id); reject(Object.assign(new Error("relay timeout"), { cause: { code: "RELAY_TIMEOUT" } })); }, timeoutMs);
      this.pending.set(id, { socket: this.ws!, resolve, reject, timer });
      this.ws!.send(JSON.stringify({ id, method, path, body }));
    });
  }
  post(path: string, body: unknown, timeoutMs: number) { return this.send("POST", path, body, timeoutMs); }
  get(path: string, timeoutMs: number) { return this.send("GET", path, undefined, timeoutMs); }
}
