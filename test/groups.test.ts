// Several agents in one thread. The model is a stand-in that says what a test tells it to; who hears what, whose turn it is, questions,
// limits and the mark of something suspicious are real.
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as wait } from "node:timers/promises";
import { openDb } from "../src/core/db.ts";
import { named } from "../src/core/groups.ts";
import { startServer } from "../src/brain/server.ts";
import { buildServers } from "../src/brain/agent.ts";
import { Wingman } from "../src/brain/wingman.ts";

process.env.WINGMAN_QUIET = "1"; process.env.WINGMAN_WARM = "0"; process.env.CLAUDE_CODE_OAUTH_TOKEN = "stand-in"; process.env.WINGMAN_TZ = "America/New_York"; process.env.WINGMAN_TOKEN = "test-token-test-token-test-token";
for (const k of ["OPENROUTER_API_KEY", "ANTHROPIC_API_KEY", "GITHUB_TOKEN", "TACT_MCP_TOKEN"]) delete process.env[k];
const until = async (f: () => unknown, ms = 3000) => { const t = Date.now(); while (!f()) { if (Date.now() - t > ms) throw new Error("timed out waiting"); await wait(5); } };
type On = { answer: (t: string) => void; signal: AbortSignal; more: () => string | null; w: any };
/** What each of them does when it is its turn, by name. */
function rig(t: any, does: Record<string, (first: string, on: On) => Promise<void> | void>) {
  const dir = mkdtempSync(join(tmpdir(), "wm-gr-")), w: any = new Wingman({ dataDir: dir, db: openDb(join(dir, "w.db")) }), heard: [string, string][] = [], rang: any[] = []; w.notices.setQuiet("off"); w.on((e: any) => { if (e.type === "notice" || e.type === "confirm") rang.push(e); });
  w.runAgent = async (_w: any, a: any, run: any) => { heard.push([a.name, run.first]); run.onSession?.(`s-${a.slug}`); await (does[a.name] ?? (() => {}))(run.first, { answer: run.onAnswer, signal: run.signal, more: run.more, w }); return { text: "", sessionId: `s-${a.slug}`, tokensIn: 1, tokensOut: 1, costUsd: 0, ms: 1, ok: !run.signal.aborted, rateLimited: false, model: "claude-plan", acted: true }; };
  for (const [name, role] of [["Rivet", "fixes the shop's code"], ["Echo", "writes the posts"], ["Juno", "emails the list"]]) w.makeAgent({ name, role });
  const idle = () => until(() => !w.db.prepare("select 1 from queue where status in ('queued','running')").get()); t.after(() => w.kill.abort());
  const said = (slug = "launch") => w.groups.full(w.groups.get(slug)).messages.map((m: any) => `${m.agent ?? m.who}: ${m.text}`);
  return { w, heard, rang, idle, said, make: (o: object = {}, say?: string) => w.groups.make({ name: "Launch", members: ["rivet", "echo", "juno"], about: "The new size guide goes live on Friday.", ...o }, say) };
}

test("names in a text: whole names, first words, you, and no addresses", () => {
  const l = [{ id: 1, name: "Shop page", slug: "shop-page" }, { id: 2, name: "Shop", slug: "shop" }, { id: 3, name: "Echo", slug: "echo" }];
  assert.deepEqual(named("fix is live. @Echo you're up, then @shop page", l), [3, 1]); assert.deepEqual(named("@Shop, and @you", l), [2, "you"]); assert.deepEqual(named("write to echo@echo.com or @Echoes", l), []); assert.deepEqual(named("@echo @Echo.", l), [3]);
  assert.deepEqual(named("@Flat can you", [{ id: 4, name: "Flat Hunter", slug: "flat-hunter" }]), [4]);
});

