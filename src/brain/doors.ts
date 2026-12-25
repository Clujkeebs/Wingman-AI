// Their computer comes in without a password or a key to paste: the page on it shows six digits, and they say them to Wingman on a device
// that is in already. The computer then holds a key of its own in a cookie that no script can read. It ends when they sign that computer
// out, from there or from anywhere, and by itself after three months without use. Digits work once, for five minutes, and only a person's
// own words open a door: no model, no message and no page can.
import { createHash, randomBytes, randomInt } from "node:crypto";
import type { DB } from "../core/db.js";

export interface Door { id: number; person: number; name: string; made: number; last: number; /** "helper": the program on their Mac or PC (brain/computers.ts). Its key opens its own line and nothing else. */ kind: "" | "helper"; /** The page it was started from. */ beside: number | null }
interface Knock { code: string; name: string; at: number; /** Where it comes from. */ from: string; /** Set once somebody said the digits. */ key?: string }
const LIVES = 5 * 60_000, UNUSED = 90 * 86_400_000, WAITING = 40, HERE = 5, MOST = 20, WRONG = 10, REST = 10 * 60_000, TICKET = 10 * 60_000;
const hash = (s: string) => createHash("sha256").update(s).digest("hex");
export const COOKIE = "wingman_door";

/** "Chrome on Windows", from what a browser says about itself. Nothing else of it is kept. */
export function named(agent: string): string {
  const on = /iPad/.test(agent) ? "an iPad" : /iPhone/.test(agent) ? "an iPhone" : /Android/.test(agent) ? "Android" : /CrOS/.test(agent) ? "a Chromebook" : /Windows/.test(agent) ? "Windows" : /Mac OS X|Macintosh/.test(agent) ? "a Mac" : /Linux/.test(agent) ? "Linux" : "";
  const by = /Edg\//.test(agent) ? "Edge" : /OPR\//.test(agent) ? "Opera" : /Firefox\//.test(agent) ? "Firefox" : /Chrome\//.test(agent) ? "Chrome" : /Safari\//.test(agent) ? "Safari" : "A browser";
  return on ? `${by} on ${on}` : by;
}

export class Doors {
  private waiting = new Map<string, Knock>(); // by what the page keeps to itself
  private wrong = new Map<number, number[]>(); // when each person said digits that nothing shows
  constructor(private db: DB) { db.exec("create table if not exists doors (id integer primary key autoincrement, person integer not null default 0, name text not null, key text not null unique, made integer not null, last integer not null)"); for (const c of ["kind text not null default ''", "beside integer"]) try { db.exec(`alter table doors add column ${c}`); } catch { /* it has it */ } }
  private sweep(now = Date.now()) { for (const [k, v] of this.waiting) if (now - v.at > LIVES) this.waiting.delete(k); this.db.prepare("delete from doors where last<?").run(now - UNUSED); }

