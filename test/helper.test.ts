// When the on-screen helper starts, who may use it, and when it ends. The app's side is played by an in-memory socket:
// it starts the helper when asked, unless it is behind another app or control is off.
import { test } from "node:test";
import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { RelayTransport } from "../src/hands/relay.ts";
import { TeachSession } from "../src/core/teach.ts";
import { FakeRunner } from "../src/ictrl/fake-runner.ts";
import { buildSystem, HELPER, Wingman } from "../src/brain/wingman.ts";
import { openDb } from "../src/core/db.ts";

process.env.WINGMAN_QUIET = "1"; process.env.WINGMAN_NIGHTLY = "off"; process.env.WINGMAN_WARM = "0";
for (const k of ["CLAUDE_CODE_OAUTH_TOKEN", "OPENROUTER_API_KEY", "ANTHROPIC_API_KEY", "TACT_MCP_TOKEN", "WINGMAN_RUNNER"]) delete process.env[k];
const wait = (ms: number) => new Promise(r => setTimeout(r, ms));
const until = async (f: () => boolean, ms = 5000) => { for (const t = Date.now(); Date.now() - t < ms && !f();) await wait(5); assert.ok(f(), "timed out waiting"); };
const DAY = 86_400_000, SAFARI = "com.apple.mobilesafari", EBAY = "com.ebay.iphone", OWN = "com.example.wingman";

class Sock extends EventEmitter {
  OPEN = 1; readyState = 1; sent: any[] = [];
  constructor(public answer?: (m: any) => any, public told?: (m: any) => void) { super(); }
  send(s: string) { const m = JSON.parse(s); this.sent.push(m); if (m.path) void Promise.resolve(this.answer?.(m)).then(r => r && this.say({ id: m.id, ...r })); else this.told?.(m); }
  say(m: object) { this.emit("message", JSON.stringify(m)); }
  ping() { setImmediate(() => this.emit("pong")); }
  terminate() { this.drop(1006); }
  drop(code: number) { if (this.readyState === 3) return; this.readyState = 3; setImmediate(() => this.emit("close", code)); }
}
const REFUSED = { error: "runner unreachable: Could not connect to the server. (-1004)" }, CUT = { error: "runner unreachable: The network connection was lost. (-1005)" };

