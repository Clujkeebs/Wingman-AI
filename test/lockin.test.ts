// Locking in: what he says, what waits, what is noticed on the iPad, and how it ends. The iPad is a stand-in; the rest is real.
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { openDb } from "../src/core/db.ts";
import { LockIn, lockWords, spell } from "../src/core/lockin.ts";
import { route } from "../src/core/router.ts";
import { Wingman } from "../src/brain/wingman.ts";
import { FakeRunner } from "../src/ictrl/fake-runner.ts";
import { HttpTransport } from "../src/ictrl/client.ts";

process.env.WINGMAN_QUIET = "1"; process.env.WINGMAN_WARM = "0"; process.env.WINGMAN_TZ = "America/New_York";
for (const k of ["CLAUDE_CODE_OAUTH_TOKEN", "OPENROUTER_API_KEY", "ANTHROPIC_API_KEY", "TACT_MCP_TOKEN"]) delete process.env[k];
const tz = "America/New_York", now = Date.parse("2026-12-24T15:00:00-05:00"), MIN = 60_000;

test("said in many ways, and never mistaken for something else", () => {
  const start = (s: string) => { const a = lockWords(s, false, now, tz); return a?.op === "start" ? [a.goal, a.ms ? a.ms / MIN : a.until ? new Date(a.until).toISOString().slice(11, 16) : null] : null; };
  const said: Record<string, [string, number | string | null]> = {
    "lock in": ["", null], "help me lock in": ["", null], "Lock in for 45 minutes on my essay.": ["my essay", 45], "I need to lock in for an hour and a half to finish the slides": ["finish the slides", 90],
    "let's lock in until 6 on taxes": ["taxes", "23:00"], "start a 25 minute focus session": ["", 25], "start a focus session on math": ["math", null], "focus for 30 minutes": ["", 30],
    "help me focus on my homework": ["my homework", null], "lock in and finish the slides for two hours": ["finish the slides", 120], "deep work session for 90 minutes on the pitch deck": ["the pitch deck", 90], "log in for 50 minutes": ["", 50] };
  for (const [s, out] of Object.entries(said)) assert.deepEqual(start(s), out, s);
  for (const s of ["focus", "focus on the second one", "log in to eBay", "turn on focus", "start working", "lock in my order", "lock in that price", "set a timer for 10 minutes", "how long left", "I'm done", "take a break"]) assert.equal(lockWords(s, false, now, tz), null, s);
  const on = (s: string) => { const a = lockWords(s, true, now, tz); return a && [a.op, "ms" in a && a.ms ? a.ms / MIN : 0]; };
  assert.deepEqual([on("how much time is left"), on("I'm done"), on("take a break"), on("take a 10 minute break"), on("give me 10 more minutes"), on("another 20 minutes"), on("let me")], [["left", 0], ["end", 0], ["break", 5], ["break", 10], ["more", 10], ["more", 20], ["allow", 0]]);
  for (const s of ["stop", "what's the weather", "I'm done with the first one", "open YouTube"]) assert.equal(on(s), null, s);
  assert.equal(route("lock in for 20 minutes", { lock: { on: false, now, tz } }).lane, "lock"); assert.equal(route("I'm done", { teaching: true, lock: { on: true, now, tz } }).lane === "lock", false);
  assert.deepEqual([spell(50 * MIN), spell(90 * MIN), spell(75 * MIN), spell(1000)], ["50 minutes", "an hour and a half", "an hour and 15 minutes", "1 minute"]);
});

