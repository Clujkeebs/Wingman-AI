// "What can you do?" answers with things that work for this owner now.
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { openDb } from "../src/core/db.ts";
import { route } from "../src/core/router.ts";
import { offers } from "../src/brain/offers.ts";
import { Wingman } from "../src/brain/wingman.ts";

process.env.WINGMAN_QUIET = "1"; process.env.WINGMAN_WARM = "0"; process.env.WINGMAN_TZ = "America/New_York";
for (const k of ["CLAUDE_CODE_OAUTH_TOKEN", "WINGMAN_CLAUDE_LOGIN", "OPENROUTER_API_KEY", "ANTHROPIC_API_KEY", "TACT_MCP_TOKEN", "WINGMAN_CODEX", "GITHUB_TOKEN", "GH_TOKEN"]) delete process.env[k];

test("the question itself, and not one that goes on", () => {
  for (const s of ["What can you do?", "Hey Wingman, what can I say?", "help", "show me what you can do", "what else can you do for me"]) assert.equal(route(s, {}).lane, "offers", s);
  for (const s of ["what can you do about my rent", "help me write a letter to my landlord", "what can I do in Boston", "can you help Sam"]) assert.notEqual(route(s, {}).lane, "offers", s);
});

test("nothing is offered that would end in 'connect this first', and helpers and apps go by their names", async () => {
  const dir = mkdtempSync(join(tmpdir(), "wm-offer-")), w = new Wingman({ dataDir: dir, db: openDb(join(dir, "w.db")) }), said = () => offers(w).map(o => o.say).join("\n");
  assert.doesNotMatch(said(), /ask all my AIs|texts with Matt|Build me a page|Who is waiting/i); assert.match(said(), /Connect my Gmail/);
  w.agents.create({ name: "Scout", role: "watches prices" }); w.minis.save({ title: "Runs", icon: "figure.run", color: "green", one: "run", fields: [{ key: "km", label: "Miles", type: "number" }], show: { title: "km" }, totals: [] });
  w.mail.box = () => ({}) as any; w.db.prepare("insert into ais(preset,name,url,model,key) values('openai','OpenAI','https://api.openai.com/v1','m','k'),('gemini','Gemini','https://x.example','m','k')").run();
  assert.match(said(), /What did Scout find\?/); assert.match(said(), /Add something to Runs/); assert.match(said(), /Who is waiting for an answer\?/); assert.match(said(), /Ask all my AIs/); assert.doesNotMatch(said(), /Connect my Gmail/);
  const events: any[] = []; w.on((e: any) => events.push(e)); const r = await w.handle("what can you do?"); assert.ok(r.ok); assert.match(r.say, /Tap one to try it/);
  const card = events.find(e => e.type === "card").card; assert.equal(card.kind, "try"); assert.ok(card.items.length >= 5 && card.items.length <= 6);
});
