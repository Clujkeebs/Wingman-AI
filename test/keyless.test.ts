import { test } from "node:test";
import assert from "node:assert/strict";
import { transcribeProvider } from "../src/brain/transcribe.js";
import { describeTool } from "../src/brain/agent.js";
import { openDb } from "../src/core/db.js";
import { accessToken, signedIn, signOut } from "../src/core/oauth.js";

test("transcription needs no key: the brain runs Whisper itself", () => {
  const keep = { o: process.env.OPENAI_API_KEY, d: process.env.DEEPGRAM_API_KEY, e: process.env.ELEVENLABS_API_KEY, s: process.env.WINGMAN_STT };
  delete process.env.OPENAI_API_KEY; delete process.env.DEEPGRAM_API_KEY; delete process.env.ELEVENLABS_API_KEY; delete process.env.WINGMAN_STT;
  try { assert.equal(transcribeProvider(), "local"); process.env.WINGMAN_STT = "off"; assert.equal(transcribeProvider(), undefined); }
  finally { for (const [k, v] of [["OPENAI_API_KEY", keep.o], ["DEEPGRAM_API_KEY", keep.d], ["ELEVENLABS_API_KEY", keep.e], ["WINGMAN_STT", keep.s]] as const) { if (v === undefined) delete process.env[k]; else process.env[k] = v; } }
});

test("steps read as plain language, never raw commands", () => {
  assert.equal(describeTool("Bash", { command: "for u in https://a; do curl $u; done", description: "Check which sites respond" }), "Check which sites respond");
  assert.equal(describeTool("Bash", { command: "rm -rf x" }), "Running a check");
  assert.equal(describeTool("WebFetch", { url: "https://tactmcp.com/docs" }), "Opening tactmcp.com");
  assert.equal(describeTool("mcp__wingman__recall", { query: "products" }), "Recall: products");
});

test("signed-in tokens are stored per server and removed on sign-out", () => {
  const db = openDb(":memory:");
  db.prepare("insert into kv(k,v) values(?,?)").run("oauth:tact", JSON.stringify({ url: "https://x/mcp", tokens: { access_token: "a1", token_type: "Bearer" } }));
  assert.equal(accessToken(db, "tact"), "a1");
  assert.deepEqual(signedIn(db), ["tact"]);
  signOut(db, "tact");
  assert.equal(accessToken(db, "tact"), undefined);
});

test("Tact works built in, with nothing to sign in to, and carries lessons forward", async () => {
  const { openDb } = await import("../src/core/db.js");
  const { Tact } = await import("../src/core/tact.js");
  const t = new Tact(undefined, () => undefined, true, openDb(":memory:"));
  assert.equal((await t.ping()).ok, true);
  assert.equal(t.mcpConfig(), null);
  const a = await t.start("deploy the brain", "wingman", "quick");
  assert.match(a.run ?? "", /^local:/);
  await t.finish(a.run, { outcome: "done", summary: "ok", problems: [{ what: "build broke", fix: "skip cuda" }] });
  const b = await t.start("deploy the brain again", "wingman", "quick");
  assert.ok(b.rules?.some(r => r.includes("skip cuda")));
});