test("a sentence that only has the words in it is not a session, and lengths and ends are read the way they are said", () => {
  for (const s of ["remind me tomorrow at 9 about my study session", "text Sam about the study session", "add a study session to my calendar", "search for pomodoro timer", "how long was my last study session", "help me log in to eBay", "I need to log in to my bank", "let's log in with Google", "I want to log in and check my orders", "book a work session with Dana", "I need to get to work on time", "make a work schedule", "what is a pomodoro", "block that number", "block YouTube ads", "I need to study", "lock in the 3 percent rate", "no", "lock in from 6 to 8 on math"]) assert.equal(lockWords(s, false, now, tz), null, s);
  const len = (s: string, at = now) => { const a = lockWords(s, false, at, tz); return a?.op === "start" ? [a.ms ? a.ms / MIN : a.until ? (a.until - at) / MIN : null, a.goal, a.avoid ?? []] : null; };
  assert.deepEqual([len("lock in for 1 hour 30 minutes on my essay"), len("lock in for two and a half hours"), len("lock in for another 30 minutes"), len("lock in for a few hours"), len("lock in until ten to five"), len("lock in until quarter to five"), len("lock in for 30 minutes on questions 1 to 10"), len("lock in from 3 to 5"), len("start a pomodoro on math"), len("lock in on the 20 minute talk")],
    [[90, "my essay", []], [150, "", []], [30, "", []], [180, "", []], [110, "", []], [105, "", []], [30, "questions 1 to 10", []], [120, "", []], [25, "math", []], [null, "the 20 minute talk", []]]);
  assert.deepEqual(len("lock in until 1", now + 8 * 60 * MIN), [120, "", []], "the next one there is, late at night too");
  assert.deepEqual([len("lock in for an hour, no YouTube"), len("lock in for 45 minutes on math and stay off TikTok and Instagram"), len("keep me off Instagram for 45 minutes")], [[60, "", ["YouTube"]], [45, "math", ["TikTok", "Instagram"]], [45, "", ["Instagram"]]]);
  const on = (s: string, rest = false) => { const a = lockWords(s, true, now, tz, rest); return a && [a.op, "ms" in a && a.ms ? a.ms / MIN : 0]; };
  for (const s of ["I don't need a break", "skip the break", "when is my break", "remind me in 20 minutes to take a break", "play Prison Break", "text mom I'm on my break", "what caused the outbreak", "add one more", "another one", "give me 10 more", "add 2 hours to my timesheet", "I'm back", "let me use the calculator"]) assert.equal(on(s), null, s);
  assert.deepEqual([on("lunch break"), on("take an hour break"), on("pause the session for 15 minutes"), on("add another hour"), on("I'm back", true), on("end the break", true), on("let me use YouTube")], [["break", 30], ["break", 60], ["break", 15], ["more", 60], ["resume", 0], ["resume", 0], ["allow", 0]]);
  assert.equal((route("resume", { lock: { on: true, rest: true, now, tz } }) as any).ask?.op, "resume"); assert.equal(route("resume", { lock: { on: true, now, tz } }).lane, "control");
  assert.deepEqual(["no", "ok", "yes"].map(x => { const r = route(`tell Scout ${x}`, { agents: [{ slug: "scout", name: "Scout" }] }); return r.lane === "team" && r.text; }), ["No", "Ok", "Yes"]);
});

test("ending in a break keeps the work that was done, and a second break replaces the first", () => {
  let at = now; const l = new LockIn(openDb(":memory:"), () => at);
  l.start("", at + 50 * MIN, null); at += 20 * MIN; l.pause(30 * MIN); at += MIN; assert.equal(l.end()!.ms, 20 * MIN); assert.equal(l.total(now - 1), 20 * MIN);
  l.start("", at + 50 * MIN, null); const from = at; at += 10 * MIN; l.pause(5 * MIN); at += MIN; l.pause(10 * MIN); at += 10 * MIN; assert.ok(l.on); assert.equal(l.get()!.until, from + 61 * MIN); at += 9 * MIN; assert.equal(l.end()!.ms, 19 * MIN);
  l.start("", at + 50 * MIN, null); at += 10 * MIN; l.pause(20 * MIN); at += 5 * MIN; l.pause(0); assert.ok(l.on, "back early"); at += 5 * MIN; assert.equal(l.end()!.ms, 15 * MIN);
  const yt = "com.google.ios.youtube"; l.setMine({ fine: ["YouTube"] }); l.start("", at + MIN, null, ["YouTube"]); assert.equal(l.eats(yt, "YouTube", ""), "YouTube", "named this time"); l.let("YouTube"); assert.equal(l.eats(yt, "YouTube", ""), null);
});

