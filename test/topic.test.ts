import { test } from "node:test";
import assert from "node:assert/strict";
import { openDb } from "../src/core/db.ts";
import { Lessons } from "../src/core/lessons.ts";
import { relatedHistory } from "../src/core/context.ts";

test("an old example and an assistant's own tangent do not become the next task", () => {
  const l = new Lessons(openDb(":memory:"));
  l.add(0,"Build a site for bass lessons", "Please make me a website for bass lessons");
  assert.equal(l.examples(0,"Please make me a website for my cafe"), "");
  assert.match(l.examples(0,"New bass lessons"), /bass/);
  const turns = [
    { role: "user" as const, text: "Make me a website for bass lessons", ts: 1 },
    { role: "assistant" as const, text: "Try a page with a calendar", ts: 2 }
  ];
  assert.equal(relatedHistory(turns,"Show my calendar tomorrow").length, 0);
  assert.deepEqual(relatedHistory(turns,"Make it shorter"), turns);
  const next = [...turns, { role: "user" as const, text: "Draft a cafe menu", ts: 3 }, { role: "assistant" as const, text: "Espresso", ts: 4 }];
  assert.deepEqual(relatedHistory(next, "What about tea?"), next.slice(2));
});

test("a brief response follows an assistant question, not an unrelated old user question", () => {
  const turns = [
    { role: "user" as const, text: "Can I take bass lessons?", ts: 1 },
    { role: "assistant" as const, text: "Yes.", ts: 2 }
  ];
  assert.deepEqual(relatedHistory(turns, "Open Safari"), []);
  turns[1].text = "Which day?";
  assert.deepEqual(relatedHistory(turns, "Tuesday"), turns);
  assert.deepEqual(relatedHistory(turns, "Hello"), []);
});

test("project membership alone does not revive a past problem or its fix", async () => {
  const { Tact } = await import("../src/core/tact.ts");
  const t = new Tact(undefined, () => undefined, true, openDb(":memory:"));
  const r = await t.start("Build a site for bass lessons", "wingman", "general");
  await t.finish(r.run, { outcome: "failed", summary: "Unfinished", problems: [{ what: "bass lesson", fix: "check the amplifier" }] });
  assert.deepEqual(t.lessons("Build a site for my cafe", "wingman"), []);
  assert.match(t.lessons("Schedule bass lessons", "wingman").join(" "), /amplifier/);
});
