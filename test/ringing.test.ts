// What may ring: news that is put away unread four times stops ringing by itself, says so once, and comes back when asked for.
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Wingman } from "../src/brain/wingman.ts";
import { startServer } from "../src/brain/server.ts";
import { aboutOf } from "../src/core/notices.ts";
import { openDb } from "../src/core/db.ts";

process.env.WINGMAN_QUIET = "1"; process.env.WINGMAN_TOKEN = "owner"; process.env.WINGMAN_WARM = "0"; process.env.WINGMAN_TZ = "America/New_York";
for (const k of ["CLAUDE_CODE_OAUTH_TOKEN", "OPENROUTER_API_KEY", "ANTHROPIC_API_KEY", "TACT_MCP_TOKEN"]) delete process.env[k];

test("four put away unread, and that sort is only there to read; questions and trouble still ring", async () => {
  const d = mkdtempSync(join(tmpdir(), "wr-")), w: any = new Wingman({ dataDir: d, db: openDb(join(d, "w.db")) }); w.startAgent = () => {}; w.notices.setQuiet("off");
  const a = w.makeAgent({ name: "Scout", role: "prices" }), rang: string[] = []; w.notices.out = (n: any) => rang.push(n.title);
  const news = (title: string, o: object = {}) => { w.notices.lastBuzz = 0; return w.notices.add({ kind: "done", title, agent: a.slug, key: `agent:scout:${title}`, ...o }) as number; };
  const s = await startServer(w, 0), base = `http://127.0.0.1:${(s.address() as any).port}`, h = { authorization: "Bearer owner" }, did = (id: number, how: string) => fetch(`${base}/v1/notices/${id}/${how}`, { method: "POST", headers: h });
  try {
    await did(news("one"), "dismissed"); await did(news("two"), "opened"); for (const t of ["three", "four", "five"]) await did(news(t), "dismissed"); assert.deepEqual(w.notices.hushed(), [], "one of the last four was opened");
    await did(news("six"), "dismissed"); assert.deepEqual(w.notices.hushed(), ["scout"]); assert.equal(rang.length, 6);
    const told = w.notices.list()[0]!; assert.match(told.title, /Scout doesn’t ring any more/); assert.match(told.body, /ring for Scout/); assert.equal(rang.length, 6, "and that is not rung either");
    news("seven"); assert.equal(rang.length, 6); assert.equal(w.notices.list()[0]!.title, "seven", "still there to read"); news("Which one?", { kind: "needs" }); news("It broke", { kind: "problem" }); assert.deepEqual(rang.slice(6), ["Which one?", "It broke"]);
    assert.match(w.ringFor("scout", true), /rings again/); news("eight"); assert.equal(rang.at(-1), "eight"); for (const t of ["a", "b", "c", "d", "e"]) await did(news(t), "dismissed"); assert.deepEqual(w.notices.hushed(), [], "what the owner switched on stays on");
    assert.match(w.ringFor("my mail", false), /stays silent/); assert.deepEqual(w.notices.hushed(), ["mail"]); assert.throws(() => w.ringFor("Bob", false), /no agent/);
    assert.equal((await fetch(`${base}/v1/notices/1/dismissed`, { method: "POST" })).status, 401);
  } finally { s.close(); }
});

test("a rule the owner silenced is silent although it tells at once; what was opened somewhere counts as read; an offer stays until it is answered", () => {
  const d = mkdtempSync(join(tmpdir(), "wr2-")), w: any = new Wingman({ dataDir: d, db: openDb(join(d, "w.db")) }), rang: string[] = []; w.notices.setQuiet("off"); w.notices.out = (n: any) => rang.push(n.title);
  const rule = () => w.notices.add({ kind: "done", title: "Landlord writes", key: `when:3:${Math.random()}`, urgent: true }); rule(); assert.equal(rang.length, 1); w.notices.setRings("when:3", false); rule(); assert.equal(rang.length, 1);
  for (let i = 0; i < 4; i++) { const id = w.notices.add({ kind: "done", title: `n${i}`, agent: "scout", key: `agent:scout:${i}` }); w.noticeDid(id, "opened"); w.noticeDid(id, "dismissed"); } assert.deepEqual(w.notices.hushed(), ["when:3"]);
  const idea = w.notices.add({ kind: "idea", title: "Take the earlier train?", key: "idea:1" }); w.noticeDid(idea, "opened"); assert.equal(!!w.notices.get(idea).seen, false); w.noticeDid(idea, "dismissed"); assert.equal(!!w.notices.get(idea).seen, true);
});