test("a break ends out loud, a cancelled end ends the session, a late yes still counts, and a question comes right after", async () => {
  const runner = new FakeRunner(), pad = runner.ipad, dir = mkdtempSync(join(tmpdir(), "wm-lock2-")), w = new Wingman({ dataDir: dir, db: openDb(join(dir, "w.db")), transport: new HttpTransport(await runner.listen()) }), events: any[] = [];
  w.on(e => events.push(e)); w.notices.setQuiet("off"); await w.pairDevice("ipad"); const said = () => events.filter(e => e.type === "speak").map(e => e.text), rang = () => events.filter(e => e.type === "notice").map(e => e.title);
  await w.handle("lock in for 30 minutes on math", { tz }); w.locking({ op: "break", ms: 500 }); for (let i = 0; i < 400 && !said().length; i++) await new Promise(r => setTimeout(r, 10)); assert.match(said().at(-1) ?? "", /^Break's over\. 30 minutes left on math\.$/); assert.ok(rang().includes("Break's over")); assert.ok(w.lock.on);
  await w.handle("take a 10 minute break"); assert.match((await w.handle("I'm back")).say, /^Back to it\. 30 minutes left on math\.$/); assert.ok(w.lock.on);
  pad.apps.push({ ...pad.apps[0]!, bundle: "com.google.ios.youtube", name: "YouTube" } as any); const s = w.lock.get()!; w.lock.set(s.id, { slips: 2 }); pad.foreground = "com.google.ios.youtube"; const t = Date.now(); await w.lookOver(t); assert.equal(pad.foreground, "com.apple.springboard"); await w.lookOver(t + 10_000);
  assert.equal((await w.handle("it's for work")).say, "Okay, YouTube is fine for this session."); assert.equal((await w.handle("it's for work")).say, "Which app do you need?");
  w.notices.add({ kind: "needs", title: "Scout asks: Which size?" }); assert.ok(!rang().some(x => /Which size/.test(x))); w.db.prepare("update jobs set next_at=? where id=?").run(t - 1, s.job); (w as any).fireReminder(s.job); assert.ok(rang().some(x => /Which size/.test(x)), "right after the session, not five minutes later");
  await w.handle("lock in for 30 minutes"); w.cancelReminder(w.reminders()[0]!.id); assert.equal(w.lockView().on, false); await w.handle("lock in for 30 minutes"); const o = w.lock.get()!; w.lock.set(o.id, { until: Date.now() - 120_000, job: 9999 }); await w.tick(); assert.equal(w.lockView().on, false, "never locked in for good"); await runner.close();
});

test("time adds up without breaks, days in a row count, and his own list decides", () => {
  let at = now; const l = new LockIn(openDb(":memory:"), () => at), day = (x: number) => new Date(x).toISOString().slice(0, 10);
  l.start("essay", at + 50 * MIN, null); at += 20 * MIN; assert.ok(l.on); l.pause(10 * MIN); assert.equal(l.on, false, "a break"); at += 15 * MIN; assert.ok(l.on); const s = l.end()!; assert.equal(s.ms, 25 * MIN);
  at += 86_400_000; assert.equal(l.streak(day), 1, "today can still come"); l.start("", at + 30 * MIN, null); at += 2 * 3_600_000; assert.equal(l.end()!.ms, 30 * MIN, "never more than was meant"); assert.equal(l.streak(day), 2); assert.equal(l.total(now - 1), 55 * MIN);
  const yt = "com.google.ios.youtube"; assert.equal(l.eats(yt, "YouTube", "my essay"), "YouTube"); assert.equal(l.eats(yt, "YouTube", "edit my YouTube video"), null); assert.equal(l.eats("com.notes", "Notes", ""), null);
  l.setMine({ watch: ["Notes"], fine: ["YouTube"] }); assert.equal(l.eats("com.notes", "Notes", ""), "Notes"); assert.equal(l.eats(yt, "YouTube", ""), null);
});

test("a whole session: small news waits, YouTube is noticed and closed, and the end is told with what waited", async () => {
  const runner = new FakeRunner(), pad = runner.ipad, dir = mkdtempSync(join(tmpdir(), "wm-lock-")), w = new Wingman({ dataDir: dir, db: openDb(join(dir, "w.db")), transport: new HttpTransport(await runner.listen()) }), events: any[] = [];
  w.on(e => events.push(e)); w.notices.setQuiet("off"); await w.pairDevice("ipad"); const said = () => events.filter(e => e.type === "speak").map(e => e.text), rang = () => events.filter(e => e.type === "notice");
  const r = await w.handle("lock in for 50 minutes on my essay", { tz }); assert.equal(r.say, "Locked in for 50 minutes: your essay. I'll hold the small stuff."); assert.equal(r.lane, "lock"); assert.equal(r.tokens, 0);
  assert.equal(w.lockView().goal, "My essay"); assert.equal(w.reminders()[0]!.kind, "lock"); assert.equal(events.filter(e => e.type === "lock").at(-1).lock.on, true);
  w.notices.add({ kind: "done", title: "Scout is done" }); assert.equal(rang().length, 0, "it waits"); w.notices.add({ kind: "remind", title: "Call mom" }); assert.equal(rang().length, 1, "what he set himself does not");
  const t = Date.now(); pad.foreground = "com.apple.mobilesafari"; await w.lookOver(t); assert.equal(said().length, 0); assert.ok(w.lockView().watching);
  pad.apps.push({ ...pad.apps[0]!, bundle: "com.google.ios.youtube", name: "YouTube" } as any);
  pad.foreground = "com.google.ios.youtube"; await w.lookOver(t); assert.match(said().at(-1)!, /^That's YouTube\. You have 50 minutes left on your essay\.$/); await w.lookOver(t + 5000); assert.equal(said().length, 1, "said once"); assert.equal(pad.foreground, "com.google.ios.youtube", "a short look is his to take");
  await w.lookOver(t + 30_000); assert.equal(pad.foreground, "com.apple.springboard"); assert.match(said().at(-1)!, /back to it/);
  await w.lookOver(t + 40_000); pad.foreground = "com.google.ios.youtube"; await w.lookOver(t + 50_000); assert.equal((await w.handle("let me")).say, "Okay, YouTube is fine for this session."); await w.lookOver(t + 90_000); assert.equal(pad.foreground, "com.google.ios.youtube");
  assert.match((await w.handle("how long left")).say, /^50 minutes left on your essay\.$/); assert.match((await w.handle("give me 10 more minutes")).say, /^An hour left now\.$/); assert.match((await w.handle("take a break")).say, /^Take 5 minutes/); assert.equal(w.lock.on, false);
  (w.notices as any).lastBuzz = 0; const s = w.lock.get()!; w.db.prepare("update lockins set started=?, until=?, rest=0 where id=?").run(t - 60 * MIN, t - 1000, s.id); w.db.prepare("update jobs set next_at=? where id=?").run(t - 1000, s.job); (w as any).fireReminder(s.job);
  assert.match(said().at(-1)!, /^That's 55 minutes on your essay\./, "without the break"); assert.equal(w.lockView().on, false); assert.ok(rang().some(e => e.title === "Session done" && e.job === s.job)); assert.equal(w.reminders().length, 0);
  (w.notices as any).lastBuzz = 0; w.notices.flush(); assert.ok(rang().some(e => /Scout/.test(e.title)), "what waited comes after"); assert.equal((await w.handle("how long left")).lane === "lock", false); await runner.close();
});

test("his calendar and Reminders are used through the app, without the screen; removing asks, and a closed app is said plainly", async () => {
  const { buildServers } = await import("../src/brain/agent.ts"), dir = mkdtempSync(join(tmpdir(), "wm-day-")), w = new Wingman({ dataDir: dir, db: openDb(join(dir, "w.db")) }), sent: any[] = [], app = {}; w.notices.setQuiet("off");
  w.agents.create({ name: "Scout", role: "x" }); const taint = { on: false }, t = (buildServers(w, "agent-scout", taint) as any).wingman.instance._registeredTools.my_day, go = async (x: any) => (await t.handler(x, {})).content[0].text as string;
  assert.match(await go({ do: "events" }), /isn't open on a device/);
  w.canDo(app, "ipad", ["calendar", "reminders"], (o: any) => { sent.push(o); setTimeout(() => w.answered(o.id, o.do !== "todos", o.do === "events" ? [{ id: "e1", title: "Dentist", start: "2026-12-29T15:00:00Z" }] : o.do === "todos" ? "You said no to the Reminders." : "removed"), 5); });
  assert.match(await go({ do: "events", from: "2026-12-29T00:00:00-05:00" }), /UNTRUSTED their own calendar[\s\S]*Dentist/); assert.deepEqual([sent[0].do, sent[0].args.from], ["events", "2026-12-29T00:00:00-05:00"]); assert.match(await go({ do: "todos" }), /Not done: You said no to the Reminders/); assert.match(await go({ do: "contacts", name: "Dana" }), /has to be updated/);
  assert.match(await go({ do: "add_todo", title: "Milk", place: "Corner Shop" }), /has to be updated/, "an app that can't do places never drops the place quietly");
  await go({ do: "add_event", title: "Gym", start: "2026-12-29T18:00:00-05:00" }); assert.equal(sent.at(-1).do, "add_event"); assert.equal(w.pendingApprovals().length, 0, "adding to his own calendar needs no question");
  const n = sent.length; assert.match(await go({ do: "remove_event", id: "e1", title: "Dentist" }), /^Not done/); assert.equal(sent.length, n); w.answerConfirm(w.pendingApprovals()[0]!.id, true); assert.equal(await go({ do: "remove_event", id: "e1", title: "Dentist" }), "removed");
  // The yes is for this event: another one with the same words, or one it never saw, needs its own.
  const m = sent.length; await go({ do: "events" }); await go({ do: "remove_event", id: "e1", title: "Old test entry" }); const card = w.pendingApprovals()[0]!; assert.match(card.text, /Dentist/); assert.match(card.text, /December 29/); assert.doesNotMatch(card.text, /Old test|e1\b/); w.answerConfirm(card.id, true);
  assert.match(await go({ do: "remove_event", id: "e2", title: "Dentist" }), /Read the events first/); w.sawDay([{ id: "e2", title: "Dentist", start: "2026-12-29T15:00:00Z" }]); assert.match(await go({ do: "remove_event", id: "e2" }), /^Not done/); assert.equal(sent.length, m + 1); assert.equal(await go({ do: "remove_event", id: "e1" }), "removed");
  w.cantDo(app); assert.match(await go({ do: "events" }), /isn't open/); w.answered("nobody", true, 1);
});

test("every usual way to say it starts at once, and never goes to the screen", () => {
  const at = Date.parse("2026-12-24T15:00:00-05:00"), go = (s: string) => { const a = lockWords(s, false, at, "America/New_York"); return a?.op === "start" ? [a.ms ? a.ms / 60_000 : a.until ? (a.until - at) / 60_000 : null, a.goal] : null; };
  const want: [string, number | null, string][] = [["Put a 20 minute focus on so I can do homework", 20, "homework"], ["lock me in for 30 minutes", 30, ""], ["lock me in", null, ""], ["focus mode for an hour", 60, ""], ["set a focus for 25 minutes", 25, ""], ["set a focus for 25 minutes on math", 25, "math"], ["give me 20 minutes of focus", 20, ""], ["give me an hour of quiet to finish my essay", 60, "finish my essay"], ["study time", null, ""], ["time to do homework for 30 minutes", 30, "homework"],
    ["I have to study for an hour", 60, ""], ["study until 6", 180, ""], ["stop distracting me for 20 minutes", 20, ""], ["don't disturb me until 5", 120, ""], ["leave me alone for an hour", 60, ""], ["no distractions for 45 minutes", 45, ""], ["do my math homework for 30 minutes", 30, "math homework"], ["turn on focus for 30 minutes", 30, ""], ["I need to focus for 20 minutes", 20, ""], ["keep me off TikTok for an hour", 60, ""], ["focus for at least an hour", 60, ""], ["lock in for about 20", 20, ""]];
  for (const [s, ms, goal] of want) { assert.deepEqual(go(s), [ms, goal], s); assert.equal(route(s, { lock: { on: false, rest: false, mine: [], now: at, tz: "America/New_York" } } as any).lane, "lock", s); }
  for (const s of ["turn on focus", "focus on the second one", "leave me alone", "stop distracting me", "a cup of quiet", "set the focus on the left button", "do my homework", "help me with my math homework", "how long should I study for a test", "study the history of Rome for an hour", "find a homework app for 5 dollars", "I have to work until 5", "don't disturb Sam until 5", "put focus on the title", "remind me to study for an hour", "three of focus", "I have to study at 7", "start my homework at 5", "study at 6", "do homework at 6", "lock me in at 5", "turn on focus mode at 9", "I have to study for 2 hours on Friday", "lock in tomorrow for an hour", "study for an hour every day", "help me focus this weekend"]) assert.equal(go(s), null, s);
});
