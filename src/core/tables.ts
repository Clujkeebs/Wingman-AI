// An agent's own data: small tables it fills run after run (prices, answers, flats seen), so that it can compare with last week instead of
// starting from nothing. The owner sees them on its page and can take them as a file.
import type { DB } from "./db.js";
import { redactPrivate } from "./redact.js";

export type Cell = string | number | boolean | null;
export interface Table { name: string; columns: string[]; rows: number; at: number; /** The newest row in a few words. */ last: string }
const TABLES = 20, ROWS = 20_000, COLS = 20, tidy = (s: string) => s.replace(/\s+/g, " ").trim();

export class Tables {
  constructor(private db: DB) {
    db.exec(`create table if not exists agent_tables (id integer primary key, agent integer not null, name text not null, cols text not null, at integer not null, unique(agent, name));
      create table if not exists agent_rows (id integer primary key, tbl integer not null, at integer not null, v text not null); create index if not exists agent_rows_by on agent_rows(tbl, id);`);
  }
  private get(agent: number, name: string): { id: number; name: string; cols: string[]; at: number } | null { const r = this.db.prepare("select * from agent_tables where agent=? and lower(name)=lower(?)").get(agent, tidy(name)) as any; return r ? { id: Number(r.id), name: r.name, cols: JSON.parse(r.cols), at: Number(r.at) } : null; }
  private must(agent: number, name: string) { const t = this.get(agent, name); if (!t) throw new Error(`There is no table “${tidy(name)}”. There are: ${this.list(agent).map(x => x.name).join(", ") || "none"}.`); return t; }
  /** New rows, and the table when it isn't there. Columns come by themselves; when each row was written is always kept. */
  add(agent: number, name: string, rows: Record<string, unknown>[]): number {
    const n = tidy(name).slice(0, 40); if (!/[\p{L}\p{N}]/u.test(n)) throw new Error("The table needs a name."); if (!rows.length) throw new Error("There are no rows in that."); if (rows.length > 1000) throw new Error("At most 1000 rows at once.");
    let t = this.get(agent, n); if (!t && this.list(agent).length >= TABLES) throw new Error(`There are ${TABLES} tables already. Put it into one of them, or drop one.`);
    const clean = rows.map(r => Object.fromEntries(Object.entries(r).filter(([k]) => tidy(k)).map(([k, v]) => [tidy(k).slice(0, 40), typeof v === "number" ? (Number.isFinite(v) ? v : null) : typeof v === "boolean" || v == null ? v ?? null : redactPrivate(typeof v === "string" ? v : JSON.stringify(v), false).slice(0, 1000)] as [string, Cell])));
    const cols = [...new Set([...t?.cols ?? [], ...clean.flatMap(r => Object.keys(r))])]; if (!cols.length) throw new Error("The rows have no columns."); if (cols.length > COLS) throw new Error(`At most ${COLS} columns.`);
    const now = Date.now(), id = t ? t.id : Number(this.db.prepare("insert into agent_tables(agent,name,cols,at) values(?,?,?,?)").run(agent, n, JSON.stringify(cols), now).lastInsertRowid); this.db.prepare("update agent_tables set cols=?, at=? where id=?").run(JSON.stringify(cols), now, id);
    const put = this.db.prepare("insert into agent_rows(tbl,at,v) values(?,?,?)"); this.db.exec("savepoint rows"); try { for (const r of clean) put.run(id, now, JSON.stringify(r)); this.db.prepare("delete from agent_rows where tbl=? and id not in (select id from agent_rows where tbl=? order by id desc limit ?)").run(id, id, ROWS); this.db.exec("release rows"); } catch (e) { this.db.exec("rollback to rows"); this.db.exec("release rows"); throw e; }
    return this.count(id);
  }
  private count(id: number): number { return Number((this.db.prepare("select count(*) n from agent_rows where tbl=?").get(id) as any).n); }
  /** The newest last. `match`: only rows with that text somewhere. */
  read(agent: number, name: string, last = 50, match = ""): { name: string; columns: string[]; rows: { at: number; v: Record<string, Cell> }[]; total: number } {
    const t = this.must(agent, name), m = tidy(match).toLowerCase(), all = (this.db.prepare("select at, v from agent_rows where tbl=? order by id desc limit ?").all(t.id, m ? ROWS : Math.min(2000, Math.max(1, last))) as any[]).map(r => ({ at: Number(r.at), v: JSON.parse(r.v) as Record<string, Cell> })).filter(r => !m || Object.values(r.v).some(x => String(x ?? "").toLowerCase().includes(m))).slice(0, Math.max(1, last));
    return { name: t.name, columns: t.cols, rows: all.reverse(), total: this.count(t.id) };
  }
  list(agent: number): Table[] {
    return (this.db.prepare("select * from agent_tables where agent=? order by at desc").all(agent) as any[]).map(t => { const cols = JSON.parse(t.cols) as string[], r = this.db.prepare("select v from agent_rows where tbl=? order by id desc limit 1").get(t.id) as any, v = r ? JSON.parse(r.v) as Record<string, Cell> : {};
      return { name: t.name, columns: cols, rows: this.count(t.id), at: Number(t.at), last: cols.filter(c => v[c] != null && v[c] !== "").slice(0, 3).map(c => String(v[c])).join(", ").slice(0, 120) }; });
  }
  drop(agent: number, name: string): boolean { const t = this.get(agent, name); if (!t) return false; this.db.prepare("delete from agent_rows where tbl=?").run(t.id); this.db.prepare("delete from agent_tables where id=?").run(t.id); return true; }
  /** As a file any spreadsheet opens. A cell that a spreadsheet would run as a formula stays text. */
  csv(agent: number, name: string): string {
    const t = this.read(agent, name, 1), all = this.db.prepare("select at, v from agent_rows where tbl=(select id from agent_tables where agent=? and lower(name)=lower(?)) order by id").all(agent, t.name) as any[], q = (x: Cell | undefined) => { const s = x == null ? "" : typeof x === "string" && /^[=+\-@\t\r]/.test(x) ? `'${x}` : String(x); return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
    return [["when", ...t.columns].map(q).join(","), ...all.map(r => { const v = JSON.parse(r.v); return [new Date(Number(r.at)).toISOString(), ...t.columns.map(c => v[c])].map(q).join(","); })].join("\n") + "\n";
  }
  forget(agent: number) { for (const t of this.list(agent)) this.drop(agent, t.name); }
}
