import { test } from "node:test";
import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { RelayTransport, type RelayClosed } from "../src/hands/relay.ts";
import { Hands, DeviceOffline } from "../src/hands/hands.ts";
import { recordFromKey } from "../src/ictrl/crypto.ts";
import { FakeRunner } from "../src/ictrl/fake-runner.ts";
import { Wingman } from "../src/brain/wingman.ts";
import { openDb } from "../src/core/db.ts";

process.env.WINGMAN_QUIET = "1"; process.env.WINGMAN_NIGHTLY = "off";
for (const k of ["CLAUDE_CODE_OAUTH_TOKEN", "OPENROUTER_API_KEY", "ANTHROPIC_API_KEY", "TACT_MCP_TOKEN", "WINGMAN_RUNNER"]) delete process.env[k];
const wait = (ms: number) => new Promise(r => setTimeout(r, ms));
const until = async (f: () => boolean) => { for (let i = 0; i < 150 && !f(); i++) await wait(10); assert.ok(f(), "timed out waiting"); };

/** The app's end of the socket, in memory. `answer` decides what each request gets back; undefined means silence. */
class Sock extends EventEmitter {
  OPEN = 1; readyState = 1; sent: any[] = []; pings = 0; pong = true;
  constructor(public answer?: (m: any) => any) { super(); }
  send(s: string) { const m = JSON.parse(s); this.sent.push(m); if (m.path) void Promise.resolve(this.answer?.(m)).then(r => r && this.say({ id: m.id, ...r })); }
  say(m: object) { this.emit("message", JSON.stringify(m)); }
  ping() { this.pings++; if (this.pong) setImmediate(() => this.emit("pong")); }
  terminate() { this.drop(1006); }
  drop(code: number) { if (this.readyState === 3) return; this.readyState = 3; setImmediate(() => this.emit("close", code)); }
}
const relayFor = (ms = { pingMs: 15_000, graceMs: 20 }) => { const r = new RelayTransport(null, ms); let ups = 0; r.onUp = () => { ups++; }; return { r, ups: () => ups }; };
const code = (p: Promise<any>) => p.then(() => "ok", e => e.cause?.code ?? e.message);

test("relay: the runner's state is known, unknown for old apps, and cleared on close", async () => {
  const { r, ups } = relayFor(), s = new Sock();
  const refuse = () => ({ error: "runner unreachable: Could not connect to the server. (-1004)" }), fine = () => ({ status: 200, body: {} });
  s.answer = refuse; r.attach(s as any);
  assert.equal(r.runner, null);
  s.say({ type: "runner", up: false });
  assert.equal(r.runner, false);
  assert.equal(await code(r.post("/rpc", {}, 1000)), "RUNNER_DOWN");
  assert.ok(s.sent.every(m => m.method === "GET"), "no action is sent to a runner that is down, only a check");
  await wait(40); assert.equal(ups(), 0, "a runner that is down never counts as up");
  s.say({ type: "runner", up: true }); s.say({ type: "runner", up: true });
  assert.equal(ups(), 1, "only the change counts");
  s.say({ type: "runner", up: false }); s.answer = fine;
  assert.equal(await code(r.get("/whoami", 1000)), "ok", "health checks still go through");
  assert.equal(r.runner, true);
  assert.equal(ups(), 2);
  s.say({ type: "runner", up: false });
  assert.equal(await code(r.post("/rpc", {}, 1000)), "ok", "an old \"down\" never blocks a runner that answers");
  assert.equal(s.sent.filter(m => m.path === "/rpc").length, 1);
  s.drop(1000); await until(() => !r.connected);
  assert.equal(r.runner, null);
  assert.equal(await code(r.post("/rpc", {}, 1000)), "IPAD_AWAY");
});

test("relay: an old app build works as before", async () => {
  const { r, ups } = relayFor(), s = new Sock(() => ({ status: 200, body: {} }));
  r.attach(s as any);
  await until(() => ups() === 1);
  assert.equal(r.runner, null);
  assert.equal(await code(r.post("/rpc", {}, 1000)), "ok");
  s.say({ type: "runner-ready" });
  assert.equal(r.runner, true); assert.equal(ups(), 2);
  s.answer = () => ({ error: "runner unreachable: Could not connect to the server." });
  assert.equal(await code(r.post("/rpc", {}, 1000)), "RUNNER_DOWN");
  assert.equal(r.runner, null, "an old build cannot say it is down, so it goes back to unknown");
});

