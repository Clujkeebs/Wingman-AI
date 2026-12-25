// What was set a moment ago gets another time, and what Wingman was told to remind them of is something they have to do.
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { openDb } from "../src/core/db.ts";
import { amend, type Timed } from "../src/core/amend.ts";
import { tellTodos } from "../src/core/agenda.ts";
import { route } from "../src/core/router.ts";
import { Wingman } from "../src/brain/wingman.ts";

process.env.WINGMAN_QUIET = "1"; process.env.WINGMAN_WARM = "0"; process.env.WINGMAN_TZ = "America/New_York"; delete process.env.OPENROUTER_API_KEY; delete process.env.ANTHROPIC_API_KEY;
const TZ = "America/New_York", NOW = Date.parse("2026-12-25T15:00:00Z"), at = (s: string) => Date.parse(s), said = (s: string, had: Timed) => { const t = amend(s, had, NOW, TZ); return t && new Date(t).toLocaleString("en-US", { timeZone: TZ, weekday: "short", hour: "numeric", minute: "2-digit" }).replace(/\s/g, " "); };
const reminder: Timed = { kind: "reminder", at: at("2026-12-26T14:00:00Z") }, alarm: Timed = { kind: "alarm", at: at("2026-12-26T12:00:00Z") }, event: Timed = { kind: "event", at: at("2026-12-26T20:00:00Z") }, daily: Timed = { kind: "reminder", at: at("2026-12-26T13:00:00Z"), repeats: true }, timer: Timed = { kind: "timer", at: NOW + 300_000, from: NOW };

test("another time for what was set last: the day or the clock stays when only the other is said", () => {
  for (const [s, want] of [["actually make that noon", "Sat 12:00 PM"], ["no, 8", "Sat 8:00 AM"], ["Make it Monday.", "Mon 9:00 AM"], ["no wait, half past seven", "Sat 7:30 AM"], ["at 6 instead", "Sat 6:00 PM"], ["push it back an hour", "Sat 10:00 AM"], ["move it up by 30 minutes", "Sat 8:30 AM"], ["actually today at 5", "Fri 5:00 PM"], ["make it 3 not 9", "Sat 3:00 PM"], ["can you make that 11", "Sat 11:00 AM"], ["move it to Sunday at 4 p.m.", "Sun 4:00 PM"]] as const) assert.equal(said(s, reminder), want, s);
  assert.equal(said("make it 6", alarm), "Sat 6:00 AM"); assert.equal(said("no, 6 pm", alarm), "Sat 6:00 PM"); assert.equal(said("actually 5", event), "Sat 5:00 PM"); assert.equal(said("make it 7:30", daily), "Sat 7:30 AM");
  for (const [s, min] of [["make it 10 minutes", 10], ["make it 10", 10], ["no, 7 minutes", 7], ["five more minutes", 10], ["add another minute", 6], ["two minutes less", 3], ["make it half an hour", 30]] as const) assert.equal((amend(s, timer, NOW, TZ)! - NOW) / 60_000, min, s);
});
test("anything else is not a time", () => {
  for (const s of ["no that's wrong", "actually never mind", "no, call Mom", "make that two reminders", "actually Matt is coming at 5", "no thanks", "make it a list", "make it shorter", "change it to ship the Luka", "noon", "at 5", "tomorrow", "make it", "ok", "wait 10 minutes", "and at 6", "wait what time is it", "no wait call her at 6"]) assert.equal(said(s, reminder), null, s);
  for (const s of ["make it at Joe's", "make it 2 hours long", "make it two hours"]) assert.equal(said(s, event), null, s); for (const s of ["make it Monday", "an hour later"]) assert.equal(said(s, daily), null, s); assert.equal(said("make it noon", timer), null);
  const ctx: any = { lock: { on: false, now: NOW, tz: TZ }, agents: [{ slug: "scout", name: "Scout" }] }; assert.equal(route("actually make that noon", { ...ctx, timed: reminder }).lane, "amend"); assert.notEqual(route("actually make that noon", ctx).lane, "amend"); assert.notEqual(route("no, 8", { ...ctx, timed: reminder, question: "Send it at 7?" }).lane, "amend");
});
test("things to do are said with their day", () => {
  const say = (l: any[]) => tellTodos(l, TZ, NOW).say; assert.equal(say([{ title: "Ship the Charizard", due: "2026-12-26T17:00:00Z" }]), "One thing: Ship the Charizard tomorrow at noon."); assert.equal(say([{ title: "Pay rent", due: "2026-12-25T22:00:00Z" }, { title: "Dentist", due: "2026-12-29T15:30:00Z" }]), "Two things: Pay rent at 5 PM and Dentist on Tuesday at 10:30 AM."); assert.equal(say([{ title: "Taxes", due: "2027-01-15T05:00:00Z", allDay: true }]), "One thing: Taxes on January 15.");
});

