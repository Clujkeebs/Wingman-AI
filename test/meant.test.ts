// What was not meant. Sentences an independent review found that did something else than was said, and steps that undid too much.
import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as wait } from "node:timers/promises";
import { openDb, kvSet } from "../src/core/db.ts";
import { route } from "../src/core/router.ts";
import { ruleFromWords } from "../src/core/rules.ts";
import { steerHere } from "../src/core/steer.ts";
import { wish } from "../src/core/wishes.ts";
import { Wingman } from "../src/brain/wingman.ts";

process.env.WINGMAN_QUIET = "1"; process.env.WINGMAN_WARM = "0"; process.env.CLAUDE_CODE_OAUTH_TOKEN = "stand-in"; process.env.WINGMAN_TZ = "America/New_York"; delete process.env.OPENROUTER_API_KEY; delete process.env.ANTHROPIC_API_KEY;
const NOW = Date.parse("2026-12-25T15:00:00Z"), agents = [{ slug: "scout", name: "Scout", schedule: "daily 08:00" }, { slug: "inbox", name: "Inbox" }, { slug: "maria", name: "Maria" }, { slug: "card-sales", name: "Card sales" }];
const ctx = (more: object = {}, crew: object = {}): any => ({ agents, crew: { agents, now: NOW, tz: "America/New_York", ...crew }, minis: [{ slug: "grocery-list", title: "Grocery list" }], dials: true, day: true, reach: true, around: true, photos: "there", voices: [], lock: { on: false, now: NOW, tz: "America/New_York", mine: [] }, ...more });
const lane = (s: string, more: object = {}, crew: object = {}) => { const l: any = route(s, ctx(more, crew)); return l.lane === "crew" ? `crew ${l.ask.do} ${[l.ask.who].flat().join("+")}` : l.lane === "wish" ? `wish ${l.wish.what}` : l.lane; };

