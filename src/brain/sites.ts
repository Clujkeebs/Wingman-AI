// Sites the brain hosts for the owner: "make a page and put it online" works with no deploy keys.
// Files live in WINGMAN_DATA/sites/<name>/ and are served at /s/<name>/. Every response carries a CSP
// sandbox, so a hosted page runs in an opaque origin and can never read the app's token or call the API.
import { cpSync, existsSync, lstatSync, mkdirSync, readFileSync, realpathSync, rmSync, statSync, writeFileSync, readdirSync } from "node:fs";
import { dirname, join, normalize, extname, resolve, sep } from "node:path";
import { ownerOf, runAs } from "./apart.js";

const TYPES: Record<string, string> = { ".html": "text/html; charset=utf-8", ".css": "text/css", ".js": "text/javascript", ".json": "application/json", ".svg": "image/svg+xml", ".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".webp": "image/webp", ".gif": "image/gif", ".ico": "image/x-icon", ".txt": "text/plain; charset=utf-8", ".woff2": "font/woff2" };
export const SITE_CSP = "sandbox allow-scripts allow-forms allow-popups allow-popups-to-escape-sandbox; default-src * data: blob: 'unsafe-inline'";

export function siteName(raw: string): string {
  return raw.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 48);
}

/** Never online: git, packages, settings with keys, and an agent's own home with its conversations and sign-ins. */
const PRIVATE = /^(?:\.git|\.home|node_modules|\.env.*)$/;
/** Started as the agent a folder belongs to. It hands over what that agent can read, one line for each file. */
const READ = `const fs = require("fs"); (function go(at, name) { for (const e of fs.readdirSync(at, { withFileTypes: true })) try {
  if (${PRIVATE}.test(e.name)) continue; if (e.isDirectory()) go(at + "/" + e.name, name + e.name + "/"); else if (e.isFile()) process.stdout.write(JSON.stringify([name + e.name, fs.readFileSync(at + "/" + e.name, "base64")]) + "\\n"); } catch {} })(process.argv[1], "")`;
/** Whatever is checked in an agent's folder can be a link to something else a moment later. So its own rights decide what is read,
 *  not a check, and nothing but plain files is written. */
export async function readAs(uid: number, from: string): Promise<{ name: string; body: Buffer }[]> {
  const all = await runAs(uid, process.execPath, ["-e", READ, from], { most: 256 << 20, ms: 120_000 }).catch(e => { throw new Error(e?.code === "ERR_CHILD_PROCESS_STDIO_MAXBUFFER" ? "That folder is too big to put online." : "That folder could not be read."); });
  const out: { name: string; body: Buffer }[] = [];
  for (let i = 0, end; (end = all.indexOf(10, i)) >= 0; i = end + 1) { const [name, body] = JSON.parse(all.toString("utf8", i, end)); out.push({ name: String(name), body: Buffer.from(String(body), "base64") }); }
  return out;
}

/** Publish a page (html) or a whole folder (dir) under a name. Returns the files written. */
export async function publishSite(dataDir: string, name: string, src: { html?: string; dir?: string }): Promise<number> {
  const slug = siteName(name);
  if (!slug) throw new Error("site needs a name");
  const root = join(dataDir, "sites", slug);
  if (src.dir) {
    const from = resolve(src.dir);
    if (!existsSync(join(from, "index.html"))) throw new Error(`${src.dir} has no index.html`);
    if (from.split(sep).some(x => PRIVATE.test(x))) throw new Error(`${src.dir} stays private`);
    const { uid } = ownerOf(from), files = uid ? await readAs(uid, from) : null;
    rmSync(root, { recursive: true, force: true });
    if (files) for (const f of files) { const at = resolve(root, f.name); if (!at.startsWith(resolve(root) + sep)) continue; mkdirSync(dirname(at), { recursive: true }); writeFileSync(at, f.body, { flag: "wx" }); }
    else cpSync(from, root, { recursive: true, filter: f => !f.split(sep).some(x => PRIVATE.test(x)) && !lstatSync(f).isSymbolicLink() }); // a link could show any file of this server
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