  /** A page asks to come in. The digits are shown, the secret stays with the page. Null: too many are asking right now. */
  knock(agent: string, from = ""): { code: string; secret: string; seconds: number } | null {
    // One place can't fill the hall for the others: its own oldest page gives way.
    this.sweep(); const near = [...this.waiting].filter(([, v]) => v.from === from); if (near.length >= HERE) this.waiting.delete(near[0]![0]); if (this.waiting.size >= WAITING) return null;
    let code = ""; do code = String(randomInt(1_000_000)).padStart(6, "0"); while ([...this.waiting.values()].some(k => k.code === code));
    const secret = randomBytes(24).toString("base64url"); this.waiting.set(hash(secret), { code, name: named(agent), at: Date.now(), from }); return { code, secret, seconds: LIVES / 1000 };
  }
  /** Is a page showing digits right now? Then six digits alone are meant for it. */
  get asked(): boolean { this.sweep(); return [...this.waiting.values()].some(k => !k.key); }
  /** Whoever says wrong digits ten times waits ten minutes. Without that, somebody who was invited could try them all and let a computer that
   *  waits for somebody else into their own Wingman. */
  resting(person = 0): boolean { const l = (this.wrong.get(person) ?? []).filter(t => Date.now() - t < REST); if (l.length) this.wrong.set(person, l); else this.wrong.delete(person); return l.length >= WRONG; }
  /** Somebody who is in already said the digits. */
  open(code: string, person = 0): Door | null {
    this.sweep(); if (this.resting(person)) return null; const k = [...this.waiting.values()].find(x => !x.key && x.code === code.replace(/\D/g, "")); if (!k) { this.wrong.set(person, [...this.wrong.get(person) ?? [], Date.now()]); return null; }
    const { door, key } = this.make(k.name, person); k.key = key; return door;
  }
  /** For the program on their computer: a word in the one line they paste, on a page that is in already. It works once, and for ten minutes. */
  private tickets = new Map<string, { person: number; beside: number | null; at: number }>();
  ticket(person: number, beside: number | null): string { for (const [k, v] of this.tickets) if (Date.now() - v.at > TICKET || v.person === person && v.beside === beside) this.tickets.delete(k); const t = randomBytes(18).toString("base64url"); this.tickets.set(hash(t), { person, beside, at: Date.now() }); return t; }
  waits(ticket: string): boolean { const t = this.tickets.get(hash(ticket)); return !!t && Date.now() - t.at < TICKET; }
  redeem(ticket: string, name: string): { door: Door; key: string } | null {
    const k = hash(ticket), t = this.tickets.get(k); if (!t || Date.now() - t.at > TICKET) return null; this.tickets.delete(k);
    // The same computer once more takes the place of what it had.
    this.db.prepare("delete from doors where person=? and kind='helper' and name=?").run(t.person, name); return this.make(name, t.person, "helper", t.beside);
  }
  make(name: string, person = 0, kind: Door["kind"] = "", beside: number | null = null): { door: Door; key: string } {
    const key = randomBytes(32).toString("base64url"), now = Date.now(); const id = Number(this.db.prepare("insert into doors(person,name,key,made,last,kind,beside) values(?,?,?,?,?,?,?)").run(person, name, hash(key), now, now, kind, beside).lastInsertRowid);
    // The one that was not used for longest gives way.
    this.db.prepare("delete from doors where person=? and id not in (select id from doors where person=? order by last desc, id desc limit ?)").run(person, person, MOST);
    return { door: this.list(person).find(d => d.id === id)!, key };
  }
  /** The page asks whether it may come in. The key is given out once. */
  claim(secret: string): { state: "waiting" | "over" } | { state: "open"; key: string } {
    this.sweep(); const at = hash(secret), k = this.waiting.get(at); if (!k) return { state: "over" }; if (!k.key) return { state: "waiting" };
    this.waiting.delete(at); return { state: "open", key: k.key };
  }
  /** Whose door this key opens, or null. A page and the program can't use each other's. */
  who(key: string, kind: Door["kind"] = ""): Door | null {
    if (key.length < 40) return null; const d = this.db.prepare("select id,person,name,made,last,kind,beside from doors where key=? and kind=?").get(hash(key), kind) as unknown as Door | undefined; if (!d || Date.now() - d.last > UNUSED) return null;
    if (Date.now() - d.last > 3_600_000) this.db.prepare("update doors set last=? where id=?").run(Date.now(), d.id); return d;
  }
  list(person = 0): Door[] { return this.db.prepare("select id,person,name,made,last,kind,beside from doors where person=? order by last desc, id desc").all(person) as unknown as Door[]; }
  /** The program and the page on the same computer found each other anew. */
  pair(id: number, beside: number) { this.db.prepare("update doors set beside=? where id=? and kind='helper' and person=(select person from doors where id=? and kind='')").run(beside, id, beside); }
  has(id: number): boolean { return !!this.db.prepare("select 1 from doors where id=?").get(id); }
  /** Without an id: all of them. */
  close(person: number, id?: number): number { return Number((id === undefined ? this.db.prepare("delete from doors where person=?").run(person) : this.db.prepare("delete from doors where person=? and id=?").run(person, id)).changes); }
}
