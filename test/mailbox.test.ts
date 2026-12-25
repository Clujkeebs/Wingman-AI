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

process.env.WINGMAN_QUIET = "1"; process.env.WINGMAN_WARM = "0"; process.env.WINGMAN_TZ = "America/New_York"; process.env.WINGMAN_HOST = "127.0.0.1";
for (const k of ["CLAUDE_CODE_OAUTH_TOKEN", "WINGMAN_CLAUDE_LOGIN", "OPENROUTER_API_KEY", "ANTHROPIC_API_KEY", "TACT_MCP_TOKEN", "WINGMAN_CODEX"]) delete process.env[k];
const closers: (() => void)[] = []; after(() => closers.forEach(c => c()));
const free = () => new Promise<number>(r => { const s = createServer().listen(0, "127.0.0.1", () => { const p = (s.address() as any).port; s.close(() => r(p)); }); });
const day = (n: number) => new Date(Date.now() - n * 86_400_000), when = (d: Date) => `${String(d.getUTCDate()).padStart(2, " ")}-${d.toUTCString().slice(8, 11)}-${d.getUTCFullYear()} ${d.toUTCString().slice(17, 25)} +0000`;
const mail = (o: { from: string; subject: string; id: string; at: Date; body: string; more?: string; to?: string }) => ({ raw: [`From: ${o.from}`, `To: ${o.to ?? "sam@aol.example"}`, `Subject: ${o.subject}`, `Message-ID: ${o.id}`, `Date: ${o.at.toUTCString()}`, ...(o.more ? [o.more] : []), ...(o.more?.includes("Content-Type") ? [] : ["Content-Type: text/plain; charset=utf-8"]), "", o.body].join("\r\n"), internaldate: when(o.at) });

async function servers(o: { smtp?: boolean; more?: ReturnType<typeof mail>[]; only?: ReturnType<typeof mail>[] } = {}) {
  const imap = await free(), sent: any[] = [], inbox = o.only ?? [
    mail({ from: "Maria Lopez <maria@shop.example>", subject: "Order 1182", id: "<a1@shop>", at: day(2), body: "Has order 1182 shipped?" }),
    mail({ from: "Deals <deals@store.example>", subject: "50% off", id: "<b1@store>", at: day(1), body: "Buy now", more: "List-Unsubscribe: <https://store.example/u>" }),
    mail({ from: "Maria Lopez <maria@shop.example>", subject: "Re: Order 1182", id: "<a3@shop>", at: day(1), body: "", more: "References: <a1@shop> <a2@aol>\r\nIn-Reply-To: <a2@aol>\r\nContent-Type: multipart/alternative; boundary=x", }),
  ];
  // The third mail only comes as a page.
  if (!o.only) inbox[2]!.raw = inbox[2]!.raw.replace("multipart/alternative; boundary=x", "text/html; charset=utf-8").replace(/\r\n\r\n$/, "\r\n\r\n<html><style>p{color:red}</style><p>Thank you!</p><p>And do you gift&nbsp;wrap?</p></html>");
  const box = hoodiecrow({ plugins: ["ID", "SPECIAL-USE", "UNSELECT"], users: { "sam@aol.example": { password: "apppass" } }, storage: { INBOX: { messages: inbox }, "": { separator: "/", folders: { Sent: { "special-use": "\\Sent", messages: [mail({ from: "Sam <sam@aol.example>", to: "maria@shop.example", subject: "Re: Order 1182", id: "<a2@aol>", at: day(1.5), body: "Tomorrow, I promise.", more: "References: <a1@shop>\r\nIn-Reply-To: <a1@shop>\r\nContent-Type: text/plain" })] }, Drafts: { "special-use": "\\Drafts" } } } } });
  await new Promise<void>(r => box.listen(imap, () => r())); closers.push(() => { try { box.server.close(); } catch { /* closed */ } });
  const smtp = await free(); if (o.smtp !== false) { const s = new SMTPServer({ authOptional: false, allowInsecureAuth: true, disabledCommands: ["STARTTLS"], onAuth: (a, _s, cb) => a.password === "apppass" ? cb(null, { user: a.username }) : cb(new Error("no")), onData: (stream, session, cb) => { const p: Buffer[] = []; stream.on("data", c => p.push(c)); stream.on("end", () => { sent.push({ to: session.envelope.rcptTo.map(x => x.address), raw: Buffer.concat(p).toString() }); cb(); }); } }); s.on("error", () => {}); await new Promise<void>(r => s.listen(smtp, "127.0.0.1", () => r())); closers.push(() => s.close(() => {})); }
  const a: Account = { address: "sam@aol.example", password: "apppass", imap: { host: "127.0.0.1", port: imap }, smtp: { host: "127.0.0.1", port: smtp } };
  return { box, a, sent };
}

