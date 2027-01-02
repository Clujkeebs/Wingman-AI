// What an answer can bring besides words. Cards: things to pick, tick, compare or read off, drawn by the iPad itself from
// a small description, never from code or a page. Files: what an agent made or fetched, there to open and send on, and
// what the owner shares into Wingman from any app. Pictures on a card are loaded through here, so none can follow them.
import { constants, chownSync, createReadStream, existsSync, lstatSync, mkdirSync, realpathSync, renameSync, rmSync, statSync, writeFileSync, copyFileSync } from "node:fs";
import { randomBytes } from "node:crypto";
import { basename, extname, join, resolve, sep } from "node:path";
import { z } from "zod";
import type { DB } from "../core/db.js";
import { publicAddress } from "../hands/gate.js";

const short = (n: number) => z.string().trim().min(1).max(n), opt = (n: number) => z.string().trim().max(n).optional();
const picture = z.string().url().max(600).refine(u => u.startsWith("https://"), "needs https").optional();
export const Card = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("choices"), title: opt(80), items: z.array(z.object({ title: short(80), note: opt(200), value: opt(40), picture, link: picture }).strict()).min(2).max(10), button: opt(24) }).strict(),
  z.object({ kind: z.literal("checklist"), title: opt(80), items: z.array(short(160)).min(1).max(60) }).strict(),
  z.object({ kind: z.literal("table"), title: opt(80), columns: z.array(short(40)).min(2).max(6), rows: z.array(z.array(z.string().max(120)).min(1).max(6)).min(1).max(60) }).strict(),
  z.object({ kind: z.literal("facts"), title: opt(80), items: z.array(z.object({ label: short(40), value: short(40), trend: z.enum(["up", "down", "flat"]).optional(), note: opt(80) }).strict()).min(1).max(8) }).strict(),
  z.object({ kind: z.literal("chart"), title: opt(80), type: z.enum(["line", "bar"]), unit: opt(12), series: z.array(z.object({ name: opt(40), points: z.array(z.tuple([z.string().max(24), z.number()])).min(2).max(200) }).strict()).min(1).max(4) }).strict(),
  z.object({ kind: z.literal("text"), title: opt(80), text: short(12_000) }).strict(),
  z.object({ kind: z.literal("mini"), slug: short(40) }).strict(), z.object({ kind: z.literal("mail"), thread: short(80) }).strict(), z.object({ kind: z.literal("file"), id: z.number().int() }).strict(),
]);
/** What each AI said to the same question. Only the round itself makes one, so no model can put words in another's mouth. */
export interface Voices { kind: "voices"; title: string; items: { name: string; model: string; text: string; why?: string }[] }
/** Things to say, each a tap away from the field. */
export interface Tries { kind: "try"; title: string; items: { say: string; what: string }[] }
/** Several finished designs of one thing. They are filled in while they are being made, so the card only names them. */
export interface LooksCard { kind: "looks"; id: string }
/** Who took it on. The app draws what that agent is doing right now, so this only names it. */
export interface AgentCard { kind: "agent"; slug: string }
/** Photos of theirs. They lie on the device, which draws them; this only names them. */
export interface CrewCard { kind: "crew"; title?: string; rows: { slug: string; did: string; needs: string | null }[] }
/** What could be taken from a post they sent. Which ones they kept stands in tips.ts. */
export interface TipsCard { kind: "tips"; id: number; from: string; to: string | null; tips: { n: number; rule: string; why: string }[] }
export interface PhotosCard { kind: "photos"; ids: string[]; count: number }
export type Card = z.infer<typeof Card> | Voices | Tries | LooksCard | AgentCard | PhotosCard | CrewCard | TipsCard;
export interface Shown { id: number; card: Card; state: any }
export interface Kept { id: number; name: string; type: string; size: number; from: string | null; ts: number }

