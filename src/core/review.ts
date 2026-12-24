// "I never did this": who started each thing in the account, and one place to clear it.
// Everything new is labelled at birth (origin: owner, wingman, test, self). Older rows have no label, so
// they are judged on evidence only: the app tags what it sends, spoken project commands are in the audit
// log, and our acceptance prompts are known word for word. Clearing is undoable for 30 days.
import { cpSync, existsSync, mkdirSync, renameSync, rmSync, statSync } from "node:fs";
import { join } from "node:path";
import { type DB, kvGet, kvSet } from "./db.js";

/** Every sentence src/evals/live.ts has ever sent to a live brain. */
export const TEST_PROMPTS = [
  "Who am I and what am I working on?", "What's in my Tact?",
  "Make a one-page site for a dog walking service called Good Boy Walks and put it online",
  "Remember I never want links in my X posts", "Draft one X post about TCG Speed Shipper",
  "Research the ten best-selling trading card sets this year and write a long comparison",
  "What's the weather in Lisbon right now?",
];
const flat = (s: unknown) => String(s ?? "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
const PROMPTS = TEST_PROMPTS.map(flat);
/** The text is, or quotes, one of our test sentences (outcome notes cut long requests short). */
export function fromTest(text: unknown): boolean {
  const t = flat(text);
  return !!t && PROMPTS.some(p => t.includes(p) || (t.length > 24 && p.startsWith(t)) || t.includes("never want links in my x posts"));
}

export type Kind = "needs" | "project" | "request" | "run" | "memory" | "site";
export interface Item { kind: Kind; id: string; title: string; detail: string; ts: number | null; suggested: boolean }
export interface Group { kind: Kind; title: string; note: string; items: Item[] }
interface Src { db: DB; dataDir: string; sites: string[] }

/** What the app shows next to a past request. */
export function requestFrom(r: any): "you" | "wingman" | "test" | "elsewhere" {
  if (r.origin === "test" || (!r.client_ref && fromTest(r.text))) return "test";
  if (r.route === "autopilot" || r.origin === "wingman") return "wingman";
  return r.client_ref || r.origin === "owner" ? "you" : "elsewhere";
}

function projectAsked(db: DB, p: any): boolean {
  return p.origin === "owner" || !!db.prepare("select 1 from audit where actor='owner' and action='project.create' and why=? limit 1").get(p.slug);
}

export function review({ db, sites }: Src): Group[] {
  const all = (sql: string, ...a: any[]) => db.prepare(sql).all(...a) as any[];
  const projects = all("select * from projects order by created desc");
  const unasked = new Set(projects.filter(p => !projectAsked(db, p)).map(p => String(p.slug)));
  const names = new Map(projects.map(p => [String(p.slug), String(p.name)]));
  const old = Date.now() - 3 * 86_400_000;
  const cut = (s: unknown, n = 240) => String(s ?? "").replace(/\s+/g, " ").trim().slice(0, n);

  const needs = all("select * from reports where kind='needs' and status='open' order by ts desc").map((r): Item => {
    const test = r.origin === "test" || fromTest(r.text), expired = /^Approve: /.test(r.text), from = r.project && unasked.has(r.project);
    return { kind: "needs", id: String(r.id), title: cut(r.text), ts: r.ts, suggested: test || expired || !!from || r.ts < old,
      detail: test ? "Left by a test run" : expired ? "An approval that already expired" : r.project ? `From ${names.get(r.project) ?? r.project}, which Wingman ran on its own` : "Noted by Wingman" };
  });
  const proj = projects.map((p): Item => ({ kind: "project", id: p.slug, title: cut(p.name), ts: p.created, suggested: unasked.has(p.slug),
    detail: unasked.has(p.slug) ? `Wingman set this up (${p.schedule}). No command from you started it.` : `You asked for this (${p.schedule}).` }));
  const requests = all("select id, ts, text, route, client_ref, origin from tasks order by id desc limit 500")
    .map(r => ({ r, from: requestFrom(r) })).filter(x => x.from === "test" || x.from === "elsewhere")
    .map(({ r, from }): Item => ({ kind: "request", id: String(r.id), title: cut(r.text), ts: r.ts, suggested: from === "test",
      detail: from === "test" ? "Sent by our test run, not by you" : "Not sent from this app. It may be from the web page or a test." }));
  const runs = all("select id, ts, lane, task, status, origin from queue where status in ('done','failed','cancelled') order by id desc limit 200").flatMap((q): Item[] => {
    let t: any = {}; try { t = JSON.parse(q.task); } catch { /* shown by lane */ }
    const test = q.origin === "test" || fromTest(t.goal), own = t.project && unasked.has(t.project);
    return [{ kind: "run", id: String(q.id), title: cut(t.title ?? t.goal ?? (t.project ? `A day on ${names.get(t.project) ?? t.project}` : q.lane)), ts: q.ts, suggested: test || !!own,
      detail: test ? "Started by a test run" : own ? "Started by Wingman on its own" : `Background work, ${q.status}` }];
  });
  const memory = all("select id, layer, scope, body, tags, origin, updated from memory order by updated desc limit 1000")
    .filter(m => m.origin === "test" || fromTest(m.body) || unasked.has(m.scope))
    .map((m): Item => ({ kind: "memory", id: String(m.id), title: cut(m.body), ts: m.updated, suggested: true,
      detail: unasked.has(m.scope) ? "Learned while running a project you didn't ask for" : "Learned from a test run" }));
  const pages = sites.map((s): Item => { const test = /^(test-|good-boy-walks)/.test(s); return { kind: "site", id: s, title: s, ts: null, suggested: test,
    detail: test ? "Published by a test run. It is public." : "Published by Wingman. It is public." }; });
  return ([
    { kind: "needs", title: "Reminders", note: "Clearing a reminder never approves anything.", items: needs },
    { kind: "project", title: "Projects", note: "Clearing one also ends its daily run.", items: proj },
    { kind: "request", title: "Past requests", note: "", items: requests },
    { kind: "run", title: "Background work", note: "", items: runs },
    { kind: "memory", title: "Things it learned", note: "", items: memory },
    { kind: "site", title: "Web pages", note: "Clearing a page takes it offline.", items: pages },
  ] as Group[]).filter(g => g.items.length);
}

const pack = (row: any) => JSON.stringify(row, (_k, v) => v instanceof Uint8Array ? { $b: Buffer.from(v).toString("base64") } : v);
const unpack = (s: string) => JSON.parse(s, (_k, v) => v && typeof v === "object" && typeof v.$b === "string" ? new Uint8Array(Buffer.from(v.$b, "base64")) : v);
const sitesDir = (d: string, name: string) => join(d, "sites", name);
const trash = (d: string, batch: string, name: string) => join(d, "cleared", batch, name);
const move = (a: string, b: string) => { mkdirSync(join(b, ".."), { recursive: true }); try { renameSync(a, b); } catch { cpSync(a, b, { recursive: true }); rmSync(a, { recursive: true, force: true }); } };

/** Clear the picked items. Rows go to `cleared` first, so undo puts back exactly what was there. */
export function clear({ db, dataDir }: Src, items: { kind: Kind; id: string }[], now = Date.now()): { batch: string; cleared: number } {
  const batch = String(now);
  const take = (tbl: string, where: string, ...a: any[]) => {
    const rows = db.prepare(`select * from ${tbl} where ${where}`).all(...a) as any[];
    for (const row of rows) db.prepare("insert into cleared(batch,ts,tbl,row) values(?,?,?,?)").run(batch, now, tbl, pack(row));
    db.prepare(`delete from ${tbl} where ${where}`).run(...a);
    return rows.length;
  };
  let cleared = 0;
  const pages: string[] = [];
  db.exec("begin immediate");
  try {
    for (const { kind, id } of items) {
      const n = Number(id);
      if (kind === "needs") cleared += take("reports", "id=? and kind='needs'", n);
      else if (kind === "request") cleared += take("tasks", "id=?", n);
      else if (kind === "memory") cleared += take("memory", "id=?", n);
      else if (kind === "run") { const k = take("queue", "id=? and status in ('done','failed','cancelled')", n); if (k) take("steps", "qid=?", n); cleared += k; }
      else if (kind === "project") {
        const k = take("projects", "slug=?", id);
        if (k) { for (const t of ["jobs", "experiments", "metrics", "reports"]) take(t, "project=?", id); take("queue", "status='queued' and json_extract(task,'$.project')=?", id); }
        cleared += k;
      } else if (kind === "site" && /^[a-z0-9-]+$/.test(id) && existsSync(sitesDir(dataDir, id))) { pages.push(id); cleared++; }
    }
    for (const name of pages) db.prepare("insert into cleared(batch,ts,tbl,row) values(?,?,?,?)").run(batch, now, "@site", JSON.stringify({ name }));
    db.exec("commit");
  } catch (e) { db.exec("rollback"); throw e; }
  for (const name of pages) move(sitesDir(dataDir, name), trash(dataDir, batch, name));
  return { batch, cleared };
}

export function undo({ db, dataDir }: Src, batch: string): number {
  const rows = db.prepare("select * from cleared where batch=? order by id").all(batch) as any[];
  let n = 0;
  db.exec("begin immediate");
  try {
    for (const r of rows) {
      if (r.tbl === "@site") continue;
      const row = unpack(r.row), cols = Object.keys(row);
      n += Number(db.prepare(`insert or ignore into ${r.tbl}(${cols.join(",")}) values(${cols.map(() => "?").join(",")})`).run(...cols.map(c => row[c])).changes);
    }
    db.prepare("delete from cleared where batch=?").run(batch);
    db.exec("commit");
  } catch (e) { db.exec("rollback"); throw e; }
  for (const r of rows.filter(r => r.tbl === "@site")) {
    const { name } = JSON.parse(r.row);
    if (existsSync(trash(dataDir, batch, name)) && !existsSync(sitesDir(dataDir, name))) { move(trash(dataDir, batch, name), sitesDir(dataDir, name)); n++; }
  }
  return n;
}

/** Forget cleared items for good after 30 days. */
export function expireCleared({ db, dataDir }: Src, now = Date.now()) {
  for (const r of db.prepare("select distinct batch from cleared where ts<?").all(now - 30 * 86_400_000) as any[]) {
    rmSync(join(dataDir, "cleared", r.batch), { recursive: true, force: true });
    db.prepare("delete from cleared where batch=?").run(r.batch);
  }
}

/** Remove what test runs labelled themselves (never anything unlabelled). */
export function purgeTests({ db, dataDir }: Src, before = Date.now()): number {
  let n = 0;
  db.prepare("delete from jobs where kind='project-day' and project in (select slug from projects where origin='test' and created<=?)").run(before);
  for (const [t, ts] of [["tasks", "ts"], ["reports", "ts"], ["queue", "ts"], ["memory", "created"], ["projects", "created"]])
    n += Number(db.prepare(`delete from ${t} where origin='test' and ${ts}<=?`).run(before).changes);
  const pages: string[] = JSON.parse(kvGet(db, "test:sites") ?? "[]"), keep: string[] = [];
  for (const s of pages) {
    const d = sitesDir(dataDir, s);
    if (existsSync(d) && statSync(d).mtimeMs > before) { keep.push(s); continue; }
    rmSync(d, { recursive: true, force: true }); n++;
  }
  if (pages.length) kvSet(db, "test:sites", JSON.stringify(keep));
  return n;
}
