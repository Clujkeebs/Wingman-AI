// Steering the agents by talking: what is meant, that it really happens, and that all of it can be taken back.
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as wait } from "node:timers/promises";
import { openDb, kvGet } from "../src/core/db.ts";
import { hours, oftener, sayHours, steer, steerHere, type Team } from "../src/core/steer.ts";
import { route } from "../src/core/router.ts";
import { Wingman } from "../src/brain/wingman.ts";
import { asItself } from "../src/brain/crew.ts";

process.env.WINGMAN_QUIET = "1"; process.env.WINGMAN_WARM = "0"; process.env.CLAUDE_CODE_OAUTH_TOKEN = "stand-in"; process.env.WINGMAN_TZ = "America/New_York";
delete process.env.OPENROUTER_API_KEY; delete process.env.ANTHROPIC_API_KEY; delete process.env.GITHUB_TOKEN;
const NOW = Date.parse("2026-12-25T15:00:00Z"); // a Friday, 10 in the morning there
const T: Team = { agents: [{ slug: "scout", name: "Scout", schedule: "daily 08:00" }, { slug: "card-watch", name: "Card Watch" }, { slug: "inbox", name: "Inbox" }, { slug: "music", name: "Music" }], now: NOW, tz: "America/New_York", else: n => n === "ebay", find: s => s === "price" ? "scout" : null };
const said = (s: string, t = T) => { const r = steer(s, t) as any; return r ? [r.do, [r.who].flat().join("+"), r.name ?? r.schedule, r.until ?? r.at ? new Date(r.until ?? r.at).toISOString() : undefined].filter(x => x !== undefined).join(" ") : null; };