const TYPES: Record<string, string> = { ".pdf": "application/pdf", ".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".gif": "image/gif", ".webp": "image/webp", ".heic": "image/heic", ".txt": "text/plain; charset=utf-8", ".md": "text/markdown; charset=utf-8", ".csv": "text/csv; charset=utf-8", ".json": "application/json", ".html": "text/plain; charset=utf-8", ".zip": "application/zip", ".mp3": "audio/mpeg", ".wav": "audio/wav", ".m4a": "audio/mp4", ".mp4": "video/mp4", ".mov": "video/quicktime", ".docx": "application/vnd.openxmlformats-officedocument.wordprocessingml.document", ".xlsx": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", ".pptx": "application/vnd.openxmlformats-officedocument.presentationml.presentation", ".usdz": "model/vnd.usdz+zip", ".ics": "text/calendar", ".epub": "application/epub+zip" };
const MAX = 40 * 1024 * 1024;
const safeName = (s: string) => basename(s).replace(/[^\p{L}\p{N} ._()-]/gu, "_").replace(/^\.+/, "").slice(0, 100) || "file";

// A conflicting incoming name can acquire up to a dash and 16 hex digits.
const suffixBytes=8;
export const incomingNameReserve=1+2*suffixBytes;
export class Shelf {
  private dir: string;
  constructor(private db: DB, dataDir: string) {
    this.dir = join(dataDir, "shelf"); mkdirSync(this.dir, { recursive: true, mode: 0o700 });
    db.exec("create table if not exists cards (id integer primary key, ts integer not null, task integer, agent integer, card text not null, state text not null default '{}'); create index if not exists cards_task on cards(task); create table if not exists files (id integer primary key, ts integer not null, name text not null, type text not null, size integer not null, agent integer, src text, path text not null)");
  }
  // ---------- cards ----------
  show(card: Card, by: { task?: number | null; agent?: number | null }): Shown { const id = Number(this.db.prepare("insert into cards(ts,task,agent,card) values(?,?,?,?)").run(Date.now(), by.task ?? null, by.agent ?? null, JSON.stringify(card)).lastInsertRowid); return { id, card, state: {} }; }
  private rows(where: string, ...a: any[]): Shown[] { return (this.db.prepare(`select id, card, state from cards where ${where} order by id`).all(...a) as any[]).map(r => ({ id: r.id, card: JSON.parse(r.card), state: JSON.parse(r.state) })); }
  ofTask(task: number) { return this.rows("task=?", task); }
  /** The ones that belong between two messages of an agent. */
  /** The newest files an agent made. */
  madeBy(agent: number, n: number): { id: number; name: string }[] { return (this.db.prepare("select id, name from files where src='agent' and agent=? and path<>'' order by id desc limit ?").all(agent, n) as any[]).map(r => ({ id: Number(r.id), name: String(r.name) })); }
  ofAgent(agent: number) { return (this.db.prepare("select id, ts, card, state from cards where agent=? order by id desc limit 40").all(agent) as any[]).map(r => ({ id: r.id, ts: r.ts, card: JSON.parse(r.card), state: JSON.parse(r.state) })).reverse(); }
  get(id: number): Shown | null { return this.rows("id=?", id)[0] ?? null; }
  /** What was ticked or picked, so it is still so tomorrow and on the other device. */
  mark(id: number, state: { ticked?: number[]; picked?: number }): Shown | null {
    const c = this.get(id); if (!c) return null; const n = "items" in c.card ? c.card.items.length : 0, ok = (i: unknown): i is number => Number.isInteger(i) && (i as number) >= 0 && (i as number) < n;
    this.db.prepare("update cards set state=? where id=?").run(JSON.stringify({ ...c.state, ...(state.ticked ? { ticked: [...new Set(state.ticked.filter(ok))] } : {}), ...(ok(state.picked) ? { picked: state.picked } : {}) }), id); return this.get(id);
  }
  // ---------- files ----------
  private add(name: string, size: number, agent: number | null, src: string, put: (to: string) => void): Kept {
    if (size > MAX) throw new Error("That file is larger than 40 MB."); if (!size) throw new Error("That file is empty.");
    const n = safeName(name), type = TYPES[extname(n).toLowerCase()] ?? "application/octet-stream", id = Number(this.db.prepare("insert into files(ts,name,type,size,agent,src,path) values(?,?,?,?,?,?,'')").run(Date.now(), n, type, size, agent, src).lastInsertRowid), path = join(this.dir, `${id}${extname(n).toLowerCase().replace(/[^.a-z0-9]/g, "")}`);
    try { put(path); } catch (e) { this.db.prepare("delete from files where id=?").run(id); throw e; }
    this.db.prepare("update files set path=? where id=?").run(path, id); this.trim(); return this.file(id)!;
  }
  /** Something an agent made. It has to lie in its own folder, really, and not through a link that leads out of it. */
  give(path: string, home: string, agent: number | null, name?: string): Kept {
    const at = resolve(home, path); if (!existsSync(at)) throw new Error("There is no such file.");
    const real = realpathSync(at), root = realpathSync(home); if (!real.startsWith(root + sep) || real.split(sep).includes(".git")) throw new Error("Only files from your own folder can be handed over.");
    const s = statSync(real); if (!s.isFile() || lstatSync(at).isSymbolicLink()) throw new Error("Only a single file can be handed over; put several into a zip.");
    return this.add(name ? (extname(name) ? name : name + extname(real)) : basename(real), s.size, agent, "agent", to => copyFileSync(real, to));
  }
  /** Something Wingman fetched for one of the agents. */
  made(name: string, data: Buffer, agent: number): Kept { return this.add(name, data.length, agent, "agent", to => writeFileSync(to, data, { mode: 0o600 })); }
  /** Something the owner sent in. */
  take(name: string, data: Buffer, /** Wingman made it for them, so it lies with their files. */ made = false): Kept { return this.add(name, data.length, null, made ? "agent" : "owner", to => writeFileSync(to, data, { mode: 0o600 })); }
  /** The same file with something else in it. The new one is whole before the old one goes. */
  write(id: number, data: Buffer): Kept {
    const f = this.open(id); if (!f) throw new Error("That file is gone."); if (data.length > MAX) throw new Error("That file is larger than 40 MB."); if (!data.length) throw new Error("There is nothing in it.");
    const path = join(this.dir, `${id}-${randomBytes(4).toString("hex")}${extname(f.name).toLowerCase().replace(/[^.a-z0-9]/g, "")}`); writeFileSync(path, data, { mode: 0o600 }); this.db.prepare("update files set path=?, size=?, ts=? where id=?").run(path, data.length, Date.now(), id); rmSync(f.path, { force: true }); return this.file(id)!;
  }
  file(id: number): Kept | null { const r = this.db.prepare("select f.id, f.name, f.type, f.size, f.ts, a.name agent from files f left join agents a on a.id=f.agent where f.id=? and f.path<>''").get(id) as any; return r ? { id: r.id, name: r.name, type: r.type, size: r.size, ts: r.ts, from: r.agent ?? null } : null; }
  /** What came last, whoever it is from. */
  newest(): Kept | null { const r = this.db.prepare("select id from files where path<>'' order by id desc limit 1").get() as any; return r ? this.file(r.id) : null; }
  /** By the name they say, with or without what stands behind the dot. The newest, when several have it. */
  named(said: string): Kept | null {
    const flat = (s: string) => s.toLowerCase().replace(/\.[a-z0-9]{1,5}$/, "").replace(/[^\p{L}\p{N}]+/gu, " ").trim(), w = flat(said.replace(/^(?:the|my) /i, "").replace(/ (?:file|pdf|picture|document|table)$/i, "")); if (!w) return null;
    const all = this.db.prepare("select id, name from files where path<>'' order by id desc limit 300").all() as { id: number; name: string }[], hit = all.find(f => flat(f.name) === w) ?? all.find(f => w.length > 3 && w.split(" ").every(x => flat(f.name).split(" ").includes(x))); return hit ? this.file(hit.id) : null;
  }
  list(): Kept[] { return (this.db.prepare("select f.id from files f where f.src='agent' and f.path<>'' order by f.id desc limit 100").all() as any[]).map(r => this.file(r.id)!).filter(Boolean); }
  open(id: number) { const r = this.db.prepare("select path, name, type, size from files where id=?").get(id) as any; return r && existsSync(r.path) ? { ...r, stream: () => createReadStream(r.path) } as { path: string; name: string; type: string; size: number; stream: () => ReturnType<typeof createReadStream> } : null; }
  /** A later share must never change what an earlier message points to. */
  into(id: number, home: string): string {
    const f = this.open(id);
    if (!f) throw new Error("That file is gone.");
    const dir = join(home, "from-owner");
    mkdirSync(dir, {recursive:true});
    if (!lstatSync(dir).isDirectory()) throw new Error("Can't open the agent's incoming folder.");
    const owner = statSync(home), ext = extname(f.name);
    const stem = basename(f.name, ext);
    // The exclusive copy reserves the destination. Bound the number of
    // sequential names checked when an older folder already has many files.
    for (let i=1; ; i++) {
      const suffix = i===1 ? "" : i<32 ? " (" + i + ")" : "-" + randomBytes(suffixBytes).toString("hex");
      const name = stem + suffix + ext, to = join(dir,name);
      try { copyFileSync(f.path, to, constants.COPYFILE_EXCL); }
      catch (error) {
        if ((error as NodeJS.ErrnoException).code === "EEXIST" && i<32) continue;
        throw error;
      }
      for (const x of [dir,to]) try { chownSync(x,owner.uid,owner.gid); } catch { /* already theirs when running without root */ }
      return "from-owner/" + name;
    }
  }
  /** A fresh start: nothing of it is found any more, and the files themselves lie in that folder. */
  empty(to: string) { this.db.prepare("delete from files").run(); renameSync(this.dir, to); mkdirSync(this.dir, { recursive: true, mode: 0o700 }); }
  drop(id: number) { const f = this.open(id); if (f) rmSync(f.path, { force: true }); this.db.prepare("delete from files where id=?").run(id); }
  /** 300 files or a gigabyte, the oldest go first. */
  private trim() { const all = this.db.prepare("select id, size from files order by id desc").all() as any[]; let sum = 0; all.forEach((f, i) => { sum += f.size; if (i >= 300 || sum > 1024 ** 3) this.drop(f.id); }); }

  /** A picture from the web for a card: https, a public address, really a picture, and not too large. */
  async picture(url: string): Promise<{ type: string; data: Buffer } | null> {
    let u: URL; try { u = new URL(url); } catch { return null; }
    for (let hop = 0; hop < 4; hop++) {
      if (u.protocol !== "https:" || !await publicAddress(u.hostname)) return null;
      const r = await fetch(u, { redirect: "manual", signal: AbortSignal.timeout(10_000), headers: { "user-agent": "Mozilla/5.0 (compatible; picture)", accept: "image/*" } }).catch(() => null); if (!r) return null;
      const to = r.headers.get("location"); if (r.status >= 300 && r.status < 400 && to) { u = new URL(to, u); continue; }
      const type = (r.headers.get("content-type") ?? "").split(";")[0]!; if (!r.ok || !/^image\/(?:png|jpe?g|webp|gif|heic|avif)$/.test(type) || Number(r.headers.get("content-length") ?? 0) > 6_000_000) return null;
      const parts: Uint8Array[] = []; let n = 0; for await (const c of r.body as any) { n += c.length; if (n > 6_000_000) return null; parts.push(c); } return { type, data: Buffer.concat(parts) };
    }
    return null;
  }
}