/** `lag`: how long after its answer to stop_server the helper is really gone. What runs then is cut off, as on the iPad. */
async function rig(t: any, o: { lag?: number } = {}) {
  const runner = new FakeRunner(), host = await runner.listen(), d = mkdtempSync(join(tmpdir(), "wm-"));
  const page = (bundle: string, name: string, label: string) => runner.ipad.apps.push({ bundle, name, screen: () => [{ kind: "Button", label, x: 10, y: 60, w: 60, h: 44 }] } as any);
  page(OWN, "Wingman", "Talk"); page(EBAY, "eBay", "Orders");
  runner.ipad.foreground = SAFARI;
  const w: any = new Wingman({ dataDir: d, db: openDb(join(d, "w.db")) });
  // What the app says to "start", whether Wingman comes to the front with the helper, and what happened.
  const st = { mode: "front" as "front" | "behind" | "off", down: false, brings: "", starts: [] as string[], stops: 0, spoken: [] as string[] };
  w.on("event", (e: any) => { if (e.type === "speak") st.spoken.push(e.text); });
  const up = (on: boolean) => { st.down = !on; if (on && st.brings) runner.ipad.foreground = st.brings; w.relay.ws?.emit("message", JSON.stringify({ type: "runner", up: on })); };
  const answer = async (m: any) => {
    if (st.down) return REFUSED;
    if (o.lag && m.method === "POST") { await wait(120); if (st.down) return CUT; }
    const res = await fetch(`http://${host}${m.path}`, { method: m.method, headers: { "content-type": "application/json" }, body: m.body ? JSON.stringify(m.body) : undefined }).catch(() => null);
    return res === null ? REFUSED : { status: res.status, body: await res.json(), device: res.headers.get("x-ictrl-device") ?? undefined };
  };
  const s: Sock = new Sock(answer, m => {
    if (m.type !== "start") return;
    st.starts.push(m.why);
    if (st.mode === "front") { s.say({ type: "starting", ok: true }); setTimeout(() => up(true), 10); } else s.say({ type: "starting", ok: false, why: st.mode });
  });
  w.relay.attach(s); s.say({ type: "hello", bundle: OWN, starts: true }); s.say({ type: "runner", up: true });
  await w.hands.client.pair("t");
  const call = w.hands.client.call.bind(w.hands.client);
  w.hands.client.call = async (m: string, p: any, ms: number) => {
    const r = await call(m, p, ms);
    if (m === "config" && p?.stop_server) { st.stops++; if (o.lag) setTimeout(() => { st.down = true; }, o.lag); else setTimeout(() => up(false), 1); } // the app hears of it late
    return r;
  };
  t.after(async () => { w.teaching?.stop(); w.kill.abort(); s.drop(1000); await runner.close(); });
  const rows = () => w.db.prepare("select id, status, task, result from queue order by id").all().map((r: any) => ({ ...r, task: JSON.parse(r.task) }));
  /** The helper rests and he is in another app. */
  const elsewhere = async (app = SAFARI) => { runner.ipad.foreground = app; await w.hands.read(); up(false); st.mode = "behind"; st.starts.length = 0; };
  /** He taps the notification: Wingman and the helper come up. */
  const tapped = () => { st.mode = "front"; st.brings = OWN; runner.calls.length = 0; runner.log.length = 0; up(true); };
  return { w, runner, s, st, up, rows, elsewhere, tapped, opened: () => runner.log.filter(l => l.method === "launch_app").map(l => l.params.bundle_id) };
}
/** A screen model that answers with what `fn` says. */
const model = (fn: (messages: any[], n: number) => Promise<string> | string) => { let n = 0; return async (messages: any[], onDelta: any, signal?: AbortSignal) => { const text = (await fn(messages, n++)) + "\n"; signal?.throwIfAborted(); onDelta(text); return { text, input: 1, output: 1, model: "fake", ms: 1, firstTokenMs: 1 }; }; };
/** One that never comes to an end: it opens one app and then the other. */
const restless = (seen: { turns: number }) => model(async (_m, n) => { seen.turns++; await wait(15); return n % 2 ? 'open "Mail"' : 'open "Notes"'; });

test("stop: what waits for the helper goes too, and never happens later", async t => {
  const { w, st, up, rows, elsewhere, tapped, opened } = await rig(t);
  await elsewhere();
  assert.match((await w.handle("open Notes")).say, /Tap the note at the top/);
  assert.equal((await w.handle("cancel")).say, "Cancelled.");
  assert.equal(rows()[0].status, "cancelled");
  tapped(); await wait(80); assert.deepEqual(opened(), []);
  up(false); st.mode = "behind"; await w.handle("open Notes"); await w.handle("stop everything");
  assert.equal(rows()[1].status, "cancelled");
});

test("stop: a job that waited for the helper ends when it already runs", async t => {
  const { w, runner, rows, elsewhere, tapped } = await rig(t), seen = { turns: 0 };
  await elsewhere(); w.fastChat = restless(seen);
  assert.match((await w.handle("find the kettle on this page")).say, /Tap the note at the top/);
  tapped(); await wait(30); runner.ipad.foreground = SAFARI; await until(() => seen.turns >= 2);
  await w.handle("cancel"); await wait(40);
  const at = [seen.turns, runner.calls.length]; await wait(250);
  assert.deepEqual([seen.turns, runner.calls.length], at, "nothing more is asked or done");
  assert.equal(rows()[0].status, "cancelled");
});

test("stop: a step that waits for the helper to start is not done once it is there", async t => {
  const { w, st, up, rows, opened, s } = await rig(t), told = s.told!;
  up(false); s.told = m => m.type === "start" ? void setTimeout(() => told(m), 80) : told(m); // opening the helper takes a while
  for (const [said, stop, say] of [["open Notes", "cancel", "Stopped."], ["go home", "let go of my iPad", "Stopped."], ["open Notes", "no, open Calculator", ""]] as const) {
    const r = w.handle(said); await wait(30); await w.handle(stop); assert.equal((await r).say, say, said); await wait(120);
    if (stop !== "no, open Calculator") up(false);
  }
  assert.deepEqual(opened(), ["com.apple.calculator"]); assert.equal(rows().length, 0); assert.ok(st);
});

