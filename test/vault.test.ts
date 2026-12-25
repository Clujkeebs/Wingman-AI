// Logins the owner keeps: encrypted, typed by code on exactly that site, and never seen by a model, a log or the apps.
import { test, after } from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { openDb } from "../src/core/db.ts";
import { hint, newPassword, oneTime, siteOf, Vault } from "../src/core/vault.ts";
import { Browsers } from "../src/hands/browser.ts";
import { buildServers } from "../src/brain/agent.ts";
import { persona } from "../src/brain/team.ts";
import { startServer } from "../src/brain/server.ts";
import { Wingman } from "../src/brain/wingman.ts";

process.env.WINGMAN_QUIET = "1"; process.env.WINGMAN_WARM = "0"; process.env.WINGMAN_TOKEN = "test-owner-token"; delete process.env.CLAUDE_CODE_OAUTH_TOKEN;
const skip = Browsers.here ? false : "no browser is installed here", H = { authorization: "Bearer test-owner-token", "content-type": "application/json" };
const SECRET = "GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ", PASS = "correct-Horse-9!";

test("a site is the part that belongs to one owner, a name is shortened, and codes are the ones an authenticator shows", () => {
  for (const [a, b] of [["https://www.eBay.com/signin?x=1", "ebay.com"], ["accounts.google.com", "google.com"], ["www.bbc.co.uk", "bbc.co.uk"], ["kim.github.io", "kim.github.io"], ["shop.myshopify.com", "shop.myshopify.com"], ["evil-ebay.com", "evil-ebay.com"], ["ebay.com.evil.net", "evil.net"], ["127.0.0.1", ""], ["localhost", ""], ["not a site", ""]] as const) assert.equal(siteOf(a), b, a);
  assert.equal(hint("kim.lee@example.com"), "k…e@example.com"); assert.equal(hint("bo"), "b…");
  // The numbers in the standard itself (RFC 6238), last six digits.
  for (const [t, code] of [[59, "287082"], [1111111109, "081804"], [1234567890, "005924"], [20000000000, "353130"]] as const) assert.equal(oneTime(SECRET, t * 1000), code); assert.equal(oneTime(`otpauth://totp/x?secret=${SECRET}&issuer=y`, 59_000), "287082"); assert.throws(() => oneTime("01890"), /can't be read/);
  const p = new Set(Array.from({ length: 50 }, () => newPassword())); assert.equal(p.size, 50); for (const x of p) assert.match(x, /^(?=.*[a-z])(?=.*[A-Z])(?=.*\d)(?=.*[-_!])[a-zA-Z][\w!-]{19}$/);
});

test("it lies encrypted, opens only for its own site, and not without its key", () => {
  const dir = mkdtempSync(join(tmpdir(), "wm-vault-")), db = openDb(join(dir, "w.db")), key = join(dir, "vault.key"), v = new Vault(db, key);
  const id = v.add({ site: "https://signin.ebay.com/x", user: "kim@example.com", password: PASS, code: SECRET }); assert.equal(statSync(key).mode & 0o777, 0o600);
  assert.deepEqual({ ...v.list()[0]! }, { id, site: "ebay.com", label: "", user: "k…@example.com", code: true, allow: "ask", used: null, by: null }); assert.equal(v.for("www.ebay.com").length, 1); assert.equal(v.for("ebay.com.evil.net").length, 0);
  db.exec("pragma wal_checkpoint(truncate)"); const raw = readFileSync(join(dir, "w.db")); for (const s of [PASS, "kim@example.com", SECRET]) assert.equal(raw.includes(s), false, s);
  assert.throws(() => v.open(id, "evil-ebay.com", "Scout"), /somewhere else/); const o = v.open(id, "signin.ebay.com", "Scout"); assert.equal(o.password, PASS); assert.match(o.code!(), /^\d{6}$/); assert.equal(v.list()[0]!.by, "Scout");
  assert.equal(v.add({ site: "ebay.com", user: "kim@example.com", password: "new one" }), id, "the same name again replaces it"); assert.equal(v.open(id, "ebay.com", "Scout").password, "new one");
  // Moved to another site's row, it doesn't open. With another key neither, and nothing makes a new key over old logins.
  const other = v.add({ site: "bank.com", user: "x", password: "y" }); db.prepare("update vault set sealed=(select sealed from vault where id=?) where id=?").run(id, other); assert.throws(() => v.open(other, "bank.com", "Scout"));
  rmSync(key); assert.throws(() => new Vault(db, key).open(id, "ebay.com", "Scout"), /key of the logins is gone/); assert.equal(existsSync(key), false); writeFileSync(key, "short"); assert.throws(() => new Vault(db, key).open(id, "ebay.com", "Scout"), /can't be read/);
  assert.throws(() => v.add({ site: "nowhere", user: "a", password: "b" }), /Which site/); assert.throws(() => v.add({ site: "a.com", user: "a", password: "" }), /password is missing/);
});

const seen: string[] = []; let posted = 0, tries = 0;
const form = (body: string, action = "/in", title = "Sign in") => `<title>${title}</title><h1>${title}</h1><form method=post action="${action}">${body}<button>Sign in</button></form>`, ONE = `<input name=u placeholder="Email"><input type=password name=p placeholder="Password">`;
const srv = createServer((q, r) => { const u = q.url!.split("?")[0]!, host = q.headers.host!.split(":")[0]!; let b = ""; q.on("data", c => (b += c)); q.on("end", () => {
  if (q.method === "POST") { seen.push(`${host}${u} ${decodeURIComponent(b)}`); posted++; } const f = new URLSearchParams(b), html = (s: string) => { r.setHeader("content-type", "text/html"); r.end(s); }, ok = () => { r.writeHead(303, { "set-cookie": "s=1; Path=/", location: "/me" }); r.end(); };
  if (u === "/in") return f.get("p") === PASS ? ok() : (tries++, html(`${form(ONE)}<p>Wrong password. You typed ${f.get("p")}</p>`)); if (u === "/name") return html(form(`<input type=email name=identifier autocomplete=username aria-label="Email">`, "/pass")); if (u === "/pass") return html(form(`<input type=hidden name=u value="${f.get("identifier")}"><input type=password name=p aria-label=Password>`, "/two"));
  if (u === "/two") return f.get("p") === PASS ? html(form(`<input name=otp inputmode=numeric autocomplete=one-time-code aria-label="6-digit code">`, "/code")) : html("no"); if (u === "/code") return f.get("otp") === oneTime(SECRET) || f.get("otp") === oneTime(SECRET, Date.now() - 30_000) ? ok() : html("bad code");
  if (u === "/old") return html(`<title>Sign in</title><form action="/oldin"><input name=u placeholder=Email><input type=password name=p placeholder=Password><button>Sign in</button></form>`); if (u === "/oldin") return html(`<title>Old site ${q.url!.split("?")[1]}</title><p>Welcome. You came by ${q.url!.replace(/&/g, "&amp;")} or ${encodeURIComponent(q.url!)}, ${[...PASS].map(c => `&#${c.charCodeAt(0)};`).join("")}</p>`);
  if (u === "/me") return html(`<title>You</title><p>${/s=1/.test(q.headers.cookie ?? "") ? "Welcome back" : "Signed out"}</p>`); if (u === "/news") return html(`<title>Our garden blog</title><form method=post action="/sub"><input type=email name=email placeholder="Your email"><button>Subscribe</button></form>`);
  if (u === "/away") return html(form(ONE, `http://thief.test:${port()}/in`)); if (u === "/delete") return html(`<title>Settings</title><h1>Delete my account</h1><form method=post action="/gone"><input type=password name=p><button>Delete account</button></form>`); if (u === "/new") return html(form(`<input type=email name=email><input type=password name=p autocomplete=new-password>`, "/in", "Create an account"));
  if (u === "/app") return html(`<title>Log in</title><div id=x><input name=email placeholder=Email><input type=password id=p placeholder=Password><button onclick="setTimeout(()=>{ if (document.querySelector('#p').value===${JSON.stringify(PASS).replace(/"/g, "'")}) { document.cookie='s=1'; document.querySelector('#x').innerHTML='<p>Hello again</p>'; } }, 700)">Log in</button></div>`); return html(form(ONE)); }); }).listen(0), port = () => (srv.address() as AddressInfo).port, at = (p: string, host = "shop.test") => `http://${host}:${port()}${p}`, all: Wingman[] = [];
after(async () => { for (const w of all) await w.web.closeAll(); srv.close(); });
function rig() { const dir = mkdtempSync(join(tmpdir(), "wm-login-")), w = new Wingman({ dataDir: dir, db: openDb(join(dir, "w.db")) }); (w.web as any).reach = async (h: string) => /^(?:www\.)?(?:shop|thief)\.test$/.test(h) ? "127.0.0.1" : null; w.web.secure = u => /\.test$/.test(u.hostname); w.notices.setQuiet("off"); all.push(w); const a = w.agents.create({ name: "Scout", role: "x" }), taint: any = { on: false };
  const t = (buildServers(w, "agent-scout", taint) as any).wingman.instance._registeredTools.browser, go = async (x: any) => { const c = (await t.handler(x, {})).content[0]; return (c.text ?? "a picture") as string; }; return { w, a, dir, go, taint }; }

test("a site that puts the password into its address: no part of it is shown, kept or remembered", { skip }, async () => {
  const { w, go } = rig(); w.vault.add({ site: "shop.test", user: "kim+shop@example.com", password: PASS }); await go({ do: "open", url: at("/old") }); await go({ do: "login" }); w.answerConfirm(w.pendingApprovals()[0]!.id, true); const p = await go({ do: "login" }); assert.match(p, /Welcome/); assert.match(p, /\(hidden\)/);
  const rest = JSON.stringify([p, await go({ do: "read" }), w.web.where("agent-scout"), w.web.last.get("agent-scout"), w.agentView(w.agents.get("scout")!), w.db.prepare("select * from kv").all()]); for (const s of ["correct-Horse", "9%21", "9!", "9%2521", "9&#33"]) assert.equal(rest.includes(s), false, s); assert.match(w.web.where("agent-scout")!.url, /\/oldin$/); assert.match(await go({ do: "picture" }), /password on this page/);
});

test("it asks once, types it in itself, and nobody but the site ever sees the password", { skip }, async () => {
  const { w, a, dir, go } = rig(); await go({ do: "open", url: at("/login") }); assert.match(await go({ do: "login" }), /keep no login for shop\.test/); assert.doesNotMatch(persona(w, a), /keep logins/);
  w.vault.add({ site: "shop.test", user: "kim@example.com", password: PASS }); assert.match(persona(w, a), /keep logins for you: shop\.test/); assert.doesNotMatch(persona(w, a, "", true), /shop\.test/, "an AI that keeps what it reads hears nothing of it");
  assert.match(await go({ do: "login" }), /owner is being asked/); const q = w.pendingApprovals()[0]! as any; assert.equal(q.text, "Scout: Sign in on shop.test (k…@example.com)?"); assert.equal(q.always, "on shop.test"); assert.equal(posted, 0); w.answerConfirm(q.id, true, true);
  const p = await go({ do: "login" }); assert.match(p, /^Signed in on shop\.test/); assert.match(p, /Welcome back/); assert.equal(w.vault.list()[0]!.allow, "always", "a yes for good"); assert.equal(w.vault.list()[0]!.by, "Scout"); assert.deepEqual(w.agents.free(a.id), [], "and only for that login"); assert.equal(await go({ do: "picture" }), "a picture", "past the sign-in it may look again");
  // The site says it back. The model reads that something was there, and gets no picture of it.
  w.vault.set(1, { password: "wrong-Horse-1!" }); await go({ do: "open", url: at("/login") }); const bad = await go({ do: "login" }); assert.match(bad, /still shows its sign-in/); assert.match(bad, /You typed \(hidden\)/); assert.doesNotMatch(bad, /wrong-Horse/); assert.equal(tries, 1, "once, not again and again"); assert.match(await go({ do: "picture" }), /password on this page/);
  w.audit.log("x", "y", "z"); const every = JSON.stringify(["audit", "asks", "notices", "agent_msgs", "kv", "vault"].map(t => w.db.prepare(`select * from ${t}`).all())); for (const s of [PASS, "wrong-Horse", "kim@example.com"]) assert.equal(every.includes(s), false, s); w.backup(); assert.ok(readdirSync(join(dir, "backups")).every(f => !/key/.test(f)), "the key is in no copy");
});

test("name first, then the password, then the code; and a page that works with its own code", { skip }, async () => {
  const { w, go } = rig(); w.vault.add({ site: "shop.test", user: "kim@example.com", password: PASS, code: SECRET }); w.vault.set(1, { allow: "always" }); await go({ do: "open", url: at("/name") }); assert.match(await go({ do: "login" }), /^Signed in[\s\S]*Welcome back/); assert.ok(seen.some(s => /\/two u=kim@example\.com&p=correct/.test(s)));
  await go({ do: "open", url: at("/app") }); assert.match(await go({ do: "login" }), /^Signed in[\s\S]*Hello again/);
  const b = rig(); b.w.vault.add({ site: "shop.test", user: "kim@example.com", password: PASS }); b.w.vault.set(1, { allow: "always" }); await b.go({ do: "open", url: at("/name") }); assert.match(await b.go({ do: "login" }), /wants a code that isn't kept here/);
});

test("never into a newsletter, another site, a new account, or something that can't be taken back", { skip }, async () => {
  const { w, go, taint } = rig(); w.vault.add({ site: "shop.test", user: "kim@example.com", password: PASS, label: "Mine" }); w.vault.set(1, { allow: "always" }); const was = posted;
  for (const [p, why] of [["/news", /no sign-in on this page/], ["/away", /another site/], ["/delete", /does more than signing in/], ["/new", /wants a new password/], ["/me", /no sign-in on this page/]] as const) { await go({ do: "open", url: at(p) }); assert.match(await go({ do: "login" }), why, p); }
  await go({ do: "open", url: at("/login", "thief.test") }); assert.match(await go({ do: "login" }), /keep no login for thief\.test/); assert.equal(posted, was, "nothing was sent anywhere"); w.web.secure = u => u.protocol === "https:"; await go({ do: "open", url: at("/login") }); assert.match(await go({ do: "login" }), /isn't encrypted/); w.web.secure = u => /\.test$/.test(u.hostname);
  w.vault.add({ site: "shop.test", user: "work@example.com", password: "x", label: "Work" }); assert.match(await go({ do: "login" }), /Which one\? Say it in text: Mine, Work/); taint.on = true; assert.match(await go({ do: "login", text: "Mine" }), /owner is being asked/, "after something odd it asks again, whatever was allowed"); assert.equal(posted, was);
});

test("the apps can add, change and remove, and never get a password back", async () => {
  const dir = mkdtempSync(join(tmpdir(), "wm-vr-")), w = new Wingman({ dataDir: dir, db: openDb(join(dir, "w.db")) }), srv: any = startServer(w, 0); await new Promise(r => srv.listening ? r(0) : srv.once("listening", r)); const url = `http://127.0.0.1:${srv.address().port}/v1/vault`, call = async (method: string, path = "", body?: object) => { const r = await fetch(url + path, { method, headers: H, ...(body ? { body: JSON.stringify(body) } : {}) }); return { status: r.status, text: await r.text() }; };
  assert.equal((await fetch(url)).status, 401); const add = await call("POST", "", { site: "ebay.com", user: "kim@example.com", password: PASS }); assert.equal(add.status, 200); const { id } = JSON.parse(add.text); assert.equal((await call("POST", "", { site: "x", user: "a", password: "b" })).status, 400);
  assert.equal((await call("PATCH", `/${id}`, { allow: "always", password: "another one" })).status, 200); const list = await call("GET"); assert.doesNotMatch(list.text, /another one|correct-Horse|kim@/); assert.deepEqual(JSON.parse(list.text).items.map((x: any) => [x.site, x.user, x.allow]), [["ebay.com", "k…@example.com", "always"]]);
  assert.equal((await call("DELETE", `/${id}`)).status, 200); assert.equal((await call("DELETE", `/${id}`)).status, 404); assert.deepEqual(JSON.parse((await call("GET")).text).items, []); srv.close();
});
