// Settings that are said instead of looked for: what is understood, what comes of it, and that it can be taken back.
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as wait } from "node:timers/promises";
import { openDb, kvGet, kvSet } from "../src/core/db.ts";
import { kindsOf } from "../src/core/kinds.ts";
import { route } from "../src/core/router.ts";
import { wish } from "../src/core/wishes.ts";
import { Wingman } from "../src/brain/wingman.ts";

process.env.WINGMAN_QUIET = "1"; process.env.WINGMAN_WARM = "0"; process.env.CLAUDE_CODE_OAUTH_TOKEN = "stand-in"; process.env.WINGMAN_TZ = "America/New_York"; delete process.env.OPENROUTER_API_KEY; delete process.env.ANTHROPIC_API_KEY;
const NOW = Date.parse("2026-12-25T15:00:00Z"), TZ = "America/New_York", said = (s: string) => { const w = wish(s, NOW, TZ) as any; return w ? [w.what, w.hours, w.kind, w.on, w.at, w.more, w.from, w.kinds?.join("+"), w.until ? new Date(w.until).toISOString().slice(5, 16) : undefined].filter(x => x !== undefined).join(" ") : null; };

test("a wish about how it behaves is understood without a model", () => {
  for (const [s, want] of [["don't ring at night anymore", "night on"], ["No notifications after 10.", "night 22-"], ["quiet hours from 10 to 7", "night 22-7"], ["set quiet hours to 11 pm to 6 am", "night 23-6"], ["don't ring before 9", "night -9"], ["you can ring at night", "night off"], ["don't disturb me for an hour", "hush 12-25T16:00"], ["no notifications until 5", "hush 12-25T22:00"], ["leave me alone until tomorrow", "hush 12-26T13:00"], ["you can ring again", "unhush"],
    ["send me a brief every morning at 7", "brief morning true daily 07:00"], ["I want an evening brief at 9", "brief evening true daily 21:00"], ["move my brief to 8:30", "brief morning true daily 08:30"], ["brief me every weekday at 6", "brief morning true weekdays 06:00"], ["turn off the brief", "brief both false"], ["no more evening brief", "brief evening false"], ["give me my brief", "brief now"],
    ["stop asking me before you send texts", "ask false send"], ["you can send mails without asking me", "ask false send"], ["ask me before you post", "ask true post"], ["don't send anything without asking me", "ask true send"], ["stop asking me so many questions", "asking false"], ["ask me before you do anything", "asking true"], ["be more proactive", "ahead true"], ["stop suggesting things", "ahead false"], ["sign me out of eBay", "signout ebay"], ["disconnect my Gmail", "signout gmail"], ["forget everything you know about me", "forget"]] as const) assert.equal(said(s), want, s);
  for (const s of ["be quiet", "stop", "notify me when the price drops", "stop sending me ads", "don't text me", "send me the brief from the court case", "ask me tomorrow", "ask me before you text my mom", "delete all my mails", "forget it", "forget that I like pizza", "every morning at 8 tell me what's new in cards", "wake me up at 7", "don't let me forget the milk"]) assert.equal(said(s), null, s);
  assert.deepEqual(kindsOf("send texts and post"), ["send", "post"]); assert.deepEqual(kindsOf("text my boss"), []); assert.deepEqual(kindsOf("do anything"), ["send", "post", "delete"]);
});
test("a rule in their own words is not mistaken for something else", () => {
  for (const s of ["never send anything to my boss", "ask me before you text my mom", "don't ever post on TikTok", "always ask me before sending messages", "always ask me before paying over $50"]) assert.equal(route(s, {}).lane, "rule", s); for (const s of ["never mind", "ask me before 5", "always look on the bright side"]) assert.notEqual(route(s, {}).lane, "rule", s);
});

function rig() { const dir = mkdtempSync(join(tmpdir(), "wm-se-")), w: any = new Wingman({ dataDir: dir, db: openDb(join(dir, "w.db")) }), events: any[] = []; w.on((e: any) => events.push(e)); return { w, events, say: async (s: string) => (await w.handle(s)).say as string }; }