const rig = () => {
  const d = mkdtempSync(join(tmpdir(), "wam-")), w: any = new Wingman({ dataDir: d, db: openDb(join(d, "w.db")) }), models: string[] = [], sent: any[] = []; w.quick = async (g: string) => { models.push(g); return { say: "model", ok: true, tokens: 0, model: "x" }; }; let e: any = null;
  w.canDo({}, "ipad", ["calendar", "reminders", "undo"], (o: any) => { sent.push([o.do, o.args]); const a = o.args; let r: any = []; if (o.do === "add_event") r = e = { id: "e1", ...a }; if (o.do === "change_event") { const was = { ...e }; e = { ...e, ...a }; r = { ...e, was }; } if (o.do === "events") r = e ? [e] : []; setTimeout(() => w.answered(o.id, true, r)); });
  return { w, models, sent, say: async (s: string) => (await w.handle(s, { tz: TZ })).say as string };
};
test("a reminder is moved at once, and undo goes back one step at a time", async () => {
  const { w, models, say } = rig(), hour = () => { const r = w.reminders(); return r.length ? new Date(r[0].at).toLocaleString("en-US", { timeZone: TZ, hour: "numeric", minute: "2-digit" }).replace(/\s/g, " ") : null; };
  await say("remind me to ship the Charizard tomorrow at 9 am"); assert.equal(await say("actually make that noon"), "I'll remind you tomorrow at 12 PM: ship the Charizard."); assert.equal(hour(), "12:00 PM"); assert.equal(await say("no, 1"), "I'll remind you tomorrow at 1 PM: ship the Charizard."); assert.equal(w.reminders().length, 1);
  assert.equal(await say("what do I still have to do"), "One thing: Ship the Charizard tomorrow at 1 PM."); assert.deepEqual(models, []);
  // Something else was said since: "make it 5" may be about that.
  assert.equal(await say("make it 5"), "model"); assert.equal(hour(), "1:00 PM"); assert.equal((await w.back.take()).say, "It's tomorrow at 12 PM again."); assert.equal(hour(), "12:00 PM"); await w.back.take(); assert.equal(hour(), "9:00 AM"); await w.back.take(); assert.equal(hour(), null);
});
test("a reminder is ticked off by saying so, and comes back", async () => {
  const { w, say } = rig(); await say("remind me to ship the Charizard tomorrow at 9 am"); assert.equal(await say("check off ship the Charizard"), "Done: Ship the Charizard. I won't remind you of it."); assert.equal(w.reminders().length, 0); assert.equal(await say("undo that"), "I remind you of “Ship the Charizard” again."); assert.equal(w.reminders().length, 1);
});
test("timers, daily reminders and what was put in the calendar can be corrected too", async () => {
  const { w, models, sent, say } = rig(); await say("set a timer for 5 minutes"); assert.equal(await say("make it 10"), "Timer set for 10 minutes."); assert.ok(Math.abs(w.reminders()[0].at - Date.now() - 600_000) < 3000); assert.equal(w.reminders()[0].long, 600_000); await say("undo that"); assert.equal(w.reminders()[0].long, 300_000); w.cancelReminder(w.reminders()[0].id);
  await say("remind me every day at 8 am to stretch"); assert.match(await say("make it 9"), /^I'll remind you every day, next .*at 9 AM: stretch\.$/); assert.equal(w.reminders()[0].schedule, "daily 09:00");
  assert.match(await say("put lunch with Nate in my calendar tomorrow at 12"), /^In your calendar: Lunch with Nate, tomorrow at 12 PM/); assert.match(await say("no wait, 1"), /^Lunch with Nate is now tomorrow at 1 PM\.$/); const [what, a] = sent.filter(x => x[0] === "change_event").at(-1); assert.equal(what, "change_event"); assert.equal(Date.parse(a.end) - Date.parse(a.start), 3_600_000); assert.deepEqual(models, []);
});
