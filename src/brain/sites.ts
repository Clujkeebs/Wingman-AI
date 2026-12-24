// Sites the brain hosts for the owner: "make a page and put it online" works with no deploy keys.
// Files live in WINGMAN_DATA/sites/<name>/ and are served at /s/<name>/. Every response carries a CSP
// sandbox, so a hosted page runs in an opaque origin and can never read the app's token or call the API.
import { cpSync, existsSync, lstatSync, mkdirSync, readFileSync, realpathSync, rmSync, statSync, writeFileSync, readdirSync } from "node:fs";
import { join, normalize, extname, resolve, sep } from "node:path";

const TYPES: Record<string, string> = { ".html": "text/html; charset=utf-8", ".css": "text/css", ".js": "text/javascript", ".json": "application/json", ".svg": "image/svg+xml", ".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".webp": "image/webp", ".gif": "image/gif", ".ico": "image/x-icon", ".txt": "text/plain; charset=utf-8", ".woff2": "font/woff2" };
export const SITE_CSP = "sandbox allow-scripts allow-forms allow-popups allow-popups-to-escape-sandbox; default-src * data: blob: 'unsafe-inline'";

export function siteName(raw: string): string {
  return raw.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 48);
}

/** Publish a page (html) or a whole folder (dir) under a name. Returns the files written. */
export function publishSite(dataDir: string, name: string, src: { html?: string; dir?: string }): number {
  const slug = siteName(name);
  if (!slug) throw new Error("site needs a name");
  const root = join(dataDir, "sites", slug);
  if (src.dir) {
    const from = resolve(src.dir);
    if (!existsSync(join(from, "index.html"))) throw new Error(`${src.dir} has no index.html`);
    rmSync(root, { recursive: true, force: true });
    cpSync(from, root, { recursive: true, filter: f => !/(^|\/)(\.git|node_modules|\.env[^/]*)(\/|$)/.test(f) && !lstatSync(f).isSymbolicLink() }); // a link could show any file of this server
  } else if (src.html) {
    mkdirSync(root, { recursive: true });
    writeFileSync(join(root, "index.html"), src.html);
  } else throw new Error("give html or dir");
  return countFiles(root);
}

function countFiles(d: string): number { return readdirSync(d, { withFileTypes: true }).reduce((n, e) => n + (e.isDirectory() ? countFiles(join(d, e.name)) : 1), 0); }

export function listSites(dataDir: string): string[] {
  const d = join(dataDir, "sites");
  return existsSync(d) ? readdirSync(d, { withFileTypes: true }).filter(e => e.isDirectory()).map(e => e.name) : [];
}

/** Resolve /s/<name>/<path> to a file inside that site, or null. Never leaves the site folder. */
export function siteFile(dataDir: string, pathname: string): { file: string; type: string } | null {
  const m = pathname.match(/^\/s\/([a-z0-9-]+)(\/.*)?$/);
  if (!m) return null;
  const root = resolve(dataDir, "sites", m[1]);
  let rel = decodeURIComponent(m[2] ?? "/");
  if (rel.endsWith("/")) rel += "index.html";
  const file = resolve(root, "." + normalize(rel));
  if (file !== root && !file.startsWith(root + sep)) return null;
  if (!existsSync(file) || !statSync(file).isFile() || !realpathSync(file).startsWith(realpathSync(root) + sep)) return null;
  return { file, type: TYPES[extname(file).toLowerCase()] ?? "application/octet-stream" };
}
export const readSite = (f: string) => readFileSync(f);