test("relay: a silent socket is dropped after two missed pongs; a live one stays", async () => {
  const { r } = relayFor({ pingMs: 15, graceMs: 5 }), live = new Sock();
  r.attach(live as any); await wait(120);
  assert.ok(live.pings > 3); assert.ok(r.connected);
  live.pong = false;
  await until(() => !r.connected);
  assert.equal(live.readyState, 3);
});

test("relay: a new socket replaces the old one, whose late close changes nothing", async () => {
  const { r } = relayFor(), closed: RelayClosed[] = []; r.onClosed = c => closed.push(c);
  const a = new Sock(), b = new Sock(() => ({ status: 200, body: { from: "b" } }));
  const first = r.attach(a as any), hanging = code(r.post("/rpc", {}, 1000));
  const second = r.attach(b as any);
  assert.notEqual(first, second);
  assert.equal(a.readyState, 3, "terminated, not politely closed");
  assert.equal(await hanging, "RELAY_CLOSED");
  b.say({ type: "runner", up: true });
  await until(() => closed.length === 1);
  assert.deepEqual([closed[0].id, closed[0].code, closed[0].current], [first, 1006, false]);
  assert.ok(r.connected); assert.equal(r.runner, true);
  a.say({ type: "runner", up: false });
  assert.equal(r.runner, true, "the old socket has no say");
  assert.equal((await r.post("/rpc", {}, 1000)).body.from, "b");
  b.drop(1001); await until(() => closed.length === 2);
  assert.equal(closed[1].current, true);
});

test("hands: only a step that never left the brain counts as not sent", async () => {
  const { r } = relayFor(), h = new Hands(r, recordFromKey(Buffer.alloc(32, 1), "t")), s = new Sock(m => m.path === "/whoami" ? { error: "runner unreachable: Could not connect to the server. (-1004)" } : undefined);
  const err = (p: Promise<any>) => p.then(() => assert.fail("should fail"), e => e as DeviceOffline);
  assert.equal((await err(h.home())).sent, false);
  r.attach(s as any); s.say({ type: "runner", up: false });
  const down = await err(h.home());
  assert.equal(down.sent, false); assert.match(down.message, /Screen control, and tap Start/);
  s.say({ type: "runner", up: true });
  const cut = err(h.home()); await until(() => s.sent.some(m => m.path === "/rpc")); s.drop(1006);
  assert.equal((await cut).sent, true);
  assert.equal(h.acts, 1);
});

/** A brain whose iPad is a fake runner behind an in-memory relay socket. */
async function rig(t: any) {
  const runner = new FakeRunner(), host = await runner.listen(), d = mkdtempSync(join(tmpdir(), "wm-"));
  const w = new Wingman({ dataDir: d, db: openDb(join(d, "w.db")) });
  let mute = false, down = false;
  let inFlight = 0;
  t.after(async () => { down = true; await until(() => inFlight === 0); await runner.close(); });
  const answer = async (m: any) => {
    if (down) return { error: "runner unreachable: Could not connect to the server. (-1004)" };
    inFlight++;
    try {
      const res = await fetch(`http://${host.replace(/^http:\/\//, "")}${m.path}`, { method: m.method, headers: { "content-type": "application/json" }, body: m.body ? JSON.stringify(m.body) : undefined });
      const body = await res.json();
      return mute && m.path === "/rpc" ? undefined : { status: res.status, body, device: res.headers.get("x-ictrl-device") ?? undefined };
    } finally { inFlight--; }
  };
  const connect = () => { const s = new Sock(answer); w.relay.attach(s as any); s.say({ type: "runner", up: true }); return s; };
  const sock = connect();
  await w.hands.client.pair("t");
  return { w, runner, sock, connect, mute: (on: boolean) => { mute = on; }, up: (on: boolean) => { down = !on; w.relay["ws"]!.emit("message", JSON.stringify({ type: "runner", up: on })); } };
}

test("a runner that is down queues the step, shows in the device list, and runs it once when it is back", async t => {
  const { w, runner, up } = await rig(t);
  assert.equal(w.listDevices()[0].runner, true);
  up(false);
  assert.equal(w.listDevices()[0].runner, false);
  const r = await w.handle("open notes");
  assert.equal(r.ok, false);
  assert.equal(r.say, "I couldn't get hold of your iPad's screen. In Wingman open Settings, More, Screen control, and tap Start. I'll do it then.");
  assert.equal(w.queueList()[0].status, "queued");
  up(true);
  await until(() => w.queueList()[0].status === "done");
  assert.equal(runner.ipad.foreground, "com.apple.mobilenotes");
});

