// A picture or a file of theirs that goes into a page: the card they held up, an entry of a small app with its picture, something that
// was made for them. An agent reaches only what lies in its own folder and the pictures in the small apps it works with.
import { existsSync, readFileSync, realpathSync, statSync } from "node:fs";
import { basename, extname, resolve, sep } from "node:path";
import type { Attached } from "../hands/browser.js";
import type { Wingman } from "./wingman.js";

const MOST = 8, MAX = 12 * 1024 * 1024, TYPES: Record<string, string> = { ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".png": "image/png", ".gif": "image/gif", ".webp": "image/webp", ".heic": "image/heic", ".pdf": "application/pdf", ".csv": "text/csv", ".txt": "text/plain", ".md": "text/markdown", ".doc": "application/msword", ".docx": "application/vnd.openxmlformats-officedocument.wordprocessingml.document", ".xlsx": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", ".zip": "application/zip", ".mp4": "video/mp4", ".mov": "video/quicktime", ".mp3": "audio/mpeg", ".m4a": "audio/mp4" };
const clean = (s: string) => s.replace(/[^\p{L}\p{N} ._()-]/gu, " ").replace(/\s+/g, " ").trim().slice(0, 80) || "file";

export function theirFiles(w: Wingman, scope: string, which: string): Attached[] {
  const out: Attached[] = [], mine = scope === "me", asked = which.split(",").map(s => s.trim()).filter(Boolean); if (!asked.length) throw new Error("Say which file."); if (asked.length > MOST) throw new Error(`${MOST} files at most.`);
  for (const one of asked) {
    if (/^(?:the |last |my )?(?:photos?|pictures?)$/i.test(one)) { if (!mine) throw new Error("Only what lies in your own folder or in a small app."); const l = w.eyes.last; if (!l.length) throw new Error("There is no picture any more. They have to show it again."); l.forEach((data, i) => out.push({ name: `photo${l.length > 1 ? `-${i + 1}` : ""}.jpg`, type: "image/jpeg", data })); continue; }
    const row = one.match(/^(.+?)\s*#\s*(\d+)$/), app = row ? w.minis.find(row[1]!) : null;
    if (app) { const data = w.eyes.picture(app.slug, Number(row![2])); if (!data) throw new Error(`That entry of ${app.spec.title} has no picture.`); const r = w.minis.rows(app).find(x => x.id === Number(row![2])), name = Object.values(r?.data ?? {}).find(v => typeof v === "string" && v); out.push({ name: `${clean(String(name ?? `entry ${row![2]}`))}.jpg`, type: "image/jpeg", data }); continue; }
    const kept = mine ? w.shelf.list().find(f => String(f.id) === one.replace(/^(?:file )?#?/i, "") || f.name.toLowerCase() === one.toLowerCase()) : null, f = kept && w.shelf.open(kept.id); if (f) { if (f.size > MAX) throw new Error("That file is too large for a page."); out.push({ name: clean(f.name), type: f.type.split(";")[0]!, data: readFileSync(f.path) }); continue; }
    const home = w.workdir(scope), at = resolve(home, one); if (!existsSync(at)) throw new Error(`There is no file called ${one}.`); const real = realpathSync(at); if (!real.startsWith(realpathSync(home) + sep) || real.split(sep).some(p => p.startsWith("."))) throw new Error("Only files from your own folder.");
    const s = statSync(real); if (!s.isFile() || !s.size) throw new Error("That is no file."); if (s.size > MAX) throw new Error("That file is too large for a page."); out.push({ name: clean(basename(real)), type: TYPES[extname(real).toLowerCase()] ?? "application/octet-stream", data: readFileSync(real) });
  }
  if (out.length > MOST) throw new Error(`${MOST} files at most.`); if (out.reduce((n, f) => n + f.data.length, 0) > 2 * MAX) throw new Error("Those files are too large together."); return out;
}
