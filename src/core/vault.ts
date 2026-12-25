// Logins the owner keeps for their agents. Encrypted before they touch the database, with a key that lies in a file of its own and is in no
// backup. Nothing here ever gives a password to a model, a log or the apps: what goes out is a name, a site and when it was used. The one way
// out is `open`, for the code that types it into a page of exactly that site.
import { createCipheriv, createDecipheriv, createHmac, randomBytes, randomInt } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import type { DB } from "./db.js";

export interface Login { id: number; site: string; label: string; user: string; code: boolean; allow: "ask" | "always"; used: number | null; by: string | null }
/** Many people have a page of their own under these, so only the whole name says whose it is. */
const SHARED = /(?:^|\.)(?:github\.io|gitlab\.io|vercel\.app|netlify\.app|pages\.dev|workers\.dev|web\.app|firebaseapp\.com|herokuapp\.com|myshopify\.com|blogspot\.com|wordpress\.com|wixsite\.com|azurewebsites\.net|up\.railway\.app|onrender\.com|fly\.dev|cloudfront\.net|amazonaws\.com|appspot\.com|weebly\.com|squarespace\.com|notion\.site|webflow\.io|surge\.sh|glitch\.me|replit\.app|repl\.co|lovable\.app|carrd\.co|framer\.website|ngrok(?:-free)?\.app|trycloudflare\.com)$/;
/** The part of an address that belongs to one owner: ebay.com, bbc.co.uk, kim.github.io. */
export function siteOf(raw: string): string {
  let h = raw.trim().toLowerCase(); try { h = new URL(/^[a-z][\w+.-]*:/.test(h) ? h : `https://${h}`).hostname; } catch { return ""; } h = h.replace(/\.$/, ""); if (!/^[a-z0-9-]+(?:\.[a-z0-9-]+)+$/.test(h) || /^\d+(?:\.\d+){3}$/.test(h)) return "";
  const p = h.split("."); if (SHARED.test(h)) return h.replace(/^www\./, ""); return p.slice(p.length > 2 && p.at(-1)!.length === 2 && /^(?:co|com|org|net|gov|ac|edu|gob|or|ne|go)$/.test(p.at(-2)!) ? -3 : -2).join(".");
}
/** Enough to know which one it is. */
export const hint = (user: string) => { const [a, b] = user.split("@"); const s = a!.length < 3 ? `${a![0] ?? ""}…` : `${a!.slice(0, 1)}…${a!.length > 5 ? a!.slice(-1) : ""}`; return b ? `${s}@${b}` : s; };

const B32 = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
const secretOf = (s: string): string => { const t = s.trim(), x = /^otpauth:/i.test(t) ? new URL(t).searchParams.get("secret") ?? "" : t; return x.replace(/[\s-]/g, "").replace(/=+$/, "").toUpperCase(); };
/** The six digits an authenticator app would show now. */
export function oneTime(secret: string, now = Date.now()): string {
  let bits = ""; for (const c of secretOf(secret)) { const i = B32.indexOf(c); if (i < 0) throw new Error("That secret can't be read."); bits += i.toString(2).padStart(5, "0"); } const key = Buffer.from((bits.match(/.{8}/g) ?? []).map(b => parseInt(b, 2))); if (key.length < 8) throw new Error("That secret is too short.");
  const n = Buffer.alloc(8); n.writeBigUInt64BE(BigInt(Math.floor(now / 30_000))); const h = createHmac("sha1", key).update(n).digest(), at = h[19]! & 15; return String((h.readUInt32BE(at) & 0x7fffffff) % 1_000_000).padStart(6, "0");
}
/** Long, with every kind of sign that sites ask for, and none that are mixed up. */
export function newPassword(n = 20): string { const all = "abcdefghijkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789-_!", pick = (s: string) => s[randomInt(s.length)]!; for (;;) { const p = Array.from({ length: n }, () => pick(all)).join(""); if (/[a-z]/.test(p) && /[A-Z]/.test(p) && /\d/.test(p) && /[-_!]/.test(p) && /^[a-zA-Z]/.test(p)) return p; } }

