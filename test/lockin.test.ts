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
  await go({ do: "add_event", title: "Gym", start: "2026-12-29T18:00:00-05:00" }); assert.equal(sent.at(-1).do, "add_event"); assert.equal(w.pendingApprovals().length, 0, "adding to his own calendar needs no question");
  const n = sent.length; assert.match(await go({ do: "remove_event", id: "e1", title: "Dentist" }), /^Not done/); assert.equal(sent.length, n); w.answerConfirm(w.pendingApprovals()[0]!.id, true); assert.equal(await go({ do: "remove_event", id: "e1", title: "Dentist" }), "removed");
  w.cantDo(app); assert.match(await go({ do: "events" }), /isn't open/); w.answered("nobody", true, 1);
});