test("a job he ended himself is not kept for later", async t => {
  const { w, st, up, rows, opened, runner } = await rig(t);
  up(false); st.mode = "off";
  const r = await w.handle("open Mail");
  assert.equal(r.say, "Screen control is off. You can turn it on in Settings."); assert.equal(r.ok, false); assert.equal(rows().length, 0);
  st.mode = "front"; runner.log.length = 0;
  assert.equal((await w.handle("open Notes")).ok, true); await wait(80);
  assert.deepEqual(opened(), ["com.apple.mobilenotes"]);
});

test("a job that waited and a new request take turns on the screen", async t => {
  const { w, st, rows, elsewhere } = await rig(t), seq: string[] = [], n: Record<string, number> = {};
  await elsewhere();
  w.fastChat = model(async m => { const who = /Owner now: [^\n]*kettle/.test(String(m.at(-1).content)) ? "new" : "waited"; seq.push(who); n[who] = (n[who] ?? 0) + 1; await wait(15); return n[who]! > 4 ? 'done "Done."' : n[who]! % 2 ? 'open "Mail"' : 'open "Notes"'; });
  await w.handle("open Messages and say that I am late to Matt"); assert.equal(rows()[0].status, "queued");
  w.history = []; st.mode = "front";
  await w.handle("find a kettle on this page"); await until(() => !["queued", "running"].includes(rows()[0].status));
  assert.ok(seq.includes("new") && seq.includes("waited"), seq.join(" "));
  assert.equal(seq.filter((x, i) => i && x !== seq[i - 1]).length, 1, `one after the other: ${seq.join(" ")}`);
});

test("moving on ends a job that waited, and it does not hold the helper afterwards", async t => {
  const { w, st, rows, elsewhere, tapped, runner } = await rig(t), seen = { turns: 0 };
  await elsewhere(); w.fastChat = restless(seen);
  await w.handle("find the kettle on this page"); tapped(); await wait(30); runner.ipad.foreground = SAFARI; await until(() => seen.turns >= 2);
  assert.equal((await w.handle("no, open Calculator")).ok, true);
  await until(() => rows()[0].status === "cancelled");
  await w.rest(Date.now() + DAY); assert.equal(st.stops, 1);
});

test("for a page of the app he was in a moment ago that app is opened again, and what names its place needs none", async t => {
  const { w, st, rows, elsewhere, tapped, opened, runner } = await rig(t);
  await elsewhere(EBAY); st.brings = OWN; w.fastChat = model(() => 'done "Done."');
  for (const [said, there] of [["open my orders", true], ["go to my orders", true], ["go to my messages", true], ["find my orders", true],
    ["go home", false], ["open the Notes app and start a list", false], ["go to my texts with Matt", false], ["open my messages with Matt", false], ["open my messages with Matt and say that I am late", false]] as const) {
    w.db.prepare("delete from queue").run(); w.hands.last = { ...w.hands.last, app: EBAY, at: Date.now() };
    const r = await w.handle(said); assert.match(r.say, /Tap the note at the top/, said);
    assert.equal(rows()[0].task.back === EBAY, there, said); assert.ok(!rows()[0].task.there, said); assert.equal(r.ok, true, "nothing went wrong, it waits for one tap");
  }
  w.db.prepare("delete from queue").run(); w.hands.last = { ...w.hands.last, app: EBAY, at: Date.now() }; await w.handle("scroll down"); tapped(); await until(() => rows()[0].status === "done");
  assert.deepEqual(opened(), [EBAY], "back in the app they came from, by itself"); assert.ok(runner.calls.includes("page"));
});

