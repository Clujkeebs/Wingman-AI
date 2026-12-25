// "What are my agents doing?": who waits, who works and who is done, in plain words and without a model.
import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { Wingman } from "../src/brain/wingman.ts";
import { openDb } from "../src/core/db.ts";
import { doingWords, tellDoing, tellOne, type Working } from "../src/core/doing.ts";
import { route } from "../src/core/router.ts";

const names = ["Scout", "Shop page"], a = (name: string, more: Partial<Working> = {}): Working => ({ name, status: "idle", ...more }), said = (text: string) => ({ who: "agent", text, ts: 1 });

test("the ways to ask for it, for all of them and for one", () => {
  for (const s of ["what are my agents doing", "what are my agents doing right now", "how are my agents", "who's doing what", "what's everyone working on", "is anyone working", "does anyone need me", "which agents are running", "check on my agents"]) assert.deepEqual(doingWords(s, names), {}, s);
  for (const s of ["what is scout doing", "how's scout doing", "is scout done yet", "check on scout", "did the scout agent finish"]) assert.deepEqual(doingWords(s, names), { who: "scout" }, s); assert.deepEqual(doingWords("what's the shop page up to", names), { who: "shop page" });
  for (const s of ["what did scout find", "how are you doing", "what are the kids doing", "is dinner ready", "what's nate doing", "tell scout to stop", "what can agents do", "make an agent", "how is my friend doing", "who is working at the shop on friday"]) assert.equal(doingWords(s, names), null, s);
  assert.deepEqual(route("What are my agents doing?", { agents: [{ slug: "scout", name: "Scout" }] }), { lane: "control", op: "status", say: "", who: "all" }); assert.equal((route("Scout, stop looking at that", { agents: [{ slug: "scout", name: "Scout" }] }) as any).lane, "team");
});
test("each in one plain sentence", () => {
  assert.equal(tellOne(a("Scout", { status: "working", step: "Comparing three stores" })), "Scout is comparing three stores."); assert.equal(tellOne(a("Scout", { status: "working" })), "Scout is working on it."); assert.equal(tellOne(a("Shop page", { status: "waiting", asks: "Put the new product page live?" })), "Shop page waits for your answer: Put the new product page live?");
  assert.equal(tellOne(a("Inbox", { last: said("**Two answers** are drafted: [the invoice](https://example.com/x) and the date. More is below.\n- one"), next: "tomorrow at 8 AM" })), "Inbox is done. Two answers are drafted: the invoice and the date. It runs again tomorrow at 8 AM."); assert.equal(tellOne(a("Trips", { failed: true, last: said("I stopped: The site asked for a password.") })), "Trips stopped: The site asked for a password."); assert.equal(tellOne(a("Trips", { status: "paused" })), "Trips is paused."); assert.equal(tellOne(a("New", {})), "New has nothing to do right now.");
});
test("who waits comes first, and quiet ones only when nobody has anything to tell", () => {
  const all = [a("Quiet", { last: said("Old news.") }), a("Inbox", { unseen: 1, last: said("Two answers are drafted.") }), a("Scout", { status: "working", step: "Reading ebay.com" }), a("Shop page", { status: "waiting", asks: "Put it live?" })];
  assert.equal(tellDoing(all), "Shop page waits for your answer: Put it live? Scout is reading ebay.com. Inbox is done. Two answers are drafted."); assert.equal(tellDoing([a("A"), a("B", { next: "on Monday at 8 AM" })]), "None of your 2 agents is working right now. B runs again on Monday at 8 AM."); assert.equal(tellDoing([]), "You have no agents yet. Say what one should do, and it starts.");
  assert.equal(tellDoing([a("A")], ["List this card on eBay"], true), "I'm on “List this card on eBay”."); assert.equal(tellDoing([], [], true), "Nothing right now."); assert.equal(tellDoing([a("Scout", { status: "working" })], [], true), "I'm ready when you are. Scout is working on it.");
});
test("from what is really there, with each one live under the answer", async () => {
  const d = mkdtempSync(join(tmpdir(), "wdo-")), w: any = new Wingman({ dataDir: d, db: openDb(join(d, "w.db")) }); assert.match((await w.handle("what are my agents doing")).say, /no agents yet/); assert.equal((await w.handle("what are you doing")).say, "Nothing right now.");
  const s = w.agents.create({ name: "Scout", role: "x" }), i = w.agents.create({ name: "Inbox", role: "x" }); w.agents.ask(s.id, "k", "Scout: Buy the iPad for $479?", ["buy"], "tool:x"); w.agents.set(s.id, { status: "waiting" }); w.agents.say(i.id, "agent", "Two answers are drafted.");
  const r = await w.handle("What are my agents doing?"); assert.equal(r.say, "Scout waits for your answer: Buy the iPad for $479? Inbox is done. Two answers are drafted."); assert.equal(r.model === undefined || r.tokens === 0 || r.tokens == null, true); assert.deepEqual(w.shelf.ofTask(r.task).map((c: any) => c.card), [{ kind: "agent", slug: "scout" }]);
  assert.equal((await w.handle("how is Inbox doing?")).say, "Inbox is done. Two answers are drafted.");
});
