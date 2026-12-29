import {test} from "node:test";
import {readFileSync} from "node:fs";
import assert from "node:assert/strict";
import {runInNewContext} from "node:vm";
import * as source from "../src/core/mini.ts";
const app = runInNewContext(readFileSync("ios/Wingman/Local/mini.js","utf8") + ";Mini") as typeof source;
for (const [label,m] of [["source",source],["app",app]] as const) {
  test(label + " small local scorer chooses search defaults only",()=>{
    assert.equal(m.preferredSource("How do tornadoes work?"),"reference");
    assert.equal(m.preferredSource("What's the latest news about mice?"),"news");
    assert.equal(m.preferredSource("What is the price of gold?"),"web");
    assert.equal(m.preferredSource("Where do I start?"),null);
  });
  test(label + " no suggestion for secrets, commands, account work or incomplete input", ()=>{
    for (const text of ["", "Go", "Stop", "Yes", "Open Safari", "Check my calendar", "Delete photos",
      "What’s my verification code 123456?", "What is the weather in ".repeat(60), "Can you send me today's headlines?",
      "What's the latest news about someone@example.invalid?", "Remind me to check today's price"]) {
      assert.equal(m.preferredSource(text),null,text);
    }
  });
}