test("asking again for something that still waits starts its time again", async t => {
  const { w, runner, rows, elsewhere, tapped } = await rig(t);
  await elsewhere(); await w.handle("open Notes");
  w.db.prepare("update queue set ts=ts-600000, task=json_set(task,'$.there',json('true'))").run();
  assert.match((await w.handle("open Notes")).say, /Tap the note at the top/);
  tapped(); await until(() => rows()[0].status === "done");
  assert.equal(rows().length, 1); assert.equal(runner.ipad.foreground, "com.apple.mobilenotes");
});

test("stop while a second request waits leaves nothing that holds the helper", async t => {
  const { w, st } = await rig(t), seen = { turns: 0 };
  w.fastChat = restless(seen);
  const a = w.handle("find the kettle on this page"); await until(() => seen.turns > 1);
  const b = w.handle("open Notes"); await wait(5); await w.handle("cancel");
  assert.deepEqual([(await a).say, (await b).say], ["Stopped.", "Stopped."]); await wait(20);
  await w.rest(Date.now() + DAY); assert.equal(st.stops, 1);
});

test("a lesson ends with stop and with letting go, and asks for the helper once", async t => {
  for (const word of ["never mind", "stop everything", "let go of my iPad"]) {
    const { w, st } = await rig(t);
    await w.handle("watch me order coffee"); await until(() => !!w.teaching?.frames.length); assert.ok(w.teaching, word);
    await w.handle(word); await wait(20); assert.equal(w.teaching, null, word);
    const reads = w.hands.stats.calls; await wait(450); assert.equal(w.hands.stats.calls, reads, `${word}: it looks no more`);
    await w.rest(Date.now() + DAY); assert.equal(st.stops, 1, word); assert.equal(st.starts.length, 0, word);
  }
  const { w, st, elsewhere } = await rig(t);
  await elsewhere(); await w.handle("watch me order coffee"); await wait(1300);
  assert.equal(st.starts.length, 1, "one notification, not one for every look");
});

test("a lesson where nothing happens any more ends by itself, and what it saw can still be learned", async t => {
  const { w, st, runner } = await rig(t);
  const lesson = w.teaching = new TeachSession("coffee", "order coffee", w.hands, 10, 900).start(); await until(() => lesson.frames.length === 1);
  await w.rest(Date.now() + DAY); assert.equal(st.stops, 0, "it watches");
  runner.ipad.foreground = "com.apple.mobilenotes"; await until(() => lesson.frames.length === 2); assert.ok(lesson.watching, "something new came");
  await until(() => !lesson.watching); assert.equal(lesson.frames.length, 2);
  await w.rest(Date.now() + DAY); assert.equal(st.stops, 1);
});

test("the helper is told to end by itself when nobody asks it for anything, and is kept while something needs it", async t => {
  const { w, up, runner } = await rig(t), told = () => runner.log.filter(l => l.method === "config" && "idle_stop" in l.params).map(l => l.params.idle_stop);
  up(false); up(true); await until(() => told().length === 1); assert.deepEqual(told(), [180]);
  w.keepControl(true); await until(() => told().length === 2); assert.deepEqual(told(), [180, 0], "he wants it on all the time");
  up(false); up(true); await until(() => told().length === 3); assert.equal(told()[2], 0);
  w.keepControl(false); await until(() => w.relay.runner === false); up(true);
  // All three reconnects must reach the runner before measuring idle traffic.
  // An arbitrary sleep also counted already-sent discovery reads on a busy host.
  const looks = () => runner.calls.filter(c => c === "device_info").length;
  await until(() => looks() === 3 && told().length === 4);
  assert.deepEqual(told(), [180, 0, 0, 180]);
  await w.rest(); const idle = looks(); await wait(20); assert.equal(looks(), idle, "nothing needs it: it is left to end");
  w.running.set(99, { lane: "quick", text: "x", started: Date.now() });
  await w.rest(Date.now() + 61_000); await wait(30); const once = looks(); assert.equal(once, idle + 1);
  await w.rest(Date.now() + 66_000); await wait(30); assert.equal(looks(), once, "once a minute is enough");
});

