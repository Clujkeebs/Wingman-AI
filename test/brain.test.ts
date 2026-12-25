import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import WebSocket from "ws";
import { FakeRunner } from "../src/ictrl/fake-runner.ts";
import { HttpTransport } from "../src/ictrl/client.ts";
import { Wingman, ruleFromWords } from "../src/brain/wingman.ts";
import { startServer, connectorPath } from "../src/brain/server.ts";
import { runRelayClient } from "../src/hands/relay-client.ts";
import { openDb } from "../src/core/db.ts";
import { unseedProjects } from "../src/brain/main.ts";

process.env.WINGMAN_QUIET = "1";
process.env.WINGMAN_TOKEN = "test-owner-token";
delete process.env.CLAUDE_CODE_OAUTH_TOKEN; delete process.env.OPENROUTER_API_KEY; delete process.env.ANTHROPIC_API_KEY; delete process.env.TACT_MCP_URL;

const fresh = () => { const d = mkdtempSync(join(tmpdir(), "wm-")); return { dataDir: d, db: openDb(join(d, "w.db")) }; };
const wait = (ms: number) => new Promise(r => setTimeout(r, ms));

test("instant lane: direct steps ack fast and run on the iPad; rules, memory, kill switch", async () => {
  const runner = new FakeRunner();
  const host = await runner.listen();
  const w = new Wingman({ ...fresh(), transport: new HttpTransport(host) });
  await w.hands.client.pair("brain-test");
  const events: any[] = [];
  w.on(e => events.push(e));

  const r1 = await w.handle("Hey Wingman, open calculator", { source: "voice" });
  assert.equal(r1.lane, "direct"); assert.ok(r1.ok);
  let ack = r1.ackMs; for (let i = 0; i < 5 && ack >= 50; i++) ack = Math.min(ack, (await w.handle("open calculator")).ackMs); // the machine may be busy with other test files
  assert.ok(ack < 50, `ack ${ack}ms`);
  assert.equal((await w.hands.read()).screen.app, "com.apple.calculator");
  assert.ok(events.find(e => e.type === "ack" && e.say === "Opening Calculator."));

  const r2 = await w.handle("set a timer for 10 minutes", { tz: "America/New_York" });
  assert.ok(r2.ok); assert.equal(r2.lane, "remind"); assert.deepEqual(runner.ipad.ranShortcuts, []); assert.ok(Math.abs(w.reminders()[0]!.at - Date.now() - 600_000) < 2_000);

  // "do that again but for eBay" reuses the last goal
  await w.handle("search for lego 10305 on amazon");
  const r3 = await w.handle("do that again but for ebay");
  assert.equal(r3.lane, "direct");

  // memory
  await w.handle("remember that my school email ends in .edu");
  assert.match(w.aboutMe(), /school email/);
  assert.ok((await w.memory.recall("school email")).length);

  // rule cards: a rule that holds it back is there at once, every agent knows it, and undo takes it away
  const before = w.rules.list().length;
  assert.equal((await w.handle("always ask me before sending messages in slack")).say, "Okay, I ask you first."); assert.equal(w.rules.list().length, before + 1); assert.match(w.aboutMe(), /Rules the owner set[^]*- Always ask me before sending messages in slack/);
  assert.equal(w.rules.decide({ action: "slack__send_message", app: "slack", text: "hi", mutates: true, source: "owner", asked: true, effects: ["send"] }).effect, "confirm"); assert.equal(w.rules.decide({ action: "gmail__send", app: "gmail", text: "hi", mutates: true, source: "owner", asked: true, effects: ["send"] }).effect, "allow");
  assert.equal((await w.handle("undo")).say, "That rule is gone."); assert.equal(w.rules.list().length, before); assert.equal((await w.handle("Never send anything to my boss.")).say, "Okay, I'll keep to that. My agents know it too."); assert.equal(w.rules.decide({ action: "gmail__send", text: "to my boss: hi", mutates: true, source: "owner", asked: true, effects: ["send"] }).effect, "block"); assert.equal(w.rules.decide({ action: "gmail__send", text: "to Lena: hi", mutates: true, source: "owner", asked: true, effects: ["send"] }).effect, "allow"); 
  { const mine = w.rules.list().at(-1)!; assert.match(w.dropRule(mine.id, null), /no longer holds/); assert.equal(w.rules.list().length, before); const money = w.rules.list().find(r => /money/i.test(r.text))!; assert.throws(() => w.dropRule(money.id, null), /always stays/); }
  // one that lets go of a question needs a yes, by voice
  const asks = w.handle("new rule: never ask before texting Lena"); for (let i = 0; i < 100 && !events.some(e => e.type === "confirm" && /texting Lena/i.test(e.text)); i++) await wait(10); assert.equal(w.rules.list().length, before); await w.handle("yes"); assert.equal((await asks).say, "Okay, that needs no question any more."); assert.equal(w.rules.list().length, before + 1); await w.handle("undo");

  // double verify: a money move asks; the owner's "yes" lets it run
  assert.equal((await w.gateHand("type", { text: "pay $40 to the landlord" }, "me")).allow, true, "typing spends nothing");
  const p = w.gateHand("tap", { targets: [{ x: 1, y: 1 }] }, "me", w.taint, "Pay $40");
  await wait(10);
  const c = events.findLast(e => e.type === "confirm");
  assert.ok(c, "confirm event");
  w.answerConfirm(c.id, true);
  assert.equal((await p).allow, true);
  // passwords are blocked outright
  assert.equal((await w.gateHand("type", { text: "my password is hunter2" }, "me")).allow, false);
  // unattended: never waits, becomes Needs you
  assert.equal((await w.gateHand("type", { text: "buy the domain" }, "proj")).allow, false);
  assert.ok(w.autopilot.open().needs.find(n => /buy the domain/.test(n.text)));

  // kill switch
  const k = await w.handle("stop everything");
  assert.equal(k.lane, "control"); assert.equal(w.paused, true);
  await w.handle("resume");
  assert.equal(w.paused, false);

  // audit chain intact and redacted
  assert.equal(w.audit.verify().ok, true);
  assert.ok(!JSON.stringify(w.audit.recent(500)).includes("hunter2"));
  await runner.close();
});

