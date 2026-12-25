// "Undo that": what Wingman did by itself goes back, once, and only what really can.
import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { openDb } from "../src/core/db.ts";
import { route } from "../src/core/router.ts";
import { buildServers } from "../src/brain/agent.ts";
import { closeWork } from "../src/brain/apart.ts";
import { Wingman } from "../src/brain/wingman.ts";

process.env.WINGMAN_QUIET = "1"; process.env.WINGMAN_WARM = "0"; process.env.WINGMAN_TZ = "America/New_York"; process.env.WINGMAN_CONFIRM_TIMEOUT_MS = "300";
for (const k of ["CLAUDE_CODE_OAUTH_TOKEN", "WINGMAN_CLAUDE_LOGIN", "OPENROUTER_API_KEY", "ANTHROPIC_API_KEY", "TACT_MCP_TOKEN", "WINGMAN_CODEX"]) delete process.env[k];
function start() {
  const dir = mkdtempSync(join(tmpdir(), "wm-back-")), w = new Wingman({ dataDir: dir, db: openDb(join(dir, "w.db")) }), taint = { on: false }, tools = (buildServers(w, "me", taint) as any).wingman.instance._registeredTools;
  return { w, taint, go: async (name: string, a: object) => (await tools[name].handler(a, {})).content[0].text as string };
}

test("a reminder set by voice is gone again after 'undo that', once", async () => {
  const { w } = start(), events: any[] = []; w.on((e: any) => events.push(e));
  await w.handle("remind me to call the bank at 5pm tomorrow"); assert.equal(w.reminders().length, 1); assert.equal(events.filter(e => e.type === "back" && e.id).length, 1, "the app can show Undo under that answer");
  assert.equal((await w.handle("no, undo that")).say, "The reminder “Call the bank” is gone."); assert.equal(w.reminders().length, 0); assert.equal(events.filter(e => e.type === "back").at(-1).id, null);
  assert.equal(w.back.last(), null); assert.equal((await w.back.take()).say, "There is nothing I can take back.");
  await w.handle("set a timer for ten minutes"); assert.equal((await w.handle("take that back please")).say, "The timer is off."); assert.equal(w.reminders().length, 0);
});