export class Vault {
  private k: Buffer | null = null;
  constructor(private db: DB, private file: string) { db.exec("create table if not exists vault (id integer primary key autoincrement, site text not null, label text not null default '', hint text not null, sealed blob not null, code integer not null default 0, allow text not null default 'ask', made integer not null, used integer, used_by text)"); }
  /** Made once. Without it nothing in here can be read again, and that is meant so. */
  private key(): Buffer {
    if (this.k) return this.k; if (existsSync(this.file)) { const b = Buffer.from(readFileSync(this.file, "utf8").trim(), "base64"); if (b.length !== 32) throw new Error("The key of the logins can't be read, so they stay closed."); return this.k = b; }
    if (this.db.prepare("select 1 from vault limit 1").get()) throw new Error("The key of the logins is gone, so they stay closed. Remove them and add them again."); mkdirSync(dirname(this.file), { recursive: true }); const b = randomBytes(32); writeFileSync(this.file, b.toString("base64"), { mode: 0o600, flag: "wx" }); return this.k = b;
  }
  /** Bound to its site: moved to another row, it doesn't open. */
  private seal(site: string, v: object): Buffer { const iv = randomBytes(12), c = createCipheriv("aes-256-gcm", this.key(), iv); c.setAAD(Buffer.from(site)); const body = Buffer.concat([c.update(JSON.stringify(v), "utf8"), c.final()]); return Buffer.concat([iv, c.getAuthTag(), body]); }
  private unseal(site: string, b: Buffer): { user: string; password: string; code?: string } { const d = createDecipheriv("aes-256-gcm", this.key(), b.subarray(0, 12)); d.setAAD(Buffer.from(site)); d.setAuthTag(b.subarray(12, 28)); return JSON.parse(Buffer.concat([d.update(b.subarray(28)), d.final()]).toString("utf8")); }
  add(o: { site: string; user: string; password: string; label?: string; code?: string }): number {
    const site = siteOf(o.site), user = o.user.trim(); if (!site) throw new Error("Which site is it for? Write it like ebay.com."); if (!user || user.length > 200) throw new Error("The name or address you sign in with is missing."); if (!o.password || o.password.length > 500) throw new Error("The password is missing.");
    if (o.code) oneTime(o.code); const same = (this.db.prepare("select id, sealed from vault where site=?").all(site) as any[]).find(r => { try { return this.unseal(site, Buffer.from(r.sealed)).user === user; } catch { return false; } }), v = { user, password: o.password, ...(o.code ? { code: secretOf(o.code) } : {}) };
    if (same) { this.db.prepare("update vault set sealed=?, code=?, label=? where id=?").run(this.seal(site, v), o.code ? 1 : 0, (o.label ?? "").trim().slice(0, 60), same.id); return Number(same.id); }
    if (Number((this.db.prepare("select count(*) n from vault").get() as any).n) >= 500) throw new Error("That are 500 already."); return Number(this.db.prepare("insert into vault(site,label,hint,sealed,code,made) values(?,?,?,?,?,?)").run(site, (o.label ?? "").trim().slice(0, 60), hint(user), this.seal(site, v), o.code ? 1 : 0, Date.now()).lastInsertRowid);
  }
  list(): Login[] { return (this.db.prepare("select id, site, label, hint, code, allow, used, used_by from vault order by site, id").all() as any[]).map(r => ({ id: Number(r.id), site: r.site, label: r.label, user: r.hint, code: !!r.code, allow: r.allow === "always" ? "always" : "ask", used: r.used == null ? null : Number(r.used), by: r.used_by ?? null })); }
  for(host: string): Login[] { const s = siteOf(host); return s ? this.list().filter(l => l.site === s) : []; }
  set(id: number, o: { allow?: "ask" | "always"; label?: string; password?: string }) {
    const r = this.db.prepare("select site, sealed from vault where id=?").get(id) as any; if (!r) throw new Error("That login is gone."); if (o.allow) this.db.prepare("update vault set allow=? where id=?").run(o.allow, id); if (o.label !== undefined) this.db.prepare("update vault set label=? where id=?").run(o.label.trim().slice(0, 60), id);
    if (o.password) this.db.prepare("update vault set sealed=? where id=?").run(this.seal(r.site, { ...this.unseal(r.site, Buffer.from(r.sealed)), password: o.password }), id);
  }
  remove(id: number): boolean { return !!this.db.prepare("delete from vault where id=?").run(id).changes; }
  /** Only for the code that types it into the page. `host` is where that page really is. */
  open(id: number, host: string, by: string): { user: string; password: string; code?: () => string } {
    const r = this.db.prepare("select site, sealed from vault where id=?").get(id) as any; if (!r) throw new Error("That login is gone."); if (siteOf(host) !== r.site) throw new Error(`That login is for ${r.site}, and this page is somewhere else.`);
    const v = this.unseal(r.site, Buffer.from(r.sealed)); this.db.prepare("update vault set used=?, used_by=? where id=?").run(Date.now(), by, id); return { user: v.user, password: v.password, ...(v.code ? { code: () => oneTime(v.code!) } : {}) };
  }
}
