import { test, type TestContext } from "node:test";
import assert from "node:assert/strict";
import { setTimeout as wait } from "node:timers/promises";
import { FakeRunner } from "../src/ictrl/fake-runner.ts";
import { HttpTransport, RunnerError } from "../src/ictrl/client.ts";
import { Hands, type Aim } from "../src/hands/hands.ts";
import { matchApp, isBundle } from "../src/hands/apps.ts";
import { runTool, type Gate } from "../src/hands/mcp.ts";
import { handTool } from "../src/hands/tools.ts";
import { parsePageSource, compactElements } from "../src/ictrl/pagesource.ts";

async function rig(t: TestContext) {
  const runner = new FakeRunner(), http = new HttpTransport(await runner.listen());
  t.after(() => runner.close());
  const link = { session: 1, label: "test", post: http.post.bind(http), get: http.get.bind(http) };
  const hands = new Hands(link, null);
  await hands.client.pair("test");
  const sent = (m: string) => runner.log.filter(c => c.method === m).map(c => c.params);
  const learn = async () => {
    await hands.read();
    // Each connection learns its own capabilities asynchronously, after device_info responds.
    for (let i = 0; i < 500 && !hands["tags"]; i++) await wait(5);
    assert.ok(hands["tags"], "the current connection learned its capabilities");
  };
  return { runner, pad: runner.ipad, hands, link, sent, learn };
}
const text = (r: any) => r.content[0].text as string;

test("apps: a name opens the app that carries it, never one that looks alike", () => {
  const app = (name: string, bundle_id: string) => ({ name, bundle_id });
  assert.equal(matchApp("YouTube", [app("YouTube Music", "com.google.ios.youtubemusic")]), undefined);
  assert.equal(matchApp("YouTube", [app("YouTube Music", "com.google.ios.youtubemusic"), app("YouTube", "com.google.ios.youtube")]), "com.google.ios.youtube");
  assert.equal(matchApp("ebay", [app("eBay online shopping & selling", "com.ebay.iphone")]), "com.ebay.iphone");
  assert.equal(matchApp("eBay", [app("eBay: Shop & Sell", "x.y.z")]), "x.y.z");
  assert.equal(matchApp("gmail", [app("Gmail - Email by Google", "com.google.Gmail")]), "com.google.Gmail");
  assert.equal(matchApp("docs", [app("Google Docs", "com.google.Docs")]), "com.google.Docs");
  assert.equal(matchApp("google", [app("Google Docs", "com.google.Docs")]), undefined);
  assert.equal(matchApp("amazon", [app("Amazon Music", "com.amazon.mp3")]), undefined);
  assert.equal(matchApp("", [app("", "a.b.c")]), undefined);
  assert.ok(isBundle("com.apple.calculator")); assert.ok(!isBundle("Trip.com"));
});

test("hands: an app that comes with the device opens with one call, others are searched once", async t => {
  const { runner, hands, pad } = await rig(t);
  await hands.openApp("Messages");
  assert.deepEqual(runner.calls, ["launch_app"]);
  await hands.openApp("Calculator"); await hands.read();
  await hands.openApp("notes");
  assert.equal(await hands.openApp("calculator"), "opened com.apple.calculator");
  assert.equal(runner.calls.filter(c => c === "resolve_app").length, 1, "remembered once it was seen in front");
  // The remembered app is gone: forget it, search once more.
  hands.notes.set("app:calculator", "com.old.calculator"); pad.foreground = "com.apple.springboard";
  await hands.openApp("Calculator");
  assert.equal(pad.foreground, "com.apple.calculator");
});

