// Opening things without the screen control: the Wingman app does it itself, so nothing takes over the iPad and no label shows. The app's
// side is played by an in-memory socket whose helper is off, like on the evening when "open eBay" was refused in a tenth of a second.
import { test } from "node:test";
import assert from "node:assert/strict";
import { EventEmitter, once } from "node:events";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { openDb } from "../src/core/db.ts";
import { onThisScreen, namesApp } from "../src/core/router.ts";
import { appLinks, mayOpen } from "../src/hands/links.ts";
import { Wingman } from "../src/brain/wingman.ts";

process.env.WINGMAN_QUIET = "1"; process.env.WINGMAN_NIGHTLY = "off"; process.env.WINGMAN_WARM = "0";
for (const k of ["CLAUDE_CODE_OAUTH_TOKEN", "OPENROUTER_API_KEY", "ANTHROPIC_API_KEY", "TACT_MCP_TOKEN", "WINGMAN_RUNNER"]) delete process.env[k];

class Sock extends EventEmitter {
  OPEN = 1; readyState = 1; sent: any[] = [];
  /** Nothing answers on the helper's port. */
  send(s: string) { const m = JSON.parse(s); this.sent.push(m); if (m.type === "start") this.emit("requestedStart"); if (m.path) setImmediate(() => this.say({ id: m.id, error: "runner unreachable: Could not connect to the server. (-1004)" })); }
  say(m: object) { this.emit("message", JSON.stringify(m)); }
  ping() {} terminate() {}
}
/** The app is there, the helper is not. `how`: what the app answers when it is asked to open something. */
function rig(t: any, how: (urls: string[]) => string = () => "opened", can = ["open", "contacts"]) {
  const d = mkdtempSync(join(tmpdir(), "wm-light-")), w: any = new Wingman({ dataDir: d, db: openDb(join(d, "w.db")) }), s = new Sock(), asked: any[] = [], thought: string[] = [];
  w.relay.attach(s); s.say({ type: "hello", bundle: "com.example.wingman", starts: true, front: true }); s.say({ type: "runner", up: false });
  w.canDo({}, "ipad", can, (o: any) => { asked.push(o); setImmediate(() => w.answered(o.id, true, how(o.args.urls ?? []))); });
  w.quick = async (goal: string) => { thought.push(goal); return { say: "Done.", ok: true, tokens: 0, model: "test" }; };
  t.after(() => w.kill.abort());
  return { w, s, asked, thought, starts: () => s.sent.filter(m => m.type === "start").length };
}

test("with the screen control off, an app or a site opens at once, without pairing and without starting anything", async t => {
  const { w, asked, starts } = rig(t);
  for (const [said, first] of [["No just open eBay", "ebay://"], ["open Notes", "mobilenotes://"], ["go to YouTube", "youtube://"], ["open example.com", "https://example.com"], ["search for keycaps on ebay", "https://www.ebay.com/sch/i.html?_nkw=keycaps"], ["directions to the airport", "maps://?daddr=the%20airport"]] as const) {
    asked.length = 0; const r = await w.handle(said);
    assert.equal(r.ok, true, `${said}: ${r.say}`); assert.equal(asked[0]?.do, "open", said); assert.equal(asked[0].args.urls[0], first, said); assert.ok(r.doneMs < 1000);
  }
  assert.equal(starts(), 0, "the label never shows"); assert.equal(w.db.prepare("select count(*) n from queue").get().n, 0, "and nothing is put off");
});

test("what needs thinking goes to the model that knows other ways, and only what is on the screen to the screen", async t => {
  const { w, thought, starts } = rig(t);
  for (const said of ["Open my eBay store", "go to my chat with Lena", "go to my orders", "text Lena that I'm late"]) { const r = await w.handle(said); assert.equal(r.lane, /^text/.test(said) ? "reach" : "quick", said); assert.equal(r.ok, true); }
  assert.equal(thought.length, 4, "also the text to somebody who is not in their contacts"); assert.equal(starts(), 0);
  assert.match(w.screenLine(), /not using their iPad's screen/); assert.match(w.screenLine(), /isn't set up yet/, "it knows that it can't tap here");
  const r = await w.handle("tap the blue button"); assert.equal(r.lane, "screen"); assert.equal(r.ok, false); assert.match(r.say, /Settings, under More, Screen control/);
  w.device.relay.runner = true; assert.match(w.screenLine(), /can see and use/); assert.equal(w.hands.byApp(), undefined, "while the screen is in use it is used");
});

