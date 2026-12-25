// Who came because of whom. Everybody on the early list and everybody with an account has a link; partners have one after the owner said yes.
// Friends move each other up the list, partners get a share the owner has set, and what is owed and paid stands in a ledger the owner writes by
// hand. Counted are numbers per day and nothing about the people behind them: no cookie, no address, nobody's name shown to anybody else.
import { createHash, createHmac, randomBytes, randomInt } from "node:crypto";
import type { DB } from "./db.js";
import { mailOf, person, type Early } from "./early.js";
import { scan } from "./firewall.js";
import { redact } from "./redact.js";

/** Every friend counts like having asked this much sooner, for both, and this many of them at most. */
export const SOONER = 7 * 86_400_000, FRIENDS = 10;
/** Links per place on the list, requests that wait for the owner, and sign-ups that count for one link from one place in a day. */
const LINKS = 5, WAITING = 200, PLACE = 3, DAY = 86_400_000, /** A no is kept this long, so that they can read it. */ KEPT = 30 * DAY;
const LETTERS = "23456789abcdefghjkmnpqrstuvwxyz", CODE = /^[2-9a-hjkmnp-z]{10}$/, KEY = /^[\w-]{32}$/;
/** Programs that look at a page without anybody behind them: search engines, link previews, monitors, and whatever says nothing about itself. */
const MACHINE = /bot\b|bot\/|crawl|spider|slurp|preview|facebookexternalhit|embedly|iframely|uptime|curl|wget|python|\bnode\b|java\/|go-http|headless|lighthouse|^whatsapp|-fetch|axios|http-?client/i;
const sha = (s: string) => createHash("sha256").update(s).digest("hex"), day = (t = Date.now()) => new Date(t).toISOString().slice(0, 10), n = (v: unknown) => Number(v ?? 0);

export type Kind = "early" | "person" | "partner";
interface Ref { id: number; code: string; kind: Kind; who: number; made: number; off: number }
export interface Share { percent: number; months: number; currency: string }
export interface Line { id: number; at: number; kind: "earned" | "paid" | "correct"; amount: number; note: string; percent?: number }
export interface Partner { id: number; name: string; email: string; place: string; how: string; /** What they wrote looks like orders to an AI. */ odd: boolean; state: "asked" | "yes" | "no" | "stopped" | "left"; made: number; decided: number | null; agreed: { percent: number; months: number; at: number } | null }
export class Refused extends Error { constructor(public status: number, message: string) { super(message); } }

export class Referrals {
  /** Set in tests. */
  now = () => Date.now();
  constructor(private db: DB, private early: Early) {
    db.exec(`create table if not exists refs (id integer primary key autoincrement, code text not null unique, key text unique, kind text not null, who integer not null, made integer not null, off integer not null default 0);
      create index if not exists refs_who on refs(kind, who);
      create table if not exists ref_days (ref integer not null, day text not null, visits integer not null default 0, asked integer not null default 0, primary key(ref, day));
      create table if not exists partners (id integer primary key autoincrement, name text not null, email text not null, place text not null, how text not null, odd integer not null default 0, state text not null default 'asked', made integer not null, decided integer, key text not null unique, agreed text);
      create table if not exists partner_ledger (id integer primary key autoincrement, partner integer not null, at integer not null, kind text not null, amount integer not null, base integer, percent real, note text not null default '', mark text, unique(partner, mark));
      create table if not exists partner_set (k text primary key, v text not null)`);
    this.sweep(); setInterval(() => this.mark("", "", ""), 10 * 60_000).unref();
  }

  /** The share and the currency. Apart from the other settings, because "Start fresh" empties those and the books stay. */
  private kept(k: string): string | undefined { return (this.db.prepare("select v from partner_set where k=?").get(k) as any)?.v; }
  private keep(k: string, v: string) { this.db.prepare("insert into partner_set(k,v) values(?,?) on conflict(k) do update set v=excluded.v").run(k, v); }

