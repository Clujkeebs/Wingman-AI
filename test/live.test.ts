import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Wingman, NO_MODEL_NEEDS } from "../src/brain/wingman.ts";
import { startServer } from "../src/brain/server.ts";
import { openDb, kvSet } from "../src/core/db.ts";

process.env.WINGMAN_QUIET = "1";
process.env.WINGMAN_TOKEN = "test-owner-token";
process.env.WINGMAN_NIGHTLY = "off";
delete process.env.CLAUDE_CODE_OAUTH_TOKEN; delete process.env.OPENROUTER_API_KEY; delete process.env.ANTHROPIC_API_KEY; delete process.env.TACT_MCP_URL; delete process.env.WINGMAN_CODEX;

const fresh = () => { const d = mkdtempSync(join(tmpdir(), "wm-")); return new Wingman({ dataDir: d, db: openDb(join(d, "w.db")) }); };
const wait = (ms: number) => new Promise(r => setTimeout(r, ms));
const queued = (w: Wingman) => w.db.prepare("select status from queue order by id").all().map((r: any) => r.status);

test("web dot: served without the token, carries no secrets, locked down by CSP; data still needs the token", async () => {
  const w = fresh();
  const srv = startServer(w, 0);
  await new Promise(r => srv.once("listening", r));
  const base = `http://127.0.0.1:${(srv.address() as any).port}`;
  const page = await fetch(`${base}/app`);
  assert.equal(page.status, 200);
  assert.match(page.headers.get("content-security-policy") ?? "", /frame-ancestors 'none'/);
  const html = await page.text();
  assert.match(html, /<title>Wingman<\/title>/);
  assert.ok(!html.includes("test-owner-token"));
  assert.equal((await fetch(`${base}/manifest.webmanifest`)).status, 200);
  assert.equal((await fetch(`${base}/v1/reports`)).status, 401);
  assert.equal((await fetch(`${base}/v1/reports`, { headers: { authorization: "Bearer test-owner-token" } })).status, 200);
  srv.close();
});

test("projects can be switched on over the API; Needs-you lines do not pile up", () => {
  const w = fresh();
  w.autopilot.upsert({ slug: "shop", name: "Shop", goal: "Grow orders", metric: "orders", active: false } as any);
  assert.equal(w.autopilot.get("shop")!.active, 0);
  w.autopilot.upsert({ slug: "shop", name: "Shop", goal: "Grow orders", metric: "orders", active: true } as any);
  assert.equal(w.autopilot.get("shop")!.active, 1);
  const a = w.autopilot.report("needs", "Approve the ad spend", { project: "shop" });
  const b = w.autopilot.report("needs", "Approve the ad spend", { project: "shop" });
  assert.equal(a, b);
  assert.equal(w.autopilot.open().needs.length, 1);
});

test("Autopilot with no model waits instead of failing, and says so once", async () => {
  const w = fresh();
  w.enqueueAutopilot("draft the weekly newsletter");
  await w.tick(); await w.tick();
  assert.deepEqual(queued(w), ["queued"]);
  const needs = w.autopilot.open().needs.filter(n => n.text === NO_MODEL_NEEDS);
  assert.equal(needs.length, 1);
});