test("hands: nothing opens when no app carries the name", async t => {
  const { runner, hands, pad } = await rig(t);
  pad.resolve = () => [{ name: "YouTube Music", bundle_id: "com.google.ios.youtubemusic" }];
  await assert.rejects(hands.openApp("YouTube"), /I couldn't find an app called YouTube\./);
  assert.ok(!runner.calls.includes("launch_app"));
});

test("hands: a site opens in its app, or as a page when the device has no app for it, never both", async t => {
  const { runner, hands, pad, sent } = await rig(t);
  let left = 0; hands.onLeaving = () => { left++; };
  await hands.openSite("Calculator", "https://calc.example"); assert.equal(sent("open_url").length, 0); assert.equal(left, 1);
  await hands.openSite("eBay", "https://www.ebay.com");
  assert.deepEqual(sent("open_url"), [{ url: "https://www.ebay.com", settle: false }]); assert.equal(left, 2);
  const searches = sent("resolve_app").length;
  await hands.openSite("eBay", "https://www.ebay.com");
  assert.equal(sent("resolve_app").length, searches, "not searched again today");
  // The launch may have run: never try a second way.
  const call = hands.client.call.bind(hands.client);
  hands.client.call = (async (m: string, p: any, ms: number) => { if (m === "launch_app") throw new Error("relay timeout"); return call(m, p, ms); }) as any;
  await assert.rejects(hands.openSite("Mail", "https://mail.example"), (e: any) => e.sent === true);
  assert.equal(sent("open_url").length, 2); assert.ok(runner && pad);
});

test("hands: a slow app gets one more look, and only after something was opened", async t => {
  const { hands, pad, sent } = await rig(t);
  await hands.read();
  const launch = pad.dispatch.bind(pad);
  let pending = "";
  pad.dispatch = (m, p) => {
    if (m === "launch_app") { pending = p.bundle_id; return { foreground_app: "com.apple.springboard" }; }
    const reply = launch(m, p);
    if (m === "page_source" && pending) { pad.foreground = pending; pending = ""; }
    return reply;
  };
  assert.match(await hands.openApp("Notes"), /but com\.apple\.springboard is in front/);
  const before = sent("page_source").length;
  assert.equal((await hands.read()).screen.app, "com.apple.mobilenotes");
  assert.equal(sent("page_source").length - before, 2);
  await hands.read(); assert.equal(sent("page_source").length - before, 3);
});

test("hands: what the runner warns about reaches the model", async t => {
  const { hands, pad } = await rig(t);
  pad.alert = "Allow Mail to send notifications?";
  assert.match((await hands.read()).screen.text, /^A system prompt is on top: Allow Mail/);
  pad.alert = ""; pad.warning = "This is a BROWSER. The tree below is browser chrome ONLY";
  assert.match(text(await runTool(hands, handTool("screen_read")!, {})), /^The page itself cannot be read here/);
  pad.warning = "Could not determine the foreground app";
  assert.equal((await hands.read()).screen.app, "unknown");
});

test("hands: a tap says what it hit, shows where, and new flags wait for a runner that knows them", async t => {
  const { hands, pad, link, sent, learn } = await rig(t);
  const aims: Aim[] = []; hands.onAim = a => aims.push(a);
  pad.foreground = "com.apple.calculator"; await learn();
  assert.equal(await hands.tap([hands.last!.elements.find(e => e.text === "7")!.n], { fresh: true }), "tapped 7");
  assert.deepEqual(aims.map(a => [a.phase, a.w, a.h]), [["move", 1180, 820], ["press", 1180, 820]]);
  assert.deepEqual([aims[0]!.x, aims[0]!.y], [aims[1]!.x, aims[1]!.y]);
  assert.equal(sent("tap")[0].lean, undefined);
  pad.tags = ["wingman-lean"]; await hands.read(); await hands.tap([1], { fresh: true });
  assert.equal(sent("tap")[1].lean, undefined, "asked once per connection");
  link.session = 2; await learn(); await hands.read();
  await hands.tap([1], { fresh: true }); await hands.tap([1]);
  assert.equal(sent("tap")[2].lean, true); assert.equal(sent("tap")[3].lean, undefined);
  assert.equal(sent("page_source").at(-1).lean, true);
  await hands.openApp("Notes"); assert.equal(sent("launch_app").at(-1).settle, false);
  await hands.pointer(true); assert.deepEqual(sent("config"), [{ pointer: true }]);
});

test("hands: several taps ask for the fast way once per connection, and are never sent twice", async t => {
  const { hands, pad, link, sent } = await rig(t);
  pad.foreground = "com.apple.calculator"; pad.tapPoints = false; await hands.read();
  const seven = hands.last!.elements.find(e => e.text === "7")!.n;
  await hands.tap([seven, seven]); await hands.tap([seven, seven]);
  assert.equal(sent("tap_points").length, 1); assert.equal(pad.calc, "7777");
  link.session = 2; pad.tapPoints = true; await hands.read(); await hands.tap([seven, seven]);
  assert.equal(sent("tap_points").length, 2); assert.equal(pad.calc, "777777");
  // It failed for another reason, so some taps may have landed.
  const real = pad.dispatch.bind(pad); pad.dispatch = (m, p) => { if (m === "tap_points") throw Object.assign(new Error("hit an alert"), { code: -32000 }); return real(m, p); };
  const taps = sent("tap").length;
  await assert.rejects(hands.tap([seven, seven]), RunnerError);
  assert.equal(sent("tap").length, taps);
});

test("hands: nothing touches the device while a question is open, and a cancelled wait sends nothing", async t => {
  const { hands, runner } = await rig(t);
  let open!: () => void; hands.hold = () => new Promise(r => { open = r; });
  const home = hands.home(); await hands.read(); await wait(20);
  assert.ok(!runner.calls.includes("home")); assert.ok(runner.calls.includes("page_source"));
  open(); await home; assert.ok(runner.calls.includes("home"));
  const acts = hands.acts; hands.hold = async () => { throw new Error("Stopped."); };
  await assert.rejects(hands.home(), /Stopped/); assert.equal(hands.acts, acts);
});

test("hands: the floating window took a tap: hide it, go back, decide again, once per job", async t => {
  const { hands, pad, sent } = await rig(t);
  const own = "app.example.wingman"; pad.apps.push({ bundle: own, name: "Wingman", screen: () => [{ kind: "Button", label: "Start", x: 10, y: 10, w: 90, h: 40 }] });
  const hidden: boolean[] = []; hands.onBubble = s => hidden.push(s); hands.ownBundle = () => own; hands.newJob();
  pad.foreground = "com.apple.calculator"; await hands.read();
  pad.afterTap = () => { pad.foreground = own; };
  await hands.tap([2]);
  const reads = sent("page_source").length, { screen } = await hands.read();
  assert.equal(screen.app, "com.apple.calculator"); assert.match(screen.note!, /Nothing was tapped/);
  assert.deepEqual(hidden, [false]); assert.equal(sent("launch_app").length, 1); assert.equal(sent("tap").length, 1); assert.equal(sent("page_source").length - reads, 2);
  await hands.tap([2]); assert.equal((await hands.read()).screen.app, own); assert.equal(hidden.length, 1);
  // Opened on purpose, from the Home Screen or by name: leave it.
  hands.newJob(); pad.foreground = "com.apple.springboard"; await hands.read(); await hands.tap([1]);
  assert.equal((await hands.read()).screen.app, own); assert.equal(hidden.length, 1);
});

test("gate: an approved tap lands on the screen it was approved on, or nowhere", async t => {
  const { hands, pad, sent } = await rig(t);
  const tap = handTool("tap")!, pick = (s: string) => hands.last!.elements.find(e => e.text === s)!.n;
  const during = (f: () => unknown): Gate => async () => { await f(); return { allow: true, asked: true }; };
  const calc = async () => { pad.foreground = "com.apple.calculator"; await hands.read(); };
  await calc();
  assert.equal(text(await runTool(hands, tap, { targets: [pick("7")] }, during(() => { pad.foreground = "com.apple.springboard"; }))), "tapped 7");
  assert.equal(pad.calc, "7"); assert.equal(sent("launch_app").length, 1);
  const nothing = async (f: () => unknown, targets: any[] = [pick("8")]) => {
    const n = pad.taps, r = await runTool(hands, tap, { targets }, during(f));
    assert.match(text(r), /The screen changed while waiting/); assert.equal((r as any).isError, true); assert.equal(pad.taps, n);
  };
  await calc(); await nothing(() => { pad.calc = "99"; }); // same button, other content
  await calc(); await nothing(() => { pad.draft = ""; }); pad.draft = null; // the keyboard came up
  await calc(); await nothing(() => { pad.alert = "Allow?"; }); pad.alert = "";
  await calc(); await nothing(() => {}, [{ x: 5, y: 5 }]); // a point on nothing
  await calc(); assert.equal(text(await runTool(hands, tap, { targets: [pick("7")] })), "tapped 7"); assert.match(text(await runTool(hands, tap, { targets: [1] })), /Read the screen again/, "never twice on one read");
  // Without a card: another read in between must not move the numbers.
  await calc();
  const eight = pick("8"), n = pad.taps;
  const r = await runTool(hands, tap, { targets: [eight] }, async () => { pad.foreground = "com.apple.springboard"; await hands.read(); return { allow: true }; });
  assert.match(text(r), /The screen changed/); assert.equal(pad.taps, n);
});

test("gate: apps, links and swipes are judged too; looking is not", async t => {
  const { hands, runner } = await rig(t); const seen: string[] = [];
  const no: Gate = async s => { seen.push(s.name); return { allow: false, reason: "rule" }; };
  for (const [name, args] of [["open_app", { app: "Notes" }], ["open_url", { url: "https://x.example" }], ["swipe", { direction: "up" }], ["home", {}], ["screen_read", {}], ["screenshot", {}]] as const) await runTool(hands, handTool(name)!, args, no);
  assert.deepEqual(seen, ["open_app", "open_url", "swipe", "home"]);
  assert.ok(runner.calls.every(c => ["page_source", "screenshot", "device_info"].includes(c)));
});

test("page source: a row and its label are one element, other things stay apart", () => {
  const els = (...rows: string[]) => compactElements(parsePageSource(["Application, label: 'X', {{0, 0}, {800, 600}}", ...rows].join("\n"))).map(e => `${e.kind} ${e.text}`);
  assert.deepEqual(els("  Cell, label: 'Mom', {{0, 0}, {400, 60}}", "    StaticText, label: 'Mom', {{150, 20}, {100, 20}}"), ["Cell Mom"]);
  assert.deepEqual(els("  Button, {{0, 0}, {100, 40}}", "    StaticText, label: 'Send', {{30, 10}, {40, 20}}"), ["Button Send"]);
  assert.deepEqual(els("  Cell, label: 'Mom', {{0, 0}, {400, 60}}", "    StaticText, label: 'Yesterday', {{320, 20}, {70, 20}}"), ["Cell Mom", "StaticText Yesterday"]);
  assert.deepEqual(els("  Key, label: '7', {{0, 0}, {60, 60}}", "  Key, label: '7', {{100, 0}, {60, 60}}"), ["Key 7", "Key 7"]);
  assert.ok(compactElements(parsePageSource(`Cell, label: '\u2068${"x".repeat(100)}\u2069', {{0, 0}, {40, 40}}`))[0]!.text.endsWith("\u2069"));
});