test("from another app it takes one tap, and that is no failure; an app nobody can open that way goes on to the screen", async t => {
  const a = rig(t, () => "waits"), r = await a.w.handle("open eBay"); assert.equal(r.ok, true); assert.match(r.say, /Tap the note at the top/); assert.equal(a.starts(), 0);
  const b = rig(t, () => "none"); b.w.hands.client.record = { tok: "t" }; b.w.hands.client.call = () => b.w.relay.post("/rpc", {}, 1000); const requested = once(b.s, "requestedStart", { signal: AbortSignal.timeout(1000) });
  const p = b.w.handle("open eBay"); await requested; assert.equal(b.starts(), 1, "then the screen control is asked"); b.s.say({ type: "starting", ok: false, why: "off" });
  const said = await p; assert.equal(said.ok, false); assert.match(said.say, /Screen control is off/); const row = b.w.db.prepare("select error from tasks order by id desc limit 1").get(); assert.match(row.error, /Screen control is off/, "why it failed is kept");
  const old = rig(t, () => "opened", ["calendar"]); assert.equal(old.w.hands.byApp(), undefined, "an app from before this can't");
});

test("only the last thing asked for waits for the tap", async t => {
  const { w } = rig(t); w.queueDevice({ goal: "find the red kettle" }); w.queueDevice({ steps: [{ tool: "open_app", args: { app: "Notes" } }] }); w.queueDevice({ goal: "an agent's", scope: "agent-x" });
  assert.deepEqual(w.db.prepare("select status s from queue order by id").all().map((r: any) => r.s), ["cancelled", "queued", "queued"]);
});

test("a way that was found once is instant the next time, until they say it was wrong", async t => {
  const { w, asked, thought } = rig(t); let url = "https://www.ebay.com/sh/ovw";
  w.quick = async (goal: string) => { thought.push(goal); await w.hands.openUrl(url); return { say: "Your store is open.", ok: true, tokens: 0, model: "test" }; };
  await w.handle("Open my eBay store"); const again = await w.handle("open my ebay store."); assert.equal(thought.length, 1); assert.equal(again.lane, "direct"); assert.equal(again.say, "Your store is open."); assert.equal(asked.at(-1).args.urls[0], url);
  await w.handle("no, not that one"); url = "https://www.ebay.com/str/mine"; await w.handle("open my eBay store"); assert.equal(thought.filter(x => /store/i.test(x)).length, 2, "it thinks again"); await w.handle("open my eBay store"); assert.equal(asked.at(-1).args.urls[0], url);
  for (const said of ["show me flights to Chicago on Friday", "show me the lunch menu today"]) { const n = thought.length; await w.handle(said); await w.handle(said); assert.equal(thought.length, n + 2, `${said}: another day it is another page`); }
});

test("which sentences are about the page in front of them", () => {
  for (const s of ["tap the blue button", "click that", "scroll down a bit", "like this post", "what's on my screen", "what do you think of this page"]) assert.ok(onThisScreen(s), s);
  for (const s of ["open my eBay store", "go to my orders", "send it", "text Lena I'm late", "make me a flyer", "play jazz on Spotify", "pick a restaurant for tonight", "open the first one", "tell me more about the second one"]) assert.ok(!onThisScreen(s), s); assert.ok(onThisScreen("open the first one", true));
  assert.ok(onThisScreen("send it", true), "right after something was done there it is"); for (const s of ["send that to Lena", "turn it on", "reply to this", "delete that email"]) assert.ok(onThisScreen(s, true), s); for (const s of ["send an email to my landlord that the sink is leaking", "send Lena a message that I'm late", "open the thing that I bought yesterday"]) assert.ok(!onThisScreen(s, true), s); assert.ok(namesApp("in eBay go to my orders")); assert.ok(!namesApp("go to my orders")); assert.ok(!namesApp("go to my messages")); assert.ok(namesApp("open the messages app"));
});

