// Any mailbox that has an address and an app password: AOL, Yahoo, iCloud, Gmail, Fastmail, GMX, Zoho or a server of one's
// own, over IMAP and SMTP. The owner makes the app password on their provider's page and types it into the app; it is kept
// here like a key, never listed, logged or given to a model, and it can be taken back at the provider at any time.
import { ImapFlow, type ImapFlowOptions } from "imapflow";
import nodemailer from "nodemailer";
import { publicAddress } from "../hands/gate.js";
import type { Box, Msg } from "./mail.js";

export interface Place { host: string; port: number }
export interface Account { address: string; password: string; name?: string; imap: Place; smtp: Place }
interface Provider { name: string; at: RegExp; imap: string; smtp: string; port?: number; page: string; how: string }
const PROVIDERS: Provider[] = [
  { name: "AOL", at: /^(?:aol|aim|verizon)\.(?:com|net|co\.uk|de|fr)$/, imap: "imap.aol.com", smtp: "smtp.aol.com", page: "https://login.aol.com/account/security", how: "Under Account Security, tap Create app password and name it Wingman." },
  { name: "Yahoo", at: /^(?:yahoo|ymail|rocketmail)\.[a-z.]+$/, imap: "imap.mail.yahoo.com", smtp: "smtp.mail.yahoo.com", page: "https://login.yahoo.com/account/security", how: "Under Account Security, tap Create app password and name it Wingman." },
  { name: "iCloud", at: /^(?:icloud|me|mac)\.com$/, imap: "imap.mail.me.com", smtp: "smtp.mail.me.com", port: 587, page: "https://account.apple.com/account/manage", how: "Under Sign-In and Security, open App-Specific Passwords and make one called Wingman." },
  { name: "Gmail", at: /^(?:gmail|googlemail)\.com$/, imap: "imap.gmail.com", smtp: "smtp.gmail.com", page: "https://myaccount.google.com/apppasswords", how: "Name it Wingman and copy the 16 letters. It needs two-step verification to be on." },
  { name: "Fastmail", at: /^fastmail\.(?:com|fm)$/, imap: "imap.fastmail.com", smtp: "smtp.fastmail.com", page: "https://app.fastmail.com/settings/security/integrations", how: "Make a new app password for mail and name it Wingman." },
  { name: "GMX", at: /^gmx\.(?:com|net|de|at|ch)$/, imap: "imap.gmx.com", smtp: "mail.gmx.com", port: 587, page: "https://www.gmx.com", how: "Turn on POP3 and IMAP in the mail settings first." },
  { name: "WEB.DE", at: /^web\.de$/, imap: "imap.web.de", smtp: "smtp.web.de", port: 587, page: "https://web.de", how: "Turn on POP3 and IMAP in the mail settings first." },
  { name: "Zoho", at: /^zoho(?:mail)?\.(?:com|eu|in)$/, imap: "imap.zoho.com", smtp: "smtp.zoho.com", page: "https://accounts.zoho.com/home#security/app_password", how: "Make an app password called Wingman." },
];
const MICROSOFT = /^(?:outlook|hotmail|live|msn)\.[a-z.]+$/;
/** Said out loud: a mailbox that is linked with an app password. */
export const MAILBOX = /^(?:mailbox|(?:my |the )?(?:aol|yahoo|icloud|gmx|web\.?de|fastmail|zoho|imap)(?: (?:e-?mail|mail|account|mailbox))*)$/i;
const domain = (address: string) => address.trim().toLowerCase().split("@")[1] ?? "";
/** What the owner has to do for this address, and where. */
export function guide(address: string): { name: string; page: string; how: string; imap: string; smtp: string; known: boolean; no?: string } {
  const d = domain(address), p = PROVIDERS.find(x => x.at.test(d));
  if (MICROSOFT.test(d)) return { name: "Outlook", page: "", how: "", imap: "", smtp: "", known: true, no: "Microsoft doesn't let other programs in with a password. Connect Outlook under Apps and accounts instead; Wingman can use it there, but not write your replies ahead yet." };
  return p ? { name: p.name, page: p.page, how: p.how, imap: p.imap, smtp: p.smtp, known: true } : { name: "", page: "", how: "Use an app password if your provider has them, else your mail password. The servers are in its help pages.", imap: d ? `imap.${d}` : "", smtp: d ? `smtp.${d}` : "", known: false };
}
/** Checks what was typed and fills in the servers. */
export function account(o: { address: string; password: string; name?: string; imap?: string; smtp?: string }): Account {
  const address = o.address.trim().toLowerCase(), g = guide(address), p = PROVIDERS.find(x => x.at.test(domain(address)));
  if (!/^[^\s@<>"]+@[a-z0-9.-]+\.[a-z]{2,}$/.test(address)) throw new Error("That isn't a mail address."); if (g.no) throw new Error(g.no);
  // Providers show app passwords in groups of four. The gaps are not part of them.
  const password = p ? o.password.replace(/\s+/g, "") : o.password.trim(); if (!password || password.length > 200) throw new Error("The app password is missing.");
  const place = (said: string | undefined, usual: string, port: number): Place => { const [host, n] = (said?.trim() || usual).toLowerCase().split(":"); if (!/^[a-z0-9.-]+$/.test(host!)) throw new Error("That isn't a server name."); return { host: host!, port: Number(n) || port }; };
  return { address, password, name: o.name?.trim().slice(0, 60) || undefined, imap: place(p ? "" : o.imap, g.imap, 993), smtp: place(p ? "" : o.smtp, g.smtp, p?.port ?? 465) };
}

/** An error with words for the owner in it. */
export class MailTrouble extends Error { constructor(readonly plain: string) { super(plain); } }
const DAY = 86_400_000, TEXT = 60_000, KEEP = 600;
interface Head extends Msg { box: "in" | "out"; uid: number; mid: string; refs: string[]; full: boolean; part?: { id: string; html: boolean } | null }
const ids = (s: string) => s.match(/<[^<>\s]+>/g) ?? [];

/** Plain words from a mail that only came as a web page. One pass, so a hostile one costs nothing. */
export function wordsOf(html: string): string {
  let out = "", i = 0; const low = html.toLowerCase();
  while (i < html.length) {
    const a = html.indexOf("<", i); if (a < 0) { out += html.slice(i); break; } out += html.slice(i, a);
    const skip = ["style", "script", "head", "title"].find(t => low.startsWith(`<${t}`, a) && /[\s>/]/.test(low[a + t.length + 1] ?? "")); if (skip) { const e = low.indexOf(`</${skip}`, a); if (e < 0) break; i = low.indexOf(">", e); if (i < 0) break; i++; continue; }
    if (low.startsWith("<!--", a)) { const e = low.indexOf("-->", a); if (e < 0) break; i = e + 3; continue; }
    const b = html.indexOf(">", a); if (b < 0) break; if (/^<\/?(?:br|p|div|tr|li|h[1-6]|table|blockquote)\b/.test(low.slice(a, a + 14))) out += "\n"; i = b + 1;
  }
  const names: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ", rsquo: "’", lsquo: "‘", ldquo: "“", rdquo: "”", ndash: "–", mdash: "—", hellip: "…", euro: "€", pound: "£", copy: "©" };
  return out.replace(/&(#x?[0-9a-f]{1,6}|[a-z]{2,6});/gi, (m, e: string) => { if (e[0] !== "#") return names[e.toLowerCase()] ?? m; const n = /^#x/i.test(e) ? parseInt(e.slice(2), 16) : Number(e.slice(1)); return n > 31 && n < 0x110000 && !(n >= 0xd800 && n < 0xe000) ? String.fromCodePoint(n) : " "; })
    .replace(/[ \t\u00a0\u200b-\u200d\ufeff]+/g, " ").replace(/ ?\n ?/g, "\n").replace(/\n{3,}/g, "\n\n").trim();
}
/** The part with the words: plain text when there is one, else the page. */
function textPart(s: any): { id: string; html: boolean } | null {
  let html: { id: string; html: boolean } | null = null;
  const walk = (n: any): { id: string; html: boolean } | null => { if (!n) return null; if (n.disposition === "attachment") return null; if (n.type === "text/plain") return { id: n.part || "1", html: false }; if (n.type === "text/html") html ??= { id: n.part || "1", html: true }; for (const c of n.childNodes ?? []) { const f = walk(c); if (f) return f; } return null; };
  return walk(s) ?? html;
}

export class Mailbox implements Box {
  name = "Mail";
  private c: ImapFlow | null = null; private closing?: ReturnType<typeof setTimeout>; private line: Promise<unknown> = Promise.resolve();
  private paths: { out: string; drafts: string } | null = null; private kept = new Map<string, Head>(); private valid = new Map<string, string>();
  constructor(readonly a: Account, /** Set in tests: a stand-in on this machine, without encryption. */ private local = false) {}
  async me() { return this.a.address; }

  private async dial(): Promise<ImapFlow> {
    if (this.c?.usable) return this.c;
    const { imap, address, password } = this.a, ip = this.local ? imap.host : await publicAddress(imap.host); if (!ip) throw new MailTrouble(`There is no mail server called ${imap.host}.`);
    const o: ImapFlowOptions = { host: ip, port: imap.port, secure: !this.local, servername: imap.host, auth: { user: address, pass: password }, logger: false, emitLogs: false, disableAutoIdle: true, connectionTimeout: 15_000, greetingTimeout: 10_000, socketTimeout: 60_000, ...(this.local ? { doSTARTTLS: false } : {}) } as ImapFlowOptions;
    const c = new ImapFlow(o); c.on("error", () => { if (this.c === c) this.c = null; }); c.on("close", () => { if (this.c === c) this.c = null; });
    try { await c.connect(); } catch (e: any) { try { c.close(); } catch { /* never opened */ } throw new MailTrouble(e?.authenticationFailed || /auth|login|credential/i.test(`${e?.responseText} ${e?.message}`) ? "Your mail didn't accept the app password. Make a new one and connect again." : `${imap.host} doesn't answer right now.`); }
    return (this.c = c);
  }
  /** One thing at a time in one folder. The line closes by itself after a minute of quiet. */
  private use<T>(path: string | null, run: (c: ImapFlow) => Promise<T>): Promise<T> {
    const job = this.line.catch(() => {}).then(async () => {
      clearTimeout(this.closing); const c = await this.dial();
      try { if (path === null) return await run(c); const lock = await c.getMailboxLock(path); try { const v = String((c.mailbox as any)?.uidValidity ?? ""); if (this.valid.has(path) && this.valid.get(path) !== v) for (const [k, h] of this.kept) if ((h.box === "in") === (path === "INBOX")) this.kept.delete(k); this.valid.set(path, v); return await run(c); } finally { lock.release(); } }
      finally { this.closing = setTimeout(() => this.close(), 60_000); this.closing.unref(); }
    });
    this.line = job; return job;
  }
  close() { clearTimeout(this.closing); const c = this.c; this.c = null; if (c) void c.logout().catch(() => c.close()); }
  private async folders() {
    if (this.paths) return this.paths;
    const all = await this.use(null, c => c.list()), by = (use: string, name: RegExp) => all.find(f => f.specialUse === use)?.path ?? all.find(f => name.test(f.name))?.path ?? "";
    return (this.paths = { out: by("\\Sent", /^(?:sent|sent items|sent messages|sent mail|gesendet|gesendete objekte|envoy[ée]s?|enviados)$/i), drafts: by("\\Drafts", /^(?:drafts?|entw[üu]rfe|brouillons|borradores)$/i) });
  }
  /** The heads of the last days in one folder, newest first. Each is fetched once. */
  private async heads(box: "in" | "out", days: number, max: number): Promise<Head[]> {
    const path = box === "in" ? "INBOX" : (await this.folders()).out; if (!path) return [];
    return this.use(path, async c => {
      const since = new Date(Date.now() - days * DAY), found = ((await c.search({ since }, { uid: true })) || []).sort((a, b) => b - a).slice(0, max), missing = found.filter(u => !this.kept.has(`${box}:${u}`));
      if (missing.length) for await (const m of c.fetch(missing, { uid: true, envelope: true, internalDate: true, bodyStructure: true, headers: ["references", "in-reply-to", "list-unsubscribe", "precedence", "auto-submitted"] }, { uid: true })) {
        const e = m.envelope ?? {}, raw = (m.headers?.toString("utf8") ?? "").replace(/\r?\n[ \t]+/g, " "), head = (n: string) => raw.match(new RegExp(`^${n}: *(.*)$`, "im"))?.[1]?.trim() ?? "", who = (l: any[] | undefined) => (l ?? []).map(x => x.name ? `${String(x.name).replace(/[<>]/g, "")} <${x.address}>` : String(x.address ?? "")).join(", ");
        const mid = e.messageId ?? `<${box}.${m.uid}@here>`, refs = [...ids(head("references")), ...ids(head("in-reply-to"))], bulk = !!head("list-unsubscribe") || /bulk|list|junk/i.test(head("precedence")) || /^auto-/i.test(head("auto-submitted"));
        const at = +new Date((m.internalDate ?? e.date) as any) || Date.now();
        this.kept.set(`${box}:${m.uid}`, { id: mid, thread: refs[0] ?? mid, from: who(e.replyTo?.length && box === "in" ? [{ name: e.from?.[0]?.name, address: e.replyTo[0]!.address }] : e.from), to: who(e.to), subject: e.subject ?? "", text: "", at, labels: bulk ? ["bulk"] : [], box, uid: m.uid, mid, refs, full: false, part: textPart(m.bodyStructure) });
      }
      while (this.kept.size > KEEP) this.kept.delete(this.kept.keys().next().value!);
      return found.map(u => this.kept.get(`${box}:${u}`)).filter((h): h is Head => !!h);
    });
  }
  private async fill(list: Head[]): Promise<Msg[]> {
    for (const box of ["in", "out"] as const) {
      const need = list.filter(h => h.box === box && !h.full); if (!need.length) continue; const path = box === "in" ? "INBOX" : (await this.folders()).out;
      await this.use(path, async c => { for (const h of need) { if (h.part) { const d: any = await c.download(h.uid as any, h.part.id, { uid: true, maxBytes: TEXT }); const parts: Buffer[] = []; if (d?.content) for await (const p of d.content) parts.push(p as Buffer); const t = Buffer.concat(parts).toString("utf8"); h.text = h.part.html ? wordsOf(t) : t.trim(); } h.full = true; } });
    }
    return list.map(({ id, thread, from, to, subject, text, at, labels }) => ({ id, thread, from, to, subject, text, at, labels }));
  }
  /** Understands the two questions the mail room asks: what came in, and what the owner sent. */
  async list(query: string, max: number): Promise<Msg[]> { return this.fill((await this.heads(/\bin:sent\b/.test(query) ? "out" : "in", Number(query.match(/newer_than:(\d+)d/)?.[1] ?? 14), Math.min(max, 60))).slice(0, max)); }
  /** Both sides of one conversation, put together by the ids the mails name. */
  private async talk(id: string): Promise<Head[]> {
    const all = [...await this.heads("in", 60, 250), ...await this.heads("out", 60, 250)], want = new Set([id]), got = new Set<Head>();
    for (let n = -1; n !== got.size;) { n = got.size; for (const h of all) if (!got.has(h) && (want.has(h.thread) || want.has(h.mid) || h.refs.some(r => want.has(r)))) { got.add(h); want.add(h.mid); for (const r of h.refs) want.add(r); } }
    return [...got].sort((a, b) => a.at - b.at);
  }
  async thread(id: string): Promise<Msg[]> { return this.fill((await this.talk(id)).slice(-10)); }
  async search(words: string, max = 15): Promise<Msg[]> {
    const w = words.trim().slice(0, 100); if (!w) return this.list("in:inbox newer_than:14d", max);
    const uids = new Set(await this.use("INBOX", async c => (await c.search({ since: new Date(Date.now() - 730 * DAY), or: [{ subject: w }, { from: w }, { body: w }] }, { uid: true })) || [])); if (!uids.size) return [];
    // Older hits are not in the cache yet: fetch their heads the same way.
    const newest = [...uids].sort((a, b) => b - a).slice(0, max), near = await this.heads("in", 730, 400); return this.fill(near.filter(h => newest.includes(h.uid)).slice(0, max));
  }

  private mail(o: { to: string; subject: string; text: string; answers?: Head }) {
    const last = o.answers; return { from: this.a.name ? { name: this.a.name, address: this.a.address } : this.a.address, to: o.to, subject: o.subject, text: o.text, ...(last ? { inReplyTo: last.mid, references: [...new Set([...last.refs, last.mid])].slice(-20) } : {}) };
  }
  private async post(m: object, port: number) {
    const { smtp, address, password } = this.a, ip = this.local ? smtp.host : await publicAddress(smtp.host); if (!ip) throw Object.assign(new Error("no such server"), { code: "ECONNECTION" });
    const t = nodemailer.createTransport({ host: ip, port, secure: !this.local && port === 465, requireTLS: !this.local && port !== 465, ignoreTLS: this.local, tls: { servername: smtp.host }, auth: { user: address, pass: password }, connectionTimeout: 12_000, greetingTimeout: 10_000, socketTimeout: 30_000 } as any);
    try { return await t.sendMail(m); } finally { t.close(); }
  }
  /** Sends the answer into its conversation. When this server may not send mail, it goes into the owner's drafts and says so. */
  async reply(thread: string, to: string, body: string, subject: string): Promise<void> {
    const last = (await this.talk(thread).catch(() => [] as Head[])).filter(h => h.box === "in").at(-1), m = this.mail({ to, text: body, subject: /^\s*(?:re|aw|sv|antw):/i.test(subject) ? subject : `Re: ${subject}`, answers: last }), usual = this.a.smtp.port;
    let why: any; for (const port of this.local ? [usual] : [usual, usual === 465 ? 587 : 465]) {
      try { const r: any = await this.post(m, port); void this.file(r.messageId, m).catch(() => {}); return; }
      catch (e: any) { why = e; if (!/^(?:ETIMEDOUT|ECONNECTION|ECONNREFUSED|ESOCKET|ECONNRESET|ENETUNREACH|EDNS)$/.test(e?.code ?? "")) break; }
    }
    if (why?.code === "EAUTH") throw new MailTrouble("Your mail didn't accept the app password for sending. Make a new one and connect again.");
    if (/^(?:ETIMEDOUT|ECONNECTION|ECONNREFUSED|ESOCKET|ECONNRESET|ENETUNREACH|EDNS)$/.test(why?.code ?? "") && await this.draft(m)) throw new MailTrouble("This server isn't allowed to send mail itself, so the finished reply lies in the Drafts of your mail app. Send it from there.");
    throw new MailTrouble(`Your mail didn't take it${why?.responseCode ? ` (${why.responseCode})` : ""}.`);
  }
  private async raw(m: object): Promise<Buffer> { const r: any = await nodemailer.createTransport({ streamTransport: true, buffer: true, newline: "windows" } as any).sendMail(m); return r.message as Buffer; }
  private async draft(m: object): Promise<boolean> { const { drafts } = await this.folders(); if (!drafts) return false; const raw = await this.raw(m); return !!(await this.use(null, c => c.append(drafts, raw, ["\\Draft", "\\Seen"]))); }
  /** Some providers keep a copy of what was sent, others leave that to the program. */
  private async file(mid: string, m: object) {
    await new Promise(r => setTimeout(r, this.local ? 50 : 6000)); const { out } = await this.folders(); if (!out) return;
    const there = await this.use(out, async c => (await c.search({ header: { "message-id": mid } }, { uid: true })) || []); if (!there.length) { const raw = await this.raw({ ...m, messageId: mid }); await this.use(null, c => c.append(out, raw, ["\\Seen"])); }
  }
  /** Signs in once and looks whether mail can be sent from here. */
  async check(): Promise<{ sends: boolean }> {
    await this.folders(); await this.heads("in", 14, 5);
    for (const port of this.local ? [this.a.smtp.port] : [this.a.smtp.port, this.a.smtp.port === 465 ? 587 : 465]) {
      const { smtp, address, password } = this.a, ip = this.local ? smtp.host : await publicAddress(smtp.host); if (!ip) return { sends: false };
      const t = nodemailer.createTransport({ host: ip, port, secure: !this.local && port === 465, requireTLS: !this.local && port !== 465, ignoreTLS: this.local, tls: { servername: smtp.host }, auth: { user: address, pass: password }, connectionTimeout: 8000, greetingTimeout: 8000 } as any);
      try { await t.verify(); this.a.smtp.port = port; return { sends: true }; } catch { /* the next way */ } finally { t.close(); }
    }
    return { sends: false };
  }
}