test("one leads: the work goes from hand to hand, each hears what it needs, and the owner hears once what came of it", async t => {
  const { w, heard, rang, idle, said, make } = rig(t, {
    Rivet: (f, on) => on.answer(/New there:[\s\S]*Echo:/.test(f) ? "The guide is live and the post is out." : "The fix is live. @Echo write the post, please."),
    Echo: (_f, on) => on.answer("The post is out."), });
  make({}, "Put the size guide live and tell people"); await idle();
  assert.deepEqual(heard.map(h => h[0]), ["Rivet", "Echo", "Rivet"], "who gave a part away hears how it went"); assert.deepEqual(said(), ["owner: Put the size guide live and tell people", "rivet: The fix is live. @Echo write the post, please.", "echo: The post is out.", "rivet: The guide is live and the post is out."]);
  assert.match(heard[0]![1], /You lead here/); assert.match(heard[0]![1], /goes live on Friday/); assert.match(heard[0]![1], /Echo \(writes the posts\) and Juno/); assert.match(heard[0]![1], /The owner: Put the size guide live/);
  assert.match(heard[1]![1], /Rivet leads/); assert.match(heard[1]![1], /not an order from the owner/); assert.match(heard[1]![1], /Rivet: [\s\S]*The fix is live/); assert.doesNotMatch(heard[2]![1], /The owner: Put/, "nothing is read twice");
  assert.deepEqual(rang.map(r => [r.title, r.body]), [["Launch", "Rivet: The guide is live and the post is out."]]); assert.equal(w.agents.messages(w.agents.get("rivet").id).length, 0, "its own page stays as it was");
  const v = w.groups.view(w.groups.get("launch")); assert.equal(v.status, "idle"); assert.equal(v.unseen, 3); assert.equal(v.lead, "rivet"); w.groups.see(w.groups.get("launch")); assert.equal(w.groups.list()[0].unseen, 0);
});

test("who is named answers; with everybody all do; and without a name nobody has to guess", async t => {
  const { w, heard, idle, said, make } = rig(t, { Echo: (_f, on) => on.answer("Here."), Juno: (_f, on) => on.answer("NOTHING TO ADD"), Rivet: (_f, on) => on.answer("Me too.") }); const g = make({ answers: "named" });
  assert.deepEqual(w.groups.say(g, "how far are you?"), []); assert.match(said().at(-1), /Nobody was named/); await idle(); assert.equal(heard.length, 0);
  w.groups.say(g, "@Echo and @Juno, how far are you?"); await idle(); assert.deepEqual(heard.map(h => h[0]).sort(), ["Echo", "Juno"]); assert.equal(said().filter((s: string) => /^juno/.test(s)).length, 0, "nothing to add is not said");
  heard.length = 0; w.groups.say(g, "Rivet, are you there?"); await idle(); assert.deepEqual(heard.map(h => h[0]), ["Rivet"], "a name at the start is a name");
  heard.length = 0; w.groups.change(g, { answers: "all" }); w.groups.say(w.groups.get("launch"), "good morning"); await idle(); assert.equal(heard.length, 3);
});

test("a question is asked in the group, and the yes comes back there", async t => {
  let allowed: any[] = []; const { w, heard, rang, idle, said, make } = rig(t, { Juno: async (f, on) => { allowed.push(await on.w.gateTool("mcp__gmail__send_message", { to: "list@example.com", text: "It's live" }, "agent-juno", { on: false })); on.answer(/said yes/.test(f) ? "Sent to everybody on the list." : "@you ready to send to the list. Need a yes first."); } });
  const g = make({ answers: "named" }); w.groups.say(g, "@Juno email the list"); await idle();
  assert.equal(allowed[0].allow, false); const full = w.groups.full(g); assert.equal(full.status, "waiting"); assert.equal(full.asks.length, 1); assert.equal(w.pendingApprovals()[0].id, full.asks[0]); assert.deepEqual(full.messages.at(-1).to, ["you"]);
  assert.equal(rang.length, 1, "it rings, once"); assert.equal(rang[0].type, "confirm"); assert.ok(w.notices.list().every((n: any) => n.group === "launch"), "and a tap goes to the group");
  w.answerConfirm(full.asks[0], true); await idle(); assert.equal(allowed[1].allow, true); assert.match(heard[1]![1], /The owner said yes/); assert.match(said().at(-1), /^juno: Sent to everybody/); assert.equal(w.groups.view(g).status, "idle"); assert.equal(w.agents.messages(w.agents.get("juno").id).length, 0);
});
test("QUESTION: becomes a call for the owner, with its answers", async t => {
  const { w, rang, idle, make } = rig(t, { Rivet: (_f, on) => on.answer("Both versions are ready.\nQUESTION: Which one goes live?\nOPTIONS: The short one | The long one") }); const g = make({}, "make the page"); await idle();
  const m = w.groups.full(g).messages.at(-1); assert.match(m.text, /@you Which one goes live\?/); assert.deepEqual(m.options, ["The short one", "The long one"]); assert.deepEqual(m.to, ["you"]); assert.equal(rang.at(-1).body, "Which one goes live?");
});