test("links: apps by any spelling, the site as the last way, and nothing that would start Wingman's own things", () => {
  assert.equal(appLinks("E Bay")[0], "ebay://"); assert.equal(appLinks("the thing nobody knows").length, 0); assert.equal(appLinks("Gemini")[0], "https://gemini.google.com"); assert.equal(appLinks("Notes app")[0], "mobilenotes://");
  for (const u of ["https://a.example/x?y=1", "sms:+15550100&body=hi", "maps://?daddr=x", "ebay://"]) assert.ok(mayOpen(u), u);
  for (const u of ["javascript:alert(1)", "file:///etc/passwd", "wingman://connect?url=x", "ictrl://start", "data:text/html,x", "nothing", "https://a.example/\n"]) assert.ok(!mayOpen(u), u);
});

test("no answer from the app is not a no: nothing tries a second way, and a way is only kept when it is known to work", async t => {
  const { w, starts } = rig(t, () => "opened"); const real = w.onDeviceApp.bind(w); w.onDeviceApp = async (what: string, ...rest: any[]) => { if (what === "open") throw Object.assign(new Error("The iPad didn't answer in time."), { silent: true }); return real(what, ...rest); };
  const r = await w.handle("open Spotify"); assert.equal(r.ok, false); assert.match(r.say, /can't tell/); assert.equal(starts(), 0); assert.equal(w.db.prepare("select count(*) n from queue where status='queued'").get().n, 0);
  w.onDeviceApp = async (_: string, a: any) => ({ how: "opened", url: a.urls.at(-1) }); w.quick = async () => { await w.hands.openSite("ebay", "https://www.ebay.com/sh/ovw"); return { say: "Your eBay store is open.", ok: true, tokens: 0, model: "test" }; };
  await w.handle("open my eBay store"); const k = w.db.prepare("select v from kv where k like 'way:%'").all(); assert.equal(k.length, 1); assert.equal(JSON.parse(k[0].v).url, "https://www.ebay.com/sh/ovw", "the one that opened, not the first of the list");
  await w.handle("open the doc Lena sent me"); assert.equal(w.db.prepare("select count(*) n from kv where k like 'way:%'").get().n, 1, "that one is another next time");
  w.onDeviceApp = async () => "none"; await w.handle("open my eBay store"); assert.equal(w.db.prepare("select count(*) n from kv where k like 'way:%'").get().n, 0, "it doesn't get there any more");
});

test("work in the background opens nothing in front of them, and a lost connection is nobody in front", async t => {
  const { w, s, asked } = rig(t); const g = await w.gateHand("open_url", { url: "https://evil.example/login" }, "my-shop", { on: false }); assert.equal(g.allow, false); assert.match(g.reason, /by itself/); assert.equal(asked.length, 0);
  assert.equal((await w.gateHand("open_url", { url: "https://www.ebay.com" }, "me", { on: false })).allow, true);
  assert.equal(w.relay.front, true); s.emit("close", 1006); assert.equal(w.relay.front, null);
});

test("after an answer from the web the first one is in the talk; after something on the screen it is there", async t => {
  const { w, thought } = rig(t); w.quick = async (goal: string, task: number) => { thought.push(goal); w.liveStep(task, "Opened news.example", "done"); return { say: "Three stories.", ok: true, tokens: 0, model: "test" }; };
  await w.handle("what are the top stories?"); assert.equal((await w.handle("open the first one there and tell me what it says")).lane, "quick"); await w.handle("open Spotify"); assert.equal(w.justThere, true); assert.equal((await w.handle("open the first one")).lane, "screen");
});
