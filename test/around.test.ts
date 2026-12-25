// The weather, the map and the battery: said at once, from facts, and never through the screen.
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { openDb } from "../src/core/db.ts";
import { around, far, fromMet, fromNws, pick, tellDevice, tellWeather, type Hour } from "../src/core/around.ts";
import { onThisScreen, route } from "../src/core/router.ts";
import { makeBrief } from "../src/brain/brief.ts";
import { buildSystem, Wingman } from "../src/brain/wingman.ts";

process.env.WINGMAN_QUIET = "1"; process.env.WINGMAN_WARM = "0"; process.env.WINGMAN_TZ = "America/New_York"; delete process.env.CLAUDE_CODE_OAUTH_TOKEN;
const B = { town: "Boston", region: "MA", country: "US", lat: 42.4, lon: -71.1, tz: "America/New_York" }, MID = Date.parse("2026-12-26T05:00:00Z"); // midnight there, a Saturday
/** Three days: rain from three to eight in the afternoon, warmest at noon. */
const wet: Hour[] = Array.from({ length: 72 }, (_, i) => ({ t: MID + i * 3_600_000, c: 7 - Math.abs(i % 24 - 12) / 2, sky: i % 24 >= 15 && i % 24 < 20 ? "rain" as const : "cloudy" as const, wet: i % 24 >= 15 && i % 24 < 20 ? 0.7 : 0.1 }));
const say = (q: string, hour: number, hours = wet, spot = B) => { const a = around(q); assert.equal(a?.what, "weather", q); return tellWeather(a as any, hours, spot, MID + hour * 3_600_000 + 600_000)?.say; };

test("what is about the weather, the map or the device, and what is not", () => {
  const yes: [string, object][] = [["what's the weather gonna be like tomorrow", { about: "sky", day: "tomorrow" }], ["weather in new york tomorrow afternoon", { place: "new york", day: "tomorrow", part: "afternoon" }], ["what's the weather tomorrow in paris", { place: "paris", day: "tomorrow" }], ["do i need an umbrella", { about: "rain", day: "today" }], ["is it raining", { about: "rain", day: "now" }], ["will it snow on friday", { about: "snow", day: 5 }], ["how cold is it outside", { about: "temp", day: "now" }], ["what should i wear tomorrow", { about: "wear", day: "tomorrow" }], ["how's the weather this weekend", { day: "weekend" }], ["what's it like outside", { about: "sky" }],
    ["where's the nearest post office", { what: "near", of: "post office", nearest: true }], ["find me a card shop nearby", { of: "card shop", nearest: false }], ["how do i get to the nearest gas station", { of: "gas station", go: true }], ["pizza near me", { of: "pizza" }],
    ["how much battery do i have left", { of: "battery" }], ["what's my ipad battery at", { of: "battery" }], ["how much storage do i have left", { of: "storage" }]];
  for (const [q, want] of yes) { const got: any = around(q); assert.ok(got, q); for (const [k, v] of Object.entries(want)) assert.deepEqual(got[k], v, `${q}: ${k}`); }
  for (const no of ["how is it going", "how is it", "what's near me", "best pizza near me", "things to do near me", "weather the storm", "open the weather app", "what's the weather like on mars and why", "how much battery does an iphone 15 have", "is it cold brew", "remind me to check the weather", "nearest neighbor algorithm explained in detail please now", "search for coffee near me and call them", "how much space does fortnite need", "write a poem about rain", "the closest first", "what's the closest star", "will it work tomorrow", "what's the forecast for my shop"]) assert.equal(around(no), null, no);
  assert.equal(route("Um, what's the weather like tomorrow?", { around: true }).lane, "around"); assert.notEqual(route("what's the weather like tomorrow?", {}).lane, "around", "an app that can't tell where it is");
  assert.deepEqual(route("take a note that Lena wants the Luka for 200", {}), { lane: "memory", op: "remember", text: "Lena wants the Luka for 200", say: "Noted." }); assert.notEqual(route("take a note in Apple Notes about the meeting", {}).lane, "memory"); assert.equal(route("take notes", {}).lane, "notes");
});

