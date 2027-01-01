import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import * as source from "../src/core/mini.ts";

const bundled = runInNewContext(readFileSync("ios/Wingman/Local/mini.js","utf8")+";Mini") as typeof source;
const now = Date.UTC(2026,11,28);
for (const [name,m] of [["source",source],["app",bundled]] as const) {
  test(name+" connectivity questions reach local help without guessing a query",()=>{
    for(const text of ["Are you able to look stuff up online?", "Do you have a browser?",
      "Why can't you connect to the internet?", "Can you use Google Search?",
      "Can you get on the web?", "Can Wingman browse websites?", "Is your web search working?",
      "Are you offline right now?"]){
      assert.equal(m.first(text,now,"UTC"),null,text);
      assert.equal(m.conversation(text),"access",text);
      assert.equal(m.topic(text),"",text);
      assert.equal(m.preferredSource(text),null,text);
    }
    for (const text of ["Can you search the web for skating tips?", "Tell me about web search",
        "How do I connect to the internet?", "Are you online and can you send this?",
        "Can you use Google Search to buy stamps?", "Open a browser"]){
      assert.notEqual(m.conversation(text),"access",text);
    }
  });
  test(name+" an offline correction survives review, while a subject about offline tools remains searchable",()=>{
    for (const text of ["Look up sources on cycling. No, keep it offline.",
      "Google camera lenses, but stay offline.", "Don't go online. Use your own knowledge.",
      "Explain the tide, without going online.", "Keep this answer offline, please."]){
      assert.ok(m.declinesLookup(text),text);
      assert.equal(m.topic(text),"",text);
      assert.equal(m.preferredSource(text),null,text);
      assert.notEqual(m.conversation(text),"lookup",text);
      assert.notEqual(m.first(text,now,"UTC")?.do,"run",text);
    }
    for(const text of ["Search for offline maps", "Search online for an offline backup guide",
      "Can you look up offline games for the train?"]){
      assert.equal(m.declinesLookup(text),false,text);
      assert.equal(m.conversation(text),"lookup",text);
      assert.ok(m.topic(text),text);
    }
  });
  test(name+" account records stay out of original and edited public search terms",()=>{
    for(const text of ["Find my current loyalty points balance", "Look up my last order of coffee beans online",
      "Look for the latest file in my Downloads folder", "Search for the website on my bank statement",
      "our bank statement", "my recent orders", "my Downloads folder"]){
      assert.ok(m.privateTerms(text),text);
      assert.equal(m.topic(text),"",text);
      assert.equal(m.preferredSource(text),null,text);
    }
    for(const text of ["What is a bank statement?", "Search for online order forms", "Look up a balance sheet example"]){
      assert.equal(m.privateTerms(text),false,text);
      assert.ok(m.topic(text),text);
    }
  });
  test(name+" a separate download or reminder must not be bundled into search terms",()=>{
    for(const text of ["Search for music and download a playlist", "Look up the game schedule and create a reminder",
      "Check the web for the date, then make a reminder", "Browse Bing News for cycling and download the report"]){
      assert.equal(m.first(text,now,"UTC")?.do,"say",text);
      assert.equal(m.conversation(text),"other",text);
      assert.equal(m.preferredSource(text),null,text);
      assert.equal(m.topic(text),"",text);
    }
    for(const text of ["Search for upload and download speeds", "Search for tools to create a reminder",
        "Look up “choose and download a playlist”", "Search for guide books and print editions"]){
      assert.equal(m.first(text,now,"UTC"),null,text);
      assert.equal(m.conversation(text),"lookup",text);
      assert.ok(m.topic(text),text);
    }
  });
}

for(const [name,m] of [["source",source],["app",bundled]] as const){
  test(name+" answers connectivity questions without starting a news or reference query",()=>{
    for (const text of [
      "Are you currently offline?", "Do you have a connection to the internet?",
      "Why isn’t your web search working?", "Is Winglet 2 connected to the internet?",
      "Can Wingman use Wi-Fi?", "Are you currently connected to the web?",
      "Are you online at the moment?", "Does this app support web search?"
    ]){
      assert.equal(m.codeRequest(text)||null,null,text);
      assert.equal(m.first(text,now,"UTC"),null,text);
      assert.equal(m.conversation(text),"access",text);
      assert.equal(m.preferredSource(text),null,text);
      assert.equal(m.topic(text),"",text);
    }
    for (const text of [
      "Does your app support voice messages?", "Do you have a photo of the beach?",
      "Is the Wi-Fi working at the hotel?", "Is my internet broken?", "Explain offline-first storage.",
      "Can you connect to my work computer?", "Are you online and can you post the file?",
      "Can you search the web for beginner cello classes?"
    ]) assert.notEqual(m.conversation(text),"access",text);
    assert.equal(m.preferredSource("Can you search the web for beginner cello classes?"),"web");
    assert.equal(m.topic("Can you search the web for beginner cello classes?"),"beginner cello classes");
  });
  test(name+" retains an explicit no-network correction without prefilling a search",()=>{
    for (const text of [
      "Find ticket prices, except please don’t access the internet.",
      "Search for a timetable but only use information you already know.",
      "Search the web for nutmeg recipes, but don't actually search online.",
      "Find a book on whales, except please don't look anything up.",
      "Is the ferry cheap? Answer without checking the web.",
      "Search for kitchen scales. Wait, don't connect to the internet.",
      "Do not use Wi-Fi. Explain the water cycle.",
      "What is a magpie? Answer from what you already know."
    ]){
      assert.equal(m.declinesLookup(text),true,text);
      assert.equal(m.topic(text),"",text);
      assert.equal(m.preferredSource(text),null,text);
      assert.notEqual(m.first(text,now,"UTC")?.do,"run",text);
      assert.notEqual(m.conversation(text),"lookup",text);
    }
    for (const [text,words] of [
      ["Search the web for recipes from an offline cookbook","recipes from an offline cookbook"],
      ["Search the web for tips on how to stay offline","tips on how to stay offline"],
      ["Search Wikipedia for wireless networks","wireless networks"]
    ] as const){
      assert.equal(m.declinesLookup(text),false,text);
      assert.equal(m.conversation(text),"lookup",text);
      assert.equal(m.topic(text),words,text);
    }
  });
}