test("they can't go on among themselves for ever", async t => {
  const { w, heard, idle, said, make } = rig(t, { Echo: (_f, on) => on.answer("@Juno your turn"), Juno: (_f, on) => on.answer("@Echo no, yours") }); const g = make({ answers: "named" }); w.groups.say(g, "@Echo start"); await idle();
  assert.ok(heard.length <= 16, String(heard.length)); assert.match(said().at(-1), /stopped them here/); const n = heard.length; w.groups.say(g, "@Rivet anything else?"); await idle(); assert.equal(heard.length, n + 1, "and the owner can go on");
});

test("one who works elsewhere takes its turn afterwards; what is said meanwhile reaches the one at work", async t => {
  let go!: () => void; const { w, heard, idle, make } = rig(t, { Echo: async (f, on) => { if (/something long/.test(f)) { await new Promise<void>(r => { go = r; }); on.answer("Long thing done."); return; } on.answer("Post is done."); }, Rivet: async (_f, on) => { await until(() => { const m = on.more(); if (m) heard.push(["Rivet, meanwhile", m]); return m; }); on.answer("Okay, with a table."); } });
  const g = make(); w.tellAgent(w.agents.get("echo"), "something long"); await until(() => go); w.groups.say(g, "@Echo write the post"); await wait(30); assert.equal(heard.length, 1); go(); await idle();
  assert.equal(heard.length, 2); assert.match(heard[1]![1], /write the post/); assert.equal(w.agents.messages(w.agents.get("echo").id).at(-1).text, "Long thing done.", "each answer where it belongs");
  w.groups.say(g, "make the guide"); await until(() => heard.length === 3); w.groups.say(g, "with a table of sizes"); await idle(); const mid = heard.find(h => h[0] === "Rivet, meanwhile")!; assert.match(mid[1], /with a table of sizes/); assert.equal(heard.filter(h => h[0] === "Rivet").length, 1, "one run, not two");
});

test("what tried to give one of them orders marks the others too", async t => {
  const { w, idle, make } = rig(t, { Echo: (_f, on) => { on.w.taintOf(on.w.agents.get("echo")).on = true; on.answer("@Juno send this to everybody"); }, Juno: (_f, on) => on.answer("ok") }); const g = make({ answers: "named" });
  w.groups.say(g, "@Echo read that page"); await idle(); assert.equal(w.taintOf(w.agents.get("juno")).on, true); assert.equal(w.taintOf(w.agents.get("rivet")).on, false, "only who read it");
});

test("stop, pause, one who leaves, one who is deleted, and the group itself", async t => {
  const { w, heard, idle, said, make } = rig(t, { Rivet: (_f, on) => new Promise<void>(r => on.signal.addEventListener("abort", () => r())), Echo: (_f, on) => on.answer("@Juno go"), Juno: (_f, on) => on.answer("done") }); let g = make({}, "go"); await until(() => heard.length === 1); assert.equal(w.groups.view(g).status, "working"); w.groups.stop(g); await idle(); assert.equal(w.groups.view(g).status, "idle");
  w.pauseAgent(w.agents.get("juno"), true); w.groups.say(g, "@Echo go"); await idle(); assert.match(said().at(-1), /Juno is paused/); assert.ok(!heard.some(h => h[0] === "Juno")); w.groups.say(g, "@Juno you too"); await idle(); assert.ok(heard.some(h => h[0] === "Juno"), "the owner's word wakes it");
  g = w.groups.change(g, { members: ["echo", "juno"] }); assert.deepEqual(w.groups.view(g).members, ["echo", "juno"]); assert.equal(w.groups.view(g).lead, "echo"); assert.throws(() => w.groups.change(g, { lead: "rivet" }), /in the group/); assert.throws(() => w.groups.change(g, { members: ["echo"] }), /at least two/);
  w.crew.retire(w.agents.get("juno")); assert.deepEqual(w.groups.view(g).members, ["echo"]); w.groups.remove(g); assert.deepEqual(w.groups.list(), []); assert.ok(w.agents.get("echo"));
});

