import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import * as rules from "../src/core/mini.ts";

const bundle = runInNewContext(readFileSync("ios/Wingman/Local/mini.js", "utf8") + ";Mini") as typeof rules;
const lookup = [
  ["Compare prices for lightweight tents in NZ", "prices for lightweight tents in NZ"],
  ["Can you find me a low-cost flight from Dublin to Riga for two?", "a low-cost flight from Dublin to Riga for two"],
  ["Compare hotels in Naples for July 10 through 13.", "hotels in Naples for July 10 through 13"],
  ["Show me direct trains between Haarlem and Delft after 7 PM", "direct trains between Haarlem and Delft after 7 PM"],
  ["Look for boots under £55 without leather", "boots under £55 without leather"],
  ["Find a USB hub for less than $42.50", "a USB hub for less than $42.50"],
  ["Could you check the official timetable for the island ferry?", "the official timetable for the island ferry"],
  ["Find the user manual for the P4 scanner", "the user manual for the P4 scanner"],
  ["Compare fares to Boston next Thursday", "fares to Boston next Thursday"],
  ["Show me discounted museum tickets", "discounted museum tickets"],
  ["Find a cafe with gluten-free options in Lausanne", "a cafe with gluten-free options in Lausanne"],
] as const;
for (const [label,m] of [["source", rules],["bundled",bundle]] as const) {
  for (const [text, query] of lookup) test(label+" review only: "+text, () => {
    assert.equal(m.first(text, Date.UTC(2026, 11, 28), "UTC"), null);
    assert.equal(m.conversation(text), "lookup");
    assert.equal(m.preferredSource(text), "web");
    assert.equal(m.topic(text), query);
  });
  test(label+" never infer a public listing from a private, compound, or non-search instruction", () => {
    for (const q of [
      "Find a way to train a custom model", "Find support tickets assigned to Alex", "Show me the flight I booked",
      "Find flights and set an alert", "Compare the two hotel screenshots I attached", "Find concert tickets and charge the card",
      "Find me flights. Wait, leave it.", "Check the hotel bookings", "Find a bug in this code for searching flights",
      "Show me my flight tickets", "Find our hotel reservation", "Compare the hotels in my notes",
      "Find flight vouchers in my emails", "Find hotel deals and book the cheapest",
      "Find a hotel and pay the deposit", "Compare two hotels then reserve a room", "Find tickets then email them to Pat",
      "Show me cheap train tickets, actually cancel that", "Search for bus fares but do not go online",
      "Find a cheap camera without searching the internet", "Buy movie tickets", "Book one flight to Madrid",
      "Remind me to check ferry fares", "Translate: Find a motel in Prague", "Write a joke about train stations",
      "Find hotels for case@example.invalid", "Compare these two", "Find a hotel and send me a photo",
      "Draft an email comparing train fares", "Compare flights or just do nothing", "Show me airline tickets from my inbox"
    ]) {
      assert.notEqual(m.conversation(q), "lookup", q);
      assert.equal(m.preferredSource(q), null, q);
    }
  });
  test(label+" keep explanations, explicit services, amounts, cash limits, and declined lookups intact", () => {
    for (const q of ["How does a hostel work?", "Explain the price elasticity of rail travel", "How do airline miles work?"]) {
      assert.equal(m.conversation(q), "question",q);
    }
    for (const q of ["Look for hotels without going online", "Find my private account statements", "Find hotels for case@example.invalid"]) {
      assert.equal(m.topic(q), "", q);
    }
    assert.equal(m.preferredSource("Search Wikipedia for high-speed trains"),"reference");
    assert.equal(m.preferredSource("Search Bing News for flight delays"),"news");
  });
}