test("a request that comes while the helper is on its way out waits and starts it again", async t => {
  const { w, st, rows } = await rig(t, { lag: 200 });
  await w.rest(Date.now() + 100_000); assert.equal(st.stops, 1); await wait(120);
  const r = await w.handle("open Notes");
  assert.equal(r.ok, true, r.say); assert.equal(st.starts.length, 1); assert.equal(rows().length, 0);
  // Asked to stay in that moment, it is started again too.
  w.keepControl(false); await until(() => st.stops === 2); w.keepControl(true); await until(() => st.starts.length === 2);
});

test("the helper stays while he is still talking and while a long answer is worked on", async t => {
  const { w, st } = await rig(t);
  w.relay.usedAt = Date.now() - 88_000; w.prefetch("open the"); await w.rest(Date.now() + 3_000);
  assert.equal(st.stops, 0, "in the middle of his sentence");
  w.running.set(99, { lane: "quick", text: "x", started: Date.now() }); await w.rest(Date.now() + 100_000);
  assert.equal(st.stops, 0, "a request may need it again");
  w.running.delete(99); await w.rest(Date.now() + 100_000); assert.equal(st.stops, 1);
});

test("let go means now: the job that has the screen and the one behind it end, and nothing starts it again", async t => {
  const { w, st } = await rig(t), seen = { turns: 0 };
  w.fastChat = restless(seen);
  const a = w.handle("find the kettle on this page"); await until(() => seen.turns > 1);
  const b = w.handle("open Notes"); await wait(5);
  assert.equal((await w.handle("let go of my iPad")).say, "Okay, I let go of it.");
  assert.deepEqual([(await a).say, (await b).say], ["Stopped.", "Stopped."]);
  await wait(200); assert.equal(st.starts.length, 0); assert.equal(w.relay.runner, false); assert.equal(st.stops, 1);
  assert.equal((await w.handle("open Notes")).ok, true, "a new request brings it back"); assert.equal(st.starts.length, 1);
});

test("let go also ends a job that waited for the helper", async t => {
  const { w, st, rows, elsewhere, tapped, runner } = await rig(t), seen = { turns: 0 };
  await elsewhere(); w.fastChat = restless(seen);
  await w.handle("find the kettle on this page"); tapped(); await wait(30); runner.ipad.foreground = SAFARI; await until(() => seen.turns >= 2);
  st.starts.length = 0; w.keepControl(false); await wait(200);
  assert.equal(rows()[0].status, "cancelled"); assert.equal(w.relay.runner, false); assert.equal(st.starts.length, 0);
});

test("nothing old and nothing unasked starts the helper", async t => {
  // An agent's job from last night.
  const { w, st, up, rows, runner } = await rig(t); let turns = 0;
  w.fastChat = model(() => { turns++; return 'done "Ordered."'; }); up(false);
  w.queueDevice({ goal: "order more filters", scope: "agent-buyer", device: "ipad" }); w.db.prepare("update queue set ts=ts-36000000").run();
  up(true); await until(() => rows()[0].status === "failed"); assert.equal(turns, 0); assert.match(rows()[0].result, /too long/);
  // One that he allowed a few minutes ago still runs.
  up(false); w.queueDevice({ goal: "order more filters", scope: "agent-buyer", device: "ipad" }); w.db.prepare("update queue set ts=ts-300000 where status='queued'").run();
  up(true); await until(() => rows()[1].status === "done");
  // Signing in happens in Wingman. Bringing it up is no reason to start the helper.
  up(false); await wait(10); st.starts.length = 0; runner.calls.length = 0;
  Object.defineProperty(w, "apps", { get: () => 1 }); w.accountState = async () => ({ connected: false });
  await w.askToConnect("gmail", 0); assert.equal(st.starts.length, 0);
  up(true); await wait(20); runner.log.length = 0; await w.askToConnect("gmail", 0);
  assert.ok(runner.log.some(l => l.method === "launch_app" && l.params.bundle_id === OWN), "a helper that is there still brings it up");
});

