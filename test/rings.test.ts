// What is set to ring: asked about and taken off at once, without a model. A coin, a die, and the last answer once more.
import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { Wingman } from "../src/brain/wingman.ts";
import { openDb } from "../src/core/db.ts";
import { chance, rings, tellRings, type Ringing } from "../src/core/rings.ts";
import { route } from "../src/core/router.ts";

process.env.WINGMAN_QUIET = "1"; process.env.WINGMAN_WARM = "0"; process.env.WINGMAN_TZ = "America/New_York";
const now = 1_000_000, min = 60_000, at = (t: number) => t === 7 ? "tomorrow at 7 AM" : t === 9 ? "tomorrow at 9 AM" : "at 5 PM";
const some: Ringing[] = [{ id: 1, kind: "timer", text: "", at: now + 3 * min }, { id: 2, kind: "timer", text: "Pasta", at: now + 45_000 }, { id: 3, kind: "alarm", text: "", at: 7, schedule: "daily 07:00" }, { id: 4, kind: "reminder", text: "Ship the card", at: 5 }];
const say = (q: string, all = some) => { const a = rings(q); assert.ok(a, q); return tellRings(a, all, at, now); };

test("what is set, and how long it takes", () => {
  assert.equal(say("what alarms do i have")!.say, "An alarm tomorrow at 7 AM, every day."); assert.equal(say("what timers are running")!.say, "A timer with 3 minutes left and a timer for pasta with 45 seconds left."); assert.equal(say("show me my reminders")!.say, "“Ship the card” at 5 PM.");
  assert.equal(say("how much time is left on my timer")!.say, "3 minutes and 45 seconds for pasta."); assert.equal(say("how much time is left on the pasta timer")!.say, "45 seconds left for pasta."); assert.equal(say("how much longer on the timer", [some[0]!])!.say, "3 minutes left."); assert.equal(say("how much time is left", [some[0]!])!.say, "3 minutes left.");
  assert.equal(say("how long is left on the timer", [])!.say, "No timer is running."); assert.equal(say("do i have any alarms", [])!.say, "No alarm is set."); assert.equal(say("what reminders do i have", []), null, "they can be in Apple's Reminders"); assert.equal(say("how much time is left", []), null, "it can be about anything");
  assert.equal(tellRings({ what: "left", kind: "timer" }, [{ id: 1, kind: "timer", text: "", at: now + 125 * min }], at, now)!.say, "2 hours and 5 minutes left.");
});
test("taken off by its name or its time; with several it asks which", () => {
  assert.deepEqual(say("cancel my alarm"), { off: [3], say: "The alarm tomorrow at 7 AM is off." }); assert.deepEqual(say("cancel the pasta timer"), { off: [2], say: "The timer is off." }); assert.deepEqual(say("stop all timers"), { off: [1, 2], say: "Both timers are off." }); assert.deepEqual(say("cancel my timers"), { off: [1, 2], say: "Both timers are off." });
  assert.equal(say("cancel my timer")!.say, "Which one: a timer with 3 minutes left or a timer for pasta with 45 seconds left?"); assert.equal(say("cancel my timer")!.off, undefined); const two = [...some, { id: 5, kind: "alarm", text: "", at: 9 }];
  assert.deepEqual(say("turn off my 7 am alarm", two)!.off, [3]); assert.deepEqual(say("delete the alarm at 9am", two)!.off, [5]); assert.equal(say("turn off my alarm", two)!.off, undefined); assert.deepEqual(say("delete the reminder to ship the card")!.off, [4]);
  assert.equal(say("cancel the reminder about the dentist"), null, "not one of these: somebody else looks"); assert.equal(say("stop the timer", [])!.say, "No timer is running.");
  // The one that is meant, or none: never the one that only looks like it.
  const clock = (t: number) => ["6:47 AM", "7:00 PM", "7:00 AM", "5:00 PM"][t]!, off = (q: string, all: Ringing[]) => tellRings(rings(q)!, all, t => t < 4 ? `tomorrow at ${clock(t).replace(":00", "")}` : "in 5 minutes", now, clock)?.off, alarm = (at: number): Ringing => ({ id: at + 10, kind: "alarm", text: "", at });
  assert.equal(off("cancel my 7 am alarm", [alarm(0)]), undefined); assert.equal(off("cancel my 7 am alarm", [alarm(1)]), undefined); assert.deepEqual(off("cancel my 7 am alarm", [alarm(0), alarm(1), alarm(2)]), [12]); assert.deepEqual(off("cancel the 7 o'clock alarm", [alarm(0), alarm(2)]), [12]); assert.deepEqual(off("turn off my 6:47 alarm", [alarm(0), alarm(2)]), [10]);
  const timer = (id: number, left: number, long: number | null): Ringing => ({ id, kind: "timer", text: "", at: now + left * min, long: long && long * min }); assert.deepEqual(off("cancel the 5 minute timer", [timer(1, 4, 5), timer(2, 15, 20)]), [1]); assert.equal(off("cancel the 5 minute timer", [timer(2, 15, 20)]), undefined); assert.deepEqual(off("cancel the 5 minute timer", [timer(2, 3, null)]), [2]);
  for (const s of ["set a timer for 10 minutes", "remind me to cancel my alarm", "turn off notifications", "stop reminding me", "turn off the timer sound", "what time is it", "cancel my order", "how long is the movie", "delete the timer app"]) assert.equal(rings(s), null, s);
});
test("a coin, dice and a number", () => {
  const draw = (n: number) => n - 1; assert.equal(chance("flip a coin", draw), "Heads."); assert.equal(chance("heads or tails", () => 0), "Tails."); assert.equal(chance("roll a dice", draw), "6."); assert.equal(chance("roll two dice", draw), "6 and 6, that's 12."); assert.equal(chance("roll a d20", draw), "20."); assert.equal(chance("pick a number between 1 and 10", draw), "10."); assert.equal(chance("pick a number from 10 to 5", () => 0), "5.");
  for (const s of ["pick a card", "roll the video", "number between friends", "flip the picture"]) assert.equal(chance(s), null, s); for (let i = 0; i < 200; i++) assert.match(chance("roll a die")!, /^[1-6]\.$/);
});
test("in the whole: at once, back again, and the last answer once more", async () => {
  const d = mkdtempSync(join(tmpdir(), "wri-")), w = new Wingman({ dataDir: d, db: openDb(join(d, "w.db")) }) as any, ask = async (s: string) => { const r = await w.handle(s, { tz: "America/New_York" }); assert.ok(!r.tokens, s); return r.say as string; };
  await ask("set a timer for 10 minutes"); assert.match(await ask("How much time is left on my timer?"), /^10 minutes left\.$/); assert.equal(await ask("Say that again"), "10 minutes left."); assert.equal(await ask("what did you say?"), "10 minutes left.");
  assert.equal(await ask("cancel my timer"), "The timer is off."); assert.equal(w.reminders().length, 0); assert.match(await ask("undo that"), /set again/); assert.equal(w.reminders().length, 1); assert.match(await ask("flip a coin"), /^(?:Heads|Tails)\.$/); assert.equal(w.reminders()[0].long, 600_000);
  for (const s of ["one more time", "I didn't get it"]) assert.notEqual(route(s).lane, "local", s); // a new throw, or something they didn't understand
  assert.equal((route("bitcoin price") as any).ask.coin, "BTC"); assert.equal((route("price of ethereum today") as any).ask.coin, "ETH"); w.kill.abort?.();
});
