// "Make an agent that…": one sentence, and it exists, has a name and a time, is at work, and stands under the answer.
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { kvSet, openDb } from "../src/core/db.ts";
import { route } from "../src/core/router.ts";
import { hire, hired, nameFrom, plan } from "../src/brain/hire.ts";
import { startServer } from "../src/brain/server.ts";
import { Wingman } from "../src/brain/wingman.ts";

process.env.WINGMAN_QUIET = "1"; process.env.WINGMAN_NIGHTLY = "off"; process.env.WINGMAN_WARM = "0"; process.env.WINGMAN_AGENT_USERS = "off"; process.env.WINGMAN_TZ = "America/New_York";
for (const k of ["OPENROUTER_API_KEY", "ANTHROPIC_API_KEY", "TACT_MCP_TOKEN", "WINGMAN_RUNNER"]) delete process.env[k];
const start = () => { const d = mkdtempSync(join(tmpdir(), "wm-hire-")), w: any = new Wingman({ dataDir: d, db: openDb(join(d, "w.db")) }); w.runAgent = async () => ({ text: "", ok: true, ms: 0 }); return w; };
const says = (o: object | string) => async () => typeof o === "string" ? o : `Here it is: ${JSON.stringify(o)}`;

test("a sentence becomes an agent with a name, a job and a time, and works at once", async () => {
  const w = start(), a = await hire(w, "check trading card news every morning", { ask: says({ name: "Card News agent", job: "Look for trading card news and tell the owner what matters.", first: "Do it once now.", schedule: "daily 08:00", each: "Look for what is new since yesterday.", code: false, repo: "" }) });
  assert.equal(a.name, "Card News"); assert.equal(a.schedule, "daily 08:00"); assert.equal(w.agents.messages(a.id)[0].text, "Do it once now."); assert.equal(hired(a), "Card News is on it now, and then every day at 8 AM.");
  const j = w.db.prepare("select spec from jobs where kind='agent'").get(); assert.match(j.spec, /new since yesterday/); assert.equal(w.agentView(a).slug, "card-news");
});

test("what a model gets wrong never costs them the agent", async () => {
  const w = start();
  assert.equal((await plan(w, "x y z", says({ name: "Flat Hunter", job: "Find flats.", schedule: "whenever you like, daily 25:00, every 4h", repo: "not a repo" })))!.schedule, "every 4h");
  const none = await hire(w, "find flats in Boston under 2000 dollars", { ask: async () => { throw new Error("busy"); } }); assert.equal(none.name, "Flats Boston"); assert.equal(none.role, "find flats in Boston under 2000 dollars"); assert.equal(hired(none), "Flats Boston is on it now. I'll tell you when it's done.");
  const rubbish = await hire(w, "sort my photos", { ask: says("I can't do that.") }); assert.equal(rubbish.role, "sort my photos");
  const code = await hire(w, "fix my shop's repo", { ask: says({ name: "Shop Fixer", job: "Fix it.", code: true, repo: "../../etc" }) }); assert.equal(code.kind, "code"); assert.equal(code.repo, null);
  assert.equal(nameFrom("the and for"), "Agent");
});

test("said to Wingman it is the same, and without a job it asks for it and takes the next sentence", async () => {
  for (const s of ["make an agent that checks prices", "Can you create me an agent to do my outreach?", "I want an agent for my mail", "set up a bot called Scout that watches eBay", "make an agent. It should look for flats"]) assert.equal(route(s).lane, "hire", s);
  for (const s of ["make three agents for my shop", "stop the news agent", "what is my agent doing", "tell my agent to stop"]) assert.notEqual(route(s).lane, "hire", s);
  process.env.CLAUDE_CODE_OAUTH_TOKEN = "stand-in"; const w = start(), events: any[] = []; w.on((e: any) => events.push(e)); w.smallProvider = () => null; w.meter.choose = () => ["claude-plan"];
  try {
    const ask = await w.handle("make me an agent"); assert.match(ask.say, /What should it do/); assert.ok(events.some(e => e.type === "hire")); assert.equal(w.agentList().length, 0);
    const r = await w.handle("watch the price of the red kettle"); assert.equal(r.lane, "hire"); assert.match(r.say, /is on it now/); const a = w.agentList()[0]; assert.match(a.role, /red kettle/);
    assert.deepEqual(w.shelf.ofTask(r.task).map((c: any) => c.card), [{ kind: "agent", slug: a.slug }], "who has it stands under the answer"); w.showAgent(a.slug, r.task); assert.equal(w.shelf.ofTask(r.task).length, 1, "once");
    assert.notEqual((await w.handle("remember that I like blue")).lane, "hire");
  } finally { delete process.env.CLAUDE_CODE_OAUTH_TOKEN; }
});

