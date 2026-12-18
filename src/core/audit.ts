// Hash-chained audit log (after Kestrel audit.rs, Apache-2.0): each row's hash covers the previous
// row's hash, so an edit or deletion in the middle breaks the chain and verify() says where.
import { createHash } from "node:crypto";
import { DB } from "./db.js";
import { redact } from "./redact.js";

export interface AuditRow { id: number; ts: number; actor: string; action: string; why: string | null; result: string | null; prev: string; hash: string }

const h = (r: Omit<AuditRow, "id" | "hash">) => createHash("sha256").update([r.prev, r.ts, r.actor, r.action, r.why ?? "", r.result ?? ""].join("\u241f")).digest("hex");

export class Audit {
  constructor(private db: DB) {}
  log(actor: string, action: string, why?: string, result?: string): AuditRow {
    const last = this.db.prepare("select hash from audit order by id desc limit 1").get() as any;
    const row = { ts: Date.now(), actor, action: redact(action), why: why ? redact(why) : null, result: result ? redact(result).slice(0, 2000) : null, prev: last?.hash ?? "genesis" };
    const hash = h(row);
    const info = this.db.prepare("insert into audit(ts,actor,action,why,result,prev,hash) values(?,?,?,?,?,?,?)").run(row.ts, row.actor, row.action, row.why, row.result, row.prev, hash);
    return { id: Number(info.lastInsertRowid), ...row, hash };
  }
  verify(): { ok: boolean; brokenAt?: number; rows: number } {
    const rows = this.db.prepare("select * from audit order by id").all() as unknown as AuditRow[];
    let prev = "genesis";
    for (const r of rows) {
      if (r.prev !== prev || h(r) !== r.hash) return { ok: false, brokenAt: r.id, rows: rows.length };
      prev = r.hash;
    }
    return { ok: true, rows: rows.length };
  }
  recent(n = 50) { return this.db.prepare("select * from audit order by id desc limit ?").all(n) as unknown as AuditRow[]; }
}