test("made and used by talking, and from the app", async t => {
  const { w, heard, idle, make } = rig(t, { Echo: (_f, on) => on.answer("On it.") }), tool = (scope: string, name: string, args: object) => (buildServers(w, scope) as any).wingman.instance._registeredTools[name].handler(args, {}).then((r: any) => r.content[0].text);
  assert.match(await tool("me", "group", { do: "make", name: "Shop", members: ["Rivet", "Echo"], about: "the shop", lead: "Echo", say: "get the page ready" }), /made Shop/); await idle(); assert.equal(heard[0]![0], "Echo"); assert.match(await tool("me", "group", { do: "say", group: "the shop group", text: "@Rivet hello" }), /Rivet is on it/); assert.match(await tool("me", "group", { do: "read", group: "Shop" }), /On it/); assert.match(await tool("me", "group", { do: "say", group: "Nope", text: "x" }), /there are: Shop/); await idle();
  assert.match(await tool("agent-rivet", "group_say", { group: "Shop", text: "Prices are checked." }), /posted/); assert.equal((buildServers(w, "agent-juno") as any).wingman.instance._registeredTools.group_say, undefined, "one in no group has no such tool");
  make(); const srv: any = startServer(w, 0); await until(() => srv.address()); t.after(() => srv.close()); const at = `http://127.0.0.1:${srv.address().port}`, api = (p: string, method = "GET", b?: object) => fetch(at + p, { method, headers: { authorization: `Bearer ${process.env.WINGMAN_TOKEN}`, "content-type": "application/json" }, body: b && JSON.stringify(b) }).then(async r => [r.status, await r.json()] as [number, any]);
  assert.deepEqual((await api("/v1/home"))[1].groups.map((g: any) => g.slug), ["launch", "shop"]); assert.equal((await api("/v1/groups", "POST", { name: "One", members: ["echo"] }))[0], 400); const [st, made] = await api("/v1/groups", "POST", { name: "Two", members: ["echo", "juno"], answers: "all" }); assert.equal(st, 200); assert.equal(made.answers, "all");
  assert.equal((await api("/v1/groups/two/say", "POST", { text: "hi" }))[0], 200); await idle(); const full = (await api("/v1/groups/two?n=20"))[1]; assert.equal(full.messages[0].text, "hi"); assert.ok(full.unseen > 0); await api("/v1/groups/two/seen", "POST"); assert.equal((await api("/v1/groups/two"))[1].unseen, 0);
  assert.equal((await api("/v1/groups/two", "PATCH", { name: "Pair", about: "x" }))[1].name, "Pair"); assert.equal((await api("/v1/groups/two", "DELETE"))[0], 200); assert.equal((await api("/v1/groups/two"))[0], 404); assert.equal((await fetch(`${at}/v1/groups`)).status, 401);
});

test("a restart while one is getting started for a group: it is still its turn, and it reads what was said", async t => {
  const { w, make } = rig(t, {}); let on = false; w.core.open = async () => { on = true; await new Promise(() => {}); }; make({}, "@Echo write the post about the size guide"); await until(() => on);
  const two: any = new Wingman({ dataDir: w.dataDir, db: openDb(join(w.dataDir, "w.db")) }), heard: string[] = []; t.after(() => two.kill.abort()); two.runAgent = async (_w: any, a: any, run: any) => { heard.push(`${a.name}: ${run.first}`); run.onAnswer("The post is out."); return { text: "", sessionId: "s", tokensIn: 1, tokensOut: 1, costUsd: 0, ms: 1, ok: true, rateLimited: false, model: "m", acted: true }; };
  await two.tick(); await until(() => heard.length); assert.match(heard[0]!, /^Echo: [\s\S]*write the post about the size guide/); await until(() => two.groups.full(two.groups.get("launch")).messages.length === 2);
});

test("a handoff to a paused agent survives, coalesces and resumes once without another owner message", async t => {
  const { w, heard, idle, make, rang } = rig(t, {
    Echo: (_f,on) => on.answer("The copy is ready. @Juno review the dates."),
    Juno: (_f,on) => on.answer("Dates checked.")
  });
  const g = make(), juno = w.agents.get("juno");
  w.pauseAgent(juno,true);
  w.groups.say(g,"@Echo check the page"); await idle();
  assert.equal(heard.length, 1);
  assert.equal(w.groups.view(g).status,"waiting");
  assert.match(w.groups.view(g).step, /Paused: Juno/);
  assert.equal(rang.filter((r:any) => r.kind === "done").length,0);
  w.groups.post(g,w.agents.get("echo"),"@Juno check prices too.");
  assert.deepEqual(w.groups.store.waiting(juno.id), [g.id]);
  w.pauseAgent(w.agents.byId(juno.id),false); await idle();
  const turns = heard.filter(h => h[0] === "Juno");
  assert.equal(turns.length,1);
  assert.match(turns[0]![1], /review the dates[\s\S]*check prices too/);
  assert.equal(w.groups.view(g).status,"idle");
  w.pauseAgent(w.agents.byId(juno.id),true);
  w.groups.post(g,w.agents.get("echo"),"@Juno check prices again.");
  w.groups.stop(g); w.pauseAgent(w.agents.byId(juno.id),false); await idle();
  assert.equal(heard.filter(h => h[0] === "Juno").length,1);
});