  // ---- links ----
  private fresh(): string { for (;;) { const c = Array.from({ length: 10 }, () => LETTERS[randomInt(LETTERS.length)]).join(""); if (!this.db.prepare("select 1 from refs where code=?").get(c)) return c; } }
  private ref(code: unknown): Ref | null { return typeof code === "string" && CODE.test(code) ? (this.db.prepare("select id, code, kind, who, made, off from refs where code=?").get(code) as any) ?? null : null; }
  private of(kind: Kind, who: number): Ref[] { return this.db.prepare("select id, code, kind, who, made, off from refs where kind=? and who=? order by id").all(kind, who) as any; }
  private make(kind: Kind, who: number, key: string | null): Ref { const id = n(this.db.prepare("insert into refs(code, key, kind, who, made) values(?,?,?,?,?)").run(this.fresh(), key && sha(key), kind, who, this.now()).lastInsertRowid); return this.db.prepare("select id, code, kind, who, made, off from refs where id=?").get(id) as any; }
  private drop(id: number) { this.db.prepare("delete from ref_days where ref=?").run(id); this.db.prepare("delete from refs where id=?").run(id); }
  private sums(ids: number[], since = ""): { visits: number; asked: number } { let visits = 0, asked = 0; for (const id of ids) { const r = this.db.prepare("select sum(visits) v, sum(asked) a from ref_days where ref=? and day>=?").get(id, since) as any; visits += n(r?.v); asked += n(r?.a); } return { visits, asked }; }
  private bump(ref: number, what: "visits" | "asked", by = 1, on = day(this.now())) { this.db.prepare(`insert into ref_days(ref, day, ${what}) values(?,?,?) on conflict(ref, day) do update set ${what}=max(0, ${what}+?)`).run(ref, on, Math.max(0, by), by); }

  // Who was here today, as sums that only this process can make and that nobody can turn back. They are never written down and gone at midnight.
  private salt = randomBytes(32); private today = ""; private seen = new Set<string>(); private counts = new Map<string, number>();
  private mark(what: string, from: string, agent: string): string { const d = day(this.now()); if (d !== this.today) { this.today = d; this.salt = randomBytes(32); this.seen.clear(); this.counts.clear(); } return createHmac("sha256", this.salt).update(`${what}\n${from}\n${agent}`).digest("base64url"); }
  /** Somebody opened a page through a link. Once a day for each of them, and never whoever made the link, or a machine. */
  visit(code: unknown, from: string, agent: string): boolean {
    const r = this.ref(code); if (!r || r.off || !agent || MACHINE.test(agent)) return false;
    const m = this.mark(`visit ${r.id}`, from, agent); if (this.seen.has(m) || this.seen.size >= 200_000) return false; this.seen.add(m); this.bump(r.id, "visits"); return true;
  }

  /** Somebody asks for early access, maybe through a link. They get a link of their own, also when they were on the list before: the answer is the same, so it tells nobody who is on it. */
  join(email: string, code: unknown, from: string, agent: string): { fresh: boolean; code: string; key: string } | { fresh: false } {
    const e = mailOf(email); if (this.early.full) return { fresh: false }; const r = this.ref(code), at = r ? this.mark(`asked ${r.id}`, from, "") : "", had = this.counts.get(at) ?? 0;
    const by = r && !r.off && had < PLACE && !this.own(r, e) && !this.seen.has(this.mark(`visit ${r.id}`, from, agent + "\nmade it")) ? r.id : null;
    const fresh = this.early.add(e, by), who = this.early.find(e); if (fresh && who?.by != null) { this.bump(who.by, "asked"); this.counts.set(at, had + 1); } if (!who) return { fresh: false };
    // A handful of links for one place on the list. The newest that nobody used makes room, so that whoever types a stranger's address in can't push that stranger's own link out.
    const l = this.of("early", who.id), idle = l.length >= LINKS ? l.filter(x => { const s = this.sums([x.id]); return !s.visits && !s.asked; }).at(-1) ?? (l.length >= 10 * LINKS ? l.at(-1) : null) : null; if (idle) this.drop(idle.id);
    const key = randomBytes(24).toString("base64url"), mine = this.make("early", who.id, key); this.seen.add(this.mark(`visit ${mine.id}`, from, agent)); this.seen.add(this.mark(`visit ${mine.id}`, from, agent + "\nmade it")); return { fresh, code: mine.code, key };
  }
  /** Is this their own link, under any spelling of their address? */
  private own(r: Ref, email: string): boolean { const mail = r.kind === "early" ? (this.db.prepare("select email from early where id=?").get(r.who) as any)?.email : r.kind === "partner" ? this.partner(r.who)?.email : null; return !!mail && person(mail) === person(email); }
  /** Off the list, with their links. Whoever brought them has one friend less, so coming and going doesn't add up. */
  leave(email: string) { const e = this.early.find(email); if (!e) return; if (e.by != null && this.db.prepare("select 1 from refs where id=?").get(e.by)) this.bump(e.by, "asked", -1, day(e.at)); for (const r of this.of("early", e.id)) this.drop(r.id); this.early.off(email); }
  /** The owner took somebody off the list, mostly because they are in now. What their friends did for them stays counted. */
  gone(id: number) { for (const r of this.of("early", id)) this.drop(r.id); }

