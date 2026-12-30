// Who left their address on the public page because they want Wingman too. A stranger writes there, so an address is nothing but an address:
// what doesn't look exactly like one is not kept, and no word of theirs ever reaches a model.
import type { DB } from "./db.js";

const MAIL = /^[a-z0-9](?:[a-z0-9._%+-]{0,62}[a-z0-9_])?@(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.){1,5}[a-z]{2,24}$/;
/** More than this on one list, and somebody is playing with it. */
const MOST = 20_000;

/** The same mailbox under another spelling: what stands behind a plus, and the dots at Gmail. So nobody is a friend of their own. */
export function person(email: string): string { const [name = "", host = ""] = email.trim().toLowerCase().split("@"), own = name.split("+")[0]!, gmail = /^(?:gmail|googlemail)\.com$/.test(host); return `${gmail ? own.replaceAll(".", "") : own}@${gmail ? "gmail.com" : host}`; }
/** An address, or an error in words for whoever typed it. */
export function mailOf(email: string): string { const e = email.trim().toLowerCase(); if (e.length > 200 || e.includes("..") || !MAIL.test(e)) throw new Error("That doesn’t look like an email address. Check it once more."); return e; }

export class Early {
  constructor(private db: DB) {
    db.exec("create table if not exists early (id integer primary key, email text not null unique, at integer not null)");
    // Null for legacy signups. Never assume an existing address opted in to updates.
    if (!db.prepare("select 1 from pragma_table_info('early') where name='waitlist_v1_at'").get())
      db.exec("alter table early add column waitlist_v1_at integer");
    // Whose link brought them (src/core/referrals.ts), and which mailbox it really is.
    for (const col of ["by integer", "person text"]) try { db.exec(`alter table early add column ${col}`); } catch { /* it is there */ }
    for (const r of db.prepare("select id, email from early where person is null").all() as any[]) db.prepare("update early set person=? where id=?").run(person(r.email), r.id);
    db.exec("create index if not exists early_by on early(by); create index if not exists early_person on early(person)");
  }
  /** Record permission once, in the same write transaction as the normalized address. */
  waitlist(email: string, insert: () => void) {
    const address = mailOf(email);
    this.db.exec("begin immediate");
    try {
      if (this.full) throw new Error("List full");
      if (!this.find(address)) insert();
      const saved = this.db.prepare("update early set waitlist_v1_at=coalesce(waitlist_v1_at, ?) where email=?").run(Date.now(), address);
      if (!saved.changes) throw new Error("Signup unavailable");
      this.db.exec("commit");
    } catch (error) { this.db.exec("rollback"); throw error; }
  }
  waitlistExport() {
    return this.db.prepare("select email, waitlist_v1_at as consentedAt from early where waitlist_v1_at is not null order by waitlist_v1_at, id").all();
  }
  /** True when it is new. The page says the same either way, so nobody can find out who is on it. `by`: the link that brought them, which doesn't count when the same mailbox is on the list already. */
  add(email: string, by: number | null = null): boolean {
    const e = mailOf(email), who = person(e); if (this.full) return false; const known = !!this.db.prepare("select 1 from early where person=? limit 1").get(who);
    return !!this.db.prepare("insert or ignore into early(email, at, by, person) values(?,?,?,?)").run(e, Date.now(), known ? null : by, who).changes;
  }
  find(email: string): { id: number; email: string; at: number; by: number | null } | null { const r = this.db.prepare("select id, email, at, by from early where email=?").get(email.trim().toLowerCase()) as any; return r ? { id: Number(r.id), email: String(r.email), at: Number(r.at), by: r.by == null ? null : Number(r.by) } : null; }
  /** Nobody comes on it any more, and nobody hears more than that. */
  get full(): boolean { return this.count() >= MOST; }
  count(since = 0): number { return Number((this.db.prepare("select count(*) n from early where at>=?").get(since) as any).n); }
  list(n = 500): { id: number; email: string; at: number }[] { return (this.db.prepare("select id, email, at from early order by id desc limit ?").all(n) as any[]).map(r => ({ id: Number(r.id), email: String(r.email), at: Number(r.at) })); }
  /** They changed their mind. */
  off(email: string) { this.db.prepare("delete from early where email=?").run(email.trim().toLowerCase()); }
  remove(id: number): boolean { return !!this.db.prepare("delete from early where id=?").run(id).changes; }
}
