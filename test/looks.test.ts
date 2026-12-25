// Several finished designs of one thing: made side by side, changed in place, put online only by the owner's word.
import { test, after } from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { openDb } from "../src/core/db.ts";
import { Browsers } from "../src/hands/browser.ts";
import { LooksRoom, Make, pageOf } from "../src/brain/looks.ts";
import { route } from "../src/core/router.ts";
import { startServer } from "../src/brain/server.ts";
import { Wingman } from "../src/brain/wingman.ts";

process.env.WINGMAN_QUIET = "1"; process.env.WINGMAN_TOKEN = "owner"; process.env.WINGMAN_WARM = "0"; process.env.WINGMAN_HOST = "127.0.0.1"; process.env.WINGMAN_PUBLIC_URL = "https://wing.example";
for (const k of ["CLAUDE_CODE_OAUTH_TOKEN", "WINGMAN_CLAUDE_LOGIN", "OPENROUTER_API_KEY", "ANTHROPIC_API_KEY", "TACT_MCP_TOKEN", "WINGMAN_CODEX", "GITHUB_TOKEN", "GH_TOKEN"]) delete process.env[k];
const closers: (() => void)[] = []; after(() => closers.forEach(c => c()));

const page = (say: string) => `<!doctype html><html lang="en"><head><title>${say}</title><style>body{margin:0;background:#c33;color:#fff;font:700 60px sans-serif}${"/* room */".repeat(40)}</style></head><body><h1>${say}</h1></body></html>`;
const ways = ["Kiln", "Ledger", "Market"].map(name => ({ name, note: `about ${name}`, plan: `A plan for ${name} that says what stands first, which colours and what type.` }));
const make = (draw: (ask: string, how: string) => string | Promise<string> = ask => `Here it is:\n\`\`\`html\n${page(ask.match(/plan for (\w+)/)?.[1] ?? "x")}\n\`\`\``) => {
  const dir = mkdtempSync(join(tmpdir(), "wm-looks-")), w = new Wingman({ dataDir: dir, db: openDb(join(dir, "w.db")) }), seen: string[] = [];
  w.looks.think = async (_w, how, ask) => { if (/Plan them so/.test(how)) return JSON.stringify({ title: "Blue Kiln page", ways }); seen.push(ask); return draw(ask, how); }; w.looks.check = async html => /CUT/.test(html) ? ["CUT"] : []; w.looks.render = async (html, shape, as) => Buffer.from(`${as ?? "jpeg"} ${shape} ${html.length}`);
  return { w, dir, seen };
};
const brief = Make.parse({ what: "A page for my pottery shop Blue Kiln" });

test("three at once, each with its own direction, there one by one", async () => {
  let free: () => void = () => {}; const held = new Promise<void>(r => { free = r; }), { w, seen } = make(async ask => { if (/plan for Market/.test(ask)) await held; return page(ask.match(/plan for (\w+)/)![1]!); }), events: string[] = []; w.on((e: any) => { if (e.type === "looks") events.push(e.id); });
  const { looks, done } = await w.looks.make(brief); assert.deepEqual(looks.items.map(x => [x.name, x.state]), [["Kiln", "making"], ["Ledger", "making"], ["Market", "making"]]);
  for (let i = 0; i < 100 && w.looks.get(looks.id)!.items.filter(x => x.state === "ready").length < 2; i++) await new Promise(r => setTimeout(r, 5));
  assert.deepEqual(w.looks.get(looks.id)!.items.map(x => x.state), ["ready", "ready", "making"], "nobody waits for the slowest"); free(); assert.ok((await done).items.every(x => x.state === "ready"));
  assert.equal(seen.length, 3); assert.ok(events.length >= 4); assert.match(w.looks.html(looks.id, 1)!, /^<!doctype html>[\s\S]*Ledger[\s\S]*<\/html>$/); assert.equal(w.looks.which(looks, "the second one"), 1); assert.equal(w.looks.which(looks, "market"), 2); assert.equal(w.looks.which(looks, "3"), 2);
});

