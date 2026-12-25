// One lead, many at work: what the owner writes never breaks an agent's work, one board says who does what, words are put in order without
// changing a fact, and the AI for each thing is picked by how big it is and what is used up.
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as wait } from "node:timers/promises";
import { Ais } from "../src/core/ais.ts";
import { kvSet, openDb } from "../src/core/db.ts";
import { gauge, keepsFacts, strength } from "../src/core/gauge.ts";
import { board, weigh } from "../src/brain/board.ts";
import { sharpen } from "../src/brain/sharpen.ts";
import { startServer } from "../src/brain/server.ts";
import { Wingman } from "../src/brain/wingman.ts";

process.env.WINGMAN_QUIET = "1"; process.env.WINGMAN_WARM = "0"; process.env.CLAUDE_CODE_OAUTH_TOKEN = "stand-in"; process.env.WINGMAN_TZ = "America/New_York"; const KEY = process.env.WINGMAN_TOKEN = "test-token-test-token-test-token";
for (const k of ["OPENROUTER_API_KEY", "ANTHROPIC_API_KEY", "GITHUB_TOKEN", "TACT_MCP_TOKEN"]) delete process.env[k];
const until = async (f: () => unknown, ms = 4000) => { const t = Date.now(); while (!f()) { if (Date.now() - t > ms) throw new Error("timed out waiting"); await wait(5); } };
function rig(t: any, does: (name: string, run: any, n: number) => Promise<any> | any) {
  const dir = mkdtempSync(join(tmpdir(), "wm-ld-")), w: any = new Wingman({ dataDir: dir, db: openDb(join(dir, "w.db")) }), heard: any[] = []; w.notices.setQuiet("off"); t.after(() => w.kill.abort());
  w.runAgent = async (_w: any, a: any, run: any) => { heard.push({ name: a.name, first: run.first, ai: run.ai?.model ?? "usual", effort: run.effort, model: run.model, session: a.session_id }); run.onSession?.(`s${heard.length}`); const r = await does(a.name, run, heard.length); if (typeof r === "string") run.onAnswer(r); return { text: "", sessionId: "s", tokensIn: 100, tokensOut: 10, costUsd: 0, ms: 1, ok: true, rateLimited: false, model: "m", ...(typeof r === "object" ? r : {}) }; };
  return { w, heard, idle: () => until(() => !w.db.prepare("select 1 from queue where status in ('queued','running')").get()), now: (a: any) => w.agents.byId(a.id) };
}

test("what the owner writes to a busy agent: a question, something that can wait, something that can't", () => {
  for (const s of ["how's it going?", "are you done yet", "status", "what are you doing right now?", "any news", "how long will it take?"]) assert.equal(weigh(s), "ask", s);
  for (const s of ["stop", "no, the blue one", "use the other shop instead", "that's wrong", "also look at eBay", "make it under 40 dollars", "don't send it", "do it right now"]) assert.equal(weigh(s), "now", s);
  for (const s of ["when you're finished, look for a case that fits", "tomorrow check the prices in Berlin", "write me a summary of last week", "find a good name for the shop"]) assert.equal(weigh(s), "later", s);
});

