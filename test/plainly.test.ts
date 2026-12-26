// Spoken the way people talk: "um", "like", "real quick", said twice. The request is found all the same, at once.
import assert from "node:assert/strict";
import { test } from "node:test";
import { begun, hushed, plainly } from "../src/core/plainly.ts";
import { route } from "../src/core/router.ts";

const ctx: any = { agents: [{ slug: "scout", name: "Scout" }], dials: true, day: true, reach: true, around: true, photos: "there", lock: { on: false, rest: false, mine: [], now: Date.parse("2026-12-25T12:00:00-05:00"), tz: "America/New_York" }, knownApp: (n: string) => /^(ebay|youtube)$/i.test(n) }, go = (s: string) => route(s, ctx) as any;
test("what is meant comes out, and nothing else changes", () => {
  const same: Record<string, string> = { "um so can you like make me an agent that uh checks eBay for charizards and like tells me": "make me an agent that checks eBay for charizards and tells me", "can you set like a five minute timer real quick": "set a five minute timer", "I need you to I need you to open eBay": "open eBay", "what's um what's the date today": "what's the date today", "find me like a pizza place, you know": "find me a pizza place", "ok ok so basically open YouTube bro": "open YouTube" };
  for (const [s, r] of Object.entries(same)) assert.equal(plainly(s), r, s);
  for (const s of ["what's it like in Boston", "do you like this video", "like this", "I like that one", "show me like that", "listen to Drake", "um", "remind me to go to the ER at 5", "call 4 1 5 4 1 5 0 1 9 9", "Er Quan called", "UM tickets"]) assert.equal(begun(s), s, s);
  assert.equal(plainly("can you like this video"), "like this video"); assert.equal(begun("um so text Matt that I'm, like, five minutes away real quick"), "text Matt that I'm, like, five minutes away real quick"); assert.equal(hushed("remember that uh my locker is 214"), "remember that my locker is 214");
});
test("no word that means something is lost, and nothing goes because it was asked in passing", () => {
  const text = (s: string) => { const r = go(s); return [r.lane, r.text ?? r.ask?.words ?? r.ask?.who ?? null]; };
  assert.deepEqual(go("call 4 1 5 4 1 5 0 1 9 9").ask.who, "4154150199"); assert.deepEqual(text("remember the code is 5 5 5 5 1 2"), ["memory", "the code is 5 5 5 5 1 2"]); assert.deepEqual(text("remind me to go to the ER at 5"), ["remind", "to go to the ER at 5"]); assert.deepEqual(text("Remind me at 8 to watch Iron Man"), ["remind", "at 8 to watch Iron Man"]); assert.deepEqual(text("so remind me at 8 to watch Iron Man"), ["remind", "at 8 to watch Iron Man"]);
  assert.deepEqual(text("remind me tomorrow at 9 to send mom a thank you"), ["remind", "tomorrow at 9 to send mom a thank you"]); assert.deepEqual(text("remember my name is Dude"), ["memory", "my name is Dude"]); assert.match(JSON.stringify(go("directions to the Isle of Man")), /isle%20of%20man/); assert.deepEqual(text("text mom I love you I love you so much"), ["reach", "I love you I love you so much"]); assert.deepEqual(text("um text mom I'll be there in like five minutes"), ["reach", "I'll be there in like five minutes"]);
  for (const s of ["can you cancel reminders?", "can you cancel timers", "would you forget my birthday?", "so forget sam", "can you remember the wifi password", "can you remember my name", "so remember that restaurant we went to", "dude remember last summer", "So text mom I'm late, please"]) assert.ok(["quick", "screen"].includes(go(s).lane), s);
  assert.equal(go("can you cancel my timer").ask.what, "off"); assert.deepEqual(text("ok so remember my locker is 214"), ["memory", "my locker is 214"]);
});
test("so it is answered at once", () => {
  const want: [string, string, (r: any) => unknown, unknown][] = [["um so can you like make me an agent that uh checks eBay for charizards", "hire", r => r.goal, "make me an agent that checks eBay for charizards"], ["uh remind me to uh take the trash out at like 8 tonight", "remind", r => r.text, "to take the trash out at 8 tonight"], ["can you set like a five minute timer real quick", "remind", r => r.text, "five minute"], ["yo what's the weather gonna be like tomorrow", "around", r => r.ask.day, "tomorrow"],
    ["hey can you uh lock me in for like an hour so I can do homework", "lock", r => [r.ask.ms, r.ask.goal], [3_600_000, "homework"]], ["wait what alarms do I have", "rings", r => r.ask.kind, "alarm"], ["bro what time is it", "local", r => r.op, "time"], ["set a timer for uh ten minutes", "remind", r => r.text, "ten minutes"], ["hey Wingman um open eBay and stuff", "direct", r => r.steps[0].args.name, "eBay"],
    ["I need you to I need you to text my friend Matt that I'm like on my way", "reach", r => [r.ask.who, r.ask.words], ["Matt", "I'm like on my way"]], ["could you maybe turn on the flashlight", "dial", r => r.goal, "turn on the flashlight"]];
  for (const [s, lane, f, is] of want) { const r = go(s); assert.equal(r.lane, lane, s); assert.deepEqual(f(r), is, s); }
  // What needs somebody who knows the talk still hears every word.
  for (const s of ["ok wait no I meant blastoise not charizard", "can u tell me a joke", "so what do you think", "well that was like really weird"]) { const r = go(s); assert.ok(r.lane === "quick" || r.lane === "screen", s); assert.equal(r.goal, s); }
  
  // A yes and a no may hesitate, and are never made out of something else.
  const op = (s: string) => { const r = route(s, { question: "Buy it?" } as any) as any; return r.lane === "control" ? r.op : r.lane; }; assert.equal(op("um, yeah"), "yes"); assert.equal(op("uh no"), "no"); assert.equal(op("well yes"), "yes"); for (const s of ["um what does it cost", "so is it new", "like how much"]) assert.ok(!["yes", "no"].includes(op(s)), s); const long = "so like I was at the store ".repeat(400), t = Date.now(); go(long); plainly(long); assert.ok(Date.now() - t < 500);
});