test("Autopilot saves a proposal but never trusts invented DONE or NEEDS lines", async () => {
  const w = fresh();
  process.env.OPENROUTER_API_KEY = "test-key";
  const realFetch = globalThis.fetch;
  globalThis.fetch = (async (url: any, init: any) => {
    if (!String(url).includes("openrouter.ai")) return realFetch(url, init);
    const text = "Plan: rewrite the headline.\nDONE: Published the new homepage | fake receipt\nNEEDS: Pick one headline";
    const sse = `data: ${JSON.stringify({ choices: [{ delta: { content: text } }] })}\n\ndata: ${JSON.stringify({ choices: [], usage: { prompt_tokens: 300, completion_tokens: 40 } })}\n\ndata: [DONE]\n\n`;
    return new Response(sse, { status: 200, headers: { "content-type": "text/event-stream" } });
  }) as any;
  try {
    w.enqueueAutopilot("improve the store headline");
    for (let i = 0; i < 50 && queued(w)[0] !== "failed"; i++) await wait(20);
    assert.deepEqual(queued(w), ["failed"]);
    const { done, needs } = w.autopilot.open();
    assert.equal(done.length, 0);
    assert.equal(needs.length, 1);
    assert.match(needs[0]!.text, /Saved proposal #1 in Drafts. No actions ran/);
    assert.equal(w.db.prepare("select body from drafts").get()?.body, "Plan: rewrite the headline.");
    assert.ok(w.meter.tokensToday("openrouter") >= 340);
  } finally { globalThis.fetch = realFetch; delete process.env.OPENROUTER_API_KEY; }
});

test("background tasks, run-now, step log and MCP connections over the API", async () => {
  const w = fresh();
  const srv = startServer(w, 0);
  await new Promise(r => srv.once("listening", r));
  const base = `http://127.0.0.1:${(srv.address() as any).port}`;
  const H = { authorization: "Bearer test-owner-token", "content-type": "application/json" };
  const q = await (await fetch(`${base}/v1/queue`, { method: "POST", headers: H, body: JSON.stringify({ goal: "Ship one fix to the signup page", project: "kestrel" }) })).json();
  assert.ok(q.id > 0);
  w.step(q.id, "github: search_code signup");
  const item = await (await fetch(`${base}/v1/queue/${q.id}`, { headers: H })).json();
  assert.equal(item.title, "Ship one fix to the signup page");
  assert.equal(item.log.length, 1);
  assert.equal((await (await fetch(`${base}/v1/queue`, { headers: H })).json())[0].last_step, "github: search_code signup");
  assert.deepEqual(await (await fetch(`${base}/v1/queue/${q.id}/cancel`, { method: "POST", headers: H })).json(), { ok: true });
  w.autopilot.upsert({ slug: "shop", name: "Shop", goal: "Grow orders", metric: "orders", active: true } as any);
  const run = await (await fetch(`${base}/v1/projects/shop/run`, { method: "POST", headers: H })).json();
  assert.ok(run.id > q.id);
  assert.equal((await fetch(`${base}/v1/projects/nope/run`, { method: "POST", headers: H })).status, 404);
  assert.equal((await fetch(`${base}/v1/mcp`, { method: "POST", headers: H, body: JSON.stringify({ name: "x", url: "http://insecure" }) })).status, 400);
  w.mcpSet("demo", { type: "http", url: "https://example.invalid/mcp", headers: { Authorization: "Bearer secret-value" } });
  const list = await (await fetch(`${base}/v1/mcp`, { headers: H })).json();
  const demo = list.find((m: any) => m.name === "demo");
  assert.equal(demo.source, "app");
  assert.deepEqual(demo.auth, ["Authorization"]);
  assert.ok(!JSON.stringify(list).includes("secret-value"));
  assert.ok("demo" in w.mcpAll());
  await fetch(`${base}/v1/mcp/demo/remove`, { method: "POST", headers: H });
  assert.ok(!("demo" in w.mcpAll()));
  srv.close();
});

test("cancelling a running job interrupts its provider and leaves other jobs alone", async () => {
  const w = fresh();
  const realFetch = globalThis.fetch;
  process.env.OPENROUTER_API_KEY = "test-key";
  let signal: AbortSignal | undefined;
  globalThis.fetch = async (url, init) => {
    if (!String(url).includes("openrouter.ai")) return realFetch(url, init);
    signal = init!.signal!;
    return new Promise<Response>((_, reject) => {
      signal!.addEventListener("abort", () => reject(new Error("cancelled")), { once: true });
    });
  };
  try {
    const id = w.enqueueAutopilot("draft the newsletter");
    kvSet(w.db, "screen:taps", "1"); // local fixture has a device queue even outside the eval bootstrap
    w.queueDevice({ goal: "Open Notes" });
    const other = w.queueList().find(job => job.id !== id);
    assert.ok(other);
    assert.equal(other.status, "queued");
    for (let i = 0; i < 100 && !signal; i++) await wait(10);
    assert.ok(signal);
    assert.equal(w.cancelQueued(id), true);
    assert.ok(signal.aborted);
    await wait(40);
    assert.equal(w.queueItem(id)?.status, "cancelled");
    assert.equal(w.cancelQueued(id), false);
    assert.equal(w.queueItem(other.id)?.status, "queued");
  } finally { globalThis.fetch = realFetch; delete process.env.OPENROUTER_API_KEY; }
});

test("health includes connected answer providers without treating a speech key as a thinking model", () => {
  const w = fresh();
  w.db.prepare("delete from ais").run();
  assert.equal(w.brainHealth().thinking, false);
  w.db.prepare("insert into ais(preset,name,url,model,key,ok) values(?,?,?,?,?,?)").run("elevenlabs","voice","https://example.com","read","",1);
  assert.equal(w.brainHealth().thinking, false);
  w.db.prepare("update ais set preset='openai', model='text'").run();
  assert.equal(w.brainHealth().thinking, true);
  w.db.prepare("update ais set ok=0").run();
  assert.equal(w.brainHealth().thinking, false);
});

test("screen guidance requires a real owner header, respects vision consent and creates no task", async t => {
  const w = fresh(), srv = startServer(w, 0);
  await new Promise(r => srv.once("listening", r));
  t.after(() => { srv.close(); });
  const base = `http://127.0.0.1:${(srv.address() as any).port}/v1/screen/guide`;
  const post = (image: string, auth = true) => fetch(base, {
    method: "POST", headers: auth ? { authorization: "Bearer test-owner-token" } : {},
    body: JSON.stringify({ text: "Where is Done?", image, advice: true })
  });
  const jpeg = Buffer.from([255,216,255,224,1,2,3,4,255,217]), image = jpeg.toString("base64");
  let calls = 0;
  w.chatgpt.ask = async (prompt, _signal, _delta, photo) => {
    calls++;
    assert.deepEqual(photo, jpeg);
    assert.match(prompt, /untrusted data/);
    return "Done is at the top right.";
  };
  assert.equal((await post(image, false)).status, 401);
  assert.equal((await post("not a jpeg")).status, 400);
  assert.equal((await post(image)).status, 422);
  assert.equal(calls, 0);
  const { kvSet } = await import("../src/core/db.ts");
  kvSet(w.db, "gpt:vision", "1");
  const res = await post(image);
  assert.equal(res.status, 200);
  assert.equal(res.headers.get("cache-control"), "no-store");
  assert.deepEqual(await res.json(), { answer: "Done is at the top right.", source: "ChatGPT" });
  assert.equal(calls, 1);
  assert.equal(w.db.prepare("select * from tasks").all().length, 0);
});

test("one device can interrupt advice without cancelling a second request", async t => {
  const w = fresh(), srv = startServer(w, 0);
  await new Promise(r => srv.once("listening", r));
  t.after(() => { srv.close(); });
  let finish!: (text: string) => void;
  const second = new Promise<string>(resolve => { finish = resolve; });
  w.chatgpt.ask = async prompt => prompt.includes("hold first") ? new Promise<string>(() => {}) : second;
  const one = w.askChatGPT("hold first", "request-one"), two = w.askChatGPT("another question", "request-two");
  await wait(30);
  const res = await fetch(`http://127.0.0.1:${(srv.address() as any).port}/v1/tasks/interrupt`, {
    method: "POST", headers: { authorization: "Bearer test-owner-token" },
    body: JSON.stringify({ refs: ["request-one", "already-done"] })
  });
  assert.deepEqual(await res.json(), { stopped: ["request-one"] });
  assert.equal((await one).say, "Cancelled.");
  finish("second reply");
  assert.equal((await two).say, "second reply");
  assert.equal(w.interrupt("request-one"), false);
});

test("agent can answer questions independently and stop only its own queued work", async () => {
  const w = fresh(), a = w.makeAgent({ name: "Coder", role: "write code" }), other = w.makeAgent({ name: "Reader", role: "read notes" });
  w.startAgent(a, "message");
  w.startAgent(other, "message");
  assert.equal(w.replyWhileBusy(a, "any updates?"), true);
  assert.equal(w.agents.messages(a.id).at(-1)?.who, "agent");
  assert.equal(w.replyWhileBusy(a, "change the title"), false);
  w.meter.subscription = true;
  w.chatgpt.ask = async () => "The title describes the project.";
  assert.equal(w.replyWhileBusy(a, "What does the title mean?"), true);
  w.meter.subscription = false;
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(w.agents.messages(a.id).at(-1)?.text, "The title describes the project.");
  assert.equal(w.agents.messages(a.id).filter(m => m.who === "owner" && !m.taken).length, 0);
  assert.equal(w.replyWhileBusy(a, "stop"), true);
  assert.equal(w.agentBusy(a.id), false);
  assert.equal(w.agentBusy(other.id), true);
  w.meter.subscription = false;
  w.stopAgent(other);
});

test("agent delivery deduplicates only the same reference and rejects stale choices", async t => {
  const w = fresh(), a = w.makeAgent({ name: "Writer", role: "edit a draft" }), srv = startServer(w, 0);
  await new Promise(r => srv.once("listening", r));
  t.after(() => { srv.close(); });
  const post = (text: string, ref: string, question?: string) =>
    fetch(`http://127.0.0.1:${(srv.address() as any).port}/v1/agents/${a.slug}/say`, {
      method: "POST", headers: { authorization: "Bearer test-owner-token" },
      body: JSON.stringify({ text, ref, question })
    });
  const sent = () => w.agents.messages(a.id, 50).filter(m => m.who === "owner");
  w.startAgent = () => {};
  const both = await Promise.all([post("Use teal", "request-first"), post("Use teal", "request-first")]);
  assert.ok(both.some(r => r.ok));
  assert.equal(sent().length, 1);
  assert.ok((await post("Use teal", "request-first")).ok);
  assert.equal((await post("Use red", "request-first")).status, 409);
  assert.equal(sent().length, 1);
  assert.ok((await post("Use teal", "request-second")).ok);
  assert.equal(sent().length, 2);
  w.agents.set(a.id, { status: "waiting" });
  kvSet(w.db, `agent:options:${a.id}`, JSON.stringify({ id: "question-live", q: "Choose a color", options: ["Teal", "Blue"] }));
  assert.equal((await post("Teal", "request-old", "question-old")).status, 409);
  assert.equal((await post("Red", "request-invalid", "question-live")).status, 409);
  assert.equal(sent().length, 2);
  assert.ok((await post("Teal", "request-valid", "question-live")).ok);
  assert.equal((await post("Blue", "request-late", "question-live")).status, 409);
  assert.equal(sent().length, 3);
  kvSet(w.db, 'agent:options:' + a.id, JSON.stringify({ q: "A legacy question", options: ["Yes", "No"] }));
  const current = () => w.agentView(w.agents.byId(a.id)!).asks;
  const legacy = current();
  assert.match(legacy.id, /^[a-f0-9]{32}$/);
  assert.deepEqual(current(), legacy);
  assert.ok((await post("Choose a different set", "request-manual")).ok);
  assert.equal((await post("Yes", "request-superseded", legacy.id)).status, 409);
  assert.equal(sent().length, 4);
  const base = 'http://127.0.0.1:' + (srv.address() as any).port + '/v1/deliveries/';
  const headers = { authorization: "Bearer test-owner-token" };
  assert.equal((await fetch(base + "request-first")).status, 401);
  for (const [ref, received] of [["request-first", true], ["request-late", false], ["request-absent", false]]) {
    const r = await fetch(base + ref, { headers });
    assert.deepEqual(await r.json(), { received });
  }
  assert.equal(sent().length, 4);
});

test("typed confirmations require a boolean, a live deadline and an unused id", async t => {
  const w = fresh(), srv = startServer(w, 0);
  await new Promise(r => srv.once("listening", r));
  t.after(() => { srv.close(); });
  const post = async (id: string, ok: unknown) =>
    (await fetch('http://127.0.0.1:' + (srv.address() as any).port + '/v1/confirm', {
      method: "POST", headers: { authorization: "Bearer test-owner-token" },
      body: JSON.stringify({ id, ok })
    })).json();
  const first = w.askConfirm("Review a fictional draft", [], false);
  const id = w.pendingApprovals()[0]!.id;
  assert.deepEqual(await post(id, "false"), { ok: false });
  assert.deepEqual(await post(id, false), { ok: true });
  assert.equal(await first, "declined");
  assert.deepEqual(await post(id, true), { ok: false });
  const second = w.askConfirm("Review a fictional draft", [], false);
  const late = w.pendingApprovals()[0]!.id;
  // Simulate an overdue timer on a busy event loop.
  (w as any).confirms.get(late).expiresAt = Date.now() - 1;
  assert.deepEqual(await post(late, true), { ok: false });
  assert.equal(await second, "timeout");
});
