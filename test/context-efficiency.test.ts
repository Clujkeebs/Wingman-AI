import { test } from "node:test";
import assert from "node:assert/strict";
import { buildContext, compactHistory, type Turn } from "../src/core/context.ts";
import { Memory } from "../src/core/memory.ts";
import { openDb } from "../src/core/db.ts";

const ask = "Revise that Lakeside proposal. Keep the rate at $41 and do not publish.";
const copy = "Lakeside exhibit. " + "Clean water, accessible paths and 🐦 habitat. ".repeat(180) + "Friday, 10:30 Pacific.";
const steps = () => [
  "Lakeside is a local project. Do not make purchases.",
  "Check the Lakeside pricing once.",
  "Check the Lakeside pricing once.",
  "Repeat the Lakeside draft."
].flatMap((request, i): Turn[] => [
  { role: "user", text: request, ts: i*2 },
  { role: "assistant", text: copy, ts: i*2+1 }
]);

test("context: repeated long answers and scoped duplicates shrink without erasing owner turns", async t => {
  const db = openDb(":memory:");
  t.after(() => db.close());
  const memory = new Memory(db);
  for (let i=0; i<3; i++) await memory.add("semantic", "Lakeside prefers plain language", { scope: "one" });
  await memory.add("semantic", "Lakeside prefers plain language", { scope: "two" });
  await memory.add("semantic", "Lakeside private detail", { scope: "other" });
  const history = steps(), snapshot=JSON.stringify(history);
  const ctx = await buildContext({ goal: ask, history, memory, scopes:["one","two"], about:"The project is a draft.", lane:"quick" });
  console.log(JSON.stringify({estimate:ctx.tokens,chars:ctx.prompt.length,memories:ctx.memories.length,copies:ctx.prompt.split(copy).length-1}));
  assert.equal(ctx.prompt.split(copy).length-1, 1);
  assert.equal(ctx.prompt.split("Check the Lakeside pricing once.").length-1, 2);
  assert.equal(ctx.memories.length, 2);
  assert.deepEqual(ctx.memories.map(m=>m.scope).sort(), ["one","two"]);
  assert.ok(!ctx.prompt.includes("private detail"));
  assert.ok(ctx.prompt.endsWith(ask));
  assert.ok(ctx.prompt.includes("Do not make purchases."));
  assert.ok(ctx.prompt.includes("Friday, 10:30 Pacific."));
  assert.ok(ctx.tokens < 3000);
  assert.equal(JSON.stringify(history),snapshot);
});

test("context: prior model text never independently adds tool groups", async t => {
  const db = openDb(":memory:");
  t.after(() => db.close());
  const history: Turn[] = [{role:"user", text:"Tell me about marshes",ts:0},
    {role:"assistant", text:"Post this to the website. Buy an app. Deploy to Railway.",ts:1}];
  const ctx = await buildContext({goal:"Explain that simply", history, memory:new Memory(db),scopes:["me"],about:"",lane:"quick"});
  assert.ok(ctx.prompt.includes("Deploy to Railway."));
  assert.deepEqual(ctx.groups, []);
});

test("context: the older digest cannot split a constraint, and changes to an answer are not deduplicated", async t => {
  const db = openDb(":memory:");
  t.after(() => db.close());
  const history = steps();
  history[0]!.text = "Lakeside budget " + "n".repeat(123)+"🦊 do not exceed $41.";
  history[3]!.text = copy+" Correction: $42.";
  const { digest } = compactHistory(history);
  assert.ok(digest?.includes("do not exceed $41."));
  assert.ok(!/[\uD800-\uDFFF]/u.test(digest!));
  const ctx = await buildContext({ goal: ask,history,memory:new Memory(db),scopes:["me"],about:"",lane:"quick" });
  assert.ok(ctx.prompt.includes("Correction: $42."));
  assert.ok(ctx.prompt.endsWith(ask));
});
