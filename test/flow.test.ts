import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import WebSocket from "ws";
import { FakeRunner } from "../src/ictrl/fake-runner.ts";
import { HttpTransport } from "../src/ictrl/client.ts";
import { Wingman } from "../src/brain/wingman.ts";
import { startServer } from "../src/brain/server.ts";
import { runRelayClient } from "../src/hands/relay-client.ts";
import { openDb } from "../src/core/db.ts";

process.env.WINGMAN_QUIET = "1";
process.env.WINGMAN_TOKEN = "test-owner-token";
process.env.WINGMAN_NIGHTLY = "off";
delete process.env.CLAUDE_CODE_OAUTH_TOKEN; delete process.env.OPENROUTER_API_KEY; delete process.env.ANTHROPIC_API_KEY; delete process.env.TACT_MCP_URL; delete process.env.WINGMAN_RUNNER;

const fresh = (transport?: any) => { const d = mkdtempSync(join(tmpdir(), "wm-")); return new Wingman({ dataDir: d, db: openDb(join(d, "w.db")), transport }); };
const wait = (ms: number) => new Promise(r => setTimeout(r, ms));
const H = { authorization: "Bearer test-owner-token", "content-type": "application/json" };

test("Flow: 'type ...' cleans the speech and types it into the open field; dictionary and snippets apply", async t => {
  const runner = new FakeRunner(); const host = await runner.listen();
  t.after(() => runner.close());
  const w = fresh(new HttpTransport(host));
  await w.hands.client.pair("flow-test");
  await w.handle("open notes"); await w.hands.tap([{ x: 1010, y: 70 }]);           // New Note: a text field is focused
  assert.equal((await w.handle("add Kestrel to my dictionary")).ok, true);
  await w.handle("when I say my site, type kestrel.app");
  const r = await w.handle("type um so the kestrel launch is at 5 no wait at 6 on friday, details at my site");
  assert.equal(r.lane, "flow"); assert.ok(r.ok, r.say);
  assert.equal(runner.ipad.draft, "The Kestrel launch is at 6 on Friday, details at kestrel.app.");
  const hist = w.flowHistory(1) as any[];
  assert.equal(hist[0].inserted, 1);
  assert.equal(hist[0].app, "com.apple.mobilenotes");
});

test("two devices: iPad and iPhone relays, pairing over the relay, 'on my phone' goes to the phone", async t => {
  const w = fresh();
  const srv = startServer(w, 0); await new Promise(r => srv.once("listening", r));
  const port = (srv.address() as any).port, base = `http://127.0.0.1:${port}`;
  const ipad = new FakeRunner(), phone = new FakeRunner();
  t.after(() => { srv.close(); });
  const r1 = runRelayClient(`ws://127.0.0.1:${port}`, "test-owner-token", await ipad.listen(), () => {}, "ipad");
  t.after(r1.stop);
  t.after(() => ipad.close());
  const r2 = runRelayClient(`ws://127.0.0.1:${port}`, "test-owner-token", await phone.listen(), () => {}, "iphone");
  t.after(r2.stop);
  t.after(() => phone.close());
  for (let i = 0; i < 50 && w.listDevices().filter(d => d.connected).length < 2; i++) await wait(20);
  assert.deepEqual(w.listDevices().map(d => [d.name, d.connected]).sort(), [["ipad", true], ["iphone", true]]);
  for (const n of ["ipad", "iphone"]) assert.equal((await fetch(`${base}/v1/devices/${n}/pair`, { method: "POST", headers: H })).status, 200);
  assert.ok(w.listDevices().every(d => d.paired));

  await w.handle("open calculator on my phone");
  assert.equal(phone.ipad.foreground, "com.apple.calculator");
  assert.notEqual(ipad.ipad.foreground, "com.apple.calculator");
  await w.handle("open notes");                                                  // no device named: the default (iPad)
  assert.equal(ipad.ipad.foreground, "com.apple.mobilenotes");

  // Flow over HTTP to the phone, and over the dot socket (dictate) to the iPad
  await w.onDevice("iphone", async () => { await w.handle("open notes"); await w.hands.tap([{ x: 1010, y: 70 }]); });
  const f = await (await fetch(`${base}/v1/flow`, { method: "POST", headers: H, body: JSON.stringify({ text: "uh running late be there in ten", device: "iphone" }) })).json();
  assert.equal(f.device, "iphone"); assert.ok(f.inserted);
  assert.equal(phone.ipad.draft, "Running late be there in ten.");
  await w.hands.tap([{ x: 1010, y: 70 }]);
  const dot = new WebSocket(`ws://127.0.0.1:${port}/v1/dot?device=ipad`, { headers: { authorization: "Bearer test-owner-token" } });
  await new Promise(r => dot.once("open", r));
  t.after(() => { dot.close(); });
  const got = new Promise<any>(r => dot.on("message", m => { const e = JSON.parse(String(m)); if (e.type === "flow") r(e); }));
  dot.send(JSON.stringify({ type: "dictate", text: "new line bullet buy milk", ref: "x" }));
  const fe = await got;
  assert.equal(fe.device, "ipad"); assert.equal(ipad.ipad.draft, "- Buy milk");
  assert.equal((await fetch(`${base}/v1/relay?device=../x`)).status, 401);
});

