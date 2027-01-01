import { DatabaseSync } from "node:sqlite";
import { mkdirSync } from "node:fs";
import { dirname } from "node:path";

export type DB = DatabaseSync;

// A recall increments uses for each hit. FTS5 indexes only the row id, body and tags.
// Compare old and new values to include rowid aliases, null tags and combined edits.
const reindex = "begin insert into memory_fts(memory_fts, rowid, body, tags) values('delete', old.id, old.body, old.tags); insert into memory_fts(rowid, body, tags) values (new.id, new.body, new.tags); end";
const memoryUpdate = `create trigger if not exists memory_au after update on memory
  when old.id is not new.id or old.body is not new.body or old.tags is not new.tags
  ${reindex}`;

function upgradeMemoryIndex(db: DB) {
  // Only replace the exact shipped trigger. A different definition may be intentional.
  const previous = "CREATE TRIGGER memory_au after update on memory " + reindex;
  const read = db.prepare("select sql from sqlite_schema where type='trigger' and name='memory_au' and tbl_name='memory'");
  if (read.get()?.sql !== previous) return;
  // Optional optimization. Leave a busy database on the working old trigger until next open.
  db.exec("pragma busy_timeout=0");
  try {
    try { db.exec("begin immediate"); }
    catch (error) {
      if ((error as {errcode?:number}).errcode === 5) return; // SQLITE_BUSY
      throw error;
    }
    try {
      if (read.get()?.sql === previous) db.exec("drop trigger memory_au; " + memoryUpdate);
      db.exec("commit");
    } catch (error) {
      // The oldest supported node:sqlite has no isTransaction accessor.
      try { db.exec("rollback"); } catch { /* SQLite may already have rolled back. */ }
      throw error;
    }
  } finally { db.exec("pragma busy_timeout=3000"); }
}

const SCHEMA = `
create table if not exists memory (id integer primary key, layer text not null, scope text not null default 'me', key text, body text not null, tags text default '', vec blob, created integer not null, updated integer not null, uses integer default 0);
create virtual table if not exists memory_fts using fts5(body, tags, content='memory', content_rowid='id');
create trigger if not exists memory_ai after insert on memory begin insert into memory_fts(rowid, body, tags) values (new.id, new.body, new.tags); end;
create trigger if not exists memory_ad after delete on memory begin insert into memory_fts(memory_fts, rowid, body, tags) values('delete', old.id, old.body, old.tags); end;
${memoryUpdate};
create table if not exists audit (id integer primary key, ts integer not null, actor text not null, action text not null, why text, result text, prev text not null, hash text not null);
create table if not exists rules (id integer primary key, text text not null, match text not null, effect text not null, active integer default 1, created integer not null);
create table if not exists steps (id integer primary key, ts integer not null, qid integer, text text not null);
create table if not exists flow_history (id integer primary key, ts integer not null, raw text, text text not null, app text, device text, inserted integer default 0, ms real);
create table if not exists usage (day text not null, provider text not null, model text not null, input integer default 0, output integer default 0, requests integer default 0, limited integer default 0, primary key(day, provider, model));
create table if not exists recipes (id integer primary key, name text unique not null, intent text not null, steps text not null, fingerprints text not null, runs integer default 0, fails integer default 0, avg_ms real default 0, created integer not null);
create table if not exists projects (id integer primary key, slug text unique not null, name text not null, goal text not null, metric text not null, metric_value real, budget_usd real default 0, spent_usd real default 0, resources text default '[]', schedule text default 'daily 07:30', priority integer default 50, session_id text, active integer default 1, created integer not null);
create table if not exists metrics (project text not null, ts integer not null, value real not null, note text);
create table if not exists reports (id integer primary key, ts integer not null, project text, kind text not null, text text not null, proof text, status text default 'open');
create table if not exists jobs (id integer primary key, kind text not null, spec text not null, schedule text, next_at integer, last_at integer, active integer default 1, project text);
create table if not exists queue (id integer primary key, ts integer not null, lane text not null, task text not null, status text default 'queued', needs_device integer default 0, checkpoint text, result text, attempts integer default 0);
create table if not exists tasks (id integer primary key, ts integer not null, lane text not null, text text not null, route text, ack_ms real, done_ms real, ok integer, tokens_in integer default 0, tokens_out integer default 0, model text, error text);
create table if not exists evals (id integer primary key, ts integer not null, variant text not null, cases integer, passed integer, p50_ms real, p95_ms real, tokens_per_task real, promoted integer default 0, notes text);
create table if not exists kv (k text primary key, v text not null);
create table if not exists drafts (id integer primary key, ts integer not null, scope text not null, title text not null, body text not null);
create table if not exists cleared (id integer primary key, batch text not null, ts integer not null, tbl text not null, row text not null);
create table if not exists tact_runs (id integer primary key, ts integer not null, request text not null, project text not null, kind text not null, outcome text, summary text, proof text, problems text, worked text, done_ts integer);
`;

export function openDb(path = process.env.WINGMAN_DB ?? "data/wingman.db"): DB {
  if (path !== ":memory:") mkdirSync(dirname(path), { recursive: true });
  const db = new DatabaseSync(path);
  db.exec("pragma journal_mode=wal; pragma busy_timeout=3000;");
  db.exec(SCHEMA);
  upgradeMemoryIndex(db);
  for (const col of ["tasks add column reply text", "tasks add column client_ref text",
    // Where a learned way starts, and what to say when it is done.
    "recipes add column app text", "recipes add column say text",
    // Who started it: owner, wingman, test or self. Empty on rows from before labels existed.
    ...["tasks", "reports", "memory", "projects", "queue"].map(t => `${t} add column origin text`)]) { try { db.exec(`alter table ${col}`); } catch { /* already there */ } }
  db.exec("create index if not exists audit_ts on audit(ts)");
  db.exec("create index if not exists task_ref on tasks(client_ref) where client_ref is not null");
  return db;
}

export const kvGet = (db: DB, k: string): string | undefined => (db.prepare("select v from kv where k=?").get(k) as any)?.v;
export const kvSet = (db: DB, k: string, v: string) => db.prepare("insert into kv(k,v) values(?,?) on conflict(k) do update set v=excluded.v").run(k, v);