test("the board: blocked first, how far each is, what it is on, and nothing disturbs anybody", async t => {
  let go!: () => void; const hold = new Promise<void>(r => go = r), { w, heard, now, idle } = rig(t, async (name, run) => { if (name === "Scout") { run.onStep("Comparing three stores", "tool", "doing"); await hold; return "The red one is cheapest, at 39 dollars. It is in stock."; } if (name === "Bill") return { ok: false, error: "the shop did not answer" }; return "QUESTION: Which picture?\nOPTIONS: Red | Blue"; });
  const a = w.makeAgent({ name: "Scout", role: "watches prices" }, "find the cheapest keyboard"); w.makeAgent({ name: "Echo", role: "writes posts" }, "write the post"); w.makeAgent({ name: "Bill", role: "checks the shop" }, "check the shop"); w.makeAgent({ name: "Olive", role: "reads" });
  w.runs.add(a.id, "Look at three shops", "three prices", ""); w.runs.add(a.id, "Check the stock", "it says in stock", ""); w.runs.close(1, a.id, "done", "39, 41 and 45"); await until(() => w.nowOn.size); await wait(30);
  const r = board(w); assert.deepEqual(r.map(x => [x.name, x.state]), [["Echo", "blocked"], ["Scout", "running"], ["Bill", "failed"], ["Olive", "idle"]]); const s = r[1]!; assert.deepEqual([s.task, s.now, s.progress, s.next], ["find the cheapest keyboard", "Comparing three stores", { done: 1, all: 2 }, "next: Check the stock"]); assert.equal(r[0]!.needs, "Which picture?"); assert.match(r[2]!.needs!, /did not answer/); assert.ok(!r.some(x => x.slug === "looking-ahead"));
  const srv: any = startServer(w, 0); await until(() => srv.address()); t.after(() => srv.close()); const api = (p: string, method = "GET", b?: object) => fetch(`http://127.0.0.1:${srv.address().port}${p}`, { method, headers: { authorization: `Bearer ${KEY}` }, body: b && JSON.stringify(b) }).then(x => x.json()); assert.equal((await api("/v1/board")).rows.length, 4); assert.equal(heard.length, 3, "looking started nobody"); go(); await idle(); assert.equal(board(w).find(x => x.slug === "scout")!.state, "done"); assert.equal(board(w).find(x => x.slug === "scout")!.last!.text, "The red one is cheapest, at 39 dollars."); assert.equal(now(a).status, "idle");
  const u = await api("/v1/usage"); assert.deepEqual(u.agents.map((x: any) => x.name).sort(), ["Bill", "Echo", "Scout"]); assert.equal(u.plan, null); w.auto.heard({ rateLimitType: "five_hour", utilization: 0.62, resetsAt: Math.round(Date.now() / 1000) + 3600 }); w.auto.heard({ rateLimitType: "seven_day", utilization: 91 }); assert.deepEqual([w.auto.now().day.used, w.auto.now().week.used], [62, 91]); assert.match(w.auto.line(), /91 % of the week\. Almost nothing is left/); w.auto.heard({ rateLimitType: "five_hour", utilization: 0.9, resetsAt: 1000 }); assert.equal(w.auto.now().day.used, 0, "a window that is over is empty");
});

test("words are put in order, and thrown away when a fact is lost or added", async () => {
  const said = "ok so um can you like build me a page for the card shop with the prices from my list and it should not have more than 12 cards and maybe a dark mode and dont use Stripe because Kim said no and it has to be live by Friday 5 pm at https://cards.example/shop";
  const good = "Build a page for the card shop.\n- Prices come from the owner's list.\n- Not more than 12 cards.\n- Possibly a dark mode.\n- Do not use Stripe, Kim said no.\n- Live by Friday 5 pm at https://cards.example/shop"; assert.equal(keepsFacts(said, good), true);
  for (const [bad, why] of [[good.replace("12", "20"), "another number"], [good.replace("- Not more than 12 cards.\n", "- 12 cards.\n").replace("Do not use Stripe, Kim said no", "Use Stripe, says Kim"), "the not is gone"], [good.replace("Kim", "somebody"), "a name is gone"], [good.replace("Possibly a", "A"), "maybe became sure"], [good.replace("https://cards.example/shop", "the shop"), "the link is gone"], [`${good}\n- At least 95 points in Lighthouse.`, "a number nobody said"]] as const) assert.equal(keepsFacts(said, bad), false, why);
  const w: any = {}; assert.equal(await sharpen(w, said, "builds pages", undefined, async () => good), good); assert.equal(await sharpen(w, said, "x", undefined, async () => "SAME"), null); assert.equal(await sharpen(w, said, "x", undefined, async () => good.replace("12", "99")), null); assert.equal(await sharpen(w, "find a flat", "x", undefined, async () => { throw new Error("short ones cost nothing"); }), null);
});

