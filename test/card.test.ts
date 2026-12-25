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
import { onPage, Wingman } from "../src/brain/wingman.ts";

process.env.WINGMAN_QUIET = "1"; process.env.WINGMAN_WARM = "0"; delete process.env.CLAUDE_CODE_OAUTH_TOKEN;
const skip = Browsers.here ? false : "no browser is installed here", N = "4242424242424242", CARD = { number: N, month: "09", year: "2028", code: "737", name: "Kim Lee", zip: "02139" };

test("the amount has to be the total on the page", () => {
  const p = "Mug  $34.00\nShipping $4.90\nSubtotal $34.00\nTotal $38.90\nYou save $5.00"; for (const a of ["$38.90", "38.90 USD", "USD 38.90"]) assert.equal(onPage(a, p), true, a); for (const a of ["$34.00", "$3.89", "$5.00", "free", ""]) assert.equal(onPage(a, p), false, a);
  assert.equal(onPage("1.299,00 €", "Gesamtsumme\n1.299,00 €"), true); assert.equal(onPage("$1,299", "Order total: $1,299.00"), true); assert.equal(onPage("$12", "Pay $12 now"), true); assert.equal(onPage("$12", "Pay $120 now"), false);
});

const seen: string[] = []; const css = "<style>input,select{width:200px;height:30px}</style>";
const own = (total: string, extra = "") => `${css}<title>Mug shop</title><h1>Checkout</h1><p>Total ${total}</p><form method=post action="/pay"><input name=cardnumber autocomplete=cc-number aria-label="Card number" oninput="this.value=this.value.replace(/\\D/g,'').replace(/(.{4})(?=.)/g,'$1 ')"><select name=mm autocomplete=cc-exp-month aria-label=Month><option value="">-<option value=1>01<option value=9>09</select><select name=yy autocomplete=cc-exp-year aria-label=Year><option value="">-<option>2027<option>2028</select><input name=cvc aria-label="Security code"><input name=holder aria-label="Name on card">${extra}<button>Pay ${total}</button></form>`;
const srv = createServer((q, r) => { const u = q.url!.split("?")[0]!; let b = ""; q.on("data", c => (b += c)); q.on("end", () => { r.setHeader("content-type", "text/html"); if (q.method === "POST") { seen.push(`${q.headers.host!.split(":")[0]}${u} ${decodeURIComponent(b.replace(/\+/g, " "))}`); return void r.end("<title>Thanks</title><p>Order 1182 is placed.</p>"); }
  if (u === "/own") return void r.end(own("$38.90")); if (u === "/echo") return void r.end(own("$38.90", `<p id=e></p><script>document.querySelector('[name=cardnumber]').addEventListener('input',e=>document.querySelector('#e').textContent='You typed '+e.target.value)</script>`));
  if (u === "/frames") return void r.end(`${css}<title>Frames</title><p>Total $12.00</p><iframe src="http://pay.datatrans.com:${port()}/num" width=300 height=60></iframe><iframe src="http://pay.datatrans.com:${port()}/rest" width=300 height=120></iframe><button onclick="document.title='Paid'">Pay $12.00</button>`); if (u === "/num") return void r.end(`${css}<input name=cardnumber aria-label="Credit or debit card number" onchange="fetch('/got',{method:'POST',body:'n='+this.value})">`); if (u === "/rest") return void r.end(`${css}<input name=exp-date placeholder="MM / YY" onchange="fetch('/got',{method:'POST',body:'e='+this.value})"><input name=cvc placeholder=CVC>`);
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

test("a no, no device, a trick, and a page that isn't a checkout", { skip }, async () => {
  const { w, go, taint, asked, app } = rig(() => { throw new Error("You said no."); }); await open(go, "/own"); const n = seen.length; assert.match(await go({ do: "card", amount: "$38.90" }), /You said no/); assert.match(await go({ do: "read" }), /Card number\n/); taint.on = true; assert.match(await go({ do: "card", amount: "$38.90" }), /tried to give orders/); taint.on = false; await open(go, "/cart"); assert.match(await go({ do: "card", amount: "$38.90" }), /no card form/); assert.equal(asked.length, 1);
  await open(go, "/own"); w.cantDo(app); assert.match(await go({ do: "card", amount: "$38.90" }), /open Wingman on their iPad/); assert.equal(seen.length, n);
});