test("relay: an app that can start the helper is never taken for an old build", async () => {
  const r = new RelayTransport(null, { pingMs: 15_000, graceMs: 20 }), s = new Sock(() => REFUSED); let ups = 0; r.onUp = () => { ups++; };
  r.attach(s as any); s.say({ type: "hello", bundle: OWN, starts: true });
  await wait(60); assert.equal(ups, 0, "it has not said yet, so nothing is drained");
  s.say({ type: "runner", up: true }); assert.equal(ups, 1);
});

test("scrolling, going back and dictated text are done after he is back in his app", async t => {
  for (const [said, method] of [["scroll down", "page"], ["go back", "tap"], ["type I will be ten minutes late", "type"]] as const) {
    const { w, runner, st, rows, elsewhere, tapped } = await rig(t);
    runner.ipad.apps.find(a => a.bundle === EBAY)!.screen = () => [{ kind: "Button", label: "Back", x: 10, y: 60, w: 60, h: 44 }];
    await elsewhere(EBAY); w.hands.last = { ...w.hands.last, at: Date.now() - 400_000 };
    assert.match((await w.handle(said)).say, /Tap the note at the top/, said); assert.equal(st.starts.length, 1, `${said}: it rings once`);
    tapped(); await wait(60); assert.ok(!runner.calls.includes(method), `${said}: not in Wingman`);
    runner.ipad.foreground = EBAY; await until(() => rows()[0].status === "done");
    assert.equal(runner.calls.filter(c => c === method).length, 1, said);
  }
});

test("text that may already be typed is never typed again, and a notification is never called \"keep\" or \"lock\"", async t => {
  const { w, st, s, rows, runner, up } = await rig(t);
  await w.hands.read(); const answer = s.answer!; st.mode = "behind";
  s.answer = m => m.path === "/rpc" ? CUT : answer(m);
  assert.match((await w.handle("type I will be ten minutes late")).say, /may already be typed/); assert.equal(rows().length, 0);
  s.answer = answer; up(false); st.starts.length = 0;
  await w.handle("keep control on"); w.keepControl(false); w.startLock("math", 3_600_000, ["Instagram"]); await wait(20);
  assert.deepEqual(st.starts, ["", ""]); assert.ok(runner);
});

test("an old second app is known by its number, and Wingman says what the new one is good for", async () => {
  const d = mkdtempSync(join(tmpdir(), "wm-old-")), w: any = new Wingman({ dataDir: d, db: openDb(join(d, "w.db")) }), put = (v: string) => w.db.prepare("insert or replace into kv(k,v) values('helper:ipad',?)").run(v);
  assert.equal(HELPER, readFileSync(new URL("../ios/Runner/version", import.meta.url), "utf8").split(" ")[0]); assert.equal(w.helperOld, false, "nobody knows"); put("2026-12-20T10:00:00Z unknown"); assert.equal(w.helperOld, false);
  put("2026-12-20T10:00:00Z 1.1"); assert.equal(w.helperOld, true); assert.match(buildSystem(w), /second app, the one for screen control, is an old one/); put(`2026-12-20T10:00:00Z ${HELPER}`); assert.equal(w.helperOld, false); assert.doesNotMatch(buildSystem(w), /is an old one/); put("x 2.0"); assert.equal(w.helperOld, false);
});

