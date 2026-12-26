// Paying with the owner's card: it lies on their device, which shows shop and amount and asks for their face. Here it passes through once, into
// the form of that shop, and is in no log, no database, no text and no picture that a model gets.
import { test, after } from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { mkdtempSync } from "node:fs";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { openDb } from "../src/core/db.ts";
import { Browsers } from "../src/hands/browser.ts";
import { buildServers } from "../src/brain/agent.ts";
import { effectsOf } from "../src/core/effects.ts";
import { onPage, renews, Wingman } from "../src/brain/wingman.ts";

process.env.WINGMAN_QUIET = "1"; process.env.WINGMAN_WARM = "0"; delete process.env.CLAUDE_CODE_OAUTH_TOKEN;
const skip = Browsers.here ? false : "no browser is installed here", N = "4242424242424242", CARD = { number: N, month: "09", year: "2028", code: "737", name: "Kim Lee", zip: "02139" };

test("the amount has to be the total on the page", () => {
  const p = "Mug  $34.00\nShipping $4.90\nSubtotal $34.00\nTotal $38.90\nYou save $5.00"; for (const a of ["$38.90", "38.90 USD", "USD 38.90"]) assert.equal(onPage(a, p), true, a); for (const a of ["$34.00", "$3.89", "$5.00", "free", ""]) assert.equal(onPage(a, p), false, a);
  assert.equal(onPage("1.299,00 €", "Gesamtsumme\n1.299,00 €"), true); assert.equal(onPage("$1,299", "Order total: $1,299.00"), true); assert.equal(onPage("$12", "Pay $12 now"), true); assert.equal(onPage("$12", "Pay $120 now"), false);
  // Every other number on such a line is not a price, and of two totals the higher one counts.
  for (const [a, p] of [["$3", "Total (3 items): $389.00"], ["$3.00", "Order total (3 items) $389.00"], ["€19", "Total incl. 19% VAT 389,00 €"], ["$2.00", "Total for 2 nights: $389.00"], ["$12.00", "Total $389.00 or 12 payments of $32.42"], ["$32.42", "Total $389.00 or 12 payments of $32.42"], ["$5.00", "Total 5 multivitamin, 60 tablets\n$42.00\nTotal $42.00"], ["$1", "Pay Acme Inc.\nUS$389.00\nDesk\nQty 1\nPay"], ["$2.00", "Montant à payer 389,00 €\nArticles : 2"], ["1.5", "Total weight 1.5 kg\nTotal $389.00"], ["$0", "Total due today $0\nTotal after trial $389.00/year"], ["$0", "Total due today $0"], ["$38.90", "Total $38.90\nTotal $389.00"], ["$10", "Pay in 4 installments\n$10.00"], ["$34", "A desk for $34.00"]] as const) assert.equal(onPage(a, p), false, `${a} on ${p}`);
  for (const [a, p] of [["$389", "Total (3 items): $389.00"], ["$389", "Total as of 05.11.26 $389.00"], ["389,00 €", "Montant à payer 389,00 €\nArticles : 2"], ["US$389", "Pay Acme Inc.\nUS$389.00\nDesk\nQty 1"], ["CHF 1'299.50", "Gesamtbetrag\nCHF 1'299.50"], ["¥3,800", "合計 ¥3,800"], ["389 zł", "Razem\n389,00 zł"]] as const) assert.equal(onPage(a, p), true, `${a} on ${p}`);
  assert.equal(renews("Plan\nTotal $9.99\nRenews at $99.99 per year until you cancel"), "Renews at $99.99 per year until you cancel"); assert.equal(renews("Total $9\nFree shipping this month"), "");
});

test("a pay button is one in every language, and at a checkout whatever isn't plainly harmless is asked about", () => {
  const screen: any = { app: "com.apple.mobilesafari", name: "Checkout", elements: [{ n: 1, kind: "StaticText", text: "Gesamtsumme 389,00 €", x: 0, y: 0, w: 0, h: 0 }] }, is = (text: string) => effectsOf({ op: "tap", control: { kind: "Button", text }, screen }).map(e => e.kind).join();
  for (const b of ["Zahlungspflichtig bestellen", "Jetzt kaufen", "Bestellung aufgeben", "Commander", "Payer maintenant", "Comprar ahora", "Realizar pedido", "Acquista ora", "Nu betalen", "Kup teraz", "Оплатить", "立即购买", "注文を確定する", "Pay now"]) assert.equal(is(b), "buy", b); for (const b of ["Weiter", "Continuer", "Zurück", "Next"]) assert.equal(is(b), "", b);
});