test("what is said about an agent is understood without a model", () => {
  const all: [string, string][] = [["stop scout", "stop scout"], ["tell Scout to stop", "stop scout"], ["Scout, stop", "stop scout"], ["stop all agents", "stop all"], ["Pause all my agents.", "pause all"], ["pause scout until monday", "pause scout 2026-12-28T13:00:00.000Z"], ["Scout, pause until Monday", "pause scout 2026-12-28T13:00:00.000Z"], ["pause scout until january 5", "pause scout 2027-01-05T13:00:00.000Z"], ["pause scout for a week", "pause scout 2027-01-01T15:00:00.000Z"], ["pause scout until I say so", "pause scout"], ["resume scout", "resume scout"], ["wake up scout", "resume scout"], ["run scout now", "run scout"], ["start scout again", "run scout"], ["have scout run tomorrow at 9", "run scout 2026-12-26T14:00:00.000Z"],
    ["delete scout", "remove scout"], ["fire Card Watch", "remove card-watch"], ["delete the price agent", "remove scout"], ["delete scout, card watch and inbox", "remove scout+card-watch+inbox"], ["I don't need Scout anymore", "remove scout"], ["rename scout to price hawk", "name scout Price Hawk"], ["Call Scout PSA Hunter from now on", "name scout PSA Hunter"], ["what did scout find", "found scout"], ["any news from card watch", "found card-watch"], ["show me what scout did", "found scout"], ["ask scout what it found", "found scout"], ["open scout", "open scout"], ["show me scout", "open scout"], ["how many agents do i have", "count all"], ["delete my music agent", "remove music"], ["turn off notifications from scout", "mute scout"], ["mute card watch", "mute card-watch"], ["put scout on silent", "mute scout"], ["tell scout to stop bothering me", "mute scout"], ["unmute scout", "unmute scout"], ["turn on notifications for scout again", "unmute scout"],
    ["have scout run every two hours instead", "when scout every 2h"], ["make scout check every morning at 7", "when scout daily 07:00"], ["make scout run only on weekdays", "when scout weekdays 08:00"], ["have scout only run when i ask", "when scout "], ["set scout to 9 am", "when scout daily 09:00"], ["have scout run on mondays and thursdays", "when scout weekly mon 08:00, weekly thu 08:00"]];
  for (const [s, want] of all) assert.equal(said(s), want, s);
});
test("everything that only sounds like it stays what it was", () => {
  for (const s of ["stop the music", "pause music", "open music", "turn off music", "stop the timer", "delete the last email", "start a timer", "run a mile", "open the door", "show me the weather", "what did he say", "what did apple announce today", "any news from ukraine", "call scout about dinner", "delete the baseball agent", "tell scout to also check best buy", "have scout check walmart every day", "scout found something weird", "let scout go", "stop scout from checking walmart", "make scout smarter", "delete it", "pause it", "call it price hawk"]) assert.equal(said(s), null, s);
  // "It" is the one the talk was about a moment ago, and only then.
  const near = { ...T, near: "scout" }; assert.equal(said("pause it until monday", near), "pause scout 2026-12-28T13:00:00.000Z"); assert.equal(said("make it run every two hours", near), "when scout every 2h"); assert.equal(said("delete it", near), "remove scout"); assert.equal(said("call it Price Hawk", near), "name scout Price Hawk");
  for (const s of ["call it a day", "I don't need it anymore", "make it louder"]) assert.equal(said(s, near), null, s);
});
test("hours in words become a schedule and are said back", () => {
  const all: [string, string, string][] = [["every weekday at 7:30 in the morning", "weekdays 07:30", "every weekday at 7:30 AM"], ["twice a day", "daily 08:00, daily 18:00", "every day at 8 AM and 6 PM"], ["every morning at 7 and every evening at 6", "daily 07:00, daily 18:00", "every day at 7 AM and 6 PM"], ["at 7 and 5 pm", "daily 07:00, daily 17:00", "every day at 7 AM and 5 PM"], ["on weekends", "weekly sat 08:00, weekly sun 08:00", "every Saturday and Sunday at 8 AM"], ["every friday at 5 pm", "weekly fri 17:00", "every Friday at 5 PM"], ["every other day", "every 2d", "every other day"], ["every hour", "every 1h", "every hour"], ["every day at noon", "daily 12:00", "every day at noon"], ["every night", "daily 21:00", "every day at 9 PM"], ["every day at half past six in the evening", "daily 18:30", "every day at 6:30 PM"]];
  for (const [s, want, back] of all) { assert.equal(hours(s), want, s); assert.equal(sayHours(want), back); }
  assert.equal(hours("only on weekdays", "daily 09:30"), "weekdays 09:30", "the time it has stays"); assert.equal(hours("in the evening", "daily 07:00"), "daily 18:00", "but not the morning's in the evening");
  for (const s of ["every minute", "for walmart", "with ebay first", "every listing", "at 45", "less often"]) assert.equal(hours(s), null, s);
});
test("less often and more often go on from what it has", () => {
  for (const [had, less, more] of [["daily 08:00", "every 2d", "daily 08:00, daily 18:00"], ["every 4h", "every 8h", "every 2h"], ["every 1h", "every 2h", "every 30m"], ["every 12h", "daily 08:00", "every 6h"], ["every 2d", "weekly mon 08:00", "daily 08:00"], ["weekdays 07:00", "weekly mon 07:00, weekly wed 07:00, weekly fri 07:00", "weekdays 07:00, weekdays 18:00"], ["daily 08:00, daily 18:00", "daily 08:00", "every 4h"], ["weekly tue 09:00", null, "weekly mon 09:00, weekly wed 09:00, weekly fri 09:00"]] as const) { assert.equal(oftener(had, false), less, had); assert.equal(oftener(had, true), more, had); }
  assert.equal(said("make scout run less often"), "when scout every 2d"); assert.equal(said("Scout checks too often"), "when scout every 2d"); assert.equal(said("have scout check more often"), "when scout daily 08:00, daily 18:00"); assert.equal(said("have card watch run less often"), null, "it has no hours");
});
test("on its own page the name is left out", () => {
  const here = (s: string) => { const r = steerHere(s, { ...T, near: "music" }) as any; return r ? `${r.do} ${r.who} ${r.name ?? r.schedule ?? ""}`.trim() : null; };
  for (const [s, want] of [["pause until monday", "pause music"], ["stop", "stop music"], ["run every two hours instead", "when music every 2h"], ["only run on weekdays", "when music weekdays 08:00"], ["you should run every morning at 6", "when music daily 06:00"], ["rename yourself to Hawk", "name music Hawk"], ["Call yourself Price Hawk from now on", "name music Price Hawk"], ["delete yourself", "remove music"]] as const) assert.equal(here(s), want, s);
  for (const s of ["stop looking at walmart", "check walmart too", "run a check on walmart", "start with ebay", "report every price drop", "what did you find", "pause the ads you made"]) assert.equal(here(s), null, s);
  assert.equal(asItself("Scout now runs every weekday at 8 AM.", "Scout"), "I now run every weekday at 8 AM."); assert.equal(asItself("Scout is paused until Monday at 8 AM.", "Scout"), "I'm paused until Monday at 8 AM.");
});
test("nothing about an agent is ever done on the screen", () => {
  const agents = [{ slug: "scout", name: "Scout" }, { slug: "card-watch", name: "Card Watch" }], ctx: any = { agents, crew: { agents, now: NOW, tz: "America/New_York" }, dials: true, day: true, reach: true, around: true };
  for (const s of ["stop scout", "delete scout", "open scout", "show me scout", "turn off notifications from scout", "get rid of card watch", "pause scout until monday", "why did scout stop", "scout should text me when it finds something", "delete my agents", "put scout on silent"]) assert.notEqual(route(s, ctx).lane, "screen", s);
  assert.equal(route("open eBay", ctx).lane === "crew", false); assert.equal((route("hey scout check walmart too", ctx) as any).text, "Check walmart too"); assert.equal((route("scout should text me when it finds something", ctx) as any).lane, "team");
  assert.equal(route("have an agent look into cheap flights to miami", ctx).lane, "hire"); assert.equal(route("get someone to find me a tax accountant", ctx).lane, "quick"); assert.equal(route("have scout and card watch work together", ctx).lane, "quick");
});