  /** The one link of somebody with an account. 0 is the owner. */
  mine(who: number): { code: string; visits: number; asked: number } { const r = this.of("person", who)[0] ?? this.make("person", who, null); return { code: r.code, ...this.sums([r.id]) }; }
  /** Accounts that are gone take their links along. */
  prune(there: number[]) { for (const r of this.db.prepare("select id, who from refs where kind='person' and who<>0").all() as any[]) if (!there.includes(n(r.who))) this.drop(n(r.id)); }

  /** The early list in the order in which places are given: whoever asked first, and each friend counts like a week sooner, for both. */
  line(most = 500): { id: number; email: string; at: number; friends: number; brought: boolean; place: number }[] {
    const friends = new Map((this.db.prepare("select r.who, sum(d.asked) a from refs r join ref_days d on d.ref=r.id where r.kind='early' and r.off=0 group by r.who").all() as any[]).map(r => [n(r.who), n(r.a)])), off = new Set((this.db.prepare("select id from refs where off=1").all() as any[]).map(r => n(r.id)));
    return (this.db.prepare("select id, email, at, by from early").all() as any[]).map(r => { const f = friends.get(n(r.id)) ?? 0, brought = r.by != null && !off.has(n(r.by)); return { id: n(r.id), email: String(r.email), at: n(r.at), friends: f, brought, due: n(r.at) - SOONER * (Math.min(FRIENDS, f) + (brought ? 1 : 0)) }; })
      .sort((a, b) => a.due - b.due || a.id - b.id).slice(0, most).map(({ due: _, ...r }, i) => ({ ...r, place: i + 1 }));
  }

  // ---- what stands behind a key ----
  /** What the holder of a key may see. A friend's page: two numbers. A partner's page: theirs. */
  look(key: unknown): ({ kind: "friend"; code: string; visits: number; asked: number; counts: number; most: number }) | ({ kind: "partner" } & ReturnType<Referrals["theirs"]>) {
    if (typeof key === "string" && KEY.test(key)) {
      const r = this.db.prepare("select id, code, off from refs where key=?").get(sha(key)) as any; if (r && !r.off) { const s = this.sums([n(r.id)]); return { kind: "friend", code: r.code, ...s, counts: Math.min(FRIENDS, s.asked), most: FRIENDS }; }
      const p = this.byKey(key); if (p) return { kind: "partner", ...this.theirs(p) };
    }
    throw new Refused(404, "This link is over, or a part of it is missing. Ask for a new one.");
  }