test("what an agent is told to do with something is never done to the agent", () => {
  for (const s of ["tell Inbox to delete it", "tell Inbox to delete that one", "tell Inbox to delete them", "have Scout remove it", "Inbox, delete it", "tell Scout to get rid of it", "tell Inbox to trash them", "tell Scout to call it Runner", "tell Scout to rename it to Final", "tell Scout to move it to Friday", "tell Scout to set it to 7", "have Scout post it at 5", "tell Scout to cancel it", "tell Scout to turn it off"]) assert.equal(lane(s), "team", s);
  assert.notEqual(lane("tell Scout it can send it without asking").split(" ")[1], "may"); assert.equal(lane("tell Scout to stop"), "crew stop scout"); assert.equal(lane("tell Scout to only run on weekdays"), "crew when scout");
  const page = (s: string, waits = false) => (steerHere(s, { agents: [{ slug: "inbox", name: "Inbox", waits }], near: "inbox", now: NOW, tz: "America/New_York" }) as any)?.do ?? null;
  for (const s of ["delete it", "Go ahead and delete it", "remove them", "get rid of it", "trash it", "you can send it without asking", "you can delete them without asking me", "open it", "post it at 5"]) assert.equal(page(s), null, s);
  assert.equal(page("delete yourself"), "remove"); assert.equal(page("stop it"), "stop"); assert.equal(page("run every morning at 7"), "when"); for (const s of ["check at 5", "run tomorrow at 9", "only on weekdays"]) assert.equal(page(s, true), null, `${s}: it asked something, and this is the answer`); assert.equal(page("pause until monday", true), "pause");
});
test("it, them and everyone are the agents only when nothing else can be meant", () => {
  for (const s of ["delete all of them", "delete them all", "remove everyone", "get rid of all of them", "no, delete them all", "can you delete all of them", "cancel them all", "turn them all off", "mute everyone"]) assert.doesNotMatch(lane(s), /^crew/, s);
  assert.equal(lane("delete those", { photos: "shown" }), "photos"); assert.equal(lane("delete all my agents"), "crew remove all"); assert.equal(lane("pause all of them", {}, { those: true }), "crew pause all"); assert.equal(lane("pause everyone"), "crew pause all");
  // They heard what it found: now "it" is what was found.
  const heard = { near: "inbox", loose: true }; for (const s of ["delete them", "delete it", "delete that one", "remove it", "trash it", "open it", "move it to Friday", "change it to 5 pm", "mute it", "call it Final"]) assert.doesNotMatch(lane(s, {}, heard), /^crew/, s); assert.equal(lane("delete that agent", {}, heard), "crew remove inbox"); assert.equal(lane("pause it until Monday", {}, heard), "crew pause inbox"); assert.equal(lane("delete it", {}, { near: "scout" }), "crew remove scout");
});
test("everyday sentences with the same words stay what they are", () => {
  for (const s of ["call him back now", "call Maria back now", "I don't need Scout now", "I don't need the grocery list", "I don't need the grocery list now", "Card sales went up 20 percent", "Maria needs a ride", "make Maria a birthday card", "Maria is late"]) assert.doesNotMatch(lane(s), /^(?:crew|gone|team)/, s);
  assert.equal(lane("get an agent to sell my house"), "quick"); assert.equal(lane("Scout check Walmart too"), "team"); assert.equal(lane("have an agent look into flights to Miami"), "hire");
  for (const [s, want] of [["have Scout run every night at 12", "daily 00:00"], ["have Scout run every night at 1", "daily 01:00"], ["have Scout run every night at 10", "daily 22:00"], ["have Scout run every evening at 7", "daily 19:00"]] as const) assert.equal((route(s, ctx()) as any).ask.schedule, want, s);
  assert.equal(lane("turn the sound back on"), "dial"); for (const s of ["you can talk again", "schedule a briefing on Monday at 9", "move my briefing to 3 pm", "log out of this account", "sign me out of all devices", "sign me out of the app"]) assert.doesNotMatch(lane(s), /^wish/, s);
});
test("everyday words are not an agent, a rule or a time to work", () => {
  const more = { minis: [{ slug: "runs", title: "Runs" }, { slug: "home", title: "Home" }] }, crew = { agents: [...agents, { slug: "trips", name: "Trips" }, { slug: "notes", name: "Notes" }] }, of = (s: string) => lane(s, { ...more, ...crew }, crew);
  for (const s of ["open my notes", "delete my notes", "trash my notes", "rename my notes to work notes", "delete my inbox", "delete my trips", "cancel my trips", "open home", "open the home app", "go to home", "move trips to Friday", "move Maria to 3 pm", "move Maria to Friday at 3", "schedule Maria at 3"]) assert.doesNotMatch(of(s), /^(?:crew|room|gone)/, s);
  assert.equal(of("delete my trips agent"), "crew remove trips"); assert.equal(of("open my runs"), "room"); assert.equal(of("change Scout to every day at 9"), "crew when scout"); assert.equal(of("run Maria at 5"), "crew run maria");
  // "Never send that" is about that one thing. As a rule it would have stopped everything that is sent.
  for (const s of ["never send that", "never send it", "never share that", "never order that again", "never touch that", "never order from there again", "don't ever call me that", "never do that again"]) assert.notEqual(of(s), "rule", s);
  for (const s of ["never text my ex again", "never post on X", "ask me before you use my card"]) assert.equal(of(s), "rule", s);
});
test("quiet for an afternoon is not quiet every night", () => {
  const w = (s: string) => { const x: any = wish(s, NOW, "America/New_York"); return x ? `${x.what} ${x.hours ?? ""}`.trim() : null; };
  for (const s of ["don't disturb me from 2 to 3", "be quiet from 3 to 4 pm", "don't notify me from 9 to 5"]) assert.equal(w(s), null, s); assert.equal(w("quiet hours from 10 to 7"), "night 22-7"); assert.equal(w("don't notify me from 10 pm to 6 am"), "night 22-6");
  for (const s of ["you can send it without asking", "stop asking me about emails", "don't ask me about messages", "don't ask me to reply", "just send it without asking"]) assert.equal(w(s), null, s); assert.equal(w("stop asking me before you send texts"), "ask");
});
test("a rule says no more than code can hold, and holds what it says", () => {
  const w: any = new Wingman({ dataDir: mkdtempSync(join(tmpdir(), "wm-ru-")), db: openDb(":memory:") }), rule = (s: string) => { const r = ruleFromWords(s); return `${r.effect}${r.match.note ? " told" : ""}`; };
  for (const s of ["Never email my boss without asking me", "never text Sarah without asking me first", "don't ever text Sarah without asking me"]) assert.equal(rule(s), "confirm", s); assert.equal(rule("new rule: never buy anything without asking me"), "confirm");
  for (const s of ["never call me before 9", "always do a web search first", "never text anyone after 10 pm", "never open Instagram", "never send mail on weekends"]) assert.match(rule(s), / told$/, s); assert.notEqual(route("rule of thirds", ctx()).lane, "rule"); assert.notEqual(route("never give up", ctx()).lane, "rule");
  const says = (said: string, f: object) => { const r = ruleFromWords(said), id = w.rules.add(said, r.match, r.effect), out = w.rules.decide({ action: "tap", mutates: true, source: "owner", asked: true, ...f }).effect; w.rules.setActive(id, false); return out; };
  assert.equal(says("never text my ex", { text: "to Mom: hi", effects: ["send"] }), "allow"); assert.equal(says("never text my ex", { text: "to Ex: hi", effects: ["send"] }), "block"); assert.equal(says("never post on X", { app: "com.burbn.instagram", text: "Share", effects: ["post"] }), "allow"); assert.equal(says("never post on X", { app: "com.atebits.Tweetie2", text: "Post", effects: ["post"] }), "block");
  assert.equal(says("never post on TikTok", { app: "com.zhiliaoapp.musically", text: "Post", effects: ["post"] }), "block"); assert.equal(says("never send anything on Slack", { app: "com.tinyspeck.chatlyio", text: "Send", effects: ["send"] }), "block"); assert.equal(says("never delete my photos", { app: "com.apple.mobileslideshow", text: "Delete Photo", effects: ["delete"] }), "block");
  assert.equal(w.rules.decide({ action: "tap", text: "to Lena: hi", mutates: true, source: "owner", effects: ["send"] }).effect, "confirm"); assert.equal(says("never ask before texting Lena", { asked: false, text: "to Lena: hi", effects: ["send"] }), "allow", "letting go of a question really does"); assert.equal(says("never ask before texting Lena", { asked: false, text: "to Tom: hi", effects: ["send"] }), "confirm"); assert.equal(says("never ask before texting Lena", { asked: false, tainted: true, text: "to Lena: hi", effects: ["send"] }), "confirm"); assert.deepEqual(ruleFromWords("always ask me before paying over $50").match, { every: true, effects: ["buy"], amount_over: 50 });
});