test("a paired device advertises capabilities and helper status with one read per reconnect, independently of the idle timer",async t=>{
  const {w,up,runner}=await rig(t);
  const client=w.hands.client, raw=client.call.bind(client);
  const probes:{session:number;path:string}[]=[];
  let release!:()=>void;
  const gate=new Promise<void>(r=>release=r);
  let inFlight=0,delayed=false,done=0;
  client.call=async(method:string,...args:any[])=>{
    if(method!=="device_info")return raw(method,...args);
    const stack=new Error().stack??"";
    probes.push({session:w.relay.session,path:stack.includes("learn")?"capabilities":stack.includes("noteHelper")?"diary":stack.includes("rest (")?"idle":"info"});
    inFlight++;
    try{
      if(delayed)await gate;
      return await raw(method,...args);
    } finally {inFlight--;done++}
  };
  const arrivals=()=>runner.calls.filter(c=>c==="device_info").length;
  const reconnect=()=>{up(false);up(true)};
  const first=arrivals();
  for(let i=0;i<2;i++){
    const before=probes.length;
    reconnect();await until(()=>probes.length>before&&!inFlight);
  }
  delayed=true;reconnect();await until(()=>inFlight>0);
  const onReconnect=probes.length;
  await w.rest();const before=arrivals(),afterIdle=probes.length;
  release();await until(()=>!inFlight);
  const afterDelivery=arrivals();
  w.running.set(99,{lane:"quick",text:"fixture",started:Date.now()});
  await w.rest(Date.now()+61_000);await until(()=>done>afterIdle&&!inFlight);
  const active=arrivals();await w.rest(Date.now()+66_000);
  console.log(JSON.stringify({probes,onReconnect,afterIdle,first,before,afterDelivery,active,final:arrivals()}));
  assert.equal(afterIdle,onReconnect,"idle rest must not initiate any read");
  assert.equal(afterDelivery-before,1,"one pending discovery probe, irrespective of network latency");
  assert.equal(afterDelivery-first,3,"one device_info per reconnect");
  assert.equal(active,afterDelivery+1,"active work still gets its own keepalive");
  assert.equal(probes.length,afterIdle+1);
});

test("a stale helper response cannot replace the new helper version or its dimensions",async t=>{
  const {w,up}=await rig(t);
  const client=w.hands.client, raw=client.call.bind(client);
  let first:number|undefined,release!:()=>void,late=0,waiting=0;
  const gate=new Promise<void>(r=>release=r);
  const versions:string[]=[];
  client.call=async(method:string,...args:any[])=>{
    if(method!=="device_info")return raw(method,...args);
    const session=w.relay.session;
    first??=session;
    if(first===session){waiting++;await gate;late++}
    const helper_version=first===session?"1.0":"42.0";
    versions.push(helper_version);
    return {helper_version,started_at:session,capabilities:["wingman-lean"],point_width:first===session?400:840,point_height:1000};
  };
  const record=()=>w.db.prepare("select v from kv where k='helper:ipad'").get()?.v;
  up(false);up(true);await until(()=>waiting>0);
  up(false);up(true);await until(()=>record()?.endsWith("42.0"));
  const current=record();
  release();await until(()=>waiting===late);
  await new Promise(r=>setImmediate(r));
  console.log(JSON.stringify({versions,current,after:record(),width:w.hands.size?.w}));
  assert.equal(record(),current,"new session owns the helper record");
  assert.equal(w.hands.size?.w,840,"new session learns even while an earlier one is pending");
});

test("failed discovery retries on demand and a late old completion cannot release a new session's probe",async t=>{
  const {w,up}=await rig(t);
  const client=w.hands.client, raw=client.call.bind(client);
  const pending:{success:(r:object)=>void;fail:(e:Error)=>void}[]=[];
  client.call=(method:string,...args:any[])=>method==="device_info"
    ?new Promise((success,fail)=>pending.push({success,fail})):raw(method,...args);
  const tick=()=>new Promise<void>(r=>setImmediate(r));
  up(false);up(true);await until(()=>pending.length>0);
  const first=pending.length;
  up(false);up(true);await until(()=>pending.length>first);
  const second=pending.length;
  for(const item of pending.slice(0,first))item.success({helper_version:"1.0"});
  await tick();
  w.hands.prepare();w.hands.prepare();
  assert.equal(pending.length,second,"still waiting for the current handshake");
  for(const item of pending.slice(first))item.fail(Error("synthetic discovery unavailable"));
  await tick();
  assert.equal(pending.length,second,"no background retry");
  assert.equal(w.db.prepare("select v from kv where k='helper:ipad'").get(),undefined);
  w.hands.prepare();w.hands.prepare();await until(()=>pending.length>second);
  assert.equal(pending.length,second+1,"one shared new read");
  pending.at(-1)!.success({point_width:650,point_height:730,capabilities:["wingman-lean"]});
  await tick();assert.equal(w.hands.size?.w,650);
});
