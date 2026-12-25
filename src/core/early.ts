// Who left their address on the public page because they want Wingman too. A stranger writes there, so an address is nothing but an address:
// what doesn't look exactly like one is not kept, and no word of theirs ever reaches a model.
import type { DB } from "./db.js";

const MAIL = /^[a-z0-9](?:[a-z0-9._%+-]{0,62}[a-z0-9_])?@(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.){1,5}[a-z]{2,24}$/;
/** More than this on one list, and somebody is playing with it. */
const MOST = 20_000;

export class Early {
  constructor(private db: DB) { db.exec("create table if not exists early (id integer primary key, email text not null unique, at integer not null)"); }
  /** True when it is new. The page says the same either way, so nobody can find out who is on it. */
  add(email: string): boolean {
    const e = email.trim().toLowerCase(); if (e.length > 200 || e.includes("..") || !MAIL.test(e)) throw new Error("That doesn’t look like an email address. Check it once more."); if (this.count() >= MOST) return false;
    return !!this.db.prepare("insert or ignore into early(email, at) values(?,?)").run(e, Date.now()).changes;
  }
  count(since = 0): number { return Number((this.db.prepare("select count(*) n from early where at>=?").get(since) as any).n); }
  list(n = 500): { id: number; email: string; at: number }[] { return (this.db.prepare("select id, email, at from early order by id desc limit ?").all(n) as any[]).map(r => ({ id: Number(r.id), email: String(r.email), at: Number(r.at) })); }
  /** They changed their mind. */
  off(email: string) { this.db.prepare("delete from early where email=?").run(email.trim().toLowerCase()); }
  remove(id: number): boolean { return !!this.db.prepare("delete from early where id=?").run(id).changes; }
}