  // ---- partners ----
  private row(r: any): Partner { return { id: n(r.id), name: r.name, email: r.email, place: r.place, how: r.how, odd: !!r.odd, state: r.state, made: n(r.made), decided: r.decided == null ? null : n(r.decided), agreed: r.agreed ? JSON.parse(r.agreed) : null }; }
  partner(id: number): Partner | null { const r = this.db.prepare("select * from partners where id=?").get(id); return r ? this.row(r) : null; }
  private byKey(key: unknown): Partner | null { const r = typeof key === "string" && KEY.test(key) ? this.db.prepare("select * from partners where key=? and state<>'left'").get(sha(key)) : null; return r ? this.row(r) : null; }
  private must(id: unknown): Partner { const p = Number.isSafeInteger(id) ? this.partner(id as number) : null; if (!p) throw new Refused(404, "There is no such partner."); return p; }
  /** Somebody would like to be one. What they write is a stranger's text: cleaned, cut, and never an order. */
  ask(a: { name: string; email: string; place: string; how: string }): { key: string } {
    this.sweep(); const tidy = (s: string, most: number) => redact(scan(s).text.replace(/[\u0000-\u0009\u000b-\u001f\u007f]+/g, " ").replace(/[ \t]+/g, " ").trim()).slice(0, most), name = tidy(a.name, 60), place = tidy(a.place, 200), how = tidy(a.how, 600), email = mailOf(a.email);
    if (!/[\p{L}\p{N}]{2}/u.test(name) || /[<>{}\n]/.test(name)) throw new Refused(400, "Tell us your name, or the name of your site or channel."); if (place.length < 4) throw new Refused(400, "Tell us where people would see it, like the address of your site or channel."); if (how.length < 10) throw new Refused(400, "Write one or two sentences about how you’d talk about Wingman.");
    if (n((this.db.prepare("select count(*) c from partners where state='asked'").get() as any).c) >= WAITING) throw new Refused(429, "A lot of people are asking right now. Come back in a few days.");
    const key = randomBytes(24).toString("base64url"); this.db.prepare("insert into partners(name, email, place, how, odd, made, key) values(?,?,?,?,?,?,?)").run(name, email, place, how, scan(`${a.name}\n${a.place}\n${a.how}`).flagged ? 1 : 0, this.now(), sha(key)); return { key };
  }
  waiting(): number { return n((this.db.prepare("select count(*) c from partners where state='asked'").get() as any).c); }
  decide(id: unknown, yes: boolean): Partner {
    const p = this.must(id); if (p.state === "left") throw new Refused(409, "They left."); if (!yes && p.state !== "asked") throw new Refused(409, "They are a partner already. Stop it instead.");
    this.db.prepare("update partners set state=?, decided=? where id=?").run(yes ? "yes" : "no", this.now(), p.id); if (yes) { const l = this.of("partner", p.id)[0]; if (l) this.db.prepare("update refs set off=0 where id=?").run(l.id); else this.make("partner", p.id, null); } return this.partner(p.id)!;
  }
  /** Their link counts nothing any more. What is owed stays owed. */
  stop(id: unknown): Partner { const p = this.must(id); if (p.state !== "yes") throw new Refused(409, "They are no partner right now."); this.db.prepare("update partners set state='stopped', decided=? where id=?").run(this.now(), p.id); this.db.prepare("update refs set off=1 where kind='partner' and who=?").run(p.id); return this.partner(p.id)!; }
  /** Everything about them goes. Where money was booked, the bare lines stay for the owner's books, without a name. */
  forget(p: Partner) {
    const owed = this.owed(p.id); if (owed > 0) throw new Refused(409, `There are still ${this.money(owed)} open. Settle that first.`); for (const r of this.of("partner", p.id)) this.drop(r.id);
    if (this.lines(p.id).length) this.db.prepare("update partners set state='left', name=?, email='', place='', how='', odd=0, key=? where id=?").run(`Partner ${p.id}`, sha(randomBytes(24).toString("hex")), p.id); else this.db.prepare("delete from partners where id=?").run(p.id);
  }
  remove(id: unknown) { this.forget(this.must(id)); }
  quit(key: unknown) { const p = this.byKey(key); if (!p) throw new Refused(404, "This link is over."); this.forget(p); }
  private sweep() { this.db.prepare("delete from partners where state='no' and decided<? and id not in (select partner from partner_ledger)").run(this.now() - KEPT); }

  /** What partners get, set by the owner. Null: nothing is paid yet. */
  share(): Share | null { const v = this.kept("share"); return v ? JSON.parse(v) : null; }
  setShare(s: { percent: number; months: number; currency?: string } | null): Share | null {
    if (!s) { this.keep("share", ""); return null; } const currency = (s.currency ?? this.share()?.currency ?? this.kept("currency") ?? "USD").toUpperCase();
    const percent = Math.round(s.percent * 10) / 10; if (!(percent > 0 && percent <= 90) || Math.abs(percent - s.percent) > 1e-9) throw new Refused(400, "The share is between 0.1 and 90 percent."); if (!Number.isInteger(s.months) || s.months < 1 || s.months > 60) throw new Refused(400, "For how many months: 1 to 60."); if (!/^[A-Z]{3}$/.test(currency) || !Intl.supportedValuesOf("currency").includes(currency)) throw new Refused(400, "That is no currency. Write it like USD or EUR.");
    const had = this.kept("currency"); if (had && had !== currency && this.db.prepare("select 1 from partner_ledger limit 1").get()) throw new Refused(409, `The ledger is in ${had}, so it stays with that.`);
    const v = { percent, months: s.months, currency }; this.keep("share", JSON.stringify(v)); this.keep("currency", currency); return v;
  }
  /** A partner says yes to the share as it is now. It has to be the one they saw, and it holds until they say yes to another. */
  agree(key: unknown, seen: { percent: number; months: number }): Partner {
    const p = this.byKey(key), s = this.share(); if (!p || p.state !== "yes") throw new Refused(404, "This link is over."); if (!s) throw new Refused(409, "No share is set yet."); if (s.percent !== seen.percent || s.months !== seen.months) throw new Refused(409, "The share has just changed. Read it again.");
    this.db.prepare("update partners set agreed=? where id=?").run(JSON.stringify({ percent: s.percent, months: s.months, at: this.now() }), p.id); return this.partner(p.id)!;
  }

