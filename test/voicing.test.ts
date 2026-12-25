// How Wingman itself speaks, the clock questions, and searches on the site that was named: all without a model.
import assert from "node:assert/strict";
import { test } from "node:test";
import { clock, dayOf, sun, tellCoin, tellDay, tellMoney, tellTime, zoneOf, type Clock } from "../src/core/clock.ts";
import { finds } from "../src/core/finds.ts";
import { route } from "../src/core/router.ts";
import { figures } from "../src/core/sums.ts";
import { nextVoice, voiced, voicing } from "../src/core/voicing.ts";
import { VOICES } from "../src/brain/speech.ts";
import { Clocks } from "../src/brain/clock.ts";

const ctx = { around: true, day: true, reach: true, dials: true, voices: VOICES };
const ask = (s: string, on = false) => voicing(s, on, VOICES);

test("its voice, its speed and whether it talks at all are changed by saying so", () => {
  for (const s of ["change your voice", "use another voice", "i don't like your voice", "your voice sounds goofy", "next voice"]) assert.deepEqual(ask(s), { what: "voice", sort: "other" }, s);
  assert.equal(ask("sound deeper")?.sort, "deeper"); assert.equal(ask("use a woman's voice")?.sort, "woman"); assert.equal(ask("speak with a british accent")?.sort, "british"); assert.equal(ask("use the voice bella")?.name, "bella"); assert.equal(ask("go back to your normal voice")?.sort, "usual");
  assert.equal(ask("talk faster")?.pace, 15); assert.equal(ask("talk a bit slower")?.pace, -10); assert.equal(ask("you talk too fast")?.pace, -15); assert.equal(ask("speak normally")?.pace, "usual");
  for (const s of ["stop reading answers out loud", "only write your answers", "turn your voice off", "be quiet from now on"]) assert.equal(ask(s)?.speak, "never", s); assert.equal(ask("read your answers out loud")?.speak, "always"); assert.equal(ask("you can talk again")?.speak, "spoke");
  assert.equal(ask("be quiet")?.hush, true); assert.equal(ask("stop talking")?.hush, true);
});
test("what only sounds like it is left alone", () => {
  for (const s of ["read this out loud", "talk to me about taxes", "talk to nate again", "speak spanish", "use another word", "the voice cuts out", "your voice is broken", "make a deeper search", "stop", "another one", "faster", "keep it", "next song", "use bella", "change the voice message to nate", "show me the replies", "just write back", "read the replies out loud", "read everything out loud", "don't say that out loud", "stop reading that out loud"]) assert.equal(ask(s), null, s);
  assert.equal(route("Wingman should stop reading long answers out loud", ctx).lane, "self"); assert.equal(route("your voice is broken", ctx).lane, "self");
});
test("right after a change the short words are about the voice", () => {
  assert.equal(ask("another one", true)?.sort, "other"); assert.equal(ask("no, a different one", true)?.sort, "other"); assert.equal(ask("go back", true)?.sort, "back"); assert.equal(ask("keep it", true)?.sort, "keep"); assert.equal(ask("a bit slower", true)?.pace, -10); assert.equal(ask("what's my schedule", true), null);
  assert.equal(route("go back", { ...ctx, voicing: true }).lane, "voice"); assert.equal(route("go back", ctx).lane, "direct"); assert.equal(route("stop", { ...ctx, voicing: true }).lane, "control");
});
test("the next voice is another one of that kind, and comes round again", () => {
  let now = "am_puck"; const heard = new Set([now]); for (let i = 0; i < 9; i++) { now = nextVoice({ what: "voice", sort: "other" }, now, VOICES)!; assert.ok(VOICES.includes(now)); heard.add(now); } assert.equal(heard.size, 10); assert.equal(nextVoice({ what: "voice", sort: "other" }, now, VOICES), "am_puck");
  assert.equal(nextVoice({ what: "voice", sort: "deeper" }, "am_puck", VOICES), "am_michael"); assert.match(nextVoice({ what: "voice", sort: "british" }, "device", VOICES)!, /^b/); assert.equal(nextVoice({ what: "voice", name: "nobody" }, "am_puck", VOICES), null);
  assert.equal(nextVoice({ what: "voice", sort: "back" }, "am_puck", VOICES, "mix:am_puck+af_heart:40:105"), "mix:am_puck+af_heart:40:105"); assert.equal(nextVoice({ what: "voice", sort: "back" }, "am_puck", VOICES, "../../etc"), "am_puck");
  assert.equal(voiced({ what: "voice", sort: "deeper" }, { voice: "am_michael", pace: 100, speak: "spoke" }, { voice: "am_puck", pace: 100, speak: "spoke" }), 'This is Michael. Say "another one" to hear the next.');
  assert.equal(voiced({ what: "voice", pace: 15 }, { voice: "am_puck", pace: 130, speak: "spoke" }, { voice: "am_puck", pace: 130, speak: "spoke" }), "That's as fast as I can talk.");
});

