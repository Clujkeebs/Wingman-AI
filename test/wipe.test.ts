import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdtempSync, readdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { FakeRunner } from "../src/ictrl/fake-runner.ts";
import { HttpTransport } from "../src/ictrl/client.ts";
import { Wingman } from "../src/brain/wingman.ts";
import { startServer } from "../src/brain/server.ts";
import { openDb } from "../src/core/db.ts";

process.env.WINGMAN_QUIET = "1";
process.env.WINGMAN_TOKEN = "test-owner-token";
delete process.env.CLAUDE_CODE_OAUTH_TOKEN; delete process.env.OPENROUTER_API_KEY; delete process.env.ANTHROPIC_API_KEY; delete process.env.TACT_MCP_URL;
const H = { authorization: "Bearer test-owner-token", "content-type": "application/json" };
const count = (w: Wingman, t: string) => (w.db.prepare(`select count(*) n from ${t}`).get() as any).n;

test("wipe: a backup is saved, the clutter goes, and safety rules, pairing and the audit log stay", async () => {
  const runner = new FakeRunner(); const dir = mkdtempSync(join(tmpdir(), "wm-"));
  const w = new Wingman({ dataDir: dir, db: openDb(join(dir, "w.db")), transport: new HttpTransport(await runner.listen()) });
  const srv: any = startServer(w, 0); await new Promise(r => srv.listening ? r(0) : srv.once("listening", r));
  const url = `http://127.0.0.1:${srv.address().port}/v1/wipe`;
  await w.pairDevice("ipad");
  await w.memory.add("semantic", "old fact about zebras", { scope: "me" });
  await w.handle("open calculator");
  w.db.prepare("insert into reports(ts,kind,text) values(1,'needs','old card')").run();
  w.setProducts([{ name: "Old", what: "old" }]);
  const rules = count(w, "rules"), audit = count(w, "audit");
  assert.ok(rules > 0 && count(w, "tasks") > 0);

  assert.equal((await fetch(url, { method: "POST", body: "{\"confirm\":\"wipe\"}" })).status, 401);
  assert.equal((await fetch(url, { method: "POST", headers: H, body: "{}" })).status, 400);
  assert.ok(count(w, "memory") > 0, "a refused request removes nothing");
  w.db.prepare("insert into queue(ts,lane,task,status) values(1,'autopilot','{}','running')").run();
  assert.equal((await fetch(url, { method: "POST", headers: H, body: "{\"confirm\":\"wipe\"}" })).status, 500, "refuses while work is running");
  w.db.prepare("update queue set status='done'").run();

  const r = await (await fetch(url, { method: "POST", headers: H, body: "{\"confirm\":\"wipe\"}" })).json() as any;
  for (const t of ["memory", "tasks", "queue", "reports", "projects"]) assert.equal(count(w, t), 0, t);
  assert.equal((await w.memory.recall("zebras", ["me"], 5)).length, 0);
  assert.deepEqual(await w.productHealth(), []);
  assert.equal(count(w, "rules"), rules); assert.ok(count(w, "audit") > audit); assert.ok((w.audit.verify() as any).ok);
  assert.ok(w.hands.paired); assert.ok((await w.handle("open calculator")).ok, "device control still works");
  const copy = join(dir, "backups", r.backup); assert.ok(existsSync(copy));
  assert.equal((openDb(copy).prepare("select count(*) n from memory where body like '%zebras%'").get() as any).n, 1);
  srv.close(); await runner.close();
});

test("pairing: says the runner is down instead of asking for Allow, and keeps a key that still works", async () => {
  const runner = new FakeRunner(); const dir = mkdtempSync(join(tmpdir(), "wm-"));
  const w = new Wingman({ dataDir: dir, db: openDb(join(dir, "w.db")), transport: new HttpTransport(await runner.listen()) });
  const said: string[] = []; w.on((e: any) => { if (e.type === "status" && e.text) said.push(e.text); });
  await w.pairDevice("ipad");
  assert.ok(said.some(t => /Touch and hold it, then tap Allow/.test(t)));
  const tok = w.hands.client.record!.tok; said.length = 0;
  await w.pairDevice("ipad");
  assert.equal(w.hands.client.record!.tok, tok); assert.ok(!said.some(t => /Allow/.test(t)), "no second approval");
  runner.keys.clear();
  await w.pairDevice("ipad");
  assert.notEqual(w.hands.client.record!.tok, tok, "a rejected key is replaced");
  await runner.close(); said.length = 0;
  await assert.rejects(w.pairDevice("ipad"), /runner isn't answering/);
  assert.ok(!said.some(t => /Allow/.test(t)));
});

test("a relayed failure keeps its reason", async () => {
  const t: any = { label: "x", get: async () => { throw new Error("runner unreachable: refused"); }, post: async () => { throw new Error("runner unreachable: refused"); } };
  const dir = mkdtempSync(join(tmpdir(), "wm-"));
  const w = new Wingman({ dataDir: dir, db: openDb(join(dir, "w.db")), transport: t });
  w.hands.client.record = { tok: "00000000", key: "00".repeat(32) };
  await assert.rejects(w.hands.read(), /runner unreachable: refused/);
});

test("start fresh: no file is found any more, a copy is kept, and the alarms on the device go too", async t => {
  const dir = mkdtempSync(join(tmpdir(), "wm-")), w: any = new Wingman({ dataDir: dir, db: openDb(join(dir, "w.db")) }), there = new Map<string, any>(); let n = 0; t.after(() => w.kill.abort());
  const app = {}, join_ = () => w.canDo(app, "ipad", ["alarm"], (o: any) => { if (!o.do) return; const a = o.args; setTimeout(() => w.answered(o.id, true, a.do === "set" ? (there.set(`a${++n}`, a), { id: `a${n}` }) : a.do === "list" ? [...there].map(([id, x]) => ({ id, title: x.title, at: x.at })) : (there.delete(a.id), "ok")), 1); }), settled = async () => { for (let i = 0; i < 200; i++) { await new Promise(r => setTimeout(r, 3)); if (!w.native.busy) return; } };
  join_(); w.addReminder("Wake up", Date.now() + 3_600_000, "alarm", "daily 07:00"); await settled(); assert.equal(there.size, 1); const a = w.agents.create({ name: "Scout", role: "x" }), own = w.shelf.take("passport scan.pdf", Buffer.from("scan"), false); for (let i = 0; i < 105; i++) w.shelf.made(`list ${i}.txt`, Buffer.from("x"), a.id); assert.equal(w.shelf.named("my passport scan")?.id, own.id);
  const r = w.freshStart(); await settled(); assert.equal(w.shelf.named("my passport scan"), null); assert.equal(count(w, "files"), 0); assert.deepEqual(readdirSync(join(dir, "shelf")), []); assert.ok(readdirSync(join(dir, "backups", r.backup.replace(/\.db$/, "-shelf"))).length >= 100, "one copy, in case it was a mistake"); assert.equal(there.size, 0, "nothing goes on ringing"); assert.equal(w.shelf.take("new.txt", Buffer.from("y"), false).name, "new.txt");
  // The device is away while they start fresh: it is told when it comes back.
  w.addReminder("Wake up", Date.now() + 3_600_000, "alarm", "daily 07:00"); await settled(); assert.equal(there.size, 1); w.cantDo(app); w.freshStart(); await settled(); assert.equal(there.size, 1); join_(); await settled(); assert.equal(there.size, 0);
});
