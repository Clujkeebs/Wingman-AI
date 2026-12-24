// The owner's own AIs, what he taught, and his own voices. The services are stand-ins that speak the real formats.
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Ais, PRESETS, publicUrl } from "../src/core/ais.ts";
import { agentEnv } from "../src/core/agent-env.ts";
import { openDb } from "../src/core/db.ts";
import { Lessons } from "../src/core/lessons.ts";
import { blend, mixOf, speak, Speech, useSpeech } from "../src/brain/speech.ts";
import { CLAIMS } from "../src/brain/own.ts";
import { persona } from "../src/brain/team.ts";
import { Wingman } from "../src/brain/wingman.ts";

process.env.WINGMAN_QUIET = "1"; process.env.WINGMAN_WARM = "0"; process.env.WINGMAN_TZ = "America/New_York";
for (const k of ["CLAUDE_CODE_OAUTH_TOKEN", "WINGMAN_CLAUDE_LOGIN", "OPENROUTER_API_KEY", "ANTHROPIC_API_KEY", "TACT_MCP_TOKEN", "WINGMAN_CODEX"]) delete process.env[k];
const KEY = "sk-stand-in-1234567890abcd";
type Call = { url: string; body: any; headers: Record<string, string> };
/** A service: a list of models, and answers in the streaming format, one for each request. */
function service(answers: any[], models = ["gpt-5.2-mini", "gpt-5.2", "text-embedding-3-small", "whisper-1"], status = 200) {
  const calls: Call[] = [];
  const f = (async (url: any, o: any = {}) => {
    calls.push({ url: String(url), body: o.body ? JSON.parse(o.body) : null, headers: o.headers });
    if (status !== 200) return new Response(JSON.stringify({ error: { message: `Incorrect API key provided: ${KEY}` } }), { status });
    if (String(url).endsWith("/models")) return Response.json({ data: models.map(id => ({ id })) });
    if (/audio\/speech|text-to-speech/.test(String(url))) return new Response(Buffer.alloc(48_000, 1));
    const deltas = answers.shift() ?? [{ content: "Nothing more." }];
    return new Response(deltas.map((d: any) => `data: ${JSON.stringify({ choices: [{ delta: d }] })}\n\n`).join("") + `data: ${JSON.stringify({ choices: [], usage: { prompt_tokens: 90, completion_tokens: 10 } })}\n\ndata: [DONE]\n\n`);
  }) as typeof fetch;
  return { f, calls };
}
function rig(s: ReturnType<typeof service>) { const dir = mkdtempSync(join(tmpdir(), "wm-ai-")), w = new Wingman({ dataDir: dir, db: openDb(join(dir, "w.db")) }), events: any[] = []; w.ais.fetcher = s.f; w.on(e => events.push(e)); w.notices.setQuiet("off"); return { w, events }; }

