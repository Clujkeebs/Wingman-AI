// Any mailbox with an app password, against a real IMAP and SMTP server on this machine.
import { test, after } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
// @ts-ignore no types
import hoodiecrow from "hoodiecrow-imap";
import { SMTPServer } from "smtp-server";
import { openDb } from "../src/core/db.ts";
import { account, guide, Mailbox, MAILBOX, MailTrouble, wordsOf, type Account } from "../src/brain/mailbox.ts";
import { Wingman } from "../src/brain/wingman.ts";

process.env.WINGMAN_QUIET = "1"; process.env.WINGMAN_WARM = "0"; process.env.WINGMAN_TZ = "America/New_York";
for (const k of ["CLAUDE_CODE_OAUTH_TOKEN", "WINGMAN_CLAUDE_LOGIN", "OPENROUTER_API_KEY", "ANTHROPIC_API_KEY", "TACT_MCP_TOKEN", "WINGMAN_CODEX"]) delete process.env[k];
const closers: (() => void)[] = []; after(() => closers.forEach(c => c()));
const free = () => new Promise<number>(r => { const s = createServer().listen(0, "127.0.0.1", () => { const p = (s.address() as any).port; s.close(() => r(p)); }); });
const day = (n: number) => new Date(Date.now() - n * 86_400_000), when = (d: Date) => `${String(d.getUTCDate()).padStart(2, " ")}-${d.toUTCString().slice(8, 11)}-${d.getUTCFullYear()} ${d.toUTCString().slice(17, 25)} +0000`;
const mail = (o: { from: string; subject: string; id: string; at: Date; body: string; more?: string; to?: string }) => ({ raw: [`From: ${o.from}`, `To: ${o.to ?? "sam@aol.example"}`, `Subject: ${o.subject}`, `Message-ID: ${o.id}`, `Date: ${o.at.toUTCString()}`, ...(o.more ? [o.more] : []), ...(o.more?.includes("Content-Type") ? [] : ["Content-Type: text/plain; charset=utf-8"]), "", o.body].join("\r\n"), internaldate: when(o.at) });

async function servers(o: { smtp?: boolean } = {}) {
  const imap = await free(), sent: any[] = [];
  const box = hoodiecrow({ plugins: ["ID", "SPECIAL-USE", "UNSELECT"], users: { "sam@aol.example": { password: "apppass" } }, storage: { INBOX: { messages: [
    mail({ from: "Maria Lopez <maria@shop.example>", subject: "Order 1182", id: "<a1@shop>", at: day(2), body: "Has order 1182 shipped?" }),
    mail({ from: "Deals <deals@store.example>", subject: "50% off", id: "<b1@store>", at: day(1), body: "Buy now", more: "List-Unsubscribe: <https://store.example/u>" }),
    mail({ from: "Maria Lopez <maria@shop.example>", subject: "Re: Order 1182", id: "<a3@shop>", at: day(1), body: "", more: "References: <a1@shop> <a2@aol>\r\nIn-Reply-To: <a2@aol>\r\nContent-Type: multipart/alternative; boundary=x", }),
  ] }, "": { separator: "/", folders: { Sent: { "special-use": "\\Sent", messages: [mail({ from: "Sam <sam@aol.example>", to: "maria@shop.example", subject: "Re: Order 1182", id: "<a2@aol>", at: day(1.5), body: "Tomorrow, I promise.", more: "References: <a1@shop>\r\nIn-Reply-To: <a1@shop>\r\nContent-Type: text/plain" })] }, Drafts: { "special-use": "\\Drafts" } } } } });
  // The third mail only comes as a page.
  box.storage.INBOX.messages[2].raw = box.storage.INBOX.messages[2].raw.replace("multipart/alternative; boundary=x", "text/html; charset=utf-8").replace(/\r\n\r\n$/, "\r\n\r\n<html><style>p{color:red}</style><p>Thank you!</p><p>And do you gift&nbsp;wrap?</p></html>");
  await new Promise<void>(r => box.listen(imap, () => r())); closers.push(() => { try { box.server.close(); } catch { /* closed */ } });
  const smtp = await free(); if (o.smtp !== false) { const s = new SMTPServer({ authOptional: false, allowInsecureAuth: true, disabledCommands: ["STARTTLS"], onAuth: (a, _s, cb) => a.password === "apppass" ? cb(null, { user: a.username }) : cb(new Error("no")), onData: (stream, session, cb) => { const p: Buffer[] = []; stream.on("data", c => p.push(c)); stream.on("end", () => { sent.push({ to: session.envelope.rcptTo.map(x => x.address), raw: Buffer.concat(p).toString() }); cb(); }); } }); s.on("error", () => {}); await new Promise<void>(r => s.listen(smtp, "127.0.0.1", () => r())); closers.push(() => s.close(() => {})); }
  const a: Account = { address: "sam@aol.example", password: "apppass", imap: { host: "127.0.0.1", port: imap }, smtp: { host: "127.0.0.1", port: smtp } };
  return { box, a, sent };
}