test("keyboard only gets its device's dictation and approvals survive a reconnect", async t => {
  const w = fresh();
  const srv = startServer(w, 0);
  await new Promise(r => srv.once("listening", r));
  const port = (srv.address() as any).port, base = `http://127.0.0.1:${port}`;
  const ready = w.askConfirm("Use the selected item?", ["owner rule"], false);
  const dot = new WebSocket(`ws://127.0.0.1:${port}/v1/dot`, { headers: H });
  t.after(() => { dot.close(); srv.close(); });
  const events: any[] = [];
  dot.on("message", m => events.push(JSON.parse(String(m))));
  for (let i = 0; i < 50 && !events.find(e => e.type === "approvals"); i++) await wait(10);
  const [prompt] = events.find(e => e.type === "approvals").items;
  assert.deepEqual(prompt.because, ["owner rule"]);
  assert.ok(w.answerConfirm(prompt.id, false));
  assert.equal(await ready, "declined");
  assert.equal(w.pendingApprovals().length, 0);
  await w.flow("for the phone", { device: "iphone", insert: false });
  await w.flow("for the tablet", { device: "ipad", insert: false });
  const list = await (await fetch(base + "/v1/flow/history?device=iphone", {headers:H})).json();
  assert.equal(list.length, 1);
  assert.equal(list[0].device, "iphone");
  assert.ok(events.some(e => e.type === "confirm-closed" && e.id === prompt.id));
});

test("native commands default to their source, explicit device names win, and queued screen work stays unique", async t => {
  const w = fresh();
  const srv = startServer(w, 0);
  await new Promise(r => srv.once("listening", r));
  t.after(() => srv.close());
  const base = `http://127.0.0.1:${(srv.address() as any).port}`;
  const send = async (text: string) => (await fetch(base + "/v1/say?json=1", {
    method: "POST", headers: H, body: JSON.stringify({ text, originDevice:"iphone" })
  })).json();
  assert.match((await send("open calculator")).say, /iPhone/);
  assert.match((await send("open calculator on my iPad")).say, /iPad/);
  const runner = new FakeRunner();
  const client = w.deviceFor("iphone").hands.client;
  const relay = client.transport;
  client.transport = new HttpTransport(await runner.listen());
  t.after(() => runner.close());
  await client.pair("offline-test");
  client.transport = relay;
  w.queueDevice({ device:"iphone", goal:"read my screen" });
  await w.drainDeviceQueue("iphone");
  assert.equal(w.queueList().length, 1);
  assert.equal(w.queueList()[0].status, "queued");
  await w.handle("stop everything");
  await w.drainDeviceQueue("iphone");
  assert.equal(w.queueList()[0].attempts, 1);
});
