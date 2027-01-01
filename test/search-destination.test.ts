import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { runInNewContext } from "node:vm";
import * as source from "../src/core/mini.ts";

const app = runInNewContext(readFileSync("ios/Wingman/Local/mini.js","utf8") + ";Mini") as typeof source;
for (const [name, m] of [["source",source],["app",app]] as const) {
  test(name + " shows web results first for public guides, directions and live listings", () => {
    for (const [ask, subject] of [
      ["Search for copper planters with drainage holes", "copper planters with drainage holes"],
      ["Can you look up how to get rid of ants in a greenhouse?", "how to get rid of ants in a greenhouse"],
      ["Go online and find official information on NFT seller fees", "official information on NFT seller fees"],
      ["Search for winter boots that aren't suede", "winter boots that aren't suede"],
      ["Look up opening hours for News House Cafe", "opening hours for News House Cafe"],
      ["Can you find the ferry timetable from Vancouver to Victoria?", "the ferry timetable from Vancouver to Victoria"],
      ["Find the bus schedule for route 31 in Belfast","the bus schedule for route 31 in Belfast"],
      ["Find current bike rental prices for two days in Zurich", "current bike rental prices for two days in Zurich"],
      ["Google city park rules about bike trails","city park rules about bike trails"],
      ["Look up passport renewal instructions in Wellington","passport renewal instructions in Wellington"]
    ] as const) {
      assert.equal(m.first(ask, 1798416000000, "UTC"), null, ask);
      assert.equal(m.conversation(ask), "lookup", ask);
      assert.equal(m.preferredSource(ask), "web", ask);
      assert.equal(m.topic(ask), subject, ask);
    }
    for (const q of ["Check whether the river shuttle is still running today.", "What are the current ticket prices for the ballet in Quito?"]) {
      assert.equal(m.conversation(q), "lookup", q);
      assert.equal(m.preferredSource(q), "web", q);
    }
  });

  test(name + " keeps named sources and explanations separate from a general search", () => {
    for (const [q, target] of [
      ["Browse Wikipedia for kinetic energy", "reference"],
      ["Browse Bing News for local train delays", "news"],
      ["Check for breaking news about wildfires in Spain", "news"],
      ["Look up health news this week", "news"],
      ["Search the web for old newspaper headlines", "web"]
    ] as const) {
      assert.equal(m.conversation(q), "lookup", q);
      assert.equal(m.preferredSource(q), target, q);
    }
    assert.equal(m.conversation("Can i make money in NFTs."),"question");
    assert.equal(m.topic("Can i make money in NFTs."),"NFTs");
    assert.equal(m.conversation("Does your app have access to Wi-Fi?"),"access");
    assert.equal(m.topic("Does your app have access to Wi-Fi?"),"");
    for (const q of ["Search online for this", "Look up that", "Google it"]) {
      assert.equal(m.topic(q), "", q);
      assert.equal(m.preferredSource(q), null, q);
    }
  });

  test(name + " never prefills personal travel records, including standalone edited terms", () => {
    for (const q of ["Look up my train reservation reference A1B2C3.", "Check the web for my trip confirmation number.",
      "our flight booking reference", "booking reference: QZTXRE","record locator ZPLVND", "itinerary number 662375",
      "my frequent flyer number","my private trip details","confirmation code QEWTXB","booking reference no. 7FGHZA",
      "record locator zplvnd", "confirmation code format and booking reference: qwaefr"]) {
      assert.ok(m.privateTerms(q), q);
      assert.equal(m.topic(q),"",q);
      assert.equal(m.preferredSource(q),null,q);
    }
    for (const q of ["What is a booking confirmation?", "Search for booking confirmation templates",
      "Search for boarding pass designs", "How do frequent flyer programs work?",
      "Search for booking reference policy", "Search for booking reference examples", "Look up itinerary number format"]) {
      assert.equal(m.privateTerms(q), false, q);
      assert.ok(m.topic(q),q);
    }
  });

  test(name + " offers no automatic destination on withdrawal or a mixed lookup and action", () => {
    for (const q of ["Search the web then stop.", "Find a flight to Geneva and then buy a ticket",
        "Check if the train is delayed and send the news", "Look up the bus timetable then book it",
        "Check whether the pool is open then book it.", "Find the bus schedule and schedule a meeting",
        "Find the ferry timetable then send the list", "Find the bus schedule, then book it", "Browse Wikipedia for color theory then open Maps",
        "Search online for ferry schedules and email me the list", "Do not use the internet to look up a fare"]) {
      assert.equal(m.preferredSource(q), null, q);
      assert.equal(m.topic(q), "", q);
      assert.notEqual(m.first(q,1798416000000,"UTC")?.do,"run",q);
    }
  });
}
