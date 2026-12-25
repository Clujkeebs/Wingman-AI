// Spoken the way people talk: "um", "like", "real quick", said twice. The request is found all the same, at once.
import assert from "node:assert/strict";
import { test } from "node:test";
import { begun, plainly } from "../src/core/plainly.ts";
import { route } from "../src/core/router.ts";

const ctx: any = { agents: [{ slug: "scout", name: "Scout" }], dials: true, day: true, reach: true, around: true, photos: "there", lock: { on: false, rest: false, mine: [], now: Date.now(), tz: "America/New_York" }, knownApp: (n: string) => /^(ebay|youtube)$/i.test(n) }, go = (s: string) => route(s, ctx) as any;
test("what is meant comes out, and nothing else changes", () => {
  const same: Record<string, string> = { "um so can you like make me an agent that uh checks eBay for charizards and like tells me": "make me an agent that checks eBay for charizards and tells me", "can you set like a five minute timer real quick": "set a five minute timer", "I need you to I need you to open eBay": "open eBay", "what's um what's the date today": "what's the date today", "yo what's the weather gonna be like tomorrow": "what's the weather going to be like tomorrow",
    "find me like a pizza place, you know": "find me a pizza place", "remember that uh my locker is 214": "remember that my locker is 214", "ok ok so basically open YouTube bro": "open YouTube" };
  for (const [s, r] of Object.entries(same)) assert.equal(plainly(s), r, s);
  for (const s of ["what's it like in Boston", "do you like this video", "like this", "I like that one", "show me like that", "play Very Very Good", "listen to Drake", "um"]) assert.ok(plainly(s).length > 0 && s.toLowerCase().includes(plainly(s).toLowerCase()), s);
  assert.equal(plainly("what's it like in Boston"), "what's it like in Boston"); assert.equal(plainly("can you like this video"), "like this video"); assert.equal(begun("um so text Matt that I'm, like, five minutes away real quick"), "text Matt that I'm, like, five minutes away real quick");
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