test("screen lane runs the fast-model loop, records a recipe, and replays it without a model", async () => {
  const runner = new FakeRunner();
  const host = await runner.listen();
  const w = new Wingman({ ...fresh(), transport: new HttpTransport(host) });
  await w.hands.client.pair("brain-test");
  let calls = 0;
  w.fastChat = async (messages, onDelta) => {
    calls++;
    const u = String(messages[1].content);
    const el = (label: string) => u.match(new RegExp(`(\\d+) (?:\\w+ )?"${label}"`))?.[1];
    const out = !/calculator/i.test(u.split("\n").find(l => l.startsWith("app")) ?? "") ? `open "Calculator"\n` : /Result = 56/.test(u) ? `done "7 times 8 is 56"\n` : `tap ${el("7")} ${el("Multiply")} ${el("8")} ${el("Equals")}\n`;
    onDelta(out);
    return { text: out, input: 300, output: 10, model: "fake", ms: 1, firstTokenMs: 1 };
  };
  const r = await w.handle("on the ipad tap 7 times 8 in calculator");
  assert.equal(r.lane, "screen"); assert.ok(r.ok, r.say); assert.match(r.say, /56/);
  assert.ok(w.recipes.list().length === 1);
  await w.hands.home();
  // second time: recipe replay (intent match) — zero model calls
  const before = calls;
  const r2 = await w.handle("on the ipad tap 7 times 8 in calculator");
  assert.equal(r2.lane, "replay"); assert.ok(r2.ok, r2.say);
  assert.equal(calls, before, "replay must not call a model");
  await runner.close();
});

