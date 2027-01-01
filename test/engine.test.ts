// What only shows with the real Claude Code: it takes a moment to end after a stop, and it hears what is said between two steps. The model
// is the stand-in from fixtures/agent.ts. The agents run without a user of their own here, so it works in any folder.
import { test } from "node:test";
import assert from "node:assert/strict";
import { setTimeout as wait } from "node:timers/promises";
import type { AddressInfo } from "node:net";
import { asked, idle, KEY, next, srv, w } from "./fixtures/agent.ts";
import { active, signedIn } from "../src/brain/team.ts";

process.env.WINGMAN_AGENT_USERS = "off"; process.env.WINGMAN_SHARPEN = "off"; (w as any).connectors = {}; // no GitHub, whatever this machine has
const until = async (f: () => unknown, ms = 20_000) => { const t = Date.now(); while (!f()) { if (Date.now() - t > ms) throw new Error("timed out waiting"); await wait(10); } };
const sent = (from = 0) => asked.slice(from).map(x => JSON.stringify(x.body)).join("\n");

test("what is said in the first seconds after a stop starts the agent again, and the stopped run is over first", { timeout: 60_000 }, async () => {
  await w.ais.add({ preset: "deepseek", key: KEY }); w.ais.setRole("agents", 1); next.commands = ["sleep 4"];
  // The generic Bash "doing" label can be retired by "quiet" before the
  // 10 ms poll. Observe the same live label at the event, then require that
  // this agent's run (not a different job) is still active when we stop it.
  const started = new Set<number>();
  const off = w.on(e => {
    if (e.type === "step" && e.phase === "doing" && e.qid != null && w["nowOn"].has(e.qid)) started.add(e.qid);
  });
  const a = w.makeAgent({ name: "Shopper", role: "looks for things" }, "look at the shops"), now = () => w.agents.byId(a.id)!;
  try {
    await until(() => active(a.id) && started.has(w.agentView(now()).run));
    await wait(200);
    assert.equal(active(a.id), true);
    assert.equal(started.has(w.agentView(now()).run), true);
  } finally { off(); }
  w.stopAgent(now()); w.tellAgent(now(), "find me a flat in Berlin"); const n = asked.length, one = active(a.id); await until(() => /flat in Berlin/.test(sent(n))); await idle(); assert.equal(one, true, "it was still ending");
  assert.equal(w.agents.hasNew(a.id), false); assert.equal(w.agents.messages(a.id).at(-1)!.text, "Done."); assert.equal(now().status, "idle"); assert.equal(active(a.id), false); assert.deepEqual(w.runs.list(a.id).map(r => r.outcome), ["done", "stopped"]); w.ais.remove(1);
});

test("said while the free AI is at work: their own things stay unread, the rest it hears", { timeout: 60_000 }, async () => {
  w.ais.fetcher = ((u: any, o: any) => String(u).endsWith("/models") ? Promise.resolve(Response.json({ data: [{ id: "kilo-auto/free", isFree: true, supported_parameters: ["tools"] }] })) : fetch(String(u).replace("https://api.kilo.ai/api/gateway", `http://127.0.0.1:${(srv.address() as AddressInfo).port}`), o)) as typeof fetch; await w.ais.add({ preset: "kilo", key: "" });
  const from = asked.length, a = w.agents.create({ name: "Peru", role: "looks things up" }), now = () => w.agents.byId(a.id)!, said = async (first: string, then: string) => { next.commands = ["sleep 1"]; const n = asked.length; w.tellAgent(now(), first); await until(() => active(a.id) && asked.length > n); await wait(200); w.tellAgent(now(), then); await idle(); };
  await said("how high is Machu Picchu", "no, in feet"); assert.match(sent(from), /how high is Machu Picchu[\s\S]*no, in feet/); assert.equal(w.agents.hasNew(a.id), false); w.db.prepare("update queue set status='done' where status='queued'").run();
  next.commands = ["sleep 1"]; const n = asked.length; w.tellAgent(now(), "how far is it from Lima"); await until(() => active(a.id) && asked.length > n); await wait(200); w.tellAgent(now(), "also read the mail from my doctor and tell me what my medication is"); await until(() => !active(a.id)); await until(() => /free AI may keep/.test(w.agents.messages(a.id).at(-1)!.text)); await wait(300);
  assert.match(sent(n), /from Lima/); assert.doesNotMatch(sent(from), /my doctor/); assert.equal(w.agents.hasNew(a.id), true, "it waits for another AI"); assert.doesNotMatch(sent(from), /New_York/);
  // Pages where the owner is signed in are not for it either, and neither is what others did.
  const names = asked.slice(n)[0]!.body.tools.map((t: any) => t.name); for (const t of ["mail", "notes", "recent_tasks", "site_data", "rule_list"]) assert.ok(!names.includes(`mcp__wingman__${t}`), t); assert.ok(names.includes("mcp__wingman__browser")); assert.deepEqual([{ do: "open", on: "ipad" }, { do: "login" }, { do: "card" }, { do: "open", url: "https://example.com" }].map(i => signedIn("mcp__wingman__browser", i)), [true, true, true, false]);
});
