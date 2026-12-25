// Places inside Wingman asked for by voice: the app goes there, and nothing of it is an app on the iPad or a job for screen control.
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { openDb } from "../src/core/db.ts";
import { clearing, room, whereIs } from "../src/core/rooms.ts";
import { route } from "../src/core/router.ts";
import { Wingman } from "../src/brain/wingman.ts";

process.env.WINGMAN_QUIET = "1"; process.env.WINGMAN_WARM = "0"; process.env.WINGMAN_TZ = "America/New_York";
const minis = [{ slug: "runs", title: "Runs" }, { slug: "card-sales", title: "Card sales" }, { slug: "grocery-list", title: "Grocery list" }];
const to = (s: string) => room(s, minis)?.to ?? null;

test("a place in Wingman is known by what people call it", () => {
  for (const [s, want] of [["open my card sales app", "mini:card-sales"], ["Open Card Sales.", "mini:card-sales"], ["show me my runs", "mini:runs"], ["open the grocery list", "mini:grocery-list"], ["open the app you just made", "mini:runs"], ["show my replies", "mail"], ["open your settings", "settings"], ["go to wingman settings", "settings"], ["open apps and accounts", "settings:connections"], ["show me what you remember about me", "settings:memory"], ["show me everything you did", "settings:activity"], ["show me the files you made", "files"], ["show me my meeting notes", "notes"], ["open tact", "tact"], ["show me what tact knows about me", "tact"], ["go to my things", "things"], ["go back to our chat", "home"], ["where are my small apps?", "things"], ["can you open my things please", "things"]] as const) assert.equal(to(s), want, s);
});
test("what lies on the iPad or on the web stays there", () => {
  for (const s of ["open settings", "open my files", "open notes", "open my mail", "show me the weather", "open ebay", "show me my photos", "go home", "go back", "open the app store", "show me flights to miami", "open it", "show me my orders", "where is the nearest post office", "add a sale to card sales", "open card sales on ebay"]) assert.equal(to(s), null, s);
  assert.equal(route("open settings", { minis }).lane, "direct"); assert.equal(route("um can you open my card sales app real quick", { minis }).lane, "room"); assert.equal(route("show my replies", { minis, app: "com.apple.mobilesafari" }).lane, "room");
  assert.equal(whereIs({ to: "settings:memory", name: "What it remembers" }), "That's behind the gear at the top, under More, What it remembers."); assert.equal(whereIs({ to: "files", name: "Files" }), "That's behind the four squares at the top, under Files.");
});
test("what is said about their small apps is never done on the screen", () => {
  const ctx: any = { minis, app: "com.apple.mobilesafari", dials: true, day: true, reach: true, around: true, photos: "there" };
  for (const s of ["delete my card sales app", "get rid of the runs app", "add a column for shipping to my card sales app", "sort my card sales by price", "remove the mew from my card sales", "send my card sales to lena", "share my runs app with sam"]) assert.equal(route(s, ctx).lane, /^(?:delete|get rid)/.test(s) ? "gone" : "quick", s);
  for (const s of ["tap the second one", "scroll down to the runs", "share this with sam"]) assert.equal(route(s, ctx).lane, "screen", s);
});
test("a small app is deleted by its name, and undo brings it back with what was in it", async () => {
  for (const [s, want] of [["delete my card sales app", "card-sales"], ["get rid of the runs app", "runs"], ["delete card sales", "card-sales"], ["I don't need my runs anymore", "runs"], ["delete all my small apps", "runs card-sales grocery-list"], ["remove the grocery list", "grocery-list"]] as const) assert.equal(clearing(s, minis)?.join(" "), want, s);
  for (const s of ["delete runs", "remove the mew from my card sales", "delete all my apps", "delete the app", "delete my photos", "delete the last sale"]) assert.equal(clearing(s, minis), null, s);
  const dir = mkdtempSync(join(tmpdir(), "wm-rg-")), w: any = new Wingman({ dataDir: dir, db: openDb(join(dir, "w.db")) }), spec = { title: "Card sales", one: "sale", fields: [{ key: "name", label: "Card", type: "text" }], show: { title: "name" } }, m = w.minis.save(spec); w.minis.add(m, { name: "Mew" }); w.minis.add(m, { name: "Charizard" });
  assert.equal((await w.handle("delete my card sales app")).say, "Card sales is gone, with the 2 entries in it."); assert.equal(w.minis.list().length, 0); assert.equal(w.minis.find("card sales"), null); assert.equal((await w.handle("undo")).say, "Card sales is back, with everything in it."); assert.deepEqual(w.minis.rows(w.minis.get("card-sales")).map((r: any) => r.data.name), ["Charizard", "Mew"]);
  await w.handle("delete my card sales app"); w.minis.save(spec); await w.handle("undo"); assert.deepEqual(w.minis.list().map((a: any) => a.slug).sort(), ["card-sales", "card-sales-2"], "a new one of that name keeps its place");
  w.dropMinis(["card-sales-2"], null); w.minis.clear(Date.now() + 3_600_000); assert.equal(w.db.prepare("select count(*) n from mini_rows").get().n, 2); w.minis.clear(Date.now() + 25 * 3_600_000); assert.equal(w.db.prepare("select count(*) n from mini_rows").get().n, 0, "after a day it is gone for good");
});
test("the app goes there; an older one gets the thing itself or hears where it is", async () => {
  const dir = mkdtempSync(join(tmpdir(), "wm-rm-")), w: any = new Wingman({ dataDir: dir, db: openDb(join(dir, "w.db")) }), asked: any[] = [], cards: any[] = []; w.on((e: any) => { if (e.type === "card") cards.push(e.card); }); let says: any = "there";
  w.minis.save({ title: "Card sales", one: "sale", fields: [{ key: "name", label: "Card", type: "text" }], show: { title: "name" } });
  assert.equal((await w.handle("show my replies")).say, "That's behind the four squares at the top, under Replies."); assert.equal((await w.handle("open my card sales app")).say, "Here it is."); assert.deepEqual(cards, [{ kind: "mini", slug: "card-sales" }]);
  w.canDo({}, "ipad", ["go"], (o: any) => { asked.push(o); setTimeout(() => w.answered(o.id, says !== null, says ?? "There is no such place."), 5); });
  assert.equal((await w.handle("open my card sales app")).say, "Here it is."); assert.equal(asked.at(-1).args.to, "mini:card-sales"); assert.equal(cards.length, 1, "it is there, so no card as well"); says = "behind"; assert.equal((await w.handle("show me the files you made")).say, "It's open in Wingman.");
  w.makeAgent({ name: "Scout", role: "Watch prices." }); says = "there"; assert.equal((await w.handle("open scout")).say, "Scout has nothing to do right now."); assert.equal(asked.at(-1).args.to, "agent:scout"); says = null; assert.equal((await w.handle("show my replies")).say, "That's behind the four squares at the top, under Replies.");
});
