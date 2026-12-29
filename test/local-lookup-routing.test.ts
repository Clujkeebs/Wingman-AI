import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {runInNewContext} from "node:vm";
import {test} from "node:test";
import * as rules from "../src/core/mini.ts";

const app = runInNewContext(readFileSync("ios/Wingman/Local/mini.js","utf8") + ";Mini") as typeof rules;
for (const [label,m] of [["TypeScript",rules],["app",app]] as const) {
  test(label + " keeps the requested search destination and terms together", () => {
    const cases = [
      ["Go online and explain rain shadows", "rain shadows", "reference"],
      ["Could you use the internet to find news about astronomy?", "astronomy", "news"],
      ["Please search Bing News for robotics", "robotics", "news"],
      ["Search Wikipedia for the Milky Way", "the Milky Way", "reference"],
      ["Check the web for old coins", "old coins", "web"],
      ["What are the current prices?", "", "web"],
      ["Search the internet", "", "web"],
      ["Look it up for me.", "", null]
    ] as const;
    for (const [q, terms, source] of cases) {
      assert.equal(m.first(q,Date.UTC(2026,11,28),"UTC"),null,q);
      assert.equal(m.conversation(q),"lookup",q);
      assert.equal(m.topic(q),terms,q);
      assert.equal(m.preferredSource(q),source,q);
    }
    for (const q of ["Do not search the web", "Use the internet to buy something", "Search Bing News for tickets and then buy two"]) {
      assert.equal(m.conversation(q),"other",q);
      assert.equal(m.preferredSource(q),null,q);
    }
    for (const q of ["Check the web for my verification code", "Search Wikipedia for our work phone number"]) {
      assert.equal(m.topic(q),"",q);
      assert.equal(m.preferredSource(q),null,q);
    }
  });
  test(label + " describes connectivity without sending the question as search terms", () => {
    for (const q of ["Can you go online?", "Are you connected to Wi-Fi?", "Can you use the internet?",
      "Do you have web access?", "Do you have access to wifi?", "Can you browse the web?",
      "Can you search online?", "Are you online?", "Can you access the Internet?", "Are you connected to Wi‑Fi?"]) {
      assert.equal(m.first(q,Date.UTC(2026,11,28),"UTC"),null,q);
      assert.equal(m.conversation(q),"access",q);
      assert.equal(m.topic(q),"",q);
      assert.equal(m.preferredSource(q),null,q);
    }
    for (const q of ["Turn on Wi-Fi", "Open the internet", "How does WiFi work?", "Don't go online", "Are you online and can you send this?", "Disable WiFi", "Are you online in the story?"]) {
      assert.notEqual(m.conversation(q),"access",q);
    }
  });
  test(label + " distinguishes a live market request from a general question", () => {
    for (const q of ["What are cards selling for now?", "What's gold trading for?", "What are rare books worth today?", "What is the going rate for silver?"]) {
      assert.equal(m.conversation(q),"lookup",q);
      assert.equal(m.preferredSource(q),"web",q);
    }
    for (const q of ["Can I make money in art?", "What is fair market value?", "How does trading work?", "How do I know what a coin is worth?", "Is that worth doing?"]) {
      assert.equal(m.conversation(q),"question",q);
    }
    assert.equal(m.topic("Search online for current news about eclipses"), "eclipses");
    assert.equal(m.topic("Search online for toy trains"), "toy trains");
    assert.equal(m.topic("Search for my wallet"), "");
  });
  test(label + " offers the public index for terse and conversational requests", () => {
    for (const text of ["Has anything changed in the election this week?", "Were more games announced yesterday?",
      "Latest headlines on astronomy", "Read recent coverage of music festivals", "Find the official docs for SQLite",
      "Look online for design guides", "Current price of oil", "Check if this camera is in stock"]) {
      assert.equal(m.first(text,Date.UTC(2026,11,28),"UTC"),null,text);
      assert.equal(m.conversation(text),"lookup",text);
    }
    assert.equal(m.topic("Search news for space exploration"),"space exploration");
    assert.equal(m.topic("Read recent coverage of autonomous buses"),"autonomous buses");
    assert.equal(m.preferredSource("Look online for a guide to materials"),"web");
    assert.equal(m.preferredSource("Search news for space exploration"),"news");
  });
  test(label + " keeps ordinary questions, tasks and personal records out of public lookups", () => {
    for (const q of ["Were drawings common in ancient Egypt?", "How do news agencies work?", "Can I lose money reselling art?"]) {
      assert.equal(m.conversation(q),"question",q);
    }
    for (const q of ["Give me three name ideas for a news site", "Write a news headline", "Draft an email with today's headlines",
      "Look for my messages", "Open News", "Remind me to check recent news", "Find the headlines and post them",
      "Read the news from my inbox", "Print sports headlines", "Turn off headlines", "Say the word headlines", "Stop"]) {
      assert.equal(m.conversation(q),"other",q);
      assert.equal(m.preferredSource(q),null,q);
    }
  });
  test(label + " avoids prefill and source suggestions for sensitive phrasing and invisible separators", () => {
    for (const q of ["Find my credit card number", "Look up my US passport", "Where is my backup recovery phrase?",
      "What is my personal account balance?", "Look up my\twallet", "Search for my\u200bemail",
      "Find my medical records", "What is our routing number?", "Check my private key", "Search for login code: XXXX", "ＡＰＩ key: example"]) {
      assert.ok(m.privateTerms(q),q);
      assert.equal(m.topic(q),"",q);
      assert.equal(m.preferredSource(q),null,q);
    }
  });
}

