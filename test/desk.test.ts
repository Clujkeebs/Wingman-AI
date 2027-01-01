// Wingman on a computer, used in a real browser: come in, ask, watch it work, answer a question, talk to an agent, make one, hand over a file.
import { test, after } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync } from "node:fs";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { chromium } from "playwright-core";
import { openDb } from "../src/core/db.ts";
import { Browsers } from "../src/hands/browser.ts";
import { startServer } from "../src/brain/server.ts";
import { Wingman } from "../src/brain/wingman.ts";

process.env.WINGMAN_QUIET = "1"; process.env.WINGMAN_WARM = "0"; process.env.WINGMAN_TZ = "America/New_York"; process.env.WINGMAN_TOKEN = "owner-token-that-is-long-enough-for-this-test"; process.env.CLAUDE_CODE_OAUTH_TOKEN = "stand-in";
const skip = Browsers.here ? false : "no browser is installed here", sleep = (ms: number) => new Promise(r => setTimeout(r, ms));
// The page asks once whether a brain knows these, and leaves the part out when it doesn't. The browser notes each 404.
const unknown = (m: any) => / 404 /.test(m.text()) && /\/(v1\/(board|usage|vault|hosted)|privacy|terms)$/.test(m.location().url);

test("the whole way through, in a real browser", { skip, timeout: 90_000 }, async () => {
  const dir = mkdtempSync(join(tmpdir(), "wm-desk-")), w: any = new Wingman({ dataDir: dir, db: openDb(join(dir, "w.db")) }), srv = startServer(w, 0); await new Promise<void>(r => srv.listening ? r() : srv.once("listening", () => r())); const at = `http://127.0.0.1:${(srv.address() as AddressInfo).port}`, answers: boolean[] = [];
  w.quick = async (_g: string, task: number) => { w.liveStep(task, "Looking at what is open"); await sleep(500); for (const p of ["Ship the label ", "preview <img src=x onerror=alert(1)> ", "**first**."]) { w.emit({ type: "delta", task, text: p }); await sleep(60); } w.show({ kind: "checklist", title: "Before Saturday", items: ["Print the price tags", "Pack the binder"] }, { task }); return { task, lane: "quick", say: "Ship the label preview <img src=x onerror=alert(1)> **first**.", ok: true, tokens: 1, model: "x" }; };
  w.runAgent = async (_w: any, _a: any, run: any) => { run.onStep?.("Comparing three stores"); await new Promise<void>(r => { if (run.signal.aborted) r(); else run.signal.addEventListener("abort", () => r(), { once: true }); }); return { text: "", ok: false, error: "stopped", sessionId: "", tokensIn: 0, tokensOut: 0, costUsd: 0, ms: 1, rateLimited: false, model: "x" }; };
  w.hireOnce = async (text: string) => { const a = w.agents.create({ name: "Flat Hunter", role: text }); w.tellAgent(a, text); return a; };
  const a = w.agents.create({ name: "Scout", role: "Watch prices" }); w.agents.say(a.id, "agent", "It dropped to **$479**."); const f = w.shelf.take("Ten shops.pdf", Buffer.from("%PDF hello")); w.db.prepare("update files set src='agent', agent=? where id=?").run(a.id, f.id);
  const b = await chromium.launch({ headless: true, chromiumSandbox: false, ...(process.env.WINGMAN_CHROMIUM ? { executablePath: process.env.WINGMAN_CHROMIUM } : {}) }), ctx = await b.newContext({ viewport: { width: 1300, height: 860 }, acceptDownloads: true }), p = await ctx.newPage(), wrong: string[] = [];
  after(async () => { await b.close(); srv.close(); srv.closeAllConnections(); }); p.setDefaultTimeout(8000); p.on("pageerror", e => wrong.push(e.message)); p.on("console", m => { if (m.type() === "error" && !/ 401 /.test(m.text()) && !unknown(m)) wrong.push(m.text()); }); p.on("dialog", d => { wrong.push(`dialog: ${d.message()}`); void d.dismiss(); });
  const sees = (sel: string, re: RegExp) => p.waitForFunction(([s, r]: any) => [...document.querySelectorAll(s)].some(e => new RegExp(r).test(e.textContent ?? "")), [sel, re.source]);

  // In, without a key.
  await p.goto(`${at}/app`); await sees(".digits", /\d{3} \d{3}/); const code = (await p.textContent(".digits"))!; await w.handle(`connect my computer ${code}`, { source: "voice" }); await p.waitForSelector(".desk"); assert.equal(await p.evaluate(() => document.cookie), ""); // Unread is not a task completion receipt. Keep the actual name and price.
  await sees(".side .who", /Scout.*New reply: It dropped to \$479/);
  assert.doesNotMatch(await p.locator('.side .who:has-text("Scout")').first().innerText(), /Done:/);
  // Ask, watch, read. What somebody writes is never markup.
  await p.fill("textarea", "What should I ship first?"); await p.keyboard.press("Enter"); await sees(".steps .now", /Looking at what is open/); await sees(".said", /^Ship the label preview <img src=x onerror=alert\(1\)> first\.$/); assert.equal(await p.locator(".said img").count(), 0); assert.equal(await p.locator(".you", { hasText: "ship first" }).count(), 1);
  await p.click('.ticks label:has-text("Print the price tags")'); await p.waitForTimeout(200); assert.deepEqual(w.shelf.get(1).state.ticked, [0]); await p.reload(); await sees(".said", /Ship the label/); assert.equal(await p.locator(".ticks input").first().isChecked(), true, "it is still so afterwards");
  // What lies on the web opens in a tab here.
  await ctx.route("https://www.youtube.com/**", r => r.fulfill({ contentType: "text/html", body: "<title>tube</title>" })); const [tab] = await Promise.all([ctx.waitForEvent("page"), (async () => { await p.fill("textarea", "open YouTube"); await p.keyboard.press("Enter"); })()]); await tab.waitForLoadState(); assert.equal(tab.url(), "https://www.youtube.com/"); assert.equal(await tab.evaluate(() => window.opener), null); await tab.close(); await sees(".said", /^Here is YouTube\.$/);
  // A question, with a button that says what it does.
  void w.askConfirm("Send “Running ten minutes late” to Matt?", ["You haven't texted Matt before."], false, undefined, ["send"]).then((r: string) => answers.push(r === "approved")); await p.click(".ask .later");
  assert.equal(await p.isVisible(".ask h2"), false);
  assert.equal(w.pendingApprovals().length, 1); assert.deepEqual(answers, []);
  await p.click(".ask .reopen"); await p.click('.ask .pill.main:has-text("Send it")'); await p.waitForFunction(() => !document.querySelector(".ask")); await p.waitForTimeout(100); assert.deepEqual(answers, [true]);
  // The name of whoever asks is no verb.
  const oh = w.agents.create({ name: "Order Helper", role: "Lists cards" }); w.askForAgent(oh, { action: "delete", text: "x", effects: ["delete"], source: "agent" }, { text: "Delete all 14 listings in your shop", doing: "deleting" }); w.emit({ type: "agents" }); await sees(".ask h2", /^Delete all 14 listings in your shop\?$/); assert.equal((await p.textContent(".ask .pill.main"))!.trim(), "Delete it"); await p.click(".ask .pill:not(.main)"); await p.waitForFunction(() => !document.querySelector(".ask"));
  // An agent: talk to it, stop it, pause it.
  await p.click('.who:has-text("Scout")'); await sees(".said", /It dropped to \$479/); await p.fill("textarea", "Check two more stores"); await p.keyboard.press("Enter"); await sees(".steps .now", /Comparing three stores/); await p.click('.head .pill:has-text("Stop")'); await p.waitForFunction(() => !document.querySelector(".steps .now")); await p.click('.tabs button:has-text("More")'); await p.click('.page .line:has-text("Pause")'); await sees(".head p", /Paused/); assert.equal(w.agents.get("scout").status, "paused");
  // One sentence, and there is a new one.
  await p.click(".who.new"); await p.click('button:has-text("New agent")'); await p.fill("textarea", "Find flats in Boston"); await p.keyboard.press("Enter"); await sees(".head h1", /Flat Hunter/); assert.match(p.url(), /#agent=flat-hunter$/);
  // A file comes out, and one goes in.
  await p.click(".things"); await p.click('.page .line:has-text("Files")'); const [dl] = await Promise.all([p.waitForEvent("download"), p.click('.kept li:has-text("Ten shops") a')]); assert.equal(dl.suggestedFilename(), "Ten shops.pdf");
  // A document has no implicit destination. Keep the original file download
  // and follow the owner's explicit choice all the way to the stored bytes.
  const reader=w.makeAgent({name:"Bookkeeper",role:"Read invoices"});
  const model=Number(w.db.prepare("insert into ais(preset,name,url,model,key,ok) values('openrouter','Workshop','https://example.invalid/v1','spruce-1','',1)").run().lastInsertRowid);
  w.agentAi(reader,model);w.emit({type:"agents"});
  const writes:string[]=[];
  p.on("request",r=>{
    const path=new URL(r.url()).pathname;
    if(r.method()==="POST" && (/^\/v1\/share/.test(path)||/\/(attachment|chat|say)$/.test(path)))writes.push(path);
  });
  await p.click(".who.wingman");
  await p.setInputFiles("input[type=file]", { name: "hello.txt", mimeType: "text/plain", buffer: Buffer.from("hello") });
  await p.fill("textarea","What is in this?");await p.keyboard.press("Enter");
  assert.equal(await p.inputValue("textarea"),"What is in this?");
  await p.getByRole("combobox",{name:"File recipient"}).selectOption(reader.slug);
  await sees(".file-destination",/spruce-1/);
  await p.getByRole("button",{name:"Move draft",exact:true}).click();
  await sees(".head h1",/Bookkeeper/);
  assert.equal(await p.inputValue("textarea"),"What is in this?");
  assert.deepEqual(writes,[]);
  assert.equal(w.agents.get("shared"),null);
  await p.keyboard.press("Enter");
  await sees(".you",/^What is in this\?\s+1-hello\.txt$/);
  assert.equal(await p.locator(".you").count(),1);
  const received=w.agents.messages(reader.id).filter((m:any)=>m.who==="owner");
  assert.equal(received.length,1);
  const saved=received[0].text.match(/from-owner-[a-f0-9]{32}\/1-hello\.txt/);
  assert.ok(saved);assert.equal(readFileSync(join(w.workdir("agent-"+reader.slug),saved[0]),"utf8"),"hello");
  assert.deepEqual(writes,["/v1/agents/bookkeeper/attachment","/v1/agents/bookkeeper/attachment","/v1/agents/bookkeeper/chat"]);
  assert.equal(w.agents.get("shared"),null);
  console.log("DESKFILE",JSON.stringify({writes,count:received.length,explicit:reader.slug}));
  // Signing out counts once the server says so, never before.
  await p.route("**/v1/doors/me", r => r.abort()); await p.click(".cog"); await p.click("text=Sign this computer out"); await sees(".note", /still signed in/); assert.equal(await p.locator(".desk").count(), 1); assert.equal(w.doors.list().length, 1); await p.unroute("**/v1/doors/me"); wrong.length = 0;
  // Signed out from the iPad: this page closes by itself.
  await w.handle("sign my computers out", { source: "voice" }); await p.waitForSelector(".door"); await sees(".digits", /\d{3} \d{3}/); assert.deepEqual(wrong, []);
});
test("on a phone: the list, one talk, a sheet, and the back key goes one step back", { skip, timeout: 60_000 }, async () => {
  const dir = mkdtempSync(join(tmpdir(), "wm-desk-")), w: any = new Wingman({ dataDir: dir, db: openDb(join(dir, "w.db")) }), srv = startServer(w, 0); await new Promise<void>(r => srv.listening ? r() : srv.once("listening", () => r())); const at = `http://127.0.0.1:${(srv.address() as AddressInfo).port}`;
  const a = w.agents.create({ name: "Scout", role: "Watch prices" }); w.agents.say(a.id, "agent", "It dropped to **$479**.");
  const b = await chromium.launch({ headless: true, chromiumSandbox: false, ...(process.env.WINGMAN_CHROMIUM ? { executablePath: process.env.WINGMAN_CHROMIUM } : {}) }), p = await (await b.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true })).newPage(), wrong: string[] = [];
  after(async () => { await b.close(); srv.close(); srv.closeAllConnections(); }); p.setDefaultTimeout(8000); p.on("pageerror", e => wrong.push(e.message)); p.on("console", m => { if (m.type() === "error" && !/ 401 /.test(m.text()) && !unknown(m)) wrong.push(m.text()); }); const gone = (s: string) => p.waitForFunction(s => !document.querySelector(s), s);
  await p.goto(`${at}/app`); await p.waitForFunction(() => /\d{3} \d{3}/.test(document.querySelector(".digits")?.textContent ?? "")); await w.handle(`connect my computer ${(await p.textContent(".digits"))!}`, { source: "voice" }); await p.waitForSelector(".desk"); assert.equal(await p.isVisible(".talk"), true); assert.equal(await p.isVisible(".side"), false);
  await p.tap(".head .back"); assert.equal(await p.isVisible(".side"), true); assert.equal(await p.isVisible(".talk"), false); await p.tap('.who:has-text("Scout")'); await p.waitForSelector('.head h1:has-text("Scout")'); await p.tap('.head [aria-label^="Details"]'); await p.waitForSelector(".room.in .person");
  await p.goBack(); await gone(".page"); assert.equal(await p.isVisible(".talk"), true); await p.goBack(); await p.waitForSelector(".desk.listing");
  // A long press opens the same small menu as a right click. The last step asks once more.
  await p.click('.who:has-text("Scout")', { button: "right" }); await p.tap('.menu button:has-text("Remove")'); await p.tap('.asks-once .pill:has-text("Keep it")'); assert.ok(w.agents.get("scout"));
  // The keyboard takes half of the page. The field stays in sight, and nothing is wider than the page.
  await p.tap(".who.wingman"); await p.setViewportSize({ width: 360, height: 400 }); const f = (await p.locator(".field").boundingBox())!; assert.ok(f.y > 150 && f.y + f.height <= 400, JSON.stringify(f)); assert.ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth)); assert.deepEqual(wrong, []);
});
test("who does what, what an agent is locked in on, a message that waits, and a login that leaves nothing behind", { skip, timeout: 60_000 }, async () => {
  const dir = mkdtempSync(join(tmpdir(), "wm-desk-")), w: any = new Wingman({ dataDir: dir, db: openDb(join(dir, "w.db")) }), srv = startServer(w, 0); await new Promise<void>(r => srv.listening ? r() : srv.once("listening", () => r())); const at = `http://127.0.0.1:${(srv.address() as AddressInfo).port}`, sharp = "<img src=x onerror=alert(1)>";
  w.runAgent = async (_w: any, _a: any, run: any) => { await new Promise<void>(r => { if (run.signal.aborted) r(); else run.signal.addEventListener("abort", () => r(), { once: true }); }); return { text: "", ok: false, error: "stopped", sessionId: "", tokensIn: 0, tokensOut: 0, costUsd: 0, ms: 1, rateLimited: false, model: "x" }; };
  const a = w.agents.create({ name: "Scout", role: "Watch prices" }), g = w.agents.create({ name: "Garden", role: "What to plant" }); w.goals.start(a, `Find three flats ${sharp}`, { until: null, most: 12 }); const one = w.runs.add(a.id, "Read the ads", "each is in the table", "you"); w.runs.add(a.id, `Write to four ${sharp}`, "four are sent", "you"); w.runs.close(one.id, a.id, "done", "14 are in it"); w.tables.add(a.id, "Flats", [{ street: `Elm ${sharp}`, rent: 1950 }, { street: "Mill Lane", rent: 1780 }, { street: "Dock Road", rent: 1890 }]);
  const b = await chromium.launch({ headless: true, chromiumSandbox: false, ...(process.env.WINGMAN_CHROMIUM ? { executablePath: process.env.WINGMAN_CHROMIUM } : {}) }), p = await (await b.newContext({ viewport: { width: 1300, height: 860 } })).newPage(), wrong: string[] = [], sent: [string, string, string | null][] = [];
  after(async () => { await b.close(); srv.close(); srv.closeAllConnections(); }); p.setDefaultTimeout(8000); p.on("pageerror", e => wrong.push(e.message)); p.on("console", m => { if (m.type() === "error" && !/ 401 /.test(m.text()) && !unknown(m)) wrong.push(m.text()); }); p.on("dialog", d => { wrong.push(`dialog: ${d.message()}`); void d.dismiss(); }); p.on("request", r => { if (r.method() !== "GET") sent.push([r.method(), new URL(r.url()).pathname, r.postData()]); });
  const row = (x: any, state: string, more = {}) => ({ slug: x.slug, name: x.name, state, task: null, now: null, progress: null, needs: null, ask: null, next: null, last: null, files: [], waiting: 0, locked: false, ai: null, since: null, ...more }), json = (body: any) => ({ contentType: "application/json", body: JSON.stringify(body) }), kept: any[] = [];
  await p.route("**/v1/board", r => r.fulfill(json({ at: Date.now(), rows: [row(a, "running", { task: `Three flats ${sharp}`, progress: { done: 1, all: 2 }, locked: true }), row(g, "idle")] })));
  await p.route("**/v1/vault", r => { if (r.request().method() === "GET") return r.fulfill(json({ items: kept })); kept.push({ id: 1, site: "shop.example", label: "", user: "m…@example.com", code: false, allow: "ask", used: null, by: null }); return r.fulfill(json({ id: 1 })); });
  let waits = true; await p.route(/\/v1\/agents\/scout\?/, async r => { const x = await r.fetch(), v = await x.json(); if (waits) v.messages.push({ id: 900001, ts: Date.now(), who: "owner", text: "And the cheapest charger", state: "waits" }); return r.fulfill({ response: x, json: v }); }); await p.route("**/v1/agents/scout/waiting/900001", r => { waits = false; return r.fulfill(json({ text: "And the cheapest charger" })); });
  await p.goto(`${at}/app`); await p.waitForFunction(() => /\d{3} \d{3}/.test(document.querySelector(".digits")?.textContent ?? "")); await w.handle(`connect my computer ${(await p.textContent(".digits"))!}`, { source: "voice" });
  // The board stands beside Wingman. Who has nothing to do is folded away, and looking tells nobody anything.
  await p.waitForSelector(".board .jobcard"); assert.match((await p.textContent(".board .jobcard"))!, /Scout.*Three flats <img src=x onerror=alert\(1\)>.*1 of 2/); assert.equal(await p.locator('.board .opens:has-text("Garden")').count(), 0); await p.click(".quiet .folds"); assert.equal(await p.locator('.board .opens:has-text("Garden")').count(), 1); assert.deepEqual(sent.filter(x => !x[1].startsWith("/door")), []);
  // Its page: what it is locked in on, how far, and its table with a line.
  await p.click(".jobcard .opens"); await p.waitForSelector(".goal"); assert.match((await p.textContent(".goal"))!, /Find three flats <img.*1 of 2.*Write to four/); await p.click('.page .line:has-text("Flats")'); await p.waitForSelector(".page td"); assert.equal(await p.locator(".page td").filter({ hasText: "Elm <img" }).count(), 1); assert.equal(await p.locator(".desk img[src=x]").count(), 0);
  // What waits can be had back, and stands in the field again.
  await p.hover(".waits"); await p.click(".waits .takeback"); await p.waitForFunction(() => !document.querySelector(".waits")); assert.equal(await p.inputValue(".field textarea"), "And the cheapest charger");
  // A password is sent once and is nowhere afterwards.
  await p.click(".cog"); await p.click('.page .line:has-text("Logins and cards")'); await p.click('.page .line:has-text("Add a login")'); const f = p.locator(".page form"); await f.locator("input").nth(0).fill("shop.example"); await f.locator("input").nth(1).fill("me@example.com"); await f.locator("input[type=password]").first().fill("a-very-secret-one"); await f.locator(".pill.main").click(); await p.waitForSelector('.page b:has-text("shop.example")');
  assert.equal(sent.filter(x => x[2]?.includes("a-very-secret-one")).length, 1); assert.ok(!(await p.evaluate(() => document.documentElement.outerHTML + JSON.stringify({ ...localStorage, ...sessionStorage }) + [...document.querySelectorAll("input")].map(i => i.value).join())).includes("a-very-secret-one")); assert.deepEqual(wrong, []);
});

