// "Delete all of these": one yes counts for the rest of that request, and only for small things of the same kind.
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Wingman, type WingmanEvent } from "../src/brain/wingman.ts";
import { toolEffects, wantsMany } from "../src/core/effects.ts";
import { openDb } from "../src/core/db.ts";

process.env.WINGMAN_QUIET = "1"; process.env.WINGMAN_WARM = "0";
for (const k of ["CLAUDE_CODE_OAUTH_TOKEN", "OPENROUTER_API_KEY", "ANTHROPIC_API_KEY", "TACT_MCP_TOKEN"]) delete process.env[k];
const many = (said: string, tool = "mcp__gmail__delete_message") => wantsMany(toolEffects(tool, {}), [said]);

test("which words ask for many, and which things are never one yes", () => {
  for (const s of ["delete all of these", "delete these newsletters", "delete the 14 mails from LinkedIn", "trash every message from the shop", "delete both of them"]) assert.ok(many(s), s);
  for (const s of ["delete it", "delete the mail from Sam", "delete my whole account", "delete all of them forever", "delete everything", "delete all my projects and the database", "read all of these"]) assert.ok(!many(s), s);
  for (const t of ["mcp__railway__delete_service", "mcp__supabase__delete_project", "mcp__github__delete_branch", "mcp__stripe__delete_customer", "Bash"]) assert.ok(!wantsMany(toolEffects(t, { command: "rm -rf ~/x" }), ["delete all of these"]), t);
  assert.ok(!wantsMany(toolEffects("mcp__gmail__send_message", {}), ["send all of these"]), "what goes out to people is not a batch");
});

test("asked once, then the rest goes through; another request, a no, and suspicious text ask again", async () => {
  const d = mkdtempSync(join(tmpdir(), "wb-")), w: any = new Wingman({ dataDir: d, db: openDb(join(d, "w.db")) }), asked: string[] = []; let yes = true;
  w.on((e: WingmanEvent) => { if (e.type === "confirm") { asked.push(e.text); setImmediate(() => w.answerConfirm(e.id, yes)); } });
  const say = (text: string) => Number(w.db.prepare("insert into tasks(ts,lane,text) values(?,'quick',?)").run(Date.now(), text).lastInsertRowid);
  const go = (job: number, id: string, taint = { on: false }) => w.parentTask.run(job, () => w.gateTool("mcp__gmail__delete_message", { id }, "me", taint)) as Promise<{ allow: boolean }>;
  const job = say("delete all of these newsletters"); assert.ok((await go(job, "1")).allow); assert.equal(asked.length, 1); assert.match(asked[0]!, /and the others the same way\?$/);
  for (const id of ["2", "3", "4"]) assert.ok((await go(job, id)).allow); assert.equal(asked.length, 1);
  await go(job, "5", { on: true }); assert.equal(asked.length, 2, "something suspicious was read meanwhile"); assert.doesNotMatch(asked[1]!, /others/);
  assert.ok((await w.parentTask.run(job, () => w.gateTool("mcp__gmail__send_message", { to: "x@example.com" }, "me", { on: false }))).allow); assert.equal(asked.length, 3, "sending is not deleting");
  yes = false; const next = say("delete these mails too"); assert.equal((await go(next, "6")).allow, false); assert.equal(asked.length, 4); assert.equal((await go(next, "7")).allow, false); assert.equal(asked.length, 5, "a no is not a yes for the rest");
});
