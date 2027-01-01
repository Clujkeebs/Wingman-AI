// "What are my agents doing?": who waits, who works and who is done, in plain words and without a model.
import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { Wingman } from "../src/brain/wingman.ts";
import { openDb } from "../src/core/db.ts";
import { madeUp } from "../src/brain/agent.ts";
import { doingWords, fellShort, tellDoing, tellOne, type Working } from "../src/core/doing.ts";
import { route } from "../src/core/router.ts";
import { beginning } from "../src/core/steps.ts";

const names = ["Scout", "Shop page"], a = (name: string, more: Partial<Working> = {}): Working => ({ name, status: "idle", ...more }), said = (text: string) => ({ who: "agent", text, ts: 1 });

test("the ways to ask for it, for all of them and for one", () => {
  for (const s of ["what are my agents doing", "what are my agents doing right now", "how are my agents", "who's doing what", "who does what right now", "who needs me", "show me the board", "what's everyone working on", "is anyone working", "does anyone need me", "which agents are running", "check on my agents"]) assert.deepEqual(doingWords(s, names), {}, s);
  for (const s of ["what is scout doing", "how's scout doing", "is scout done yet", "check on scout", "did the scout agent finish"]) assert.deepEqual(doingWords(s, names), { who: "scout" }, s); assert.deepEqual(doingWords("what's the shop page up to", names), { who: "shop page" });
  for (const s of ["what did scout find", "how are you doing", "what are the kids doing", "is dinner ready", "what's nate doing", "tell scout to stop", "what can agents do", "make an agent", "how is my friend doing", "who is working at the shop on friday"]) assert.equal(doingWords(s, names), null, s);
  assert.deepEqual(route("What are my agents doing?", { agents: [{ slug: "scout", name: "Scout" }] }), { lane: "control", op: "status", say: "", who: "all" }); assert.equal((route("Scout, stop looking at that", { agents: [{ slug: "scout", name: "Scout" }] }) as any).lane, "team");
});
test("it is the agent the talk was about, and nothing else", () => {
  const agents = [{ slug: "scout", name: "Scout" }], at = (s: string, near?: string, loose = false) => { const l: any = route(s, { agents, crew: { agents, near, loose, now: Date.now(), tz: "America/New_York" } } as any); return l.lane === "crew" ? `${l.ask.do} ${l.ask.who}` : l.who ?? l.lane; };
  for (const s of ["what's it doing", "what is it doing right now", "is it done yet", "how far along is it?"]) { assert.equal(at(s, "scout"), "scout", s); assert.equal(at(s), "quick", s); }
  assert.equal(at("is it ready", "scout", true), "quick"); assert.equal(at("what's it doing now", "scout", true), "scout"); assert.equal(at("what's it doing outside", "scout"), "quick");
  for (const s of ["how often does it check", "when does it run again", "how often does Scout check?", "when is Scout's next run", "what's Scout's schedule"]) assert.equal(at(s, "scout"), "hours scout", s);
  for (const s of ["how often does it check", "when does it start"]) assert.equal(at(s, "scout", true), "quick", s); for (const s of ["when does the game start", "what time does Walmart open", "when does it come out"]) assert.equal(at(s, "scout"), "quick", s);
});
test("when it runs is said from its hours", async () => {
  const d = mkdtempSync(join(tmpdir(), "wdh-")), w: any = new Wingman({ dataDir: d, db: openDb(join(d, "w.db")) }), a = w.agents.create({ name: "Scout", role: "x" }), say = async (s: string) => (await w.handle(s)).say;
  assert.match(await say("how often does Scout check?"), /^Scout only runs when you ask for it\./); w.scheduleAgent(a, "daily 08:00"); assert.match(await say("when does Scout run again"), /^Scout runs every day at 8 AM\. The next recurring run is scheduled for (?:today|tomorrow) at 8 AM\.$/); assert.match(await say("make it run only on weekdays"), /every weekday/); assert.match(await say("how often does it check"), /^Scout runs every weekday at 8 AM/);
  w.pauseAgent(w.agents.byId(a.id), true); assert.equal(await say("when does Scout run"), "Scout is paused. Its usual schedule is every weekday at 8 AM.");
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
test("who didn't get there is not called done", () => {
  for (const s of ["I couldn't check live listings because eBay blocked my searches.", "Sorry, I can’t open that page.", "Today's email hasn't been sent: Gmail isn't linked yet.", "I couldn't open the page, so I don't know the price."]) { assert.equal(fellShort(s), true, s); assert.match(tellOne(a("Scout", { last: said(s) })), /^Scout didn't get it all done\. /); }
  for (const s of ["Three listings are under forty dollars. I couldn't open a fourth.", "The page is live. I can't see visitors yet.", "Today's email is out.", "I can now read your mail.", "I can't believe how good these look. All three are ready.", "I couldn't find anything cheaper, so I booked the first one.", "This hasn't been easy, but it's all done.", "I couldn't reach the shop by phone, but I ordered it on their page."]) assert.equal(fellShort(s), false, s);
});
test("nothing made up goes online, unless they said it themselves", () => {
  for (const [html, what] of [["<p>Visit us at 123 Main Street</p>", "123 Main Street"], ["<a href='tel:5550134'>(555) 555-0134</a>", "(555) 555-0134"], ["<p>Call 212-555-0199</p>", "555-0199"], ["<p>Lorem ipsum dolor</p>", "Lorem ipsum"], ["<b>John Doe</b> loved it", "John Doe"], ["<p>hello@example.com</p>", "hello@example.com"], ["<h2>Sample hours</h2>", "Sample hours"]] as const) assert.ok(madeUp(html)?.includes(what) || what.includes(madeUp(html) ?? "?"), `${html} -> ${madeUp(html)}`);
  for (const html of ["<style>.x{content:'lorem ipsum'}</style><h1>Card shop</h1><p>Open Saturday. $5,550</p>", "<p>Call 617-482-0199</p>", "<p>We sell singles on Main Street in Salem</p>", "<script>const e='a@example.com'</script>", "<p>Card 555/1000, 5553 sold</p>", "<p>214 Main Street, Dayton</p>", "<p>John Smith, owner</p>", "<p>Call 800-555-1212 or (415) 555-1234</p>", "<p>jay@email.com</p>"]) assert.equal(madeUp(html), null, html);
  assert.equal(madeUp("<p>123 Main Street</p>", "Put my shop online, it's at 123 Main Street"), null);
});
test("what it does is told while it does it, also while it is only just writing it", () => {
  const d = mkdtempSync(join(tmpdir(), "wdn-")), w: any = new Wingman({ dataDir: d, db: openDb(join(d, "w.db")) }), a = w.agents.create({ name: "Scout", role: "x" }); w.agents.set(a.id, { status: "working" });
  const id = Number(w.db.prepare("insert into queue(ts,lane,task,status) values(?,'agent',?,'running')").run(Date.now(), JSON.stringify({ agent: a.id })).lastInsertRowid), see = () => w.agentList()[0].step;
  assert.equal(see(), null); w.step(id, "Opening ebay.com", "doing"); assert.equal(see(), "Opening ebay.com"); assert.equal(w.whoDoesWhat("all"), "Scout is opening ebay.com."); w.step(id, "Opened ebay.com", "done");
  assert.equal(see(), null, "the completed open is no longer live");
  assert.equal(w.db.prepare("select text from steps where qid=?").get(id).text,"Opened ebay.com");
  w.step(id, "Working", "quiet"); assert.equal(see(), null, "quiet cannot resurrect the completed open"); w.step(id, "Reading the page", "doing"); assert.equal(see(), "Reading the page");
  const begins = (name: string, type = "tool_use") => beginning({ type: "stream_event", event: { type: "content_block_start", content_block: { type, name } } });
  assert.equal(begins("mcp__wingman__publish_site"), "Building the page"); assert.equal(begins("Write"), "Writing it"); assert.equal(begins("mcp__tact__recall"), null); assert.equal(begins("Write", "text"), null); assert.equal(beginning({ type: "assistant", message: { content: [] } }), null);
});