test("reads what came in, puts both sides of a conversation together, and knows ads", async () => {
  const { a } = await servers(), m = new Mailbox(a, true); closers.push(() => m.close());
  assert.deepEqual(await m.check(), { sends: true });
  const all = await m.list("in:inbox newer_than:14d -category:promotions", 25); assert.deepEqual(all.map(x => [x.from, x.thread, x.labels.join()]), [["Maria Lopez <maria@shop.example>", "<a1@shop>", ""], ["Deals <deals@store.example>", "<b1@store>", "bulk"], ["Maria Lopez <maria@shop.example>", "<a1@shop>", ""]]);
  assert.equal(all[0]!.text, "Thank you!\n\nAnd do you gift wrap?"); assert.equal(all[2]!.text, "Has order 1182 shipped?");
  assert.deepEqual((await m.thread("<a1@shop>")).map(x => x.id), ["<a1@shop>", "<a2@aol>", "<a3@shop>"]); assert.deepEqual((await m.list("in:sent newer_than:180d", 20)).map(x => x.text), ["Tomorrow, I promise."]);
  assert.deepEqual((await m.search("1182")).map(x => x.id), ["<a3@shop>", "<a1@shop>"]);
});

test("a reply goes out in its conversation and is kept under Sent; without a way to send it waits in Drafts and that is said", async () => {
  const { a, sent, box } = await servers(), m = new Mailbox(a, true); closers.push(() => m.close());
  await m.reply("<a1@shop>", "maria@shop.example", "Yes, no extra cost.", "Re: Order 1182"); assert.equal(sent.length, 1); assert.deepEqual(sent[0].to, ["maria@shop.example"]); assert.match(sent[0].raw, /In-Reply-To: <a3@shop>/i); assert.match(sent[0].raw.replace(/\r\n\s+/g, " "), /References: <a1@shop> <a2@aol> <a3@shop>/i); assert.match(sent[0].raw, /Subject: Re: Order 1182/); assert.match(sent[0].raw, /Yes, no extra cost\./);
  for (let i = 0; i < 40 && box.getMailbox("Sent").messages.length < 2; i++) await new Promise(r => setTimeout(r, 25)); assert.equal(box.getMailbox("Sent").messages.length, 2);
  const shut = await servers({ smtp: false }), n = new Mailbox(shut.a, true); closers.push(() => n.close()); assert.deepEqual(await n.check(), { sends: false });
  await assert.rejects(n.reply("<a1@shop>", "maria@shop.example", "Yes.", "Order 1182"), (e: any) => e instanceof MailTrouble && /lies in the Drafts/.test(e.plain)); assert.equal(shut.box.getMailbox("Drafts").messages.length, 1); assert.match(String(shut.box.getMailbox("Drafts").messages[0].raw), /Re: Order 1182/);
});