  // ---- the ledger: written by the owner, never changed, only corrected with another line. Amounts in the smallest coin. ----
  currency(): string { return this.kept("currency") || "USD"; }
  private digits(): number { return new Intl.NumberFormat("en", { style: "currency", currency: this.currency() }).resolvedOptions().maximumFractionDigits ?? 2; }
  /** "12.50" as coins. Not a number, too fine or too much: an error. */
  coins(v: unknown, signed = false): number { const s = String(v ?? "").trim(), d = this.digits(), m = s.match(/^(-)?(\d{1,8})(?:\.(\d{1,3}))?$/); if (!m || (m[3]?.length ?? 0) > d || m[1] && !signed) throw new Refused(400, `Write the amount like ${d ? "12.50" : "1250"}.`); const c = (m[1] ? -1 : 1) * Number(m[2]! + (m[3] ?? "").padEnd(d, "0")); if (!c) throw new Refused(400, "The amount is nothing."); return c; }
  money(c: number): string { return new Intl.NumberFormat("en-US", { style: "currency", currency: this.currency(), currencyDisplay: "code" }).format(c / 10 ** this.digits()).replace(/\u00a0/g, " "); }
  lines(partner: number): Line[] { return (this.db.prepare("select id, at, kind, amount, note, percent from partner_ledger where partner=? order by id desc").all(partner) as any[]).map(r => ({ id: n(r.id), at: n(r.at), kind: r.kind, amount: n(r.amount), note: r.note, ...(r.percent == null ? {} : { percent: n(r.percent) }) })); }
  /** What is still to be paid. */
  owed(partner: number): number { return n((this.db.prepare("select sum(case kind when 'paid' then -amount else amount end) s from partner_ledger where partner=?").get(partner) as any)?.s); }
  /** `mark`: the same one twice is the same line, for a button that was pressed twice. */
  book(id: unknown, b: { kind: "earned" | "paid" | "correct"; amount: unknown; note?: string; mark?: string }): { line: number; owed: number } {
    const p = this.must(id), note = redact((b.note ?? "").replace(/\s+/g, " ").trim()).slice(0, 200), mark = b.mark?.slice(0, 80) || null;
    if (mark) { const had = this.db.prepare("select id from partner_ledger where partner=? and mark=?").get(p.id, mark) as any; if (had) return { line: n(had.id), owed: this.owed(p.id) }; }
    const c = this.coins(b.amount, b.kind === "correct"); let amount = c, base: number | null = null, percent: number | null = null;
    if (b.kind === "earned") { if (!p.agreed) throw new Refused(409, `${p.name} hasn’t agreed to a share yet.`); base = c; percent = p.agreed.percent; amount = Math.round(c * Math.round(percent * 10) / 1000); if (!amount) throw new Refused(400, "The share of that is nothing."); }
    if (b.kind === "paid" && c > this.owed(p.id)) throw new Refused(409, `Only ${this.money(this.owed(p.id))} are open.`); if (b.kind === "correct" && !note) throw new Refused(400, "Say what is corrected.");
    if (b.kind !== "correct") this.keep("currency", this.currency()); const line = n(this.db.prepare("insert into partner_ledger(partner, at, kind, amount, base, percent, note, mark) values(?,?,?,?,?,?,?,?)").run(p.id, this.now(), b.kind, amount, base, percent, note, mark).lastInsertRowid); return { line, owed: this.owed(p.id) };
  }