for (const [label, m] of [["TypeScript", rules], ["app", app]] as const) {
  test(label + " separates a spoken lookup from its subject and explicit service", () => {
    for (const [request, query, source] of [
      ["Can you browse the internet for apartment listings?", "apartment listings", "web"],
      ["Please browse online for winter courses", "winter courses", "web"],
      ["Search for the news on Wikipedia", "the news", "reference"],
      ["Look up the Great Lakes on Bing News for me", "the Great Lakes", "news"],
      ["Get me today's headlines about bikes", "bikes", "news"],
      ["Go online and find the latest news on physics", "physics", "news"],
      ["Look up ocean forecasts on the web.", "ocean forecasts", "web"]
    ] as const) {
      assert.equal(m.first(request, Date.UTC(2026, 11, 28), "UTC"), null, request);
      assert.equal(m.conversation(request), "lookup", request);
      assert.equal(m.topic(request), query, request);
      assert.equal(m.preferredSource(request), source, request);
    }
    assert.equal(m.topic("Look up the Last Supper for me"), "the Last Supper");
    assert.equal(m.topic("Check online for the age of a maple tree"), "the age of a maple tree");
    assert.equal(m.topic("Look up the best type of paper for me to use"), "the best type of paper for me to use");
    assert.equal(m.topic("Look up that on Wikipedia"), "");
  });
  test(label + " does not turn commands, private terms or negations into public searches", () => {
    for (const request of [
      "Don't browse the web for housing", "Write the top news headlines about football",
      "Get me a new phone", "Go online and get my emails", "Can you browse my photo library?",
      "Browse the internet for tickets and book one", "Look up a plumber and then email my roommate",
      "Search for hiking boots then pay for a pair"
    ]) {
      assert.equal(m.conversation(request), "other", request);
      assert.equal(m.preferredSource(request), null, request);
    }
    for (const request of ["Search for my private key on Wikipedia", "Browse online for my phone number",
      "Look up my security code on the web", "Look up token: example-value on Bing News"]) {
      assert.equal(m.topic(request), "", request);
      assert.equal(m.preferredSource(request), null, request);
    }
  });
}

