import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {runInNewContext} from "node:vm";
import {test} from "node:test";
import * as rules from "../src/core/mini.ts";

const app = runInNewContext(readFileSync("ios/Wingman/Local/mini.js","utf8") + ";Mini") as typeof rules;
const now = Date.UTC(2026,11,28);

for (const [label,m] of [["source",rules],["app",app]] as const) {
  const decide = (said: string, what: string) => m.judge(JSON.stringify({do:"open",what}),
    [{text:'{"do":"',sure:0},{text:"open",sure:-0.001},{text:'","what":"'+what+'"}',sure:0}],
    {said:["Open "+what,said]},now,"UTC");

  test(label+" local discovery cannot skip the search and perform the last part alone", () => {
    for (const [q,what] of [
      ["Find a camera then buy it online","Safari"],
      ["Find a print shop online and open Maps","Maps"],
      ["Find a watch online then email me the link.","Mail"],
      ["Find me a hotel under $180 then open Safari","Safari"],
      ["Show me bus tickets to Pine and launch Maps","Maps"],
      ["Find official docs about clocks then send me the best one","Mail"],
      ["Check online for parking. Open Maps.","Maps"],
      ["Look up ferry tickets and purchase one","Safari"],
      ["Find flights to Oak, then book a seat","Safari"],
      ["Check the web for ice rinks and afterwards open Maps","Maps"],
      ["Compare hotel prices in Pine and reserve a room","Calendar"],
      ["Search for “cats and dogs” then open Music","Music"]
    ] as const) {
      assert.equal(m.holdCommand(q),null,q);
      const first=m.first(q,now,"UTC");
      assert.equal(first?.do,"say",q);
      if (first?.do==="say") assert.match(first.text,/Nothing ran/,q);
      assert.deepEqual(decide(q,what),first,q);
      assert.equal(m.conversation(q),"other",q);
      assert.equal(m.preferredSource(q),null,q);
      assert.equal(m.topic(q),"",q);
    }
  });
  test(label+" a quoted command is a query, not a tool instruction", () => {
    for (const q of ['Search for "buy and sell art"',"Look up “press return and open Maps”",
      "Search for maps and open source datasets","Look up chat and email encryption",
      "Search for art and book illustrations","Look up weather on Wikipedia"]) {
      assert.equal(m.first(q,now,"UTC"),null,q);
      assert.equal(m.conversation(q),"lookup",q);
      assert.ok(m.topic(q),q);
      assert.notEqual(decide(q,"Maps").do,"run",q);
    }
    assert.equal(decide("Open Maps","Maps").do,"run");
    assert.equal(m.first("Open Music",now,"UTC")?.do,"run");
  });
  test(label+" search alone offers the named public route and leaves device reads alone", () => {
    const q="Find a watch online";
    assert.equal(m.first(q,now,"UTC"),null);
    assert.equal(m.conversation(q),"lookup");
    assert.equal(m.topic(q),"a watch");
    assert.equal(m.preferredSource(q),"web");
    assert.notEqual(decide(q,"Mail").do,"run");
    for (const blocked of ["Find my files online","Find my booking online","Find that online","Find my account on the web"]) {
      assert.notEqual(m.conversation(blocked),"lookup",blocked);
    }
    assert.equal(m.plan('{"do":"events","when":"today"}',{said:["what do I have today"]},now,"UTC").do,"run");
  });
  test(label+" withdrawal still takes precedence over a mixed lookup", () => {
    const q="Search the web for dog parks, then open Maps. Actually stop.";
    const first=m.first(q,now,"UTC");
    assert.equal(first?.do,"say");
    if (first?.do==="say") assert.doesNotMatch(first.text,/search first/);
    assert.equal(m.topic(q),"");
    assert.deepEqual(decide(q,"Maps"),first);
  });
}