test("one of the places that were shown; what is around here is not on the screen", () => {
  for (const [q, i, call] of [["take me to the first one", 0, false], ["actually, take me to the second one", 1, false], ["take me there", 0, false], ["call them", 0, true], ["call the last one", 2, true], ["go to the nearest one", 0, false]] as [string, number, boolean][]) assert.deepEqual(pick(q, 3), { what: "pick", i, call }, q);
  for (const q of ["call the fifth one", "call mom", "go", "take me to work", "open the first one", "call it a day", "get me one", "go to the store and buy milk"]) assert.equal(pick(q, 3), null, q);
  assert.equal(onThisScreen("what's the best sushi around here"), false); assert.equal(onThisScreen("what's this here"), true); assert.equal(route("take me to the second one", { around: true, places: 0 }).lane === "around", false, "nothing was shown");
});

test("the forecast is said the way people ask for it", () => {
  assert.equal(say("what's the weather", 8), "It's 41 degrees and cloudy. Up to 45 today, with rain from about 3 PM."); assert.equal(say("what's the weather", 16), "It's 41 degrees, with rain until about 8 PM. Down to 35 later."); assert.equal(say("what's the weather", 21), "It's 37 degrees and cloudy. Down to 34 tonight.");
  assert.equal(say("is it raining", 8), "Not right now. Rain from about 3 PM."); assert.equal(say("is it raining", 16), "Yes, rain until about 8 PM."); assert.equal(say("will it rain tomorrow", 8), "Yes, rain from about 3 PM tomorrow."); assert.equal(say("will it snow today", 8), "No snow today, but rain from about 3 PM."); assert.equal(say("will it rain in the morning", 8), "No, it stays dry this morning."); assert.equal(say("will it rain in the morning", 21), "No, it stays dry tomorrow morning.", "tonight, the morning is tomorrow's");
  assert.equal(say("do i need a jacket", 8), "A warm jacket and something against the rain: it gets down to 38 degrees today, with rain from about 3 PM."); assert.match(say("what's the weather this weekend", 8)!, /^Today: rain from about 3 PM, up to 45 degrees\. Tomorrow: rain/); assert.match(say("weather in lisbon tomorrow", 8, wet, { ...B, town: "Lisbon", country: "PT" })!, /^Tomorrow in Lisbon: cloudy, up to 7 degrees/, "Celsius where people use it");
  const week = tellWeather(around("weather this week") as any, wet, B, MID + 8 * 3_600_000)!; assert.equal(week.days!.length, 3); assert.deepEqual(week.days![0], { name: "Today", high: "45°", low: "36°", sky: "Rain" }); assert.equal(tellWeather({ what: "weather", about: "sky", place: "", day: 4 }, wet, B, MID), null, "nobody knows yet");
  assert.deepEqual(fromNws({ properties: { periods: [{ startTime: "2026-12-26T03:00:00-05:00", temperature: 50, temperatureUnit: "F", probabilityOfPrecipitation: { value: 60 }, shortForecast: "Rain Showers Likely" }] } }), [{ t: Date.parse("2026-12-26T08:00:00Z"), c: 10, sky: "rain", wet: 0.6 }]);
  assert.deepEqual(fromMet({ properties: { timeseries: [{ time: "2026-12-26T08:00:00Z", data: { instant: { details: { air_temperature: 3 } }, next_1_hours: { summary: { symbol_code: "partlycloudy_night" }, details: { precipitation_amount: 0 } } } }, { time: "2026-12-26T12:00:00Z", data: { instant: { details: { air_temperature: 5 } }, next_6_hours: { summary: { symbol_code: "lightsnow" }, details: { precipitation_amount: 2 } } } }] } }).map(h => [h.c, h.sky, h.wet]), [[3, "partly sunny", 0], ...Array(6).fill([5, "snow", 0.8])]);
  assert.equal(far(640), "0.4 miles"); assert.equal(far(1609), "1 mile"); assert.equal(far(300, "PT"), "300 meters"); assert.equal(tellDevice("battery", { battery: 0.14 }), "14 percent. Time to plug it in."); assert.equal(tellDevice("battery", { battery: 0.83, charging: true }), "83 percent, and it's charging."); assert.equal(tellDevice("storage", { free: 12.4e9, total: 256e9 }), "12 gigabytes free of 256 gigabytes. That is getting tight.");
});