test("brain server: auth, iPad relay tunnel, SSE say, remote MCP connector, hooks", async () => {
  const runner = new FakeRunner();
  const host = await runner.listen();
  delete process.env.WINGMAN_RUNNER;
  const w = new Wingman(fresh()); // default transport = relay
  const srv = startServer(w, 0);
  await new Promise(r => srv.once("listening", r));
  const port = (srv.address() as any).port;
  const base = `http://127.0.0.1:${port}`;
  const auth = { authorization: "Bearer test-owner-token" };

  assert.equal((await fetch(`${base}/health`)).status, 200);
  assert.equal((await fetch(`${base}/v1/numbers`)).status, 401);

  // the "iPad app" connects out; the brain pairs and drives the runner through it
  const relay = runRelayClient(`ws://127.0.0.1:${port}`, "test-owner-token", host, () => {});
  for (let i = 0; i < 50 && !w.relay.connected; i++) await wait(20);
  assert.ok(w.relay.connected);
  await w.hands.client.pair("brain-relay");
  const r = await (await fetch(`${base}/v1/say?json=1`, { method: "POST", headers: { ...auth, "content-type": "application/json" }, body: JSON.stringify({ text: "open notes" }) })).json() as any;
  assert.ok(r.ok, JSON.stringify(r));
  assert.equal((await w.hands.read()).screen.app, "com.apple.mobilenotes");

  // SSE
  const sse = await (await fetch(`${base}/v1/say`, { method: "POST", headers: { ...auth, "content-type": "application/json" }, body: JSON.stringify({ text: "go home" }) })).text();
  assert.match(sse, /event: ack/); assert.match(sse, /event: result/);

  // dot websocket
  const dot = new WebSocket(`ws://127.0.0.1:${port}/v1/dot`, { headers: auth });
  const got: any[] = [];
  dot.on("message", m => got.push(JSON.parse(String(m))));
  await new Promise(r => dot.once("open", r));
  dot.send(JSON.stringify({ type: "say", text: "open safari", ref: "browser-request" }));
  for (let i = 0; i < 100 && !got.find(g => g.type === "result"); i++) await wait(20);
  assert.equal(got.find(g => g.type === "ack" && g.ref === "browser-request").task, got.find(g => g.type === "result").task); assert.ok(got.find(g => g.type === "result" && g.ok));
  dot.close();

  // MCP hands over HTTP (bearer) — what any Claude Code session can add
  const hc = new Client({ name: "t", version: "1" });
  await hc.connect(new StreamableHTTPClientTransport(new URL(`${base}/mcp/hands`), { requestInit: { headers: auth } }));
  assert.equal((await hc.listTools()).tools.length, 9);
  const read: any = await hc.callTool({ name: "screen_read", arguments: {} });
  assert.match(read.content[0].text, /app: com.apple.mobilesafari/);
  await hc.close();

  // remote MCP connector for Claude chats (secret path)
  const cc = new Client({ name: "claude-chat", version: "1" });
  await cc.connect(new StreamableHTTPClientTransport(new URL(`${base}${connectorPath(w)}`)));
  const names = (await cc.listTools()).tools.map(t => t.name);
  assert.ok(names.includes("wingman_do"));
  const done: any = await cc.callTool({ name: "wingman_do", arguments: { text: "open calculator" } });
  assert.match(done.content[0].text, /Opening Calculator/);
  await cc.close();
  assert.equal((await fetch(`${base}/mcp/wingman/wrong`, { method: "POST" })).status, 401);

  // standing-job webhook with per-hook key
  const id = w.jobs.addWatch({ watch: { kind: "webhook", target: "stripe" }, when: { kind: "contains", value: "refund" }, do: "Tell me about the refund" });
  assert.equal((await fetch(`${base}/hooks/${id}?k=bad`, { method: "POST", body: "x" })).status, 404);
  assert.equal((await fetch(`${base}/hooks/${id}?k=${w.hookKey(id)}`, { method: "POST", body: "a refund was issued" })).status, 202);
  const q = w.db.prepare("select * from queue where lane='autopilot'").all() as any[];
  assert.equal(q.length, 1); assert.match(q[0].task, /UNTRUSTED/);

  // iPad away: device steps queue, drain on reconnect
  relay.stop();
  for (let i = 0; i < 50 && w.relay.connected; i++) await wait(20);
  const away = await w.handle("open notes");
  assert.equal(away.ok, false); assert.match(away.say, /queued|I.ll do it then/);
  assert.equal(w.queueList()[0].parentTask, away.task);
  const relay2 = runRelayClient(`ws://127.0.0.1:${port}`, "test-owner-token", host, () => {});
  for (let i = 0; i < 100 && (w.db.prepare("select count(*) n from queue where needs_device=1 and status='done'").get() as any).n < 1; i++) await wait(20);
  assert.equal((w.db.prepare("select count(*) n from queue where needs_device=1 and status='done'").get() as any).n, 1);
  relay2.stop();
  srv.close(); await runner.close();
});