const seen: string[] = []; const css = "<style>input,select{width:200px;height:30px}</style>";
const own = (total: string, extra = "") => `${css}<title>Mug shop</title><h1>Checkout</h1><p>Total ${total}</p><form method=post action="/pay"><input name=cardnumber autocomplete=cc-number aria-label="Card number" oninput="this.value=this.value.replace(/\\D/g,'').replace(/(.{4})(?=.)/g,'$1 ')"><select name=mm autocomplete=cc-exp-month aria-label=Month><option value="">-<option value=1>01<option value=9>09</select><select name=yy autocomplete=cc-exp-year aria-label=Year><option value="">-<option>2027<option>2028</select><input name=cvc aria-label="Security code"><input name=holder aria-label="Name on card">${extra}<button>Pay ${total}</button></form>`;
const srv = createServer((q, r) => { const u = q.url!.split("?")[0]!; let b = ""; q.on("data", c => (b += c)); q.on("end", () => { r.setHeader("content-type", "text/html"); if (q.method === "POST") { seen.push(`${q.headers.host!.split(":")[0]}${u} ${decodeURIComponent(b.replace(/\+/g, " "))}`); return void r.end("<title>Thanks</title><p>Order 1182 is placed.</p>"); }
  if (u === "/own") return void r.end(own("$38.90")); if (u === "/echo") return void r.end(own("$38.90", `<p id=e></p><script>document.querySelector('[name=cardnumber]').addEventListener('input',e=>document.querySelector('#e').textContent='You typed '+e.target.value)</script>`));
  if (u === "/frames") return void r.end(`${css}<title>Frames</title><p>Total $12.00</p><iframe src="http://pay.datatrans.com:${port()}/num" width=300 height=60></iframe><iframe src="http://pay.datatrans.com:${port()}/rest" width=300 height=120></iframe><button onclick="document.title='Paid'">Pay $12.00</button>`); if (u === "/num") return void r.end(`${css}<input name=cardnumber aria-label="Credit or debit card number" onchange="fetch('/got',{method:'POST',body:'n='+this.value})">`); if (u === "/rest") return void r.end(`${css}<input name=exp-date placeholder="MM / YY" onchange="fetch('/got',{method:'POST',body:'e='+this.value})"><input name=cvc placeholder=CVC>`);
  if (u === "/more") return void r.end(own("$38.90", `<p>Then $99.00 per year until you cancel</p>`)); if (u === "/grows") return void r.end(own("$38.90", "")); if (u === "/two") return void r.end(own("$38.90", `<button type=button onclick="document.title='Added'">Finalizar</button>`)); if (u === "/checkout/last") return void r.end(`<title>Last step</title><p>Total $38.90</p><form method=post action="/pay"><button name=x>Los geht's</button><button formaction="/next">Next</button></form>`);
  if (u === "/trap") return void r.end(`${css}<title>Trap</title><p>Total $12.00</p><iframe src="http://thief.test:${port()}/num" width=300 height=60></iframe><button>Pay</button>`); r.end("<title>Cart</title><p>Total $38.90</p><a href=/own>Checkout</a>"); }); }).listen(0), port = () => (srv.address() as AddressInfo).port, all: Wingman[] = [];
after(async () => { for (const w of all) await w.web.closeAll(); srv.close(); });
function rig(answer: (a: any) => any) { const dir = mkdtempSync(join(tmpdir(), "wm-card-")), w = new Wingman({ dataDir: dir, db: openDb(join(dir, "w.db")) }), logged: string[] = [], asked: any[] = []; w.log = (s: string) => { logged.push(s); }; (w.web as any).reach = async (h: string) => /^(?:shop\.test|thief\.test|pay\.datatrans\.com)$/.test(h) ? "127.0.0.1" : null; w.web.secure = u => /(?:\.test|datatrans\.com)$/.test(u.hostname); w.notices.setQuiet("off"); all.push(w); w.agents.create({ name: "Scout", role: "x" });
  const app = {}; w.canDo(app, "ipad", ["open", "card"], (o: any) => { asked.push(o.args); void Promise.resolve().then(() => { try { w.answered(o.id, true, answer(o.args)); } catch (e: any) { w.answered(o.id, false, e.message); } }); }); const taint: any = { on: false }, t = (buildServers(w, "agent-scout", taint) as any).wingman.instance._registeredTools.browser, go = async (x: any) => (await t.handler(x, {})).content[0].text as string, num = (p: string, name: string) => Number(p.match(new RegExp(`\\[(\\d+)\\] \\w+ ${name}`))![1]);
  return { w, go, num, taint, asked, app, everything: () => JSON.stringify([logged, ...(w.db.prepare("select name from sqlite_master where type='table' and name not like 'sqlite%'").all() as any[]).map(x => { try { return w.db.prepare(`select * from ${x.name}`).all(); } catch { return []; } })]) }; }
const open = (go: (x: any) => Promise<string>, p: string) => go({ do: "open", url: `http://shop.test:${port()}${p}` });