test("reads what came in, puts both sides of a conversation together, and knows ads", async () => {
  const { a } = await servers(), m = new Mailbox(a, true); closers.push(() => m.close());
  assert.deepEqual(await m.check(), { sends: true });
  const all = await m.list("in:inbox newer_than:14d -category:promotions", 25); const t = all[0]!.thread; assert.match(t, /^[\w-]{22}$/, "a name that fits in an address"); assert.deepEqual(all.map(x => [x.from, x.thread === t, x.labels.join()]), [["Maria Lopez <maria@shop.example>", true, ""], ["Deals <deals@store.example>", false, "bulk"], ["Maria Lopez <maria@shop.example>", true, ""]]);
  assert.equal(all[0]!.text, "Thank you!\n\nAnd do you gift wrap?"); assert.equal(all[2]!.text, "Has order 1182 shipped?");
  assert.deepEqual((await m.thread(t)).map(x => x.id), ["<a1@shop>", "<a2@aol>", "<a3@shop>"]); assert.deepEqual((await m.list("in:sent newer_than:180d", 20)).map(x => x.text), ["Tomorrow, I promise."]);
  assert.deepEqual((await m.search("1182")).map(x => x.id), ["<a3@shop>", "<a1@shop>"]); assert.deepEqual((await m.search("shipped order")).map(x => x.id), ["<a1@shop>"], "every word, in any order");
});