test("what a piece of news is about", () => {
  assert.equal(aboutOf({ agent: "scout", key: "agent:scout:1" }), "scout"); assert.equal(aboutOf({ key: "mail" }), "mail"); assert.equal(aboutOf({ key: "when:3:99:x" }), "when:3"); assert.equal(aboutOf({ key: "app:12" }), "app"); assert.equal(aboutOf({}), "");
});

test("at night news waits for someone who sleeps, and reaches someone who just asked for it", async () => {
  const d = mkdtempSync(join(tmpdir(), "wr3-")), w: any = new Wingman({ dataDir: d, db: openDb(join(d, "w.db")) }), rang: string[] = []; w.startAgent = () => {}; w.notices.out = (n: any) => rang.push(n.title); w.notices.night = () => true;
  const news = (title: string) => { w.notices.lastBuzz = 0; w.notices.add({ kind: "done", title, agent: "scout", key: `agent:scout:${title}` }); };
  news("while asleep"); assert.deepEqual(rang, [], "nobody is up");
  w.makeAgent({ name: "Scout", role: "prices" }, "Look now."); news("Scout is done"); assert.deepEqual(rang, ["2 updates"], "they asked for it a moment ago, and hear what waited too");
  await w.handle("good night", { source: "voice" }).catch(() => {}); news("later"); assert.equal(rang.length, 1, "they went to bed");
});

test("news that comes after the last was read rings again, whatever it is about; what is said once stays said once", () => {
  const d = mkdtempSync(join(tmpdir(), "wr3-")), w: any = new Wingman({ dataDir: d, db: openDb(join(d, "w.db")) }), rang: string[] = []; w.notices.setQuiet("off"); w.notices.out = (n: any) => rang.push(n.title); let at = Date.UTC(2026, 11, 1, 14); w.notices.now = () => at; const later = (h: number) => { at += h * 3_600_000; }, read = () => w.notices.see();
  w.online.list = () => [{ slug: "sale", name: "Bake sale", by: null }]; const order = () => { w.online.fresh.clear(); w.online.tell("sale", "orders"); }; order(); order(); assert.equal(rang.length, 1, "not twice while nobody has looked"); read(); later(3); order(); assert.equal(rang.length, 2, "an order after they looked is news"); assert.equal(w.notices.unseen(), 1); later(3); order(); assert.equal(rang.length, 2); read();
  for (const n of [{ kind: "done", title: "Your reply to Dana is ready", key: "mail" }, { kind: "problem", title: "Scout stopped", key: "agent:scout:stopped", agent: "scout" }]) { later(1); w.notices.add(n); read(); later(2); w.notices.add(n); assert.equal(w.notices.unseen(), 1, n.title); read(); }
  // An AI of theirs that is down is said once in half a day, an offer too, and a new name on the list doesn't ring each time.
  const n = rang.length; for (const x of [{ kind: "problem", title: "Groq isn't working", key: "ai:3", once: true }, { kind: "idea", title: "Take the earlier train?", key: "idea:train" }]) { later(1); w.notices.add(x); read(); later(2); w.notices.add(x); assert.equal(w.notices.unseen(), 0, x.title); } assert.equal(rang.length, n + 2); later(1); w.early.count = () => 1; w.wantsIn(); read(); later(1); w.wantsIn(); assert.equal(w.notices.unseen(), 0);
});