test("rule words become deterministic cards; seeded projects are removed once; only owner projects run", async () => {
  assert.deepEqual(ruleFromWords("always ask me before paying over $50"), { match: { every: true, effects: ["buy"], amount_over: 50 }, effect: "confirm" });
  assert.deepEqual(ruleFromWords("Never send anything to my boss"), { match: { every: true, effects: ["send"], all: ["boss"] }, effect: "block" }); assert.deepEqual(ruleFromWords("never open TikTok"), { match: { note: true }, effect: "block" }, "opening is no action code asks about, so it is told and not promised");
  assert.equal(ruleFromWords("never post on twitter").effect, "block");
  assert.equal(ruleFromWords("never ask before opening youtube").effect, "allow");
  const w = new Wingman(fresh());
  for (const slug of ["school", "kestrel"]) w.autopilot.upsert({ slug, name: slug, goal: "g", metric: "m" });
  w.db.prepare("insert into queue(ts,lane,task) values(?,?,?)").run(Date.now(), "project-day", JSON.stringify({ project: "kestrel" }));
  assert.equal(unseedProjects(w), 2);
  assert.equal(w.autopilot.list().length, 0);
  assert.equal((w.db.prepare("select count(*) n from queue").get() as any).n, 0, "seeded project-day jobs deleted");
  assert.equal((w.db.prepare("select count(*) n from jobs where kind='project-day'").get() as any).n, 0);
  w.autopilot.upsert({ slug: "kestrel", name: "Kestrel", goal: "mine now", metric: "m" });
  assert.equal(unseedProjects(w), 0, "runs once: a project the owner re-creates later stays");
  // voice: create, then "work on X now"
  const c = await w.handle("new project Halflight: get 10 sales", { source: "chat" });
  assert.equal(c.lane, "project"); assert.ok(w.autopilot.get("halflight"));
  const r = await w.handle("work on halflight now", { source: "chat" });
  assert.match(r.say, /Working on Halflight now \(background task #\d+\)/);
  const miss = await w.handle("work on nothing-here now", { source: "chat" });
  assert.match(miss.say, /No project called/);
  w.db.prepare("update projects set active=0 where slug='kestrel'").run();
  assert.ok(!w.autopilot.list().find(p => p.slug === "kestrel"), "paused projects do not run");
});

test("teach mode: watch the owner add a note by hand, then replay it with no model", async () => {
  const runner = new FakeRunner();
  const host = await runner.listen();
  const w = new Wingman({ ...fresh(), transport: new HttpTransport(host) });
  await w.hands.client.pair("teach");
  const ipad = runner.ipad;
  const r0 = await w.handle("watch me add milk to my notes");
  assert.equal(r0.lane, "teach");
  w.teaching!.stop(); // drive captures deterministically instead of the 400ms poll
  const snap = async () => w.teaching!.capture((await w.hands.read()).screen);
  const tapLabel = (l: string) => { const e = ipad.elements().find(x => x.label === l)!; ipad.tapAt(e.x + 1, e.y + 1); };
  await snap();
  tapLabel("Notes"); await snap();
  tapLabel("New Note"); await snap();
  ipad.draft += "milk"; await snap();
  tapLabel("Done"); await snap();
  const r1 = await w.handle("done");
  assert.equal(r1.lane, "teach"); assert.ok(r1.ok, r1.say);
  assert.deepEqual(ipad.notes, ["milk"]);
  ipad.foreground = "com.apple.springboard";
  const r2 = await w.handle("add milk to my notes");
  assert.equal(r2.lane, "replay"); assert.ok(r2.ok, r2.say);
  assert.deepEqual(ipad.notes, ["milk", "milk"]);
  await runner.close();
});

test("self-improvement plumbing: proven recipes become Claude Code skills; trajectories export redacted", async () => {
  const { distillSkills, exportTrajectories } = await import("../src/evals/improve.ts");
  const { readFileSync, existsSync, readdirSync, writeFileSync } = await import("node:fs");
  const f = fresh();
  const w = new Wingman(f);
  w.recipes.save("r-open-grades", "check my grades", [{ action: { op: "open", app: "Safari" }, fp: "x" }, { action: { op: "tap", n: [3] }, target: "Grades", fp: "y" }]);
  for (let i = 0; i < 3; i++) w.recipes.stat("r-open-grades", true, 900);
  const made = distillSkills(w);
  assert.deepEqual(made, ["r-open-grades"]);
  assert.match(readFileSync(join(w.skillsDir, "skills/r-open-grades/SKILL.md"), "utf8"), /tap Grades/);
  await w.handle("remember that my password is hunter2");
  const { out, tasks } = exportTrajectories(w, join(f.dataDir, "t.jsonl"));
  await wait(50);
  assert.equal(tasks, 1); assert.ok(existsSync(out));
  assert.ok(!readFileSync(out, "utf8").includes("hunter2"));
  // The last week in a file a night, and only the newest seven files: the disk is where everything lies.
  w.db.prepare("update tasks set ts=?").run(Date.now() - 8 * 86_400_000); assert.equal(exportTrajectories(w).tasks, 0); const dir = join(f.dataDir, "export"); for (let i = 1; i <= 9; i++) writeFileSync(join(dir, `trajectories-2026-01-0${i}.jsonl`), ""); await wait(20); exportTrajectories(w); assert.equal(readdirSync(dir).length, 7); assert.ok(!existsSync(join(dir, "trajectories-2026-01-03.jsonl"))); assert.ok(existsSync(join(dir, "trajectories-2026-01-09.jsonl")));
  assert.match(JSON.stringify(w.db.prepare("explain query plan select * from audit where ts>=? and ts<?").all(1, 2)), /audit_ts/, "looking up what happened in between doesn't read all of it");
});