test("practice desk runs locally even without a session", { skip, timeout: 45_000 }, async () => {
  const dir = mkdtempSync(join(tmpdir(), "wm-desk-")), w: any = new Wingman({ dataDir: dir, db: openDb(join(dir, "w.db")) }), srv = startServer(w, 0); await new Promise<void>(r => srv.listening ? r() : srv.once("listening", () => r())); const at = `http://127.0.0.1:${(srv.address() as AddressInfo).port}`;
  const b = await chromium.launch({ headless: true, chromiumSandbox: false, ...(process.env.WINGMAN_CHROMIUM ? { executablePath: process.env.WINGMAN_CHROMIUM } : {}) }), ctx = await b.newContext({ viewport: { width: 1300, height: 860 }, acceptDownloads: true }), p = await ctx.newPage(), wrong: string[] = [];

  after(async () => { await b.close(); srv.close(); srv.closeAllConnections(); });
  p.setDefaultTimeout(6500);
  p.on("pageerror", e => wrong.push(e.message));
  p.on("websocket", ws => wrong.push(ws.url()));
  p.on("request", r => { if (/^\/(?:door|v1)\//.test(new URL(r.url()).pathname)) wrong.push(r.url()); });
  try {
    await p.goto(at + "/app?sample=1");
    await p.fill("textarea", "add polish the bike");
    await p.keyboard.press("Enter");
    await p.getByText("polish the bike", {exact:true}).first().waitFor();
    await p.click(".who:has-text('Posy')");
    await p.getByRole("button", { name: "No", exact: true }).click();
    await p.getByText(/kept the sample draft/).first().waitFor();
    assert.match(p.url(), /sample=1/);
    await p.reload();
    await p.getByRole("button", { name: "No", exact: true }).waitFor();
    await p.setViewportSize({width:375, height:720});
    assert.equal(await p.evaluate(() => document.body.scrollWidth <= innerWidth), true);
    assert.deepEqual(wrong, []);
  } catch (e) {
    console.log(wrong, (await p.innerText("body")).slice(-750));
    throw e;
  }
});
