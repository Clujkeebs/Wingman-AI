// Sums, tips and units: worked out here, so they are right and at once.
import { test } from "node:test";
import assert from "node:assert/strict";
import { route } from "../src/core/router.ts";
import { figures, sums } from "../src/core/sums.ts";

test("sums the way they are said", () => {
  const right: [string, string][] = [["what's 15 percent of 240", "36."], ["what is twenty five times four", "100."], ["what's one hundred and fifty divided by 7", "About 21.43."], ["how much is 3.5 plus 2 times 4", "11.5."], ["what's the square root of 144", "12."], ["what's 12 squared", "144."], ["1,200 divided by 12", "100."], ["what's (2 + 3) * 4", "20."], ["200 plus 8 percent", "216."], ["what percent of 80 is 20", "25 percent."], ["two and a half times 4", "10."],
    ["20% tip on 45 dollars", "$9, so $54 in all."], ["split 86 dollars by 4 with a 20 percent tip", "$25.80 each, from $103.20 with the tip."], ["30 percent off 80 dollars", "$56. You save $24."],
    ["how many ounces in a pound", "1 pound is 16 ounces."], ["how many ounces are in a gallon", "1 gallon is 128 fluid ounces."], ["what's 72 degrees fahrenheit in celsius", "72 degrees Fahrenheit is 22 degrees Celsius."], ["convert 5 miles to kilometers", "5 miles are about 8.05 kilometers."], ["how many kilos is 180 pounds", "180 pounds are about 81.65 kilograms."]];
  for (const [q, a] of right) assert.equal(sums(q), a, q); assert.equal(figures("two hundred thousand and five"), "200005");
});
test("and what only looks like one is left alone", () => {
  for (const q of ["what's 24/7", "what happened on 9/11", "what's 5", "add 5 to my list", "call 555-1234", "2 plus 2 is 4 right", "what's 5 divided by 0", "times square", "what's 1 plus 1 in binary", "how many people are in a jury", "how many days until christmas", "one plus phone reviews", "what's a pound", "play one times two on spotify", "what's 3 pounds in dollars", "over the last 5 days"]) assert.equal(sums(q), null, q);
  assert.deepEqual(route("Hey Wingman, what's 15% of 240?"), { lane: "local", op: "sum", goal: "Hey Wingman, what's 15% of 240?", say: "36." });
});
test("a song on a service is one tap away, at once", () => {
  const l: any = route("play Drake on Spotify"); assert.equal(l.lane, "direct"); assert.equal(l.steps[0].args.url, "https://open.spotify.com/search/Drake"); assert.equal(l.say, "Here is Drake on Spotify. Tap the one you want."); assert.notEqual(route("play something on spotify").lane, "direct"); assert.notEqual(route("play the next song").lane, "direct");
});