  private numbers(p: Partner) { const l = this.of("partner", p.id), ids = l.map(r => r.id), since = day(this.now() - 29 * DAY); return { code: l[0]?.code ?? null, ...this.sums(ids), month: this.sums(ids, since) }; }
  /** A partner's own page. */
  theirs(p: Partner) {
    const s = this.share(), yes = p.state === "yes" || p.state === "stopped", booked = this.lines(p.id), paid = booked.filter(l => l.kind === "paid").reduce((a, l) => a + l.amount, 0);
    return { name: p.name, state: p.state, made: p.made, ...(yes ? { ...this.numbers(p), share: s && { percent: s.percent, months: s.months }, agreed: p.agreed, owed: this.money(this.owed(p.id)), paid: this.money(paid), lines: booked.map(l => ({ at: l.at, kind: l.kind, amount: this.money(l.kind === "paid" ? -l.amount : l.amount), note: l.note, ...(l.percent ? { percent: l.percent } : {}) })) } : {}) };
  }
  /** All of it, for the owner. */
  all() {
    this.sweep(); const partners = (this.db.prepare("select * from partners order by state='asked' desc, id desc").all() as any[]).map(r => { const p = this.row(r); return { ...p, ...this.numbers(p), owed: this.money(this.owed(p.id)), open: this.owed(p.id), lines: this.lines(p.id).map(l => ({ ...l, said: this.money(l.kind === "paid" ? -l.amount : l.amount) })) }; });
    const friends = (this.db.prepare("select r.id, r.code, r.kind, r.who, r.off, e.email, coalesce(sum(d.visits),0) v, coalesce(sum(d.asked),0) a from refs r left join ref_days d on d.ref=r.id left join early e on r.kind='early' and e.id=r.who where r.kind<>'partner' group by r.id having v+a>0 order by a desc, v desc limit 100").all() as any[]).map(r => ({ id: n(r.id), code: r.code as string, kind: r.kind as Kind, who: n(r.who), email: (r.email as string | null) ?? null, off: !!r.off, visits: n(r.v), asked: n(r.a) }));
    const one = (k: string) => { const r = this.db.prepare(`select coalesce(sum(d.visits),0) v, coalesce(sum(d.asked),0) a from refs r join ref_days d on d.ref=r.id where r.kind ${k}`).get() as any; return { visits: n(r.v), asked: n(r.a) }; };
    return { share: this.share(), currency: this.currency(), waiting: partners.filter(p => p.state === "asked").length, partners, friends, totals: { friends: one("<>'partner'"), partners: one("='partner'"), owed: this.money(partners.reduce((s, p) => s + p.open, 0)) } };
  }
  /** One thing the owner does, on a page or by talking, and what came of it in a sentence. */
  act(d: { do: string; id?: number; percent?: number | null; months?: number; currency?: string; amount?: unknown; note?: string; mark?: string }): string {
    const who = (p: Partner) => p.name;
    switch (d.do) {
      case "yes": return `${who(this.decide(d.id, true))} is a partner now. Their page shows their link.`;
      case "no": return `${who(this.decide(d.id, false))} sees “not this time” on their page. The request is deleted in 30 days.`;
      case "stop": return `${who(this.stop(d.id))} is no partner any more. Their link counts nothing from now on.`;
      case "remove": { const p = this.must(d.id); this.remove(d.id); return `${p.name} is gone.`; }
      case "cut": this.cut(d.id); return "That link counts nothing any more.";
      case "count": this.cut(d.id, false); return "That link counts again.";
      case "share": { const s = this.setShare(d.percent == null ? null : { percent: d.percent, months: d.months ?? this.share()?.months ?? 12, currency: d.currency }); return s ? `Partners get ${s.percent} percent of what their people pay, for ${s.months} month${s.months === 1 ? "" : "s"}. Each one has to agree to it on their page first.` : "No share is set, so nothing is paid."; }
      case "earned": case "paid": case "correct": { const p = this.must(d.id), b = this.book(d.id, { kind: d.do, amount: d.amount, note: d.note, mark: d.mark }); return `Written down. ${this.money(b.owed)} ${b.owed === 1 ? "is" : "are"} open for ${p.name}.`; }
    }
    throw new Refused(400, "That can’t be done.");
  }
  /** Somebody plays with their link: it and the friends it brought don't count any more. */
  cut(id: unknown, off = true) { if (!Number.isSafeInteger(id) || !this.db.prepare("update refs set off=? where id=? and kind<>'partner'").run(off ? 1 : 0, id as number).changes) throw new Refused(404, "There is no such link."); }
}