test("a key is checked, kept and never shown again; a wrong one is said plainly", async () => {
  const s = service([]), { w } = rig(s), r = await w.ais.add({ preset: "openai", key: ` ${KEY} ` });
  assert.deepEqual(r.models, ["gpt-5.2", "gpt-5.2-mini"], "only what can answer"); assert.equal(w.ais.get(r.id)!.model, "gpt-5.2-mini"); assert.equal(s.calls[0]!.headers.authorization, `Bearer ${KEY}`);
  assert.doesNotMatch(JSON.stringify(w.ais.view()), new RegExp(KEY)); assert.equal(w.ais.view().list[0]!.key, "…abcd");
  await assert.rejects(rig(service([], [], 401)).w.ais.add({ preset: "groq", key: KEY }), /^Error: Groq didn't accept the key\.$/); await assert.rejects(w.ais.add({ preset: "openai", key: "" }), /missing/);
  const at = (address: string) => (async () => [{ address }]) as any;
  assert.equal(await publicUrl("ai.example.com/v1/chat/completions", at("93.184.216.34")), "https://ai.example.com/v1");
  for (const [u, ip] of [["http://ai.example.com", "93.184.216.34"], ["https://127.0.0.1", ""], ["https://brain.railway.internal", "93.184.216.34"], ["https://sneaky.example", "10.0.0.5"], ["https://sneaky.example", "169.254.169.254"], ["https://[fd12::1]", ""]] as const) await assert.rejects(publicUrl(u, at(ip)), Error, u);
  assert.ok(PRESETS.every(p => p.id === "other" || p.url.startsWith("https://")));
});

test("a question goes to the AI he chose, with Wingman's tools behind the same gate", async () => {
  const s = service([[{ tool_calls: [{ index: 0, id: "c1", function: { name: "remind_me", arguments: "{\"kind\":\"timer\"," } }] }, { tool_calls: [{ index: 0, function: { arguments: "\"text\":\"tea\",\"in_seconds\":120}" } }] }], [{ content: "<think>hm</think>Tea in " }, { content: "two minutes." }]]), { w } = rig(s);
  const { id } = await w.ais.add({ preset: "openai", key: KEY }); assert.match(w.useAi("GPT", "answers"), /OpenAI now answers/); assert.equal(w.ais.role("answers")!.id, id);
  const r = await w.handle("could you make sure I don't forget the tea I just put on, two minutes from now"); assert.equal(r.say, "Tea in two minutes."); assert.ok(r.ok); assert.equal(r.tokens, 200);
  assert.equal(w.reminders()[0]!.text, "tea"); const [, first, second] = s.calls; assert.equal(first!.body.model, "gpt-5.2-mini"); assert.ok(first!.body.max_completion_tokens); assert.equal(first!.body.max_tokens, undefined); assert.ok(first!.body.tools.some((t: any) => t.function.name === "lock_in"));
  assert.ok(!first!.body.tools.some((t: any) => /rule|publish|agent_remove|metric/.test(t.function.name))); assert.equal(second!.body.messages.at(-1).role, "tool"); assert.match(second!.body.messages.at(-1).content, /rings in 2 minutes/, "in words a model can check");
  assert.match(w.useAi("your own", "answers"), /usual model now answers/); assert.equal(w.ais.role("answers"), null); assert.match(w.useAi("Llama", "answers"), /don't have an AI called Llama/);
});

test("an AI that only says it did something is sent back once, and then he hears the truth", async () => {
  const claim = [{ content: "Your reminder has been set for 3 minutes." }], s = service([claim, claim]), { w } = rig(s); await w.ais.add({ preset: "openai", key: KEY }); w.ais.setRole("answers", 1);
  const r = await w.handle("make sure I don't forget the pasta water, in three minutes or so please"); assert.equal(r.ok, false); assert.match(r.say, /couldn't get that done/); assert.match(s.calls[2]!.body.messages.at(-1).content, /no tool ran/); assert.equal(w.reminders().length, 0);
  for (const x of ["I've set a timer.", "Your reminder has been set.", "Message sent.", "I'll remind you."]) assert.ok(CLAIMS.test(x), x); for (const x of ["Paris is the capital.", "The sun sets at five.", "You can set a timer in Settings."]) assert.ok(!CLAIMS.test(x), x);
});

test("an AI that stops working is said once, and never leaves a key in an answer or a log", async () => {
  const s = service([]), { w, events } = rig(s); await w.ais.add({ preset: "openai", key: KEY }); w.ais.setRole("answers", 1); w.ais.fetcher = service([], [], 401).f;
  const r = await w.handle("why is the sky blue at noon but red at night"); assert.equal(r.ok, false); assert.match(r.say, /OpenAI didn't accept the key/);
  await w.handle("why is the grass green in the summer months"); assert.equal(events.filter(e => e.type === "notice" && /isn't working/.test(e.title)).length, 1); assert.equal(w.ais.view().list[0]!.ok, false);
  assert.doesNotMatch(JSON.stringify([events, w.db.prepare("select * from tasks").all(), w.db.prepare("select * from audit").all()]), new RegExp(KEY));
});

test("an agent runs on his AI with only that AI's key, and keeps what was said", async () => {
  const s = service([], ["deepseek-chat"]), { w } = rig(s); process.env.CLAUDE_CODE_OAUTH_TOKEN = "plan"; let seen: any;
  w.runAgent = (async (_w: any, a: any, run: any) => { seen = { ...run, session: a.session_id }; run.onSession?.("s1"); run.onAnswer("Done."); return { text: "", sessionId: "s1", tokensIn: 1, tokensOut: 1, costUsd: 0, ms: 1, ok: true, rateLimited: false, model: "x", acted: true }; }) as any;
  const idle = async () => { for (let i = 0; i < 300 && w.db.prepare("select 1 from queue where status in ('queued','running')").get(); i++) await new Promise(r => setTimeout(r, 10)); };
  await w.ais.add({ preset: "deepseek", key: KEY }); await w.ais.add({ preset: "openai", key: KEY }); const a = w.makeAgent({ name: "Scout", role: "watch prices" }, "look for keycaps"); await idle(); assert.equal(seen.ai, undefined); assert.equal(seen.provider, "claude-plan");
  assert.match(w.useAi("DeepSeek", "Scout"), /Scout runs on DeepSeek now/); w.tellAgent(w.agents.byId(a.id)!, "again"); await idle();
  assert.equal(seen.provider, "own"); assert.equal(seen.ai.env.ANTHROPIC_BASE_URL, "https://api.deepseek.com/anthropic"); assert.equal(seen.ai.env.ANTHROPIC_AUTH_TOKEN, KEY); assert.equal(seen.session, null, "another service can't read the old session"); assert.match(seen.first, /look for keycaps/); assert.equal(agentEnv("own").CLAUDE_CODE_OAUTH_TOKEN, undefined);
  assert.throws(() => w.agentAi(w.agents.byId(a.id)!, 2), /can't run agents/); assert.equal(w.agentView(w.agents.byId(a.id)!).ai, "DeepSeek"); w.ais.remove(1); assert.equal(w.agents.byId(a.id)!.ai, null); delete process.env.CLAUDE_CODE_OAUTH_TOKEN;
});

test("what he teaches is followed on every run and comes out as a training file", () => {
  const { w } = rig(service([])), a = w.agents.create({ name: "Scout", role: "watch prices" }), l = w.lessons;
  l.add(a.id, "Only show ones under 30 dollars"); l.add(a.id, "Short, price first.", "find me a mouse"); l.add(a.id, "GMK Olivia, 95 dollars.", "find me keycaps for my keyboard"); l.add(a.id, "GMK Olivia, 90 dollars.", "find me keycaps for my keyboard"); l.add(0, "Never say certainly");
  const p = persona(w, a, "any new keycaps today?"); assert.match(p, /always follow these\):\n- Only show ones under 30/); assert.ok(p.indexOf("GMK Olivia, 90") < p.indexOf("Short, price first"), "the closest first"); assert.doesNotMatch(p, /95 dollars/, "corrected once more");
  assert.match(w.aboutMe(), /Never say certainly/); const rows = l.jsonl(a.id, "You are Scout.").trim().split("\n").map(x => JSON.parse(x)); assert.equal(rows.length, 2); assert.deepEqual(rows[0].messages.map((m: any) => m.role), ["system", "user", "assistant"]); assert.match(rows[0].messages[0].content, /under 30/);
  assert.equal(new Lessons(openDb(":memory:")).jsonl(1, "x"), ""); assert.throws(() => l.add(0, "  "), /nothing to learn/);
});

test("a voice can be a mix of two, or his own service's, and Wingman's own takes over when that fails", async () => {
  assert.deepEqual(mixOf("mix:am_puck+af_heart:40:105"), { a: "am_puck", b: "af_heart", share: 0.4, speed: 1.05 }); for (const v of ["mix:am_puck+../../etc:40:100", "mix:am_puck+af_heart:140:100", "mix:am_puck+af_nobody:10:100", "mix:am_puck+af_heart:40:300"]) assert.equal(mixOf(v), null, v);
  assert.deepEqual([...blend(new Float32Array([0, 1]), new Float32Array([1, 0]), 0.25)], [0.25, 0.75]);
  const made: string[] = []; useSpeech(new Speech({ load: async () => {}, make: async (_t, v) => { made.push(v); return new Float32Array(2400).fill(0.2); } }));
  const go = async (voice: string, own: any) => { const out: any = { code: 0 }; const res: any = { on() {}, destroyed: false, socket: {}, writeHead: (c: number) => { out.code = c; }, end: (b: any) => { out.body = b; } }; await speak(res, JSON.stringify({ text: "Hello there.", voice }), () => {}, own); return out; };
  await go("am_puck", null); await new Promise(r => setTimeout(r, 30)); made.length = 0;
  assert.equal((await go("mix:am_puck+af_heart:40:105", null)).code, 200); assert.equal(made.at(-1), "mix:am_puck+af_heart:40:105");
  const s = service([]), { w } = rig(s); await w.ais.add({ preset: "openai", key: KEY }); const n = made.length, r = await go("own:1:coral", (_v: string, t: string, sig: AbortSignal) => w.ais.speak(w.ais.get(1)!, "coral", t, sig)); assert.equal(r.code, 200); assert.equal(r.body.toString("latin1", 0, 4), "RIFF"); assert.equal(made.length, n);
  assert.equal((await go("own:1:coral", async () => { throw new Error("no credit"); })).code, 200); assert.equal(made.length, n + 1, "Wingman's own voice said it"); useSpeech(undefined);
});