test("the agent hears both, the owner's words count, and what it was told can be looked up", async t => {
  const { w, heard, idle, now } = rig(t, () => "On it."), told = "Compare the five shops for the blue keyboard.\n- Not over 40 dollars.\n- Skip eBay.\n- Say which one ships by Monday."; w.sharpener = async () => told;
  const a = w.makeAgent({ name: "Scout", role: "watches prices" }); w.tellAgent(now(a), "so yeah compare the five shops for that blue keyboard i want, but not over 40 dollars and skip eBay please and also tell me which one ships by Monday"); await idle(); assert.match(heard[0].first, /so yeah compare the five shops[\s\S]*\[Wingman\] The same, put in order\. Where the two differ, the owner's own words above count:\nCompare the five shops/); assert.equal(w.agents.messages(a.id).find((m: any) => m.who === "owner").told, told);
});

test("what can wait waits, a question is answered from the board, and it can be taken back or sent in", async t => {
  let go!: () => void; const hold = new Promise<void>(r => go = r), team = await import("../src/brain/team.ts"), { w, idle, now } = rig(t, async () => { await hold; return "Done."; }), a = w.makeAgent({ name: "Scout", role: "watches prices" }, "look at the shops"); await until(() => w.nowOn && w.runs.current(a.id));
  // The stand-in has no live conversation to wake, so the real rule is asked with one that is there.
  const said = () => w.agents.messages(a.id).filter((m: any) => m.who !== "note").map((m: any) => [m.who, m.text, m.taken]); assert.equal(team.atIt(a.id), false); w.agents.say(a.id, "owner", "find a case that fits it"); assert.deepEqual(w.waitingFor(now(a)).map((m: any) => m.text), ["find a case that fits it"]); const id = w.waitingFor(now(a))[0].id;
  assert.equal(w.agents.unsay(id, 99), null, "not from another's talk"); assert.equal(w.agents.unsay(id, a.id), "find a case that fits it"); assert.equal(w.waitingFor(now(a)).length, 0); w.agents.say(a.id, "owner", "then look at mice"); go(); await until(() => said().filter((m: any) => m[0] === "agent").length === 2); await idle(); assert.equal(said().at(-1)[0], "agent");
});

test("how big a thing is, and what a model can do", () => {
  assert.deepEqual(["what's the capital of Peru", "compare the five shops for that keyboard", "build me a website for my shop, compare it with three others, then write the texts and check every page on a phone"].map(x => gauge(x).size), ["small", "normal", "big"]); assert.equal(gauge("fix the login", { code: true }).effort, "medium"); assert.equal(gauge("fix the login", { code: true, again: 1 }).effort, "high", "a gear up when it went wrong"); assert.equal(gauge("what is new", { routine: true }).effort, "low");
  assert.equal(gauge("answer the mail from my teacher").personal, true); assert.equal(gauge("when does my flight to my mom leave").personal, true); assert.equal(gauge("what is the capital of Peru").personal, false); assert.equal(gauge("which one", { pictures: true }).personal, true);
  assert.deepEqual(["claude-opus-5-5", "gpt-6-mini", "kilo-auto/free", "gemini-3.5-flash-lite", "grok-4", "llama3.2:3b"].map(strength), [3, 2, 1, 1, 3, 1]);
});

test("the free AI is there without a key, runs agents, and nothing private ever goes to it", async t => {
  const rows = { data: [{ id: "kilo-auto/free", isFree: true, supported_parameters: ["tools"] }, { id: "paid/model", isFree: false, supported_parameters: ["tools"] }, { id: "nice/one:free", isFree: true, supported_parameters: [] }] }, sent: any[] = [], f: any = async (u: string, o: any) => { sent.push([u, o]); return u.endsWith("/models") ? new Response(JSON.stringify(rows)) : new Response(JSON.stringify({ choices: [{ message: { content: "Lima" } }], usage: {} })); };
  const { w, heard, idle, now } = rig(t, () => "ok"); w.ais.fetcher = f; const { id, models } = await w.ais.add({ preset: "kilo", key: "" }); assert.deepEqual(models, ["kilo-auto/free"], "only what is free and can use tools"); assert.equal(sent[0][1].headers.authorization, undefined); assert.equal((await w.ais.add({ preset: "kilo", key: "" })).id, id, "once"); await assert.rejects(new Ais(openDb(":memory:"), f).add({ preset: "openai", key: "" }), /missing/);
  const v = w.ais.view(); assert.match(v.presets.find((p: any) => p.id === "kilo").note, /never gives it your mail/); assert.equal(v.list[0].free, true); assert.equal(w.ais.leaky(w.ais.get(id)), true);
  w.auto.set(true); assert.equal(w.auto.answers("what is the capital of Peru", false), null, "the plan is paid already"); w.meter.markLimited("claude-plan", Date.now() + 3_600_000); assert.equal(w.auto.answers("what is the capital of Peru", false).id, id); assert.equal(w.auto.answers("what does my teacher's mail say", false), undefined, "better none than that one"); assert.equal(w.auto.answers("what is this", true), undefined); const r = await w.handle("what does my teacher want in that mail of mine from Tuesday?"); assert.equal(r.ok, false); assert.ok(!sent.slice(1).some(([, o]) => /teacher/.test(String(o?.body))), "nothing went out");
  const a = w.makeAgent({ name: "Peru", role: "collects facts about Peru" }, "how high is Machu Picchu"); await idle(); assert.equal(heard[0].ai, "kilo-auto/free"); const b = w.makeAgent({ name: "Posy", role: "answers my mails" }, "answer my mails"); await wait(40); assert.equal(heard.length, 1, "that one waits for the plan"); assert.match(w.agents.messages(b.id).at(-1).text, /the free AI may keep what it reads/); assert.equal(w.onAi(now(a)), "Free AI"); assert.equal(w.onAi(now(b)), null);
});

test("Auto: when one is used up in the middle, another goes on from there, and it doesn't jump around", async t => {
  const f: any = async (u: string) => new Response(JSON.stringify({ data: [{ id: "deepseek-chat" }, { id: "deepseek-v4" }] })), { w, heard, idle, now } = rig(t, (_n, run, n) => { if (n === 1) { w.meter.markLimited("claude-plan", Date.now() + 3_600_000); return { ok: false, rateLimited: true, error: "limit" }; } return "All five are compared."; }); w.ais.fetcher = f; await w.ais.add({ preset: "deepseek", key: "k-1234567890" }); w.ais.set(1, { model: "deepseek-v4" }); w.auto.set(true);
  const a = w.makeAgent({ name: "Scout", role: "watches prices" }, "compare the five shops"); await until(() => heard.length === 2); await idle(); assert.deepEqual(heard.map(h => h.ai), ["usual", "deepseek-v4"]); assert.match(heard[1].first, /is used up, so another one goes on/); assert.match(heard[1].first, /compare the five shops/); w.db.prepare("delete from kv where k like 'limited:%'").run(); w.tellAgent(now(a), "and the sixth"); await idle(); assert.equal(heard[2].ai, "deepseek-v4", "it has the conversation, so it stays"); assert.ok(heard[2].session);
  w.auto.set(false); w.tellAgent(now(a), "and the seventh"); await idle(); assert.equal(heard[3].ai, "usual"); kvSet(w.db, "plan:usage", JSON.stringify({ name: "Claude", day: { used: 96, resets: Date.now() + 1e6 }, week: null, at: Date.now() })); w.auto.set(true); assert.equal(w.auto.answers("what is the capital of Peru", false).name, "DeepSeek", "small things leave the rest of the plan alone"); assert.match(w.auto.view().last[0].why, /96 % used/);
});
