// The device end of the relay: connects out to the brain's /v1/relay and forwards each request to the
// local iCTRL runner. The Wingman iPad app does exactly this in Swift; this TS version runs on any
// computer the iPad is plugged into (USB + iproxy) and is what the tests use.
import WebSocket from "ws";

export function runRelayClient(brainWs: string, token: string, runner = process.env.WINGMAN_RUNNER ?? "127.0.0.1:8200", log = (s: string) => console.log(`[relay] ${s}`), device = process.env.WINGMAN_DEVICE ?? "ipad") {
  let ws: WebSocket | null = null, stopped = false, backoff = 500;
  const connect = () => {
    ws = new WebSocket(`${brainWs.replace(/\/$/, "")}/v1/relay?device=${encodeURIComponent(device)}`, { headers: { authorization: `Bearer ${token}` } });
    ws.on("open", () => { backoff = 500; log("connected"); });
    ws.on("message", async raw => {
      const m = JSON.parse(String(raw));
      if (m.type === "pong") return;
      try {
        const r = await fetch(`http://${runner}${m.path}`, { method: m.method, headers: m.body ? { "content-type": "application/json" } : {}, body: m.body ? JSON.stringify(m.body) : undefined, signal: AbortSignal.timeout(60_000) });
        const text = await r.text();
        let body: any = text; try { body = JSON.parse(text); } catch { /* text */ }
        ws?.send(JSON.stringify({ id: m.id, status: r.status, body, device: r.headers.get("x-ictrl-device") ?? undefined }));
      } catch (e: any) { ws?.send(JSON.stringify({ id: m.id, error: `runner unreachable: ${e.message}` })); }
    });
    const ping = setInterval(() => ws?.readyState === WebSocket.OPEN && ws.send(JSON.stringify({ type: "ping" })), 20_000);
    ws.on("close", () => { clearInterval(ping); if (!stopped) { setTimeout(connect, backoff); backoff = Math.min(backoff * 2, 15_000); } });
    ws.on("error", () => {});
  };
  connect();
  return { stop: () => { stopped = true; ws?.close(); }, get open() { return ws?.readyState === WebSocket.OPEN; } };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const [brain, token] = [process.env.WINGMAN_BRAIN_WS ?? process.argv[2], process.env.WINGMAN_TOKEN ?? process.argv[3]];
  if (!brain || !token) { console.error("usage: relay-client <wss://brain> <owner-token>   (runner at $WINGMAN_RUNNER, default 127.0.0.1:8200)"); process.exit(2); }
  runRelayClient(brain, token);
}