for (const [label, m] of [["source", rules], ["app", app]] as const) {
  test(label + " never skips the search to run the second half of a compound instruction", () => {
    const now = Date.UTC(2026,11,28);
    for (const [q, what] of [
      ["Look up travel advice then open Maps", "Maps"],
      ["Search online for the weather and open Safari", "Safari"],
      ["Could you browse the web for flights and book one?", "Safari"],
      ["Go online and check the itinerary then open Calendar", "Calendar"],
      ["Get me today's news on racing, then open Maps", "Maps"],
      ["Search for pens then pay for a box", "Safari"],
      ["Look up a dentist and then email my roommate", "Mail"]
    ] as const) {
      const plan = JSON.stringify({do: "open",what});
      assert.equal(m.holdCommand(q), null, "No changes to dictation preflight");
      const first = m.first(q, now, "UTC");
      assert.equal(first?.do, "say", q);
      const held = m.plan(plan, {said: ["Open " + what, q]}, now, "UTC");
      assert.equal(held.do, "say", q);
      if (held.do === "say") assert.match(held.text, /nothing/i);
      assert.equal(m.preferredSource(q), null, q);
    }
    assert.equal(m.conversation("What is a comic and book fair?"), "question");
    assert.equal(m.conversation("Search for art and book illustrations"), "lookup");
    assert.equal(m.conversation("Look up chat and email encryption"), "lookup");
    assert.equal(m.first("Open Maps", now, "UTC")?.do, "run");
  });
}

for (const [label, m] of [["source", rules], ["app", app]] as const) {
  test(label + " a declined lookup cannot suggest a query, source or device step", () => {
    const now = Date.UTC(2026,11,28);
    for (const q of [
      "Do not browse online for art", "Please don’t look it up on the internet", "Never search the web for a phrase",
      "Do not go online", "Don't check the web for that", "Do not browse the internet for my address",
      "Please don't look up Maps", "Never Google those names"
    ]) {
      assert.equal(m.conversation(q), "other", q);
      assert.equal(m.topic(q), "", q);
      assert.equal(m.preferredSource(q), null, q);
      assert.equal(m.first(q, now, "UTC")?.do, "say", q);
      assert.equal(m.plan('{"do":"open","what":"Maps"}',{said:["Open Maps",q]},now,"UTC").do, "say", q);
    }
    for (const q of ["Why don't search engines know everything?", "Explain the words never search the internet", "What does 'do not browse' mean?"]) {
      assert.equal(m.first(q, now, "UTC"), null, q);
      assert.equal(m.conversation(q), "question", q);
    }
    for (const q of ["Don't search the web. What is a royalty?", "Don't go online, just explain how a battery works."]) {
      assert.equal(m.first(q, now, "UTC"), null, q);
      assert.equal(m.preferredSource(q), null, q);
    }
  });
}

for (const [label, m] of [["source", rules], ["app", app]] as const) {
  test(label + " a lookup can include its purpose without swallowing the subject", () => {
    for (const [input, topic, service] of [
      ["Can you check the latest headlines for me about solar flares?", "solar flares", "news"],
      ["Please look online to find the current ETH value", "the current ETH value", "web"],
      ["Browse the Internet for me and find local makerspaces.", "local makerspaces", "web"],
      ["Search the web to see if there are museum tickets left", "if there are museum tickets left", "web"],
      ["Search Wikipedia for how to find a topic", "how to find a topic", "reference"],
      ["Look online to see whether a day pass is still available", "whether a day pass is still available", "web"]
    ] as const) {
      assert.equal(m.first(input, Date.UTC(2026,11,28), "UTC"), null, input);
      assert.equal(m.conversation(input), "lookup", input);
      assert.equal(m.preferredSource(input), service, input);
      assert.equal(m.topic(input), topic, input);
    }
    for (const input of ["Look online to buy coins", "Go online to post a draft", "Could you check my messages?"]) {
      assert.equal(m.conversation(input), "other", input);
      assert.equal(m.preferredSource(input), null, input);
    }
    assert.equal(m.first("Check the news about baseball then open Maps", Date.UTC(2026,11,28), "UTC")?.do, "say");
    assert.equal(m.topic("Look online to find my recovery phrase"), "");
  });
}

for (const [label, m] of [["source", rules], ["app", app]] as const) {
  test(label + " news as a general topic differs from a request for current headlines", () => {
    for (const q of ["Why does the news change people's opinions?", "Why do news stories often quote experts?"]) {
      assert.equal(m.first(q, Date.UTC(2026,11,28), "UTC"), null, q);
      assert.equal(m.conversation(q), "question", q);
    }
    for (const q of ["Why does the news mention bitcoin today?", "Why did the news change this morning?", "What are today's headlines?"]) {
      assert.equal(m.conversation(q), "lookup", q);
    }
  });
}