test("one that comes out wrong is tried again, then said so; a change that fails leaves what was there", async () => {
  let n = 0; const { w } = make((ask, how) => { if (/finished design as one HTML file/.test(how)) return "Sorry, I can't."; return /plan for Kiln/.test(ask) && n++ === 0 ? "<html>cut off" : /plan for Ledger/.test(ask) ? "no" : page("ok"); });
  const l = await (await w.looks.make(brief)).done; assert.deepEqual(l.items.map(x => x.state), ["ready", "failed", "ready"]); const was = w.looks.html(l.id, 0);
  await assert.rejects(w.looks.change(l.id, 0, "darker"), /as it was/); assert.equal(w.looks.html(l.id, 0), was); assert.equal(w.looks.get(l.id)!.items[0]!.state, "ready"); await assert.rejects(w.looks.online(l.id, 1), /didn't work out/);
  assert.equal(pageOf("<html><body>short</body></html>"), null); assert.equal(pageOf("no page at all"), null);
});

test("words that are cut off go back once, before the owner sees it", async () => {
  let fixes = 0; const { w } = make((ask, how) => { if (/finished design as one HTML file/.test(how)) { fixes++; assert.match(ask, /cut off by an edge: “CUT”/); return page(/Kiln CUT/.test(ask) ? "Kiln fits" : "CUT still"); } return page(`${ask.match(/plan for (\w+)/)![1]} ${/plan for Market/.test(ask) ? "ok" : "CUT"}`); });
  const l = await (await w.looks.make(brief)).done; assert.equal(fixes, 2, "only the ones that need it"); assert.match(w.looks.html(l.id, 0)!, /Kiln fits/); assert.match(w.looks.html(l.id, 1)!, /Ledger CUT/, "no better, so the first one stays"); assert.ok(l.items.every(x => x.state === "ready"));
});

test("changed in place, online under a name that is free, and what is online follows the change", async () => {
  const { w, dir, seen } = make((ask, how) => /finished design as one HTML file/.test(how) ? page("Darker") : page("First")), l = await (await w.looks.make(brief)).done;
  const v = l.items[0]!.v, c = await w.looks.change(l.id, 0, "darker please"); assert.ok(c.items[0]!.v > v); assert.match(seen.at(-1)!, /darker please[\s\S]*<h1>First/); assert.match(w.looks.html(l.id, 0)!, /Darker/); assert.match(w.looks.html(l.id, 1)!, /First/);
  assert.equal(w.looks.view(c).url, null, "nothing is online by itself"); const a = await w.looks.online(l.id, 1); assert.equal(a.url, "https://wing.example/s/blue-kiln-page/"); assert.match(readFileSync(join(dir, "sites", "blue-kiln-page", "index.html"), "utf8"), /First/);
  await w.looks.change(l.id, 1, "darker"); assert.match(readFileSync(join(dir, "sites", "blue-kiln-page", "index.html"), "utf8"), /Darker/); assert.equal((await w.looks.online(l.id, 1)).url, a.url, "the same page, not a second one");
  const other = await (await w.looks.make(brief)).done; assert.equal((await w.looks.online(other.id, 0)).url, "https://wing.example/s/blue-kiln-page-2/", "never over another page");
  const f = await w.looks.paper(l.id, 2); assert.equal(f.name, "Blue Kiln page (Market).pdf"); assert.ok(w.shelf.list().some(x => x.id === f.id)); w.looks.empty(); assert.ok(!existsSync(join(dir, "looks", l.id))); assert.equal(w.looks.latest(), null);
});

test("stop ends the drawing: nothing lands later, not on the public page either, and two changes build on each other", async () => {
  let hold: Record<string, () => void> = {}; const { w, dir } = make(async (ask, how) => { const say = ask.match(/wants changed: (.*)/)?.[1]; if (!/finished design as one HTML file/.test(how)) return page("base"); if (/slow/.test(say!)) await new Promise<void>(r => { hold[say!] = r; }); return page(`${ask.match(/<h1>(.*)<\/h1>/)![1]} +${say}`); });
  const l = await (await w.looks.make(brief)).done; await w.looks.online(l.id, 0); const live = () => readFileSync(join(dir, "sites", "blue-kiln-page", "index.html"), "utf8").match(/<h1>(.*)<\/h1>/)![1], tick = () => new Promise(r => setTimeout(r, 10));
  const old = w.looks.change(l.id, 0, "slow red").catch(e => e.message); await tick(); await (w as any).control("kill"); const blue = w.looks.change(l.id, 0, "blue"); hold["slow red"]!(); assert.match(await old, /^Stopped/); await blue; await tick(); assert.equal(live(), "base +blue", "the stopped one never lands");
  const a = w.looks.change(l.id, 0, "slow prices"), b = w.looks.change(l.id, 0, "green"); await tick(); hold["slow prices"]!(); await Promise.all([a, b]); assert.equal(live(), "base +blue +slow prices +green");
  const f = await w.looks.paper(l.id, 1); assert.ok(f); assert.equal(w.looks.get(l.id)!.picked, 0, "a PDF of another one changes nothing about what is online");
  const frees: (() => void)[] = []; w.looks.think = async (_a, how) => { if (/Plan them so/.test(how)) return JSON.stringify({ title: "Two", ways }); await new Promise<void>(r => { frees.push(r); }); return page("late"); }; const two = await w.looks.make(brief); await tick(); w.looks.stop(); frees.forEach(f => f()); await assert.rejects(two.done); assert.ok(w.looks.get(two.looks.id)!.items.every(x => x.state === "failed"));
});

test("which one is meant: by name also in an older set, by number in the newest; and the words reach the designs, not the screen", async () => {
  const { w } = make(), one = await (await w.looks.make(brief)).done, keep = w.looks.think; w.looks.think = async (a, how, ask, ...r) => /Plan them so/.test(how) ? JSON.stringify({ title: "Flyer", ways: ways.map((x, i) => ({ ...x, name: ["Red", "Second Hand", "Blue"][i] })) }) : keep(a, how, ask, ...r); const two = await (await w.looks.make(brief)).done;
  assert.deepEqual([w.looks.mean("Ledger")!.l.id, w.looks.mean("Ledger")!.i], [one.id, 1]); assert.deepEqual([w.looks.mean("the third one")!.l.id, w.looks.mean("the third one")!.i], [two.id, 2]); assert.equal(w.looks.mean("second hand")!.i, 1); assert.equal(w.looks.mean()!.i, -1);
  for (const s of ["Change “Wax Pack”: bigger text and call it a day", "Change “Wax Pack”: make it darker"]) assert.equal(route(s, { app: "com.ebay.mobile" }).lane, "quick", s);
  assert.equal(route("make the second one darker", { app: "com.ebay.mobile", looks: true }).lane, "quick"); assert.equal(route("tap the second one", { app: "com.ebay.mobile" }).lane, "screen");
  // Whoever answers, the card belongs to what was asked.
  const cards: any[] = []; w.on((e: any) => { if (e.type === "card") cards.push(e); }); (w as any).parentTask.run(77, () => w.show({ kind: "looks", id: two.id }, { task: null })); assert.equal(cards[0].task, 77); assert.equal(w.shelf.ofTask(77).length, 1);
});

test("a restart in the middle leaves nothing spinning", async () => {
  const { w, dir } = make(), l = await (await w.looks.make(brief)).done; w.db.prepare("update looks set items=? where id=?").run(JSON.stringify(l.items.map((x, i) => ({ ...x, state: "making", ...(i === 2 ? { name: "New" } : {}) }))), l.id); rmSync(join(dir, "looks", l.id, "2.html"));
  assert.deepEqual(new LooksRoom(w).get(l.id)!.items.map(x => x.state), ["ready", "ready", "failed"]);
});

test("the app gets pictures and actions with the owner's token; the page itself only by an address nobody can guess", async () => {
  const { w } = make(), l = await (await w.looks.make(brief)).done, srv = startServer(w, 0); await new Promise(r => srv.once("listening", r)); closers.push(() => { srv.closeAllConnections(); srv.close(); });
  const at = `http://127.0.0.1:${(srv.address() as any).port}`, mine = { authorization: "Bearer owner" }, v = await (await fetch(`${at}/v1/looks/${l.id}`, { headers: mine })).json() as any;
  assert.equal(v.items[0].page, `https://wing.example/l/${l.id}/0`); assert.equal(v.what, undefined); assert.equal((await fetch(`${at}/v1/looks/${l.id}`)).status, 401);
  const pic = await fetch(`${at}/v1/looks/${l.id}/0`, { headers: mine }); assert.equal(pic.headers.get("content-type"), "image/jpeg");
  const open = await fetch(`${at}/l/${l.id}/0`); assert.equal(open.status, 200); assert.match(open.headers.get("content-security-policy")!, /^sandbox/); assert.equal((await fetch(`${at}/l/${"a".repeat(22)}/0`)).status, 404); assert.notEqual((await fetch(`${at}/l/..%2f..%2fw.db/0`)).status, 200);
  const on = await fetch(`${at}/v1/looks/${l.id}/2/online`, { method: "POST", headers: mine, body: "{}" }); assert.equal((await on.json() as any).url, "https://wing.example/s/blue-kiln-page/"); assert.equal((await fetch(`${at}/v1/looks/${l.id}/2/change`, { method: "POST", headers: mine, body: "{}" })).status, 400);
});

test("a real browser draws them, runs none of their scripts, and prints one page", { skip: !LooksRoom.here }, async () => {
  const b = new Browsers(mkdtempSync(join(tmpdir(), "wm-draw-"))), html = page("Hello").replace("</body>", "<script>document.body.innerHTML = ''; document.title = 'ran'</script></body>");
  const jpg = await b.render(html, { width: 1180, height: 1475 }); assert.equal(jpg.subarray(0, 2).toString("hex"), "ffd8"); assert.ok(jpg.length > 8000, "something is on it");
  const sheet = (body: string) => page("x").replace(/<h1>.*<\/h1>/, body), size = { width: 1000, height: 1414 };
  assert.deepEqual(await b.cutOff(sheet(`<p style="white-space:nowrap;margin:0">Throw your own cup on the wheel at the pier</p><div style="width:200px;overflow:hidden;white-space:nowrap">Harbour Studio</div><a style="position:absolute;left:-9999px">Skip to content</a><p style="font-size:20px">All of this fits.</p>`), size, true), ["Throw your own cup on the wheel at the pier", "Harbour Studio"]);
  assert.deepEqual(await b.cutOff(sheet(`<p style="margin:1400px 0 0">Too low</p>`), size, true), ["Too low"]); assert.deepEqual(await b.cutOff(sheet(`<p style="margin:1400px 0 0">Too low</p>`), size, false), [], "a page goes on below");
  const pdf = await b.render(html, { width: 1000, height: 1414 }, "pdf"); assert.equal(pdf.subarray(0, 5).toString(), "%PDF-"); const pages = (x: Buffer) => (x.toString("latin1").match(/\/Type ?\/Page\b/g) ?? []).length; assert.equal(pages(pdf), 1);
  assert.ok(pages(await b.render(html.replace("</h1>", `</h1><p style="height:4000px">long</p>`), { width: 1180, height: 1475 }, "pdf", 800)) > 1, "a page goes on over several sheets");
});