test("the calendar: added, changed and removed entries go back to what they were, and nothing is promised for an old app", async () => {
  const { w, go } = start(), sent: any[] = []; let there = true;
  const row = { id: "e1|x", title: "Dentist", start: "2026-12-29T15:00:00Z", end: "2026-12-29T16:00:00Z", all_day: false, calendar: "Home" }, was = { title: "Dentist", start: row.start, end: row.end, all_day: false, place: "12 Elm St", notes: "bring card", remind_minutes: 30 };
  w.canDo({}, "ipad", ["calendar", "reminders", "undo"], (o: any) => { sent.push(o); setTimeout(() => there ? w.answered(o.id, true, o.do === "events" ? [row] : o.do === "change_event" ? { ...row, id: "e1|y", start: "2026-12-30T15:00:00Z", was } : o.do === "remove_event" ? was : o.do === "add_todo" ? { id: "t1", title: o.args.title, undo: "yes" } : o.do === "finish_todo" ? { id: "t2", title: "Milk" } : row) : w.answered(o.id, false, "That event is gone."), 1); });
  await go("my_day", { do: "add_event", title: "Dentist", start: row.start }); assert.equal((await w.back.take()).say, "“Dentist” is off your calendar again."); assert.deepEqual([sent.at(-1).do, sent.at(-1).args], ["remove_event", { id: "e1|x" }]);
  await go("my_day", { do: "events" }); await go("my_day", { do: "change_event", id: "e1|x", start: "2026-12-30T15:00:00Z" }); assert.equal((await w.back.take()).say, "“Dentist” is back to how it was."); assert.deepEqual(sent.at(-1).args, { ...was, id: "e1|y" }, "with its place, its notes and its reminder");
  const gone = go("my_day", { do: "remove_event", id: "e1|x" }); await new Promise(r => setTimeout(r, 30)); w.answerConfirm(w.pendingApprovals()[0]!.id, true); assert.equal(await gone, "removed"); assert.equal((await go("take_back", {})), "“Dentist” is back in your calendar."); assert.deepEqual([sent.at(-1).do, sent.at(-1).args], ["add_event", was]);
  await go("my_day", { do: "add_todo", title: "Milk" }); assert.match((await w.back.take()).say, /off your to-dos/); assert.equal(sent.at(-1).do, "remove_todo"); await go("my_day", { do: "finish_todo", id: "t2" }); assert.match((await w.back.take()).say, /open again/); assert.equal(sent.at(-1).do, "reopen_todo");
  // What fails stays, and says why.
  await go("my_day", { do: "add_event", title: "Dentist", start: row.start }); there = false; const r = await w.back.take(); assert.equal(r.ok, false); assert.match(r.say, /couldn't take that back\. That event is gone/); assert.ok(w.back.last());
  const old = start(); old.w.canDo({}, "ipad", ["calendar", "reminders"], (o: any) => setTimeout(() => old.w.answered(o.id, true, o.do === "events" ? [row] : o.do === "finish_todo" ? "done" : o.do === "add_todo" ? { id: "t", title: "Milk" } : "removed"), 1)); await old.go("my_day", { do: "finish_todo", id: "t" }); await old.go("my_day", { do: "add_todo", title: "Milk" }); assert.equal(old.w.back.last(), null);
});

test("entries of a small app go back together, in the right order", async () => {
  const { w, go } = start(); const m = w.minis.save({ title: "Card sales", icon: "creditcard", color: "yellow", one: "card", fields: [{ key: "name", label: "Card", type: "text", need: true }, { key: "paid", label: "Paid", type: "money" }], show: { title: "name", value: "paid" }, totals: [] });
  const mew = w.minis.add(m, { name: "Mew", paid: 40 }), before = () => w.minis.rows(w.minis.get(m.slug)!).map(r => [r.id, r.data.name, r.data.paid]);
  const at = before(); Object.defineProperty(w, "warmTask", { get: () => 7 }); await go("app_data", { app: m.slug, do: "add", list: [{ name: "Pikachu" }, { name: "Snorlax" }] }); await go("app_data", { app: m.slug, do: "set", id: mew.id, data: { paid: 55 } }); await go("app_data", { app: m.slug, do: "remove", id: mew.id });
  assert.equal(before().length, 2); assert.equal((await w.back.take()).say, "All 4 are taken back."); assert.deepEqual(before(), at);
});

test("said out loud: only when there is something to take back, else it is about the screen", () => {
  for (const s of ["undo that", "Undo.", "never mind, undo it", "take that back", "put it back please", "undo the last thing"]) { assert.equal(route(s, { back: "now" }).lane, "back", s); assert.equal(route(s, { back: "maybe" }).lane, "quick", s); assert.notEqual(route(s, { back: "maybe", active: true, app: "com.apple.mobilenotes" }).lane, "back", s); assert.notEqual(route(s, { app: "com.apple.mobilenotes", active: true }).lane, "back", s); }
  assert.notEqual(route("take back the jacket to the store", { back: "now" }).lane, "back"); assert.equal(route("undo that change", { back: "now" }).lane, "self");
});

test("two taps are one wish, an older thing is never taken back by surprise, and a mail on its way is held", async () => {
  const { w } = start(); let adds = 0; w.canDo({}, "ipad", ["calendar"], (o: any) => { adds++; setTimeout(() => w.answered(o.id, true, { id: "n", title: "Dentist" }), 30); });
  w.back.note({ on: "day", what: "add_event", args: { title: "Dentist" } }, "“Dentist” is back in your calendar.", 500); const id = w.back.last()!.id, both = await Promise.all([w.back.take(id), w.back.take(id)]); assert.equal(adds, 1); assert.deepEqual(both.map(r => r.ok), [true, false]);
  await w.handle("remind me to call the bank at 5pm tomorrow"); const around = () => (w as any).around().back; assert.equal(around(), "now"); await w.handle("what time is it"); assert.equal(around(), "maybe"); assert.equal(w.reminders().length, 1);
  w.mail.box = () => ({ name: "x", me: async () => "", list: async () => [], thread: async () => [], search: async () => [], reply: async () => { throw new Error("it went out"); } }); w.db.prepare("insert into mails(thread,subject,who,addr,draft,state,at,last) values('t1','Order','Maria','maria@shop.example','Yes.','reply',?,'m')").run(Date.now()); w.mail.send("t1");
  assert.equal((await w.handle("undo that")).say, "Held back. The mail is still here."); assert.equal(w.mail.get("t1")!.state, "reply"); assert.equal(w.reminders().length, 1);
});

test("an entry that came later is never written over, and a daily reminder comes back for its next time", async () => {
  const { w, go } = start(), m = w.minis.save({ title: "Shopping", icon: "cart", color: "green", one: "thing", fields: [{ key: "name", label: "Thing", type: "text" }], show: { title: "name" }, totals: [] }), names = () => w.minis.rows(w.minis.get(m.slug)!).map(r => r.data.name).sort();
  w.minis.add(m, { name: "Eggs" }); const milk = w.minis.add(m, { name: "Milk" }); await go("app_data", { app: m.slug, do: "remove", id: milk.id }); const bread = w.minis.add(w.minis.get(m.slug)!, { name: "Bread" }); assert.equal(bread.id, milk.id, "the number is used again");
  assert.ok((await w.back.take()).ok); assert.deepEqual(names(), ["Bread", "Eggs", "Milk"]);
  await go("app_data", { app: m.slug, do: "add", data: { name: "Tea" } }); const tea = w.minis.rows(w.minis.get(m.slug)!).find(r => r.data.name === "Tea")!; w.minis.set(w.minis.get(m.slug)!, tea.id, { name: "Green tea" }); const r = await w.back.take(); assert.equal(r.ok, false); assert.match(r.say, /changed since/); assert.ok(names().includes("Green tea"));
  const id = w.addReminder("Pills", Date.now() + 60_000, "reminder", "daily 09:00"); w.cancelReminder(id); w.db.prepare("update jobs set next_at=? where id=?").run(Date.now() - 1000, id); assert.equal(w.reinstate(id), true); assert.ok(w.reminders().find(x => x.id === id)!.at > Date.now());
});

test("a page that says so undoes nothing", async () => {
  const { w, taint, go } = start(); await w.handle("remind me to call the bank at 5pm tomorrow"); taint.on = true; assert.match(await go("take_back", {}), /suspicious/); assert.equal(w.reminders().length, 1);
});

test("an agent that was removed: for a day all of it comes back, then its talk is gone, and after a week its folder", async () => {
  const { w } = start(), DAY = 86_400_000, a = w.makeAgent({ name: "Garden", role: "x" }), n = (t: string) => Number((w.db.prepare(`select count(*) n from ${t} where agent=?`).get(a.id) as any).n), all = () => ["agent_msgs", "cards", "asks", "agent_notes"].map(n), work = join((w as any).dataDir, "work"), away = join(work, `gone-agent-${a.id}`); mkdirSync(join(work, "agent-garden"), { recursive: true }); writeFileSync(join(work, "agent-garden", "plan.txt"), "x"); const old = new Date(Date.now() - 30 * DAY); utimesSync(join(work, "agent-garden"), old, old);
  w.agents.say(a.id, "owner", "the roses are ill"); w.show({ kind: "text", text: "Water them less." } as any, { agent: a }); w.agents.ask(a.id, "k", "Order a spray?", []); w.known.add(a.id, "Likes roses", "owner"); const q = Number(w.db.prepare("insert into queue(ts,lane,task,status,result) values(1,'agent',?,'done','the roses need less water')").run(JSON.stringify({ agent: a.id })).lastInsertRowid); w.db.prepare("insert into steps(ts,qid,text) values(1,?,'Reading about roses')").run(q);
  w.notices.add({ kind: "done", title: "Garden is done", body: "The roses need less water.", agent: "garden", key: "agent:garden:1:a" }); w.crew.retire(w.agents.byId(a.id)!); w.crew.clear(null, Date.now() + 23 * 3_600_000); assert.deepEqual(all(), [1, 1, 1, 1], "until then undo brings it back"); w.crew.clear(null, Date.now() + 25 * 3_600_000); assert.deepEqual(all(), [0, 0, 0, 0]); assert.doesNotMatch(JSON.stringify([w.db.prepare("select * from queue").all(), w.db.prepare("select * from steps").all(), w.notices.list()]), /roses/);
  // At each start all these folders are closed, which must not start the week anew.
  assert.ok(existsSync(away)); w.clearShelved(Date.now() + 6 * DAY); assert.ok(existsSync(away), "a week, also when nobody had touched it for long"); const was = new Date(Date.now() - 8 * DAY); utimesSync(away, was, was); closeWork((w as any).dataDir); w.clearShelved(); assert.ok(!existsSync(away));
  // One from before this was so.
  const b = w.makeAgent({ name: "Old", role: "x" }); w.agents.say(b.id, "owner", "still here"); w.agents.remove(b.id); const c = w.makeAgent({ name: "Fresh", role: "x" }); w.agents.say(c.id, "owner", "gone yesterday"); w.crew.retire(w.agents.byId(c.id)!); const two = new Wingman({ dataDir: (w as any).dataDir, db: w.db }); assert.equal(two.agents.messages(b.id).length, 0); assert.equal(two.agents.messages(c.id).length, 1, "its day isn't over");
});