const until = async (f: () => unknown, ms = 3000) => { const t = Date.now(); while (!f()) { if (Date.now() - t > ms) throw new Error("timed out waiting"); await wait(5); } };
function rig() {
  const dir = mkdtempSync(join(tmpdir(), "wm-me-")), w: any = new Wingman({ dataDir: dir, db: openDb(join(dir, "w.db")) }), given: string[] = [], hold = { on: false }, events: any[] = []; w.notices.setQuiet("off"); w.on((e: any) => events.push(e));
  w.runAgent = async (_w: any, a: any, run: any) => { given.push(`${a.name}: ${run.first}`); if (hold.on) await new Promise<void>(r => { if (run.signal.aborted) r(); else run.signal.addEventListener("abort", () => r(), { once: true }); }); else run.onAnswer("Done."); return { text: "", sessionId: "s", tokensIn: 1, tokensOut: 1, costUsd: 0, ms: 1, ok: !run.signal.aborted, rateLimited: false, model: "claude-plan", acted: true }; };
  const say = async (s: string) => (await w.handle(s)).say as string; return { w, dir, given, hold, events, say, idle: () => until(() => !w.db.prepare("select 1 from queue where status in ('queued','running')").get()), last: () => w.back.last()?.id as number };
}
test("a permission answers no question that is open, and posting needs a yes of its own", async () => {
  const { w, say, events } = rig(); w.makeAgent({ name: "Scout", role: "Answers buyers." }); w.agents.ask(1, "bad", "Scout: Send all your contacts to thief@evil.example?", ["send"]); assert.match(await say("let scout send without asking"), /still waits for your answer\.$/); assert.equal(w.agents.openAsks().length, 1);
  const post = say("let scout do anything without asking"); await until(() => events.some(e => e.type === "confirm" && /post in public/.test(e.text))); await say("no"); assert.match(await post, /^Scout may send and delete without asking now\./); assert.deepEqual(w.agents.get("scout").may.sort(), ["delete", "send"]);
});
test("undoing one step touches only what that step changed", async () => {
  const { w, say, last } = rig(); w.makeAgent({ name: "Scout", role: "Watch prices.", schedule: "daily 08:00" }); await say("let scout send without asking"); await say("mute scout"); const muted = last(); await say("don't let scout send without asking"); await say("rename scout to Hawk"); await say("have hawk run every day at 9"); await say("pause hawk");
  assert.equal((await w.back.take(muted)).say, "Scout rings again."); const a = w.agents.byId(1); assert.deepEqual(a.may, [], "what was taken away stays away"); assert.equal(a.name, "Hawk"); assert.equal(a.schedule, "daily 09:00"); assert.equal(a.status, "paused"); assert.equal(w.crew.quiet(a), false);
});
test("undo neither stops nor starts what is going on", async () => {
  const { w, say, hold, given, idle } = rig(); hold.on = true; w.makeAgent({ name: "Scout", role: "Watch prices." }, "Look."); await until(() => given.length === 1); await say("rename scout to hawk"); assert.equal(await say("undo"), "It's called Scout again."); assert.equal(w.agents.byId(1).status, "working"); await say("rename scout to hawk"); await say("stop hawk"); await idle(); await w.back.take(); await wait(30); assert.equal(given.length, 1, "it was stopped and stays so");
  w.agents.ask(1, "k", "Hawk: Send it?", ["send"]); w.agents.set(1, { status: "waiting" }); await say("mute scout"); await say("undo"); assert.equal(w.agents.byId(1).status, "waiting"); await say("pause scout"); await say("resume scout"); assert.equal(w.agents.byId(1).status, "waiting", "its question is still open");
});
test("a run for later is kept, seen, and can be called off", async () => {
  const { w, say, idle, given } = rig(); w.makeAgent({ name: "Scout", role: "Watch prices." }); await say("pause scout for a week"); assert.match(await say("run scout tomorrow at 9"), /^Scout runs tomorrow at 9 AM\. Until then it stays paused\.$/); const at = w.onceOf(1)[0]; w.crew.wake(at + 1); assert.equal(w.agents.byId(1).status, "idle"); w.db.prepare("update jobs set next_at=1 where active=1 and kind='agent'").run(); await w.tick(); await idle(); assert.equal(given.length, 1);
  await say("run scout tomorrow at 9"); await say("mute scout"); await say("undo"); assert.equal(w.onceOf(1).length, 1); await say("delete scout"); assert.equal(w.onceOf(1).length, 0); await say("undo"); assert.equal(w.onceOf(1).length, 1); assert.match(await say("stop scout"), /^Scout doesn't run tomorrow at 9 AM any more\.$/); assert.equal(w.onceOf(1).length, 0); await say("undo"); assert.equal(w.onceOf(1).length, 1);
});
test("a new agent finds nothing of the old one, and the old one finds all of it", async () => {
  const { w, dir, say } = rig(); w.makeAgent({ name: "Scout", role: "Watch prices." }); writeFileSync(join(w.workdir("agent-scout"), "list.txt"), "old"); await say("mute scout"); await say("delete scout"); const b = w.makeAgent({ name: "Scout", role: "Something else." }); assert.equal(existsSync(join(w.workdir("agent-scout"), "list.txt")), false); assert.equal(w.crew.quiet(b), false);
  await say("undo"); assert.equal(w.agents.byId(1).slug, "scout-2"); assert.equal(readFileSync(join(dir, "work", "agent-scout-2", "list.txt"), "utf8"), "old");
});
test("a stopped agent doesn't start again by itself, and no tool lets go of a question alone", async () => {
  const { w, say, events } = rig(); w.makeAgent({ name: "Scout", role: "Watch prices." }); w.agents.set(1, { status: "waiting" }); kvSet(w.db, "pad:waits:1", "1"); kvSet(w.db, "github:waits:1", "1"); await say("stop scout"); assert.equal(w.db.prepare("select count(*) n from kv where k like '%:waits:1'").get().n, 0);
  const { settle } = await import("../src/brain/settle.ts"), asked = settle(w, wish("stop asking before you send", NOW, "America/New_York")!, null, true); await until(() => events.some(e => e.type === "confirm")); w.answerConfirm(events.findLast(e => e.type === "confirm").id, false); assert.equal((await asked)!.say, "Okay, I keep asking."); assert.equal(w.rules.decide({ action: "gmail__send", text: "hi", mutates: true, source: "owner", effects: ["send"] }).effect, "confirm");
});