test("quiet at night, quiet for a while, and back", async () => {
  const { w, say } = rig(); assert.equal(await say("don't ring at night anymore"), "It's quiet from 10 PM to 8 AM already. Only reminders ring then, and what you're waiting for while you're up.");
  assert.equal(await say("no notifications after 9 pm"), "It's quiet from 9 PM to 8 AM now. Only reminders ring then."); assert.equal(w.notices.quiet, "21-8"); assert.equal(await say("don't ring before noon"), "It's quiet from 9 PM to noon now. Only reminders ring then."); assert.equal(await say("undo"), "It's quiet from 9 PM to 8 AM again."); assert.equal(w.notices.quiet, "21-8"); assert.equal(await say("you can ring at night"), "I ring at night too now."); assert.equal(w.notices.quiet, "off");
  const heard: any[] = []; w.on((e: any) => { if (e.type === "notice") heard.push(e); }); assert.match(await say("no notifications for two hours"), /^Quiet (?:until|for) .+\. Only reminders ring until then\.$/); w.notices.add({ kind: "done", title: "Scout is done", body: "It dropped." }); assert.equal(heard.length, 0, "it waits"); assert.equal(await say("you can ring again"), "I ring again."); assert.equal(heard.length, 1);
});
test("the brief comes when it was asked for, and stops", async () => {
  const { w, say } = rig(); assert.equal(w.briefOn("morning"), false); assert.equal(await say("turn off the brief"), "There is no brief set up.");
  assert.match(await say("send me a brief every weekday at 6:30"), /^Your morning brief comes every weekday at 6:30 AM now\./); assert.equal(w.briefOn("morning"), true); assert.equal(w.briefOn("evening"), false); assert.equal(w.proactive, false, "and nothing else starts by itself");
  await w.tick(); const next = new Date(Number(kvGet(w.db, "brief:morning"))); assert.equal(next.toLocaleTimeString("en-US", { timeZone: TZ, hour: "numeric", minute: "2-digit" }), "6:30 AM"); let sent = 0; w.sendBrief = async () => { sent++; }; kvSet(w.db, "brief:morning", String(Date.now() - 1000)); await w.tick(); assert.equal(sent, 1);
  assert.equal(await say("no more briefs"), "No more briefs."); assert.equal(w.briefOn("morning"), false); assert.equal(await say("undo"), "Your brief comes again."); assert.equal(w.briefAt("morning"), "weekdays 06:30"); assert.equal(typeof await say("give me my brief"), "string");
});
test("what needs a yes is theirs to say, but money and posts in public always do", async () => {
  const { w, say } = rig(), sends = () => w.rules.decide({ action: "gmail__send", text: "hi", mutates: true, source: "owner", effects: ["send"] }).effect, buys = () => w.rules.decide({ action: "tap", text: "Place order", mutates: true, source: "owner", effects: ["buy"] }).effect;
  assert.equal(sends(), "confirm"); assert.equal(await say("stop asking me before you send texts"), "I send without asking now. When something I read looks wrong, I still ask."); assert.equal(sends(), "allow"); assert.equal(w.rules.decide({ action: "gmail__send", text: "hi", mutates: true, tainted: true, source: "owner", effects: ["send"] }).effect, "confirm");
  assert.equal(await say("undo"), "I ask before I send again."); assert.equal(sends(), "confirm"); assert.equal(await say("stop asking me before you buy things"), "Spending money I always ask about. That stays."); assert.equal(buys(), "confirm"); assert.equal(await say("you can post without asking me"), "Posting in public I always ask about. That stays.");
  assert.match(await say("ask me before you do anything"), /^I ask before every send, post and delete now\./); assert.equal(w.lenient, false); await say("undo"); assert.equal(w.lenient, true);
});
test("an agent may do more or less alone, and what it asked before still needs its own yes", async () => {
  const { w, say } = rig(); w.makeAgent({ name: "Scout", role: "Answers buyers." }); const scout = () => w.agents.get("scout"); w.agents.ask(1, "k1", "Scout: Send “200 is fine” to cardfan22?", ["send"]); w.agents.set(1, { status: "waiting" });
  assert.equal(await say("let Scout send messages without asking me"), "Scout may send without asking now. What it asked before still waits for your answer."); assert.deepEqual(scout().may, ["send"]); assert.equal(w.agents.openAsks().length, 1); assert.equal(scout().status, "waiting"); assert.equal(await say("Scout should ask me before it sends anything"), "Scout asks before it sends now."); assert.deepEqual(scout().may, []); assert.equal(await say("undo"), "Scout asks as before."); assert.deepEqual(scout().may, ["send"]);
  assert.equal(await say("let scout buy stuff without asking"), "Scout always asks before spending money. That stays."); assert.deepEqual(scout().may, ["send"]); w.cancelQueued(1);
});
test("signing out and forgetting", async () => {
  const { w, say, events } = rig(), asked: any[] = []; kvSet(w.db, "sites:ipad", JSON.stringify(["ebay.com", "chase.com"])); assert.match(await say("sign me out of eBay"), /^Your sign-in at ebay\.com lies on your iPad, and I can't reach it right now\./);
  w.canDo({}, "ipad", ["web"], (o: any) => { asked.push(o.args); setTimeout(() => w.answered(o.id, true, { ok: "yes" }), 5); }); assert.equal(await say("sign me out of ebay"), "You're signed out of ebay.com in Wingman. In its own app nothing changed."); assert.deepEqual(asked, [{ op: "forget", page: "-", site: "ebay.com" }]);
  assert.equal(await say("log me out of instagram"), "You aren't signed in to Instagram in Wingman. Its own app on your iPad is separate: you sign out there."); assert.equal(asked.length, 1);
  assert.equal(await say("forget everything you know about me"), "I don't know anything about you yet."); await say("remember that my dog is called Rex"); await say("remember that I like tea"); const later = say("forget everything you know about me"); for (let i = 0; i < 200 && !events.some(e => e.type === "confirm"); i++) await wait(5); assert.equal(events.find(e => e.type === "confirm").text, "Forget all 2 things I know about you?"); await say("no"); assert.equal(await later, "Okay, I keep it."); assert.match(w.aboutMe(), /Rex/);
  events.length = 0; const again = say("forget everything you know about me"); for (let i = 0; i < 200 && !events.some(e => e.type === "confirm"); i++) await wait(5); await say("yes"); assert.equal(await again, "It's forgotten. I start from nothing."); assert.doesNotMatch(w.aboutMe(), /Rex|tea/);
  await w.memory.add("semantic", "Collects cards", { scope: "me", key: "tact:1" }); assert.match(await say("forget everything you know about me"), /^Nearly all I know about you lies in Tact/); assert.match(w.db.prepare("select body from memory where key='tact:1'").get().body, /cards/);
});