test("the page for a new agent sends one sentence and gets the agent back", async () => {
  const w = start(); process.env.WINGMAN_TOKEN = "test-token"; const s = startServer(w, 0); await new Promise(r => setTimeout(r, 50)); const port = (s.address() as any).port;
  const post = async (b: object) => { const r = await fetch(`http://127.0.0.1:${port}/v1/agents/make`, { method: "POST", headers: { authorization: "Bearer test-token", "content-type": "application/json" }, body: JSON.stringify(b) }); return { code: r.status, ...(await r.json() as any) }; };
  assert.equal((await post({ text: "" })).code, 400); const none = await post({ text: "find flats in Boston" }); assert.equal(none.code, 409); assert.match(none.error, /no AI yet/);
  w.meter.choose = () => ["claude-plan"]; w.smallProvider = () => null; const a = await post({ text: "find flats in Boston" }); assert.equal(a.code, 200, a.error); assert.equal(a.slug, "flats-boston"); s.close(); w.kill.abort();
});

test("only a sentence that wants a new one makes one", () => {
  for (const s of ["start the agent that checks prices", "Make my agent that watches flats stop", "I need a travel agent for our trip to Japan", "Get me a support agent on the phone", "Add a bot to my Discord server", "make the news agent work at 9"]) assert.notEqual(route(s).lane, "hire", s);
  for (const s of ["I need a research agent that finds suppliers", "start an agent that checks prices", "make a shopping agent for sneakers", "get me an agent to answer my mail", "make a bot that posts on Reddit"]) assert.equal(route(s).lane, "hire", s);
});

test("asked what it should do, a no or another question is no job; and stop means that there is no agent", async () => {
  process.env.CLAUDE_CODE_OAUTH_TOKEN = "stand-in"; const w = start(); w.smallProvider = () => null; w.meter.choose = () => ["claude-plan"]; w.quick = async () => ({ say: "Answered.", ok: true, tokens: 0, model: "test" });
  try {
    for (const next of [["never mind", "what's the weather in Boston"], ["no thanks"], ["what's the weather in Boston"], ["remind me to buy milk at 5pm"]]) { await w.handle("make me an agent"); for (const s of next) await w.handle(s); assert.equal(w.agentList().length, 0, next.join(", ")); }
    await w.handle("make me an agent"); await w.hireOnce("find flats in Boston"); await w.handle("find me a good pizza place"); assert.equal(w.agentList().length, 1, "it was said on its page");
    const [a, b] = await Promise.all([w.hireOnce("sell my old desk", "r1"), w.hireOnce("sell my old desk", "r1")]); assert.equal(a.id, b.id); assert.equal((await w.hireOnce("sell my old desk", "r1")).id, a.id, "sent again because no answer came"); assert.equal(w.agentList().length, 2);
    const ac = new AbortController(); ac.abort(); await assert.rejects(hire(w, "post on Reddit every hour", { signal: ac.signal, ask: says({ name: "Poster", job: "Post." }) })); assert.equal(w.agentList().length, 2, "stopped while it was thought out");
  } finally { delete process.env.CLAUDE_CODE_OAUTH_TOKEN; w.kill.abort(); }
});

test("one that failed says so, and nothing works again while everything is paused", async () => {
  const w = start(), a = w.makeAgent({ name: "Scout", role: "prices", schedule: "daily 08:00" }); assert.ok(w.agentView(a).next); assert.equal(w.agentView(a).failed, false);
  w.agents.say(a.id, "agent", "I stopped: the page did not load."); assert.equal(w.agentView(a).failed, true); kvSet(w.db, "paused", "1"); assert.equal(w.agentView(a).next, null);
});
