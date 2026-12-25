// Wingman on a computer, in any browser: the page lies in web/ and is served from here as it is, with no secrets in it. What it may load
// and run is only what comes from this server.
import { createHash } from "node:crypto";
import { brotliCompressSync, constants, gzipSync } from "node:zlib";
import { existsSync, readFileSync } from "node:fs";
import type { IncomingMessage, ServerResponse } from "node:http";
import { extname, join } from "node:path";

export const MANIFEST = JSON.stringify({
  id: "/app", name: "Wingman", short_name: "Wingman", start_url: "/app", scope: "/", display: "standalone",
  background_color: "#FFFFFF", theme_color: "#F7F7F5", description: "Say it, and it is done. Your Wingman and your agents.",
  shortcuts: [{ name: "Talk", url: "/app#listen" }, { name: "New agent", url: "/app#new" }, { name: "My things", url: "/app#things" }],
  share_target: { action: "/app", method: "GET", params: { title: "title", text: "text", url: "url" } },
  icons: [{ src: "/icon-512.png", sizes: "512x512", type: "image/png", purpose: "any" }, { src: "/icon-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" }, { src: "/icon-180.png", sizes: "180x180", type: "image/png" }, { src: "/icon.svg", sizes: "any", type: "image/svg+xml" }],
});

const CSP = "default-src 'none'; script-src 'self'; style-src 'self'; connect-src 'self'; img-src 'self' data: blob:; media-src 'self' blob:; font-src 'self'; frame-src 'self'; manifest-src 'self'; worker-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'";
const TYPES: Record<string, string> = { ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".css": "text/css; charset=utf-8", ".woff2": "font/woff2", ".png": "image/png", ".jpg": "image/jpeg", ".webp": "image/webp" };
const HOME = [join(import.meta.dirname, "../../web"), join(process.cwd(), "web")].find(d => existsSync(join(d, "index.html"))) ?? "", kept = new Map<string, { data: Buffer; tag: string }>();

const PRODUCTION = process.env.NODE_ENV === "production";
/** What a browser unpacks by itself. The same file is packed once and kept. */
const packed = new Map<string, Buffer>(), PACKS = /^(?:text\/|image\/svg|application\/(?:json|atom\+xml|xml|manifest\+json))/;
function pack(req: IncomingMessage, tag: string, type: string, data: Buffer): { data: Buffer; how?: "br" | "gzip" } {
  if (data.length < 900 || !PACKS.test(type)) return { data }; const can = String(req.headers["accept-encoding"] ?? ""), how = /\bbr\b/.test(can) ? "br" : /\bgzip\b/.test(can) ? "gzip" : null; if (!how) return { data };
  const k = `${tag} ${how}`; let d = packed.get(k); if (!d) { d = how === "br" ? brotliCompressSync(data, { params: { [constants.BROTLI_PARAM_QUALITY]: PRODUCTION ? 10 : 4 } }) : gzipSync(data, { level: 8 }); if (packed.size > 200) packed.clear(); packed.set(k, d); } return { data: d, how };
}
const tagOf = (data: Buffer) => createHash("sha256").update(data).digest("base64url").slice(0, 20);
/** One thing that anybody may read: with a mark, so that it is sent once, and packed when that helps. */
export function give(req: IncomingMessage, res: ServerResponse, o: { data: Buffer; type: string; tag?: string; /** Seconds it may be kept without asking again. */ keep?: number; status?: number; head?: Record<string, string> }): void {
  const tag = o.tag ?? tagOf(o.data), p = pack(req, tag, o.type, o.data), etag = `"${tag}${p.how ? `-${p.how}` : ""}"`;
  const head = { etag, "cache-control": o.keep ? `public, max-age=${o.keep}` : "no-cache", vary: "accept-encoding", "x-content-type-options": "nosniff", "referrer-policy": "no-referrer", "permissions-policy": "microphone=(self), camera=(), geolocation=()", "cross-origin-opener-policy": "same-origin", ...(o.type.startsWith("text/html") ? { "content-security-policy": CSP } : {}), ...o.head };
  if (!o.status && String(req.headers["if-none-match"] ?? "").split(/,\s*/).some(t => t.replace(/^W\//, "") === etag)) { res.writeHead(304, head); return void res.end(); }
  res.writeHead(o.status ?? 200, { ...head, "content-type": o.type, "content-length": p.data.length, ...(p.how ? { "content-encoding": p.how } : {}) }); res.end(req.method === "HEAD" ? undefined : p.data);
}
/** A file of the page as it lies there. Undefined: there is none. In production it is read once. */
export function fileOf(name: string): Buffer | undefined { const had = kept.get(name); if (had && PRODUCTION) return had.data; const at = join(HOME, name); if (!HOME || !existsSync(at)) return; const data = readFileSync(at); kept.set(name, { data, tag: tagOf(data) }); return data; }
/** One of the page's own files. The name has been checked already. Undefined: there is none. */
export function webFile(name: string, req: IncomingMessage, res: ServerResponse): true | undefined {
  const data = fileOf(name); if (!data) return; const type = TYPES[extname(name)] ?? "application/octet-stream";
  give(req, res, { data, type, tag: kept.get(name)!.tag, ...(/\.woff2$/.test(name) ? { keep: 30 * 86_400 } : /\.(?:png|jpg|webp)$/.test(name) ? { keep: 86_400 } : {}) }); return true;
}