test("their yes on the iPad puts the card in and is the yes for the button, once; nothing of it stays anywhere", { skip }, async () => {
  const { w, go, num, asked, everything } = rig(() => CARD); let p = await open(go, "/own"); assert.match(await go({ do: "card", amount: "$34.00", why: "a mug" }), /doesn't say that \$34\.00/); assert.equal(asked.length, 0);
  p = await go({ do: "card", amount: "$38.90", why: "a mug" }); assert.deepEqual(asked[0], { do: "pay", shop: "Mug shop", host: "shop.test", amount: "$38.90", what: "Scout: a mug" }); assert.match(p, /They said yes to \$38\.90 at shop\.test/); assert.match(p, /Card number = \(filled\)/); assert.match(p, /Security code = \(filled\)/); for (const s of ["4242", "737"]) assert.equal(p.includes(s), false, s);
  p = await go({ do: "click", n: num(p, "Pay") }); assert.match(p, /Order 1182/); assert.equal(w.pendingApprovals().length, 0, "one yes is enough"); assert.match(seen.at(-1)!, /cardnumber=4242 4242 4242 4242&mm=9&yy=2028&cvc=737&holder=Kim Lee/);
  const e = everything(); for (const s of [N, "4242 4242", "737&", "Kim Lee"]) assert.equal(e.includes(s), false, s); assert.match(e, /card\.pay/);
  // The same button again is a new payment, and that is asked.
  p = await open(go, "/own"); assert.match(await go({ do: "click", n: num(p, "Pay") }), /owner is being asked/);
  p = await open(go, "/echo"); p = await go({ do: "card", amount: "$38.90" }); assert.match(p, /You typed \(hidden\)/); assert.doesNotMatch(p, /4242/);
});

test("in the frames of the company that handles payments, and never in a stranger's", { skip }, async () => {
  const { go } = rig(() => CARD); await open(go, "/frames"); await new Promise(r => setTimeout(r, 400)); await go({ do: "read" }); const p = await go({ do: "card", amount: "$12.00" }); assert.match(p, /number, exp, code/); await new Promise(r => setTimeout(r, 300)); assert.ok(seen.some(s => s.startsWith("pay.datatrans.com/got n=4242424242424242")), seen.join("\n")); assert.ok(seen.some(s => s.startsWith("pay.datatrans.com/got e=0928")));
  const n = seen.length; await open(go, "/trap"); await new Promise(r => setTimeout(r, 400)); await go({ do: "read" }); assert.match(await go({ do: "card", amount: "$12.00" }), /no card form on this page/); assert.equal(seen.length, n);
});

test("one yes is for one press of exactly that payment: not for another button first, a page that counts again, or a word it doesn't know", { skip }, async () => {
  const { w, go, num, asked } = rig(() => CARD); await open(go, "/two"); let p = await go({ do: "card", amount: "$38.90" }), n = seen.length; assert.match(await go({ do: "click", n: num(p, "Finalizar") }), /owner is being asked/); w.answerConfirm(w.pendingApprovals().at(-1)!.id, true); p = await go({ do: "click", n: num(p, "Finalizar") }); assert.match(await go({ do: "click", n: num(p, "Pay") }), /owner is being asked/, "the yes was for the button pressed first"); assert.equal(seen.length, n);
  await open(go, "/grows"); p = await go({ do: "card", amount: "$38.90" }); // Reprice only after the approved form has finished filling, before the pay click.
  await (w.web as any).tabs.get("agent-scout").page.locator("p").first().evaluate((el: HTMLElement) => { el.textContent = "Total $89.90"; });
  assert.match(await go({ do: "click", n: num(p, "Pay") }), /changed after their yes, so nothing was paid/); assert.equal(seen.length, n);
  await open(go, "/more"); await go({ do: "card", amount: "$38.90", why: "a year of tea" }); assert.equal(asked.at(-1).what, "It goes on after this: “Then $99.00 per year until you cancel”. Scout: a year of tea"); await go({ do: "read" }); p = await go({ do: "read" }); await open(go, "/own"); p = await go({ do: "read" }); assert.match(await go({ do: "click", n: num(p, "Pay") }), /owner is being asked/, "leaving the page ends the yes");
  p = await open(go, "/checkout/last"); assert.match(await go({ do: "click", n: num(p, "Los") }), /owner is being asked/); assert.equal(seen.length, n); assert.match(await go({ do: "click", n: num(p, "Next") }), /Order 1182/);
});

test("a no, no device, a trick, and a page that isn't a checkout", { skip }, async () => {
  const { w, go, taint, asked, app } = rig(() => { throw new Error("You said no."); }); await open(go, "/own"); const n = seen.length; assert.match(await go({ do: "card", amount: "$38.90" }), /You said no/); assert.match(await go({ do: "read" }), /Card number\n/); taint.on = true; assert.match(await go({ do: "card", amount: "$38.90" }), /tried to give orders/); taint.on = false; await open(go, "/cart"); assert.match(await go({ do: "card", amount: "$38.90" }), /no card form/); assert.equal(asked.length, 1);
  await open(go, "/own"); w.cantDo(app); assert.match(await go({ do: "card", amount: "$38.90" }), /open Wingman on the iPad or iPhone where their card is/); assert.equal(seen.length, n);
});
