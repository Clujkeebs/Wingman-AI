// Wingman on a computer, in any browser: the page lies in web/ and is served from here as it is, with no secrets in it. What it may load
// and run is only what comes from this server.
import { createHash } from "node:crypto";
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
const TYPES: Record<string, string> = { ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".css": "text/css; charset=utf-8", ".woff2": "font/woff2", ".png": "image/png" };
const HOME = [join(import.meta.dirname, "../../web"), join(process.cwd(), "web")].find(d => existsSync(join(d, "index.html"))) ?? "", kept = new Map<string, { data: Buffer; tag: string }>();

/** The public page stands at the front door, the app behind it. */
export const SITE = "site.html", ROBOTS = "User-agent: *\nAllow: /$\nAllow: /desk/\nAllow: /og.png\nAllow: /privacy\nAllow: /terms\nAllow: /safety\nDisallow: /\n", CODE = "https://github.com/Clujkeebs/Wingman-AI";
/** What holds between Wingman and the people who use it. Each says where to write to, when whoever runs this server set an address (WINGMAN_CONTACT). */
export const PAPERS = /^\/(privacy|terms|safety)$/;
const contact = () => { const c = (process.env.WINGMAN_CONTACT ?? "").trim(); return /^[^\s@<>"'&]+@[^\s@<>"'&]+\.[a-z]{2,}$/i.test(c) ? `Write to <a href="mailto:${c}">${c}</a>.` : "Ask whoever gave you this address, or open an issue at <a href=\"/code\">the code</a>, without anything private in it."; };
/** One of the page's own files. The name has been checked already. Undefined: there is none. */
export function webFile(name: string, req: IncomingMessage, res: ServerResponse, /** The address people see, for the picture under a link to it. */ at0 = ""): true | undefined {
  const at = join(HOME, name); if (!HOME || !existsSync(at)) return; let f = kept.get(name);
  if (!f || process.env.NODE_ENV !== "production") { const file = readFileSync(at), data = at0 && name === SITE ? Buffer.from(file.toString().replace('content="/og.png"', `content="${at0}/og.png"`)) : PAPERS.test(`/${name.replace(/\.html$/, "")}`) ? Buffer.from(file.toString().replaceAll("{{contact}}", contact())) : file; f = { data, tag: `"${createHash("sha256").update(data).digest("base64url").slice(0, 20)}"` }; kept.set(name, f); }
  const head = { etag: f.tag, "cache-control": "no-cache", "x-content-type-options": "nosniff", "referrer-policy": "no-referrer", "permissions-policy": "microphone=(self), camera=(), geolocation=()", "cross-origin-opener-policy": "same-origin", ...(name.endsWith(".html") ? { "content-security-policy": CSP } : {}) };
  if (req.headers["if-none-match"] === f.tag) { res.writeHead(304, head); res.end(); return true; }
  res.writeHead(200, { ...head, "content-type": TYPES[extname(name)] ?? "application/octet-stream", "content-length": f.data.length }); res.end(f.data); return true;
}