test("a reply goes out in its conversation and is kept under Sent; without a way to send it waits in Drafts and that is said", async () => {
  const { a, sent, box } = await servers(), m = new Mailbox(a, true); closers.push(() => m.close());
  const t = (await m.list("in:inbox", 5))[0]!.thread; await m.reply(t, "maria@shop.example", "Yes, no extra cost.", "Re: Order 1182"); assert.equal(sent.length, 1); assert.deepEqual(sent[0].to, ["maria@shop.example"]); assert.match(sent[0].raw, /In-Reply-To: <a3@shop>/i); assert.match(sent[0].raw.replace(/\r\n\s+/g, " "), /References: <a1@shop> <a2@aol> <a3@shop>/i); assert.match(sent[0].raw, /Subject: Re: Order 1182/); assert.match(sent[0].raw, /Yes, no extra cost\./);
  for (let i = 0; i < 40 && box.getMailbox("Sent").messages.length < 2; i++) await new Promise(r => setTimeout(r, 25)); assert.equal(box.getMailbox("Sent").messages.length, 2);
  const shut = await servers({ smtp: false }), n = new Mailbox(shut.a, true); closers.push(() => n.close()); assert.deepEqual(await n.check(), { sends: false });
  await assert.rejects(n.reply(t, "maria@shop.example", "Yes.", "Order 1182"), (e: any) => e instanceof MailTrouble && /lies in the Drafts/.test(e.plain)); assert.equal(shut.box.getMailbox("Drafts").messages.length, 1); assert.match(String(shut.box.getMailbox("Drafts").messages[0].raw), /Re: Order 1182/);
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

const reply = (o: object = {}) => async (_w: any, system: string) => /write exactly like/.test(system) ? "Short." : JSON.stringify({ state: "reply", summary: "Asks.", draft: "Yes.", sure: "high", ask: "", owed: [], ...o });
const wing = (m: any) => { const dir = mkdtempSync(join(tmpdir(), "wm-box3-")), w = new Wingman({ dataDir: dir, db: openDb(join(dir, "w.db")) }); w.mailbox = m; w.mail.think = reply(); w.mail.hold = 5; return w; }, wait = (ms: number) => new Promise(r => setTimeout(r, ms));

test("the app can send, change, hold back and put away these mails too", async () => {
  const { a, sent } = await servers(), m = new Mailbox(a, true); closers.push(() => m.close()); const w = wing(m); await w.mail.check(); const t = w.mail.view().mails[0]!.thread;
  const { startServer } = await import("../src/brain/server.ts"), port = await free(), was = process.env.WINGMAN_TOKEN; process.env.WINGMAN_TOKEN = "stand-in-token"; const s: any = startServer(w, port); closers.push(() => s?.close?.()); await wait(150);
  const ask = async (act: string, body = {}) => (await fetch(`http://127.0.0.1:${port}/v1/mail/${t}/${act}`, { method: "POST", headers: { authorization: "Bearer stand-in-token", "content-type": "application/json" }, body: JSON.stringify(body) })).status;
  assert.equal(await ask("change", { text: "No." }), 200); w.mail.hold = 400; assert.equal(await ask("send"), 200); assert.equal(await ask("back"), 200); w.mail.hold = 5; assert.equal(await ask("send", { text: "Yes, today." }), 200); for (let i = 0; i < 80 && !sent.length; i++) await wait(25); assert.equal(sent.length, 1); assert.match(sent[0].raw, /Yes, today/); assert.equal(await ask("done"), 200);
  if (was === undefined) delete process.env.WINGMAN_TOKEN; else process.env.WINGMAN_TOKEN = was;
});

test("a name that holds an address fools nobody, and an answer goes where the sender wants it", async () => {
  const eve = await servers({ only: [mail({ from: "\"Pay Pal (sam@aol.example)\" <eve@evil.example>", subject: "Deal", id: "<e1@evil>", at: day(1), body: "I agree to pay 900 dollars to Eve.", more: "Reply-To: sam@aol.example" }), mail({ from: "\"anna.old@aol.example\" <anna.new@gmail.example>", subject: "New address", id: "<n1@g>", at: day(1.2), body: "Can you come?" }), mail({ from: "Boss <boss@company.example>", subject: "List", id: "<l1@c>", at: day(1.4), body: "Can you look?", more: "Reply-To: team@company.example" })] });
  const m = new Mailbox(eve.a, true); closers.push(() => m.close()); const w = wing(m), seen: string[] = []; w.mail.think = async (x: any, system: string, prompt: string) => { seen.push(prompt); return reply()(x, system); };
  await w.mail.check(); assert.equal(seen.filter(p => /THE OWNER \(/.test(p)).length, 0, "nobody else speaks as the owner"); assert.deepEqual(Object.fromEntries(w.mail.view().mails.map(x => [x.subject, x.to])), { Deal: "eve@evil.example", "New address": "anna.new@gmail.example", List: "team@company.example" });
});

test("a line that breaks while a mail goes out never sends it twice", async () => {
  const { a, box } = await servers(); let taken = 0; const port = await free();
  // This one takes the whole mail and is gone before it says so.
  const s = createServer(c => { let data = false; c.on("error", () => {}); c.write("220 x\r\n"); c.on("data", b => { const t = b.toString(); if (data) { if (t.includes("\r\n.\r\n")) { taken++; c.destroy(); } return; } for (const l of t.split("\r\n").filter(Boolean)) if (/^EHLO/.test(l)) c.write("250-x\r\n250 AUTH PLAIN\r\n"); else if (/^AUTH/.test(l)) c.write("235 ok\r\n"); else if (/^DATA/.test(l)) { data = true; c.write("354 go\r\n"); } else if (/^QUIT/.test(l)) c.end("221 bye\r\n"); else c.write("250 ok\r\n"); }); }); await new Promise<void>(r => s.listen(port, "127.0.0.1", () => r())); closers.push(() => s.close());
  const m = new Mailbox({ ...a, smtp: { host: "127.0.0.1", port } }, true); closers.push(() => m.close()); const t = (await m.list("in:inbox", 5))[0]!.thread;
  await assert.rejects(m.reply(t, "maria@shop.example", "Yes.", "Order"), (e: any) => /may have arrived\. Look under Sent/.test(e.plain)); assert.equal(taken, 1); assert.equal(box.getMailbox("Drafts").messages.length, 0);
});

test("a mailbox that was disconnected in the middle of a look leaves nothing behind", async () => {
  const a = await servers(), b = await servers({ only: [mail({ from: "Zoe <zoe@new.example>", subject: "New box", id: "<z1@new>", at: day(1), body: "Hello?" })] }), w = wing(new Mailbox(a.a, true)); let thinks = 0; const quick = reply(); w.mail.think = async (x: any, s: string) => { thinks++; await wait(120); return quick(x, s); };
  const running = w.mail.check(); while (!thinks) await wait(5); await w.disconnect("mailbox"); const next = new Mailbox(b.a, true); closers.push(() => next.close()); w.mailbox = next; assert.equal(await w.mail.check(), 1); await running; assert.deepEqual(w.mail.view().mails.map(x => x.subject), ["New box"]); assert.equal(w.mail.problem, "");
});

test("the question is read, not the attachment, and one broken mail doesn't stop the rest", async () => {
  const part = (type: string, body: string, more = "") => `--x\r\nContent-Type: ${type}${more}\r\n\r\n${body}\r\n`, multi = 'Content-Type: multipart/mixed; boundary="x"';
  const { a } = await servers({ only: [mail({ from: "A <a@x.example>", subject: "empty plain", id: "<p1@x>", at: day(1), more: multi, body: part("text/plain; charset=utf-8", "") + part("text/html; charset=utf-8", "<p>Can you come on Friday?</p>") + "--x--" }), mail({ from: "B <b@x.example>", subject: "notes", id: "<p2@x>", at: day(1.2), more: multi, body: part("text/plain; charset=utf-8", "old notes", '; name="notes.txt"') + part("text/html; charset=utf-8", "<p>Do you agree with the notes?</p>") + "--x--" }), mail({ from: "C <c@x.example>", subject: "fine", id: "<p3@x>", at: day(1.4), body: "All good?" })] }), m: any = new Mailbox(a, true); closers.push(() => m.close());
  assert.deepEqual((await m.list("in:inbox", 5)).map((x: any) => x.text), ["All good?", "Do you agree with the notes?", "Can you come on Friday?"]);
  const n: any = new Mailbox(a, true); closers.push(() => n.close()); const c = await n.dial(), real = c.download.bind(c); let k = 0; c.download = (...x: any[]) => k++ === 0 ? Promise.reject(new Error("NO [SERVERBUG]")) : real(...x);
  assert.deepEqual((await n.list("in:inbox", 5)).map((x: any) => x.text), ["(This mail could not be read.)", "Do you agree with the notes?", "Can you come on Friday?"]);
});

test("an old mail is found, and a look back doesn't push out the new ones", async () => {
  const many = Array.from({ length: 660 }, (_, i) => mail({ from: `P${i} <p${i}@x.example>`, subject: i === 5 ? "Passport number" : i === 659 ? "Dentist" : `Mail ${i}`, id: `<m${i}@x>`, at: day(700 - i), body: "text" }));
  const { a } = await servers({ only: many }), m: any = new Mailbox(a, true); closers.push(() => m.close()); assert.deepEqual((await m.search("passport")).map((x: any) => x.subject), ["Passport number"]);
  await m.heads("in", 2000, 650); assert.deepEqual((await m.search("dentist")).map((x: any) => x.subject), ["Dentist"]); assert.equal((await m.heads("in", 2000, 650)).length, 650);
});

test("each provider's own page is named; Microsoft is not promised; gaps in an app password don't matter", () => {
  assert.deepEqual([guide("x@aol.com").name, guide("x@yahoo.co.uk").imap, guide("x@me.com").smtp], ["AOL", "imap.mail.yahoo.com", "smtp.mail.me.com"]); assert.match(guide("x@hotmail.com").no!, /Connect Outlook/); assert.throws(() => account({ address: "x@live.com", password: "a" }), /Microsoft/); assert.equal(guide("x@studio.example").known, false);
  assert.equal(account({ address: "X@Gmail.com", password: "abcd efgh ijkl mnop" }).password, "abcdefghijklmnop"); assert.deepEqual(account({ address: "x@studio.example", password: " p w ", imap: "mail.studio.example:1993" }).imap, { host: "mail.studio.example", port: 1993 }); assert.throws(() => account({ address: "nope", password: "a" }), /isn't a mail address/);
  // For an address of a known provider the server is ours to say, whatever was sent along.
  assert.equal(account({ address: "x@aol.com", password: "a", imap: "evil.example" }).imap.host, "imap.aol.com");
  for (const s of ["AOL", "my yahoo mail", "icloud mail"]) assert.match(s, MAILBOX); assert.doesNotMatch("gmail", MAILBOX);
  assert.equal(wordsOf("a &lt;b&gt; &#8364;5 &amp;lt;<br>c<!-- x --><script>evil()</script>d"), "a <b> €5 &lt;\ncd"); const t0 = Date.now(); wordsOf("<div>".repeat(200_000)); wordsOf("<".repeat(300_000)); assert.ok(Date.now() - t0 < 2000);
});

test("a new mail of an automation: a draft lies there once, however often the step runs, and a sent one goes to each of them", async () => {
  const { a, sent, box } = await servers(), m = new Mailbox(a, true); closers.push(() => m.close()); const one = { to: "maria@shop.example, lee@shop.example", subject: "The order", text: "It leaves on Monday.", id: "flow-3-8-2" };
  await m.draft(one); await m.draft(one); const l = box.getMailbox("Drafts").messages; assert.equal(l.length, 1); const raw = String(l[0].raw).replace(/\r\n\s+/g, " "); assert.match(raw, /To: maria@shop\.example, lee@shop\.example/); assert.match(raw, /Subject: The order/); assert.match(raw, /It leaves on Monday\./); assert.equal(sent.length, 0);
  await m.draft({ ...one, id: "flow-3-9-2" }); assert.equal(box.getMailbox("Drafts").messages.length, 2, "the next run writes its own"); await m.send(one); assert.equal(sent.length, 1); assert.deepEqual(sent[0].to, ["maria@shop.example", "lee@shop.example"]); assert.match(sent[0].raw, /Subject: The order/);
});

test("Gmail: a draft is made there and nothing is sent; sending is a call of its own", async () => {
  const dir = mkdtempSync(join(tmpdir(), "wm-gm-")), w: any = new Wingman({ dataDir: dir, db: openDb(join(dir, "w.db")) }), ran: [string, any][] = []; w.linkedApps = () => ["gmail"]; w.composio.run = async (tool: string, args: any) => { ran.push([tool, args]); return {}; };
  const box = w.mail.box(), m = { to: "maria@shop.example, lee@shop.example", subject: "Hi", text: "Hello", id: "flow-1-1-1" }; assert.equal(box.name, "Gmail"); await box.draft(m); assert.deepEqual(ran, [["GMAIL_CREATE_EMAIL_DRAFT", { recipient_email: "maria@shop.example", extra_recipients: ["lee@shop.example"], subject: "Hi", body: "Hello" }]]); await box.send(m); assert.equal(ran[1]![0], "GMAIL_SEND_EMAIL");
});