test("asked aloud: at once, without a model, with a card when there is more to see", async () => {
  const d = mkdtempSync(join(tmpdir(), "wm-around-")), w: any = new Wingman({ dataDir: d, db: openDb(join(d, "w.db")) }), asked: any[] = [], cards: any[] = [], urls: string[] = []; w.quick = async () => { throw new Error("no model for this"); }; w.on((e: any) => { if (e.type === "card") cards.push(e.card); }); let off = "";
  const now = Date.now(), hours = Array.from({ length: 30 }, (_, i) => ({ startTime: new Date(Math.floor(now / 3_600_000) * 3_600_000 + i * 3_600_000).toISOString(), temperature: 50, temperatureUnit: "F", probabilityOfPrecipitation: { value: 90 }, shortForecast: "Rain" }));
  w.world.get = async (u: string) => { urls.push(u); return /\/points\//.test(u) ? { properties: { forecastHourly: "https://api.weather.gov/gridpoints/BOX/71,90/forecast/hourly" } } : { properties: { periods: hours } }; };
  const spots = [{ name: "USPS", address: "25 New Chardon St, Boston", phone: "+1 617 555 0100", meters: 640, go: "https://maps.apple.com/?daddr=42.3,-71.0&q=USPS" }, { name: "Post Office Two", address: "1 Main St, Boston", meters: 2400, go: "https://maps.apple.com/?daddr=42.4,-71.1&q=Two" }];
  w.canDo({}, "ipad", ["open", "around"], (o: any) => { asked.push([o.do, o.args]); const a = o.args; setTimeout(() => off ? w.answered(o.id, false, off) : w.answered(o.id, true, o.do === "open" ? { how: "opened", url: a.urls[0] } : a.do === "where" ? { ...B, lat: 42.36011, lon: -71.05889 } : a.do === "near" ? spots : { battery: 0.5, charging: false })); });
  assert.equal((await w.handle("How much battery do I have left?")).say, "50 percent."); assert.match((await w.handle("what's the weather")).say, /^It's 50 degrees, with rain/); assert.deepEqual(urls, ["https://api.weather.gov/points/42.4,-71.1", "https://api.weather.gov/gridpoints/BOX/71,90/forecast/hourly"], "a rounded place, and nothing else");
  await w.handle("do I need an umbrella"); assert.equal(urls.length, 2, "the same forecast for a while"); assert.equal(asked.filter(a => a[1].do === "where").length, 1); assert.match(buildSystem(w), /They are in or near Boston, MA, US\./);
  assert.equal((await w.handle("where's the nearest post office?")).say, "The nearest is USPS on New Chardon St, 0.4 miles away."); assert.equal(cards.at(-1).kind, "choices"); assert.deepEqual(cards.at(-1).items[1], { title: "Post Office Two", note: "1 Main St, Boston", value: "1.5 mi" }); assert.match(w.world.recent(), /617 555 0100/, "call them, a moment later");
  assert.equal((await w.handle("how do I get to the nearest post office")).say, "The way to USPS, 0.4 miles."); assert.deepEqual(asked.at(-1), ["open", { urls: [spots[0]!.go], name: "the way there" }]);
  assert.equal((await w.handle("actually, take me to the second one")).say, "The way to Post Office Two."); assert.equal(asked.at(-1)[1].urls[0], spots[1]!.go); assert.equal((await w.handle("call the first one")).say, "Tap Call to ring USPS."); assert.deepEqual(asked.at(-1)[1].urls, ["tel:+16175550100"]); assert.equal((await w.handle("call the second one")).say, "The map has no number for Post Office Two.");
  assert.match((await makeBrief(w, "morning")).items.at(-1)!.text, /^Rain/); assert.match(await w.world.tool({ do: "near", what: "post office" }), /1\. USPS/); assert.match(await w.world.tool({ do: "weather" }), /rain/);
  off = "You don’t let Wingman know where you are."; w.db.prepare("delete from kv where k='place:here'").run(); assert.equal((await w.handle("what's the weather tomorrow")).say, off, "it says why");
});