const until = async (f: () => unknown, ms = 3000) => { const t = Date.now(); while (!f()) { if (Date.now() - t > ms) throw new Error("timed out waiting"); await wait(5); } };
function rig() {
  const dir = mkdtempSync(join(tmpdir(), "wm-st-")), w = new Wingman({ dataDir: dir, db: openDb(join(dir, "w.db")) }), given: string[] = [], hold = { on: false }; w.notices.setQuiet("off");
  w.runAgent = (async (_w: Wingman, a: any, run: any) => { given.push(`${a.name}: ${run.first}`); run.onSession?.(`s-${a.slug}`); if (hold.on) await new Promise<void>(r => { if (run.signal.aborted) r(); else run.signal.addEventListener("abort", () => r(), { once: true }); }); else run.onAnswer("The iPad Air is $479 at one store."); return { text: "", sessionId: "s", tokensIn: 1, tokensOut: 1, costUsd: 0, ms: 1, ok: !run.signal.aborted, rateLimited: false, model: "claude-plan", acted: true }; }) as any;
  const idle = () => until(() => !w.db.prepare("select 1 from queue where status in ('queued','running')").get()), say = async (s: string) => (await w.handle(s)).say, jobs = () => (w.db.prepare("select schedule, next_at from jobs where kind='agent' and active=1 order by id").all() as any[]);
  return { w, given, hold, idle, say, jobs };
}

