// "There's a bunch of stuff in my account I've never done."
import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Wingman } from "../src/brain/wingman.ts";
import { startServer } from "../src/brain/server.ts";
import { openDb } from "../src/core/db.ts";
import { CHECKS } from "../src/evals/live.ts";
import { fromTest, purgeTests } from "../src/core/review.ts";
import { publishSite } from "../src/brain/sites.ts";

process.env.WINGMAN_QUIET = "1"; process.env.WINGMAN_TOKEN = "test-owner-token"; process.env.GH_BIN = "/nonexistent/gh";
for (const k of ["CLAUDE_CODE_OAUTH_TOKEN", "OPENROUTER_API_KEY", "ANTHROPIC_API_KEY"]) delete process.env[k];
const fresh = () => { const d = mkdtempSync(join(tmpdir(), "wm-")); return new Wingman({ dataDir: d, db: openDb(join(d, "w.db")) }); };
const count = (w: Wingman, t: string) => Number((w.db.prepare(`select count(*) n from ${t}`).get() as any).n);

test("an acceptance run leaves the owner's account exactly as it was", async () => {
  const w = fresh(), seen: any[] = [];
  await w.handle("remember that I like short answers");
  const before = { mem: count(w, "memory"), tasks: count(w, "tasks") };
  w.on(e => seen.push(e));
  await w.handle("remember I never want links in my X posts", { test: true });
  await w.handle("What's the weather in Lisbon right now?", { test: true });
  assert.deepEqual(seen, [], "the owner's devices hear nothing");
  assert.deepEqual(w.autopilot.open().needs, [], "no reminder reaches the owner");
  assert.ok(count(w, "tasks") > before.tasks);
  w.purgeTests();
  assert.deepEqual({ mem: count(w, "memory"), tasks: count(w, "tasks") }, before);
  assert.match(w.aboutMe(), /short answers/);
});

test("every live check sends only sentences the review screen recognizes", async () => {
  for (const c of CHECKS) await c.run(async t => { if (!/^(stop|resume)$/.test(t)) assert.ok(fromTest(t), t); return { ok: true, say: "", doneMs: 0, lane: "" }; }, async () => ({ paused: true })).catch(e => { if (e.code === "ERR_ASSERTION") throw e; });
  assert.ok(!fromTest("What's the weather in Denver right now?")); assert.ok(!fromTest("Make a one-page site")); assert.ok(!fromTest(""));
});

test("only the owner's words start a project", async () => {
  const w = fresh();
  const say = (text: string) => Number(w.db.prepare("insert into tasks(ts,lane,text) values(1,'quick',?)").run(text).lastInsertRowid);
  const may = (text: string) => (w as any).parentTask.run(say(text), () => w.mayCreateProject("me"));
  assert.equal(may("Draft one X post about TCG Speed Shipper"), false);
  assert.equal(may("Start a project to grow my shop"), true);
  assert.equal(w.mayCreateProject("shop"), false, "a background run never starts another one");
});

test("review finds old test leftovers and unasked projects; clearing can be undone", async () => {
  const w = fresh(), srv = startServer(w, 0); await new Promise(r => srv.once("listening", r));
  const api = async (p: string, b?: unknown) => (await fetch(`http://127.0.0.1:${(srv.address() as any).port}${p}`, { method: b ? "POST" : "GET", headers: { authorization: "Bearer test-owner-token" }, body: b ? JSON.stringify(b) : undefined })).json() as any;
  // As the live account looks today: rows from before labels existed.
  const old = (text: string, ref: string | null) => w.db.prepare("insert into tasks(ts,lane,text,ok,reply,client_ref) values(?,'quick',?,1,'x',?)").run(Date.now(), text, ref);
  old("What's the weather in Lisbon right now?", null); old("Open my calendar", "ipad-1"); old("hello", null);
  w.autopilot.upsert({ slug: "tcg-seller-growth", name: "TCG seller growth", goal: "Grow", metric: "sellers" }); w.db.exec("update projects set origin=null");
  await w.handle("new project Garden: grow tomatoes");
  await w.memory.add("semantic", "I never want links in my X posts"); await w.memory.add("semantic", "My timezone is Pacific");
  w.autopilot.report("needs", "Approve: tool.Write"); w.autopilot.report("needs", "Pick a photo for the page");
  publishSite(w.dataDir, "Good Boy Walks", { html: "<p>hi</p>" });

  const groups = await api("/v1/review"), items = groups.flatMap((g: any) => g.items);
  const pick = items.filter((i: any) => i.suggested).map((i: any) => i.title).sort();
  assert.deepEqual(pick, ["Approve: tool.Write", "I never want links in my X posts", "TCG seller growth", "What's the weather in Lisbon right now?", "good-boy-walks"].sort());
  assert.ok(!items.some((i: any) => /Pacific|calendar/.test(i.title)), "the owner's own things are not listed");
  assert.ok(items.some((i: any) => i.title === "Garden" && /You asked/.test(i.detail)));

  const all = () => JSON.stringify(["projects", "jobs", "reports", "memory", "tasks"].map(t => (w.db.prepare(`select * from ${t} order by id`).all() as any[]).map(r => ({ ...r, vec: r.vec && Buffer.from(r.vec).toString("hex") }))));
  const before = all();
  const r = await api("/v1/review/clear", { items: items.filter((i: any) => i.suggested).map(({ kind, id }: any) => ({ kind, id })) });
  assert.equal(r.cleared, 5); assert.equal(w.autopilot.get("tcg-seller-growth"), null);
  assert.ok(!w.jobs.list().some(j => j.project === "tcg-seller-growth"), "its daily run ended too");
  assert.ok(!existsSync(join(w.dataDir, "sites", "good-boy-walks")));
  assert.equal((await api("/v1/review")).flatMap((g: any) => g.items).filter((i: any) => i.suggested).length, 0);
  await api("/v1/review/undo", { batch: r.batch });
  assert.equal(all(), before); assert.ok(existsSync(join(w.dataDir, "sites", "good-boy-walks", "index.html")));
  assert.equal(purgeTests({ db: w.db, dataDir: w.dataDir, sites: [] }), 0, "automatic cleanup never touches unlabelled rows");
  assert.deepEqual((await api("/v1/tasks")).map((t: any) => t.from).sort(), ["elsewhere", "test", "you", "you"]);
  srv.closeAllConnections(); srv.close();
});