test("a step that was sent but not answered is never queued or repeated", async t => {
  const { w, runner, sock, connect, mute } = await rig(t);
  mute(true); runner.calls.length = 0;
  const p = w.handle("go home");
  await until(() => runner.calls.includes("home"));
  sock.drop(1006);
  const r = await p;
  assert.equal(r.ok, false); assert.match(r.say, /can't tell if the last step ran, so I won't repeat it/);
  assert.equal(w.queueList().length, 0);
  mute(false); connect(); await wait(60);
  assert.equal(runner.calls.filter(c => c === "home").length, 1);
});

test("queued work that loses the device mid step stops and asks the owner to check", async t => {
  const { w, runner, sock, connect, mute, up } = await rig(t);
  up(false);
  await w.handle("go home");
  assert.equal(w.queueList()[0].status, "queued");
  mute(true); runner.calls.length = 0;
  up(true);
  await until(() => runner.calls.includes("home"));
  sock.drop(1006);
  await until(() => w.queueList()[0].status === "failed");
  assert.match(w.queueList()[0].result!, /won't repeat it/);
  assert.ok(w.autopilot.open().needs.length);
  mute(false); connect(); await wait(60);
  assert.equal(runner.calls.filter(c => c === "home").length, 1);
});

test("a restart never repeats device work that was running", () => {
  const db = openDb(":memory:"), dataDir = mkdtempSync(join(tmpdir(), "wm-"));
  new Wingman({ db, dataDir });
  const add = (needs: number, lane: string) => db.prepare("insert into queue(ts,lane,task,status,needs_device) values(?,?,?,'running',?)").run(Date.now(), lane, JSON.stringify({ goal: "send the note" }), needs);
  add(1, "screen"); add(0, "autopilot");
  const w = new Wingman({ db, dataDir });
  assert.deepEqual((db.prepare("select status from queue order by id").all() as any[]).map(r => r.status), ["failed", "queued"]);
  assert.match(JSON.stringify(w.autopilot.open().needs), /restarted while this was running/);
});

test("scroll and back use the hands directly and never wait in a queue", async t => {
  const { w, runner, up } = await rig(t);
  runner.calls.length = 0;
  assert.equal((await w.handle("scroll down")).lane, "direct");
  assert.ok(runner.calls.includes("page"));
  assert.equal((await w.handle("scroll to the bottom")).say, "Bottom.");
  const none = await w.handle("go back");
  assert.equal(none.ok, false); assert.match(none.say, /don't see a Back button/);
  let tapped = 0;
  runner.ipad.apps.push({ bundle: "x.back", name: "Back Test", screen: () => [{ kind: "Button", label: "Back", x: 10, y: 60, w: 60, h: 44, onTap: () => { tapped++; } }] } as any);
  runner.ipad.foreground = "x.back";
  assert.equal((await w.handle("go back")).ok, true);
  assert.equal(tapped, 1);
  up(false);
  const away = await w.handle("scroll down");
  assert.equal(away.say, "I couldn't get hold of your iPad's screen. In Wingman open Settings, More, Screen control, and tap Start.");
  assert.equal(w.queueList().length, 0);
});

test("relay: the app's bundle id and diary are checked and start nothing", async () => {
  const { r, ups } = relayFor({ pingMs: 15_000, graceMs: 5_000 }), s = new Sock(), kept: any[] = [];
  r.onDiary = d => kept.push(d); r.attach(s as any);
  const first = r.session;
  s.say({ type: "hello", bundle: "app.example.wingman" }); assert.equal(r.bundle, "app.example.wingman");
  for (const bad of ["a b", "x", "../../etc", 7, "a".repeat(200)]) s.say({ type: "hello", bundle: bad });
  assert.equal(r.bundle, "app.example.wingman");
  s.say({ type: "diary", items: [{ at: 1, phase: "background", note: "x".repeat(300), secret: "no", bubble: true, silence: { a: 1 } }, "junk", ...Array(100).fill({ at: 2, note: "y".repeat(80) })] });
  assert.deepEqual(kept[0][0], { at: 1, phase: "background", bubble: true, note: "x".repeat(80) });
  assert.ok(kept[0].length <= 40 && JSON.stringify(kept[0]).length < 5000);
  s.say({ type: "diary", items: "junk" }); s.say(null as any);
  assert.equal(s.sent.filter(m => m.type === "diary-ok").length, 2);
  assert.equal(kept.length, 1); assert.equal(ups(), 0); assert.equal(r.runner, null);
  s.say({ type: "runner", up: true }); assert.notEqual(r.session, first, "a runner that came back is asked again what it can do");
  s.answer = () => ({ error: "runner unreachable: Could not connect to the server. (-1004)" });
  assert.equal(await code(r.post("/rpc", {}, 1000)), "RUNNER_DOWN"); assert.equal(r.runner, false);
});

/** The new app: it starts the helper when it is asked, unless it is behind another app or control is off. */
function starter(sock: any, up: (on: boolean) => void, mode: () => "front" | "behind" | "off") {
  const sent: string[] = [], send = sock.send.bind(sock);
  sock.send = (raw: string) => {
    const m = JSON.parse(raw); if (m.type) sent.push(m.type);
    if (m.type !== "start") return send(raw);
    if (mode() === "front") { sock.say({ type: "starting", ok: true }); setTimeout(() => up(true), 15); } else sock.say({ type: "starting", ok: false, why: mode() });
  };
  sock.say({ type: "hello", bundle: "app.wingman", starts: true });
  return sent;
}

test("the helper ends when nothing needs it, and the next request starts it again", async t => {
  const { w, runner, sock, up } = await rig(t), said: string[] = [];
  let mode: "front" | "behind" | "off" = "front";
  const sent = starter(sock, on => up(on), () => mode);
  const stop = w.hands.client.call.bind(w.hands.client); let stops = 0;
  w.hands.client.call = (async (m: string, p: any, ms: number) => { if (m === "config" && p.stop_server) { stops++; setTimeout(() => up(false), 1); return {}; } return stop(m, p, ms); }) as any;
  w.on("event", (e: any) => { if (e.type === "speak") said.push(e.text); });

  await w.rest(Date.now() + 30_000); assert.equal(stops, 0, "it stays for the next sentence");
  // Looks nobody asked for do not keep it.
  await w.hands.inFront(); await w.hands.info();
  await w.rest(Date.now() + 100_000); assert.equal(stops, 1);
  assert.ok(sent.includes("resting"), "the app knows it is meant");
  await wait(10); assert.equal(w.relay.runner, false); assert.equal(w.listDevices()[0].resting, true);

  // A look never brings it back, a request does, and it runs once.
  await assert.rejects(w.hands.inFront()); assert.ok(!sent.includes("start"));
  const before = runner.log.length, r = await w.handle("open Safari");
  assert.equal(r.ok, true, r.say); assert.equal(sent.filter(x => x === "start").length, 1);
  assert.equal(runner.log.slice(before).filter((l: any) => JSON.stringify(l).includes("mobilesafari")).length > 0, true);

  // Behind another app: it waits for one tap, then for him to go back, then does it there.
  await w.rest(Date.now() + 200_000); await wait(10); mode = "behind";
  const q = await w.handle("open Notes"); assert.match(q.say, /Tap the note at the top/);
  assert.equal((w.db.prepare("select count(*) n from queue where status='queued'").get() as any).n, 1);
  mode = "front"; up(true); for (let i = 0; i < 100 && (w.db.prepare("select status s from queue").get() as any).s !== "done"; i++) await wait(10);
  assert.equal((w.db.prepare("select status s from queue").get() as any).s, "done");

  // Off means off.
  w.keepControl(false); await wait(20); mode = "off";
  const off = await w.handle("open Mail"); assert.match(off.say, /Screen control/);
});

test("he can keep control on, by voice or with the switch, and take it away again", async t => {
  const { w, sock, up } = await rig(t); starter(sock, on => up(on), () => "front");
  const stop = w.hands.client.call.bind(w.hands.client); let stops = 0;
  w.hands.client.call = (async (m: string, p: any, ms: number) => { if (m === "config" && p.stop_server) { stops++; setTimeout(() => up(false), 1); return {}; } return stop(m, p, ms); }) as any;
  assert.match((await w.handle("keep control on")).say, /keep control on/); assert.equal(w.listDevices()[0].keep, true);
  await w.rest(Date.now() + 1e7); assert.equal(stops, 0);
  assert.match((await w.handle("get rid of the automation running thing")).say, /let go/); await wait(10);
  assert.equal(stops, 1); assert.equal(w.keeps(), false); assert.equal(w.relay.runner, false);
  for (const s of ["turn off control", "let go of my iPad", "hide the watermark", "Hey Wingman, stop controlling my screen"]) assert.match((await w.handle(s)).say, /Okay/, s);
  // Staying out of an app needs someone who looks.
  w.startLock("math", 3_600_000, ["Instagram"]); await wait(40); assert.equal(w.relay.runner, true);
  await w.rest(Date.now() + 1e7); assert.equal(stops, 1);
  w.endLock(false); await w.rest(Date.now() + 1e7); assert.equal(stops, 2);
});