test("a wrong app password is said in words, and nothing is kept", async () => {
  const { a } = await servers(), m = new Mailbox({ ...a, password: "wrong" }, true); await assert.rejects(m.check(), /didn't accept the app password/);
  const dir = mkdtempSync(join(tmpdir(), "wm-box-")), w = new Wingman({ dataDir: dir, db: openDb(join(dir, "w.db")) });
  await assert.rejects(w.linkMailbox({ address: "sam@mail.invalid", password: "x" }), /no mail server called imap\.mail\.invalid/); assert.equal(w.mailbox, null); assert.equal((await w.services()).find(s => s.id === "mailbox")!.state, "available");
  // A server typed by hand can't point into the network Wingman runs in.
  for (const imap of ["127.0.0.1", "localhost", "169.254.169.254", "10.0.0.5:993"]) await assert.rejects(w.linkMailbox({ address: "sam@mail.example", password: "x", imap }), /no mail server/, imap);
});

test("the mail room answers from it, and the password stays inside", async () => {
  const { a, sent } = await servers(), dir = mkdtempSync(join(tmpdir(), "wm-box2-")), w = new Wingman({ dataDir: dir, db: openDb(join(dir, "w.db")) }); w.notices.setQuiet("off");
  const m = new Mailbox(a, true); closers.push(() => m.close()); w.mailbox = m; w.mail.think = async (_w: any, system: string) => /how somebody|write exactly like/.test(system) ? "Short." : JSON.stringify({ state: "reply", summary: "Asks if you gift wrap.", draft: "Hey Maria, yes, no extra cost. Sam", sure: "high", ask: "", owed: [] });
  assert.equal(w.mail.linked, true); assert.equal(await w.mail.check(), 1); const open = w.mail.view().mails; assert.deepEqual(open.map(x => [x.who, x.to, x.draft]), [["Maria Lopez", "maria@shop.example", "Hey Maria, yes, no extra cost. Sam"]]);
  w.mail.hold = 5; w.mail.send(open[0]!.thread); for (let i = 0; i < 80 && !sent.length; i++) await new Promise(r => setTimeout(r, 25)); assert.match(sent[0].raw, /no extra cost/);
  const row = (await w.services()).find(s => s.id === "mailbox")!; assert.deepEqual([row.state, row.who], ["connected", "sam@aol.example"]); assert.doesNotMatch(JSON.stringify([row, w.mail.view()]), /apppass/);
  await w.disconnect("mailbox"); assert.equal(w.mail.linked, false); assert.equal(w.mail.view().mails.length, 0);
});

test("each provider's own page is named; Microsoft is not promised; gaps in an app password don't matter", () => {
  assert.deepEqual([guide("x@aol.com").name, guide("x@yahoo.co.uk").imap, guide("x@me.com").smtp], ["AOL", "imap.mail.yahoo.com", "smtp.mail.me.com"]); assert.match(guide("x@hotmail.com").no!, /Connect Outlook/); assert.throws(() => account({ address: "x@live.com", password: "a" }), /Microsoft/); assert.equal(guide("x@studio.example").known, false);
  assert.equal(account({ address: "X@Gmail.com", password: "abcd efgh ijkl mnop" }).password, "abcdefghijklmnop"); assert.deepEqual(account({ address: "x@studio.example", password: " p w ", imap: "mail.studio.example:1993" }).imap, { host: "mail.studio.example", port: 1993 }); assert.throws(() => account({ address: "nope", password: "a" }), /isn't a mail address/);
  // For an address of a known provider the server is ours to say, whatever was sent along.
  assert.equal(account({ address: "x@aol.com", password: "a", imap: "evil.example" }).imap.host, "imap.aol.com");
  for (const s of ["AOL", "my yahoo mail", "icloud mail"]) assert.match(s, MAILBOX); assert.doesNotMatch("gmail", MAILBOX);
  assert.equal(wordsOf("a &lt;b&gt; &#8364;5 &amp;lt;<br>c<!-- x --><script>evil()</script>d"), "a <b> €5 &lt;\ncd"); const t0 = Date.now(); wordsOf("<div>".repeat(200_000)); wordsOf("<".repeat(300_000)); assert.ok(Date.now() - t0 < 2000);
});
