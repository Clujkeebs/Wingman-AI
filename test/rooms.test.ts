// Places inside Wingman asked for by voice: the app goes there, and nothing of it is an app on the iPad or a job for screen control.
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { openDb } from "../src/core/db.ts";
import { room, whereIs } from "../src/core/rooms.ts";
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
test("the app goes there; an older one gets the thing itself or hears where it is", async () => {
  const dir = mkdtempSync(join(tmpdir(), "wm-rm-")), w: any = new Wingman({ dataDir: dir, db: openDb(join(dir, "w.db")) }), asked: any[] = [], cards: any[] = []; w.on((e: any) => { if (e.type === "card") cards.push(e.card); }); let says: any = "there";
  w.minis.save({ title: "Card sales", one: "sale", fields: [{ key: "name", label: "Card", type: "text" }], show: { title: "name" } });
  assert.equal((await w.handle("show my replies")).say, "That's behind the four squares at the top, under Replies."); assert.equal((await w.handle("open my card sales app")).say, "Here it is."); assert.deepEqual(cards, [{ kind: "mini", slug: "card-sales" }]);
  w.canDo({}, "ipad", ["go"], (o: any) => { asked.push(o); setTimeout(() => w.answered(o.id, says !== null, says ?? "There is no such place."), 5); });
  assert.equal((await w.handle("open my card sales app")).say, "Here it is."); assert.equal(asked.at(-1).args.to, "mini:card-sales"); assert.equal(cards.length, 1, "it is there, so no card as well"); says = "behind"; assert.equal((await w.handle("show me the files you made")).say, "It's open in Wingman.");
  w.makeAgent({ name: "Scout", role: "Watch prices." }); says = "there"; assert.equal((await w.handle("open scout")).say, "Scout has nothing to do right now."); assert.equal(asked.at(-1).args.to, "agent:scout"); says = null; assert.equal((await w.handle("show my replies")).say, "That's behind the four squares at the top, under Replies.");
});
