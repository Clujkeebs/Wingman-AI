// Everything an agent's browser loads goes through here: pages, redirects, frames, scripts and web sockets. The name is looked
// up here, an address inside a private network is refused, and the connection goes to exactly the address that was checked. So
// no page can lead the browser to this server's own network, whatever its name says a moment later.
import { lookup } from "node:dns/promises";
import { createServer, request, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import { BlockList, connect, isIP, isIPv6, type AddressInfo, type Socket } from "node:net";
import type { Duplex } from "node:stream";

// Two lists: an IPv4 address also counts as its mapped IPv6 form, so one list would close everything.
const CLOSED = new BlockList(), CLOSED6 = new BlockList();
for (const [a, n] of [["0.0.0.0", 8], ["10.0.0.0", 8], ["100.64.0.0", 10], ["127.0.0.0", 8], ["169.254.0.0", 16], ["172.16.0.0", 12], ["192.0.0.0", 24], ["192.0.2.0", 24], ["192.88.99.0", 24], ["192.168.0.0", 16], ["198.18.0.0", 15], ["198.51.100.0", 24], ["203.0.113.0", 24], ["224.0.0.0", 3]] as const) CLOSED.addSubnet(a, n, "ipv4");
// Also the forms that carry an IPv4 address inside: mapped, translated, 6to4 and Teredo.
for (const [a, n] of [["::", 96], ["::ffff:0:0", 96], ["::ffff:0:0:0", 96], ["64:ff9b::", 96], ["64:ff9b:1::", 48], ["100::", 64], ["2001::", 32], ["2001:db8::", 32], ["2002::", 16], ["fc00::", 7], ["fe80::", 9], ["ff00::", 8]] as const) CLOSED6.addSubnet(a, n, "ipv6");
export const isPublic = (ip: string): boolean => isIPv6(ip) ? !CLOSED6.check(ip, "ipv6") : !!isIP(ip) && !CLOSED.check(ip, "ipv4");
/** The address to connect to, or null when the name leads into a private network or nowhere. */
export async function publicAddress(host: string): Promise<string | null> {
  const h = host.replace(/^\[|\]$/g, "").replace(/\.$/, "").toLowerCase(); if (!h || /(?:^|\.)(?:localhost|internal|local)$/.test(h)) return null;
  if (isIP(h)) return isPublic(h) ? h : null;
  const all = await lookup(h, { all: true }).catch(() => []); if (!all.length || !all.every(a => isPublic(a.address))) return null;
  return (all.find(a => a.family === 4) ?? all[0]!).address;
}

export class Gate {
  private server: Server | null = null;
  private known = new Map<string, { to: string | null; at: number }>();
  constructor(private reach: (host: string) => Promise<string | null>) {}
  private async find(host: string): Promise<string | null> {
    const had = this.known.get(host); if (had && Date.now() - had.at < 30_000) return had.to;
    const to = await this.reach(host.replace(/^\[|\]$/g, "")).catch(() => null); if (this.known.size > 500) this.known.clear(); this.known.set(host, { to, at: Date.now() }); return to;
  }
  /** Its address for the browser. */
  async start(): Promise<string> {
    if (!this.server) {
      const s = this.server = createServer((q, r) => void this.plain(q, r).catch(() => { if (!r.headersSent) r.writeHead(502); r.end(); })); s.maxConnections = 400;
      s.on("connect", (q, socket, head) => { socket.on("error", () => socket.destroy()); void this.tunnel(q, socket, head).catch(() => socket.destroy()); });
      await new Promise<void>((ok, no) => { s.once("error", no); s.listen(0, "127.0.0.1", () => ok()); }); s.unref();
    }
    return `http://127.0.0.1:${(this.server.address() as AddressInfo).port}`;
  }
  stop() { this.server?.close(); this.server?.closeAllConnections(); this.server = null; this.known.clear(); }

  /** https and web sockets. */
  private async tunnel(q: IncomingMessage, socket: Duplex, head: Buffer) {
    const m = (q.url ?? "").match(/^(.+):(\d{1,5})$/), to = m ? await this.find(m[1]!) : null; if (!m || !to) return void socket.end("HTTP/1.1 403 Forbidden\r\ncontent-length: 0\r\n\r\n");
    const out = await dial(to, m[1]!, Number(m[2])), over = () => { out.destroy(); socket.destroy(); };
    out.on("error", over); out.on("close", over); socket.on("close", over); socket.write("HTTP/1.1 200 Connection Established\r\n\r\n"); if (head.length) out.write(head); socket.pipe(out); out.pipe(socket);
  }
  /** http without the s. */
  private async plain(q: IncomingMessage, r: ServerResponse) {
    let u: URL; try { u = new URL(q.url ?? ""); } catch { r.writeHead(400); return void r.end(); }
    const to = u.protocol === "http:" ? await this.find(u.hostname) : null; if (!to) { r.writeHead(403, { "content-type": "text/plain" }); return void r.end("This address can't be opened from here."); }
    const headers = Object.fromEntries(Object.entries(q.headers).filter(([k]) => !/^proxy-/i.test(k))), via = upstream(to);
    const out = request({ host: via?.hostname ?? to, port: via ? via.port || 80 : u.port || 80, method: q.method, path: via ? u.href : u.pathname + u.search, headers: { ...headers, host: u.host }, setHost: false }, back => { r.writeHead(back.statusCode ?? 502, back.headers); back.pipe(r); back.on("error", () => r.destroy()); });
    out.on("error", () => { if (!r.headersSent) r.writeHead(502); r.end(); }); r.on("close", () => out.destroy()); q.pipe(out);
  }
}
/** A machine that itself has to go through a proxy. Nothing on this machine goes that way. */
const upstream = (to: string): URL | null => process.env.HTTPS_PROXY && isPublic(to) ? new URL(process.env.HTTPS_PROXY) : null;
/** A line to an address that was looked up and checked before. */
export async function dial(to: string, host: string, port: number): Promise<Socket> {
  const via = upstream(to), s = connect(via ? Number(via.port || 80) : port, via?.hostname ?? to);
  await new Promise<void>((ok, no) => { s.setTimeout(15_000, () => s.destroy(new Error("no answer"))); s.once("connect", ok); s.once("error", no); }); s.setTimeout(0); if (!via) return s;
  s.write(`CONNECT ${host}:${port} HTTP/1.1\r\nHost: ${host}:${port}\r\n\r\n`);
  await new Promise<void>((ok, no) => { let got = ""; const read = (d: Buffer) => { got += d.toString("latin1"); const end = got.indexOf("\r\n\r\n"); if (end < 0) return; s.off("data", read); s.pause(); if (!/^HTTP\/1\.\d 200/.test(got)) return no(new Error("refused")); const rest = got.slice(end + 4); if (rest) s.unshift(Buffer.from(rest, "latin1")); ok(); }; s.on("data", read); s.once("error", no); s.once("close", () => no(new Error("closed"))); });
  return s;
}
