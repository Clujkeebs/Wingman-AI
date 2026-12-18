import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Wingman, NO_MODEL_NEEDS } from "../src/brain/wingman.ts";
import { startServer } from "../src/brain/server.ts";
import { openDb } from "../src/core/db.ts";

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
  assert.match(html, /Hey Wingman/);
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

test("Autopilot falls back to an OpenRouter planning pass and files its DONE/NEEDS lines", async () => {
  const w = fresh();
  process.env.OPENROUTER_API_KEY = "test-key";
  const realFetch = globalThis.fetch;
  globalThis.fetch = (async (url: any, init: any) => {
    if (!String(url).includes("openrouter.ai")) return realFetch(url, init);
    const text = "Plan: rewrite the headline.\nDONE: Wrote three headline options | saved in the plan\nNEEDS: Pick one headline";
    const sse = `data: ${JSON.stringify({ choices: [{ delta: { content: text } }] })}\n\ndata: ${JSON.stringify({ choices: [], usage: { prompt_tokens: 300, completion_tokens: 40 } })}\n\ndata: [DONE]\n\n`;
    return new Response(sse, { status: 200, headers: { "content-type": "text/event-stream" } });
  }) as any;
  try {
    w.enqueueAutopilot("improve the store headline");
    for (let i = 0; i < 50 && queued(w)[0] !== "done"; i++) await wait(20);
    assert.deepEqual(queued(w), ["done"]);
    const { done, needs } = w.autopilot.open();
    assert.ok(done.find(d => d.text === "Wrote three headline options" && d.proof === "saved in the plan"));
    assert.ok(needs.find(n => n.text === "Pick one headline"));
    assert.ok(w.meter.tokensToday("openrouter") >= 340);
  } finally { globalThis.fetch = realFetch; delete process.env.OPENROUTER_API_KEY; }
});