test("an agent is stopped in the middle and goes on from there", async () => {
  const { w, given, hold, idle, say } = rig(); hold.on = true; w.makeAgent({ name: "Scout", role: "Watch the iPad Air." }, "Look now."); await until(() => given.length === 1);
  assert.equal(await say("stop scout"), "Scout stopped."); await idle(); assert.equal(w.agents.get("scout")!.status, "idle"); assert.equal(w.agents.messages(1).some(m => /I stopped/.test(m.text)), false, "it was the owner, so nothing went wrong");
  assert.equal(await say("stop scout"), "Scout isn't doing anything right now."); hold.on = false; assert.equal(await say("start scout again"), "Scout is on it."); await idle(); assert.match(given.at(-1)!, /Carry on where you stopped/);
  assert.match(await say("what did scout find?"), /^Scout, \d+:\d\d [AP]M: The iPad Air is \$479 at one store\.$/); assert.equal(w.agents.unseen(1), 0);
  assert.equal(await say("how many agents do I have?"), "You have one agent: Scout.");
});
test("a pause ends by itself, and undo ends it at once", async () => {
  const { w, say, idle, jobs, given } = rig(); w.makeAgent({ name: "Scout", role: "Watch the iPad Air.", schedule: "daily 08:00" });
  assert.match(await say("pause scout for three days"), /^Scout is paused until (?:on )?\w+/); assert.equal(w.agents.get("scout")!.status, "paused"); assert.equal(w.agentView(w.agents.get("scout")!).next, null); assert.match(await say("what is scout doing"), /^Scout is paused until /);
  const at = Number(kvGet(w.db, "agent:until:1")); w.crew.wake(at - 1000); assert.equal(w.agents.get("scout")!.status, "paused"); w.crew.wake(at + 1000); assert.equal(w.agents.get("scout")!.status, "idle"); assert.equal(kvGet(w.db, "agent:until:1") ?? null, null);
  await say("pause it"); assert.equal(w.agents.get("scout")!.status, "paused"); assert.equal(await say("undo"), "Scout is back on."); assert.equal(w.agents.get("scout")!.status, "idle"); assert.equal(jobs().length, 1); await idle(); assert.equal(given.length, 0, "nothing ran because of it");
});
test("a standing wish doesn't wake a paused agent, a word to it does", async () => {
  const { w, say, idle, given } = rig(); w.makeAgent({ name: "Scout", role: "Watch the iPad Air." }); await say("pause scout for a week"); const scout = () => w.agents.get("scout")!;
  w.tellAgent(scout(), "Only the important things from now on.", "owner", "message", true); await idle(); assert.equal(scout().status, "paused"); assert.equal(given.length, 0); assert.ok(kvGet(w.db, "agent:until:1"));
  await say("resume scout"); await idle(); assert.match(given[0]!, /Only the important things/, "it reads it then"); await say("pause scout for a week"); await say("tell scout to look at walmart"); await idle(); assert.equal(scout().status, "idle"); assert.equal(kvGet(w.db, "agent:until:1") ?? null, null); assert.equal(given.length, 2);
});
test("its hours change, one run can be later, and both can be seen", async () => {
  const { w, say, jobs, idle, given } = rig(); w.makeAgent({ name: "Scout", role: "Watch the iPad Air.", schedule: "daily 08:00" });
  assert.equal(await say("have scout run every weekday at 7"), "Scout now runs every weekday at 7 AM."); assert.deepEqual(jobs().map(j => j.schedule), ["weekdays 07:00"]); assert.equal(await say("undo that"), "Scout runs every day at 8 AM again."); assert.deepEqual(jobs().map(j => j.schedule), ["daily 08:00"]);
  assert.equal(await say("make scout run only when I ask"), "Scout now only runs when you ask for it."); assert.equal(jobs().length, 0);
  assert.match(await say("have scout run in two hours"), /^Scout runs (?:tomorrow |today )?at \d/); const j = jobs(); assert.equal(j.length, 1); assert.ok(Math.abs(j[0].next_at - Date.now() - 2 * 3_600_000) < 60_000);
  w.db.prepare("update jobs set next_at=?").run(Date.now() - 1); await w.tick(); assert.equal(jobs().length, 0, "once is once"); await idle(); assert.equal(given.length, 1); assert.match(given[0]!, /Scheduled run\. Watch the iPad Air/);
});
test("an agent that was deleted comes back whole, and leaves nothing to a new one of its name", async () => {
  const { w, say, jobs, idle } = rig(), forgot: string[] = []; w.web.forget = (async (s: string) => { forgot.push(s); }) as any; w.makeAgent({ name: "Scout", role: "Watch the iPad Air.", schedule: "daily 08:00" }, "Look now."); await idle(); w.agents.setFree(1, [{ kind: "send", place: "app:ebay.com" }]);
  assert.equal(await say("delete scout"), "Scout is gone."); assert.equal(w.agentList().length, 0); assert.equal(jobs().length, 0); assert.deepEqual(forgot, []);
  assert.equal(await say("undo"), "Scout is back."); const a = w.agents.get("scout")!; assert.equal(a.id, 1); assert.equal(a.schedule, "daily 08:00"); assert.equal(jobs().length, 1); assert.equal(w.agents.free(1).length, 1); assert.equal(w.agents.messages(1).some(m => /\$479/.test(m.text)), true);
  await say("delete scout"); w.crew.clear(null, Date.now() + 3_600_000); assert.deepEqual(forgot, []); w.makeAgent({ name: "Scout", role: "Something else." }); assert.deepEqual(forgot, ["agent-scout"], "the new one finds no sign-in of the old one");
  await say("undo"); assert.equal(w.agents.get("scout")!.id, 2); assert.equal(w.agents.byId(1)!.slug, "scout-2"); assert.equal(await say("delete all my agents"), "Scout and Scout are gone."); assert.equal(w.agentList().length, 0); w.crew.clear(null, Date.now() + 25 * 3_600_000); assert.equal(forgot.length, 3); assert.equal(w.db.prepare("select count(*) n from kv where k like 'agent:gone:%'").get()!.n, 0);
  assert.equal(await say("pause all my agents"), "You have no agents yet. Say what one should do, and it starts.");
});
test("a quiet agent works on and only its questions ring", async () => {
  const { w, say, idle } = rig(), heard: any[] = []; w.on(e => { if (e.type === "notice") heard.push(e); }); const rang = () => heard.length; w.makeAgent({ name: "Scout", role: "Watch the iPad Air." });
  assert.match(await say("mute scout"), /^Scout doesn't ring any more\./); await say("tell scout to look now"); await idle(); assert.equal(rang(), 0); assert.equal(w.agents.unseen(1), 1); await say("mute scout"); assert.equal(await say("unmute scout"), "Scout tells you again when something is done."); await say("tell scout to look again"); await idle(); assert.equal(rang(), 1); await say("mute scout"); assert.equal(await say("undo"), "Scout rings again."); assert.equal(w.crew.quiet(w.agents.get("scout")!), false);
});
test("a new name, said to Wingman or on its own page", async () => {
  const { w, say, given, idle } = rig(); w.makeAgent({ name: "Scout", role: "Watch the iPad Air." }); w.makeAgent({ name: "Card Watch", role: "Watch cards." });
  assert.equal(await say("rename scout to card watch"), "You already have an agent called Card Watch."); assert.equal(await say("rename scout to price hawk"), "It's called Price Hawk now."); assert.equal(await say("undo"), "It's called Scout again.");
  const a = w.agents.get("scout")!; assert.equal(await w.crew.here(a, "only run on weekdays at 9"), true); assert.equal(w.agents.byId(a.id)!.schedule, "weekdays 09:00"); assert.deepEqual(w.agents.messages(a.id).map(m => `${m.who}: ${m.text}`), ["owner: only run on weekdays at 9", "agent: I now run every weekday at 9 AM."]); assert.equal(w.agents.hasNew(a.id), false); assert.equal(w.agents.unseen(a.id), 0);
  assert.equal(await w.crew.here(a, "look at walmart too"), false); await say("tell scout thanks"); await idle(); assert.deepEqual(given, [], "thanks is no job"); await say("tell scout to look at walmart too"); await idle(); assert.match(given[0]!, /Look at walmart too/);
});