const now = Date.UTC(2026, 11, 25, 15, 0), NY = "America/New_York", said = (s: string) => { const c = clock(s, figures); return c && (c.what === "until" || c.what === "weekday") ? tellDay(c, NY, now) : c; };
test("days until, and the day something falls on", () => {
  assert.equal(said("how many days until new year"), "7 days. New Year's Day is on Friday, January 1, 2027."); assert.equal(said("how long until christmas"), "Christmas is today."); assert.equal(said("when is easter"), "Easter is on Sunday, March 28, 2027."); assert.equal(said("what day is christmas on next year"), "Christmas is on Saturday, December 25, 2027.");
  assert.equal(said("how many weeks until july 4"), "27 weeks and 2 days. July 4 is on a Sunday."); assert.equal(said("what day of the week is march 3rd"), "March 3, 2027 is a Wednesday."); assert.equal(said("what's the date tomorrow"), "Tomorrow is Saturday, December 26."); assert.equal(said("when is thanksgiving"), "Thanksgiving is on Thursday, November 25, 2027.");
  assert.equal(dayOf("february 30", now), null); for (const s of ["how many days until my birthday", "how long until dinner", "when is my dentist appointment", "when is the next lakers game", "what day is the meeting", "how long until my flight"]) assert.equal(clock(s, figures), null, s);
});
test("the time somewhere else, also across midnight", () => {
  assert.equal(tellTime("tokyo", zoneOf("tokyo")!, NY, now), "It's 12:00 AM tomorrow in Tokyo."); assert.equal(tellTime("london", zoneOf("London")!, NY, now), "It's 3:00 PM in London."); assert.equal(tellTime("nyc", zoneOf("nyc")!, NY, now), "It's 10:00 AM in NYC."); assert.equal(zoneOf("springfield"), null); assert.equal(zoneOf("constructor"), null);
  assert.equal(clock("what time is it in the morning", figures), null); assert.equal(route("what time is it", ctx).lane, "local"); assert.equal(route("What time is it in Tokyo?", ctx).lane, "clock");
});
test("the sun is right to the minute or two, and stays down in the far north", () => {
  const at = (lat: number, lon: number, tz: string, rise: boolean) => { const t = sun(lat, lon, Date.UTC(2026, 11, 25), rise); return t && new Date(t).toLocaleTimeString("en-US", { timeZone: tz, hour: "numeric", minute: "2-digit" }); };
  assert.match(at(40.7, -74, NY, false)!, /^4:3[3-6] PM$/); assert.match(at(40.7, -74, NY, true)!, /^7:(?:1[7-9]|20) AM$/); assert.match(at(-33.9, 151.2, "Australia/Sydney", false)!, /^8:0[6-9] PM$/); assert.equal(at(70, 25, "Europe/Oslo", true), null);
});
test("money and coins", () => {
  assert.deepEqual(clock("convert fifty euros to dollars", figures), { what: "money", n: 50, from: "EUR", to: "USD" }); assert.deepEqual(clock("how many lei is 100 dollars", figures), { what: "money", n: 100, from: "USD", to: "RON" }); assert.equal(clock("50 pounds in kilos", figures), null); assert.equal(route("50 pounds in kilos", ctx).lane, "local");
  assert.equal(tellMoney({ what: "money", n: 50, from: "EUR", to: "USD" }, 1.0695), "50 euros is about $53.48."); assert.equal(tellMoney({ what: "money", n: 1, from: "EUR", to: "USD" }, 1.0695), "1 euro is about $1.07.");
  assert.equal(tellMoney({ what: "money", n: 1, from: "JPY", to: "GBP" }, 0.0048), "1 yen is about 0.0048 pounds.");
  assert.deepEqual(clock("how much is 0.5 bitcoin in dollars", figures), { what: "coin", n: 0.5, coin: "BTC" }); assert.equal(tellCoin({ what: "coin", n: 1, coin: "BTC" }, 95321.55), "Bitcoin is at $95,322."); assert.equal(clock("what's bitcoin", figures), null);
});
test("the services hear two names, an answer is kept, and a failure goes to a model", async () => {
  const heard: string[] = [], w: any = { ownerZone: () => NY, has: () => false, log: () => {}, world: { here: null, where: async () => { throw new Error("no"); } } }, c = new Clocks(w); c.get = async url => { heard.push(url); return /coinbase/.test(url) ? { data: { amount: "95000.5" } } : { rates: { USD: 1.07 } }; };
  const eur: Clock = { what: "money", n: 1234, from: "EUR", to: "USD" }; assert.equal(await c.answer(eur), "1,234 euros is about $1,320.38."); await c.answer(eur); assert.deepEqual(heard, ["https://api.frankfurter.dev/v1/latest?base=EUR&symbols=USD"]); assert.equal(await c.answer({ what: "coin", n: 1, coin: "BTC" }), "Bitcoin is at $95,001.");
  c.get = async () => { throw new Error("down"); }; assert.equal(await c.answer({ what: "coin", n: 1, coin: "ETH" }), null); assert.equal(await c.answer({ what: "sun", rise: false, place: "", day: "today" }), null); assert.equal(await c.answer({ what: "time", place: "springfield" }), null);
});
test("a search goes to the site that was named, and to no site for what is theirs", () => {
  const to = (s: string) => { const l = route(s, ctx); return l.lane === "direct" ? String(l.steps[0]!.args.url) : l.lane; };
  assert.equal(to("Search YouTube for card grading"), "https://m.youtube.com/results?search_query=card%20grading"); assert.equal(to("find a Charizard under 500 on eBay"), "https://www.ebay.com/sch/i.html?_nkw=charizard&_udhi=500"); assert.equal(to("open Amazon and look for sleeves"), "https://www.amazon.com/s?k=sleeves"); assert.match(to("search eBay sold listings for PSA 10 Charizard"), /LH_Sold=1/); assert.equal(to("search for sleeves"), "https://www.google.com/search?q=sleeves");
  for (const s of ["search my photos for the dog", "search my email for the receipt", "search for my order", "find the cheapest Charizard on eBay", "look up what a Charizard sells for on eBay", "search reddit for sleeves and tell me the best", "find a plumber online"]) assert.doesNotMatch(to(s), /^http/, s);
  assert.equal(finds("open spotify and play jazz"), null);
});
test("what should happen again and again is set up, not done on the screen", () => {
  for (const s of ["every Friday send me my sales", "every hour check my email", "when Nate texts me tell me", "whenever my agent is done text me"]) assert.equal(route(s, ctx).lane, "quick", s); assert.equal(route("remind me every Friday to call mom", ctx).lane, "remind");
});
