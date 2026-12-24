import { KeyRecord, sealRequest, openResponse, x25519Keypair, x25519Shared, unwrapPairKey, recordFromKey, fingerprint } from "./crypto.js";

/** How bytes reach the runner: straight HTTP (USB forward, LAN, Tailscale) or the iPad app's relay. */
export interface Transport {
  post(path: string, body: unknown, timeoutMs: number): Promise<{ status: number; body: any; device?: string }>;
  get(path: string, timeoutMs: number): Promise<{ status: number; body: any; device?: string }>;
  readonly label: string;
  /** Changes when the device connects again or its runner restarts: what was learned about the runner is then out of date. */
  readonly session?: number;
  /** Starts the runner when it can. */
  wake?(why?: string): Promise<string>;
}

export class HttpTransport implements Transport {
  constructor(public host: string) {}
  get label() { return `http://${this.host}`; }
  async post(path: string, body: unknown, timeoutMs: number) {
    const r = await fetch(`http://${this.host}${path}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body), signal: AbortSignal.timeout(timeoutMs) });
    const text = await r.text();
    return { status: r.status, body: text ? JSON.parse(text) : {}, device: r.headers.get("x-ictrl-device") ?? undefined };
  }
  async get(path: string, timeoutMs: number) {
    const r = await fetch(`http://${this.host}${path}`, { signal: AbortSignal.timeout(timeoutMs) });
    const text = await r.text();
    let body: any = text; try { body = JSON.parse(text); } catch { /* keep text */ }
    return { status: r.status, body, device: r.headers.get("x-ictrl-device") ?? undefined };
  }
}

export class RunnerError extends Error { constructor(msg: string, public status?: number, public data?: unknown) { super(msg); } }

export class IctrlClient {
  private id = 1;
  constructor(public transport: Transport, public record: KeyRecord | null = null) {}

  async whoami(): Promise<{ device_id: string; [k: string]: unknown } | null> {
    const r = await this.transport.get("/whoami", 5000);
    return r.status === 200 && r.body?.device_id ? r.body : null;
  }

  /** Pair over X25519. Blocks until the user taps Allow on the iPad. */
  async pair(clientName: string, onFingerprint?: (fp: string) => void, timeoutMs = 90_000): Promise<KeyRecord> {
    const { priv, pub } = x25519Keypair();
    onFingerprint?.(fingerprint(pub));
    const r = await this.transport.post("/pair", { client_name: clientName, pub: pub.toString("base64") }, timeoutMs);
    if (r.status !== 200) throw new RunnerError(`pair failed (${r.status})`, r.status, r.body);
    const devPub = Buffer.from(r.body.pub, "base64");
    const key = unwrapPairKey(x25519Shared(priv, devPub), pub, devPub, Buffer.from(r.body.token_ct, "hex"));
    this.record = { ...recordFromKey(key, clientName), expires: r.body.expires, device_id: r.device };
    return this.record;
  }

  async call<T = any>(method: string, params: object = {}, timeoutMs = 60_000): Promise<T> {
    if (!this.record) throw new RunnerError("not paired: run `wingman-hands pair` first");
    const { env, nonce } = sealRequest(this.record, { jsonrpc: "2.0", method, params, id: this.id++ });
    const r = await this.transport.post("/rpc", env, timeoutMs);
    if (r.status !== 200) throw new RunnerError(`rpc ${method} failed (${r.status}): ${JSON.stringify(r.body).slice(0, 300)}`, r.status, r.body);
    const out = openResponse(this.record, nonce, r.body) as any;
    if (out?.error) throw new RunnerError(`${method}: ${out.error.message ?? JSON.stringify(out.error)}`, 200, out.error);
    return (out?.result ?? out) as T;
  }
}
