import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync, mkdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { publishSite, siteFile, SITE_CSP } from "../src/brain/sites.js";
import { route } from "../src/core/router.js";

test("big requests reach Claude, which decides; only an explicit ask goes to Autopilot", () => {
  assert.equal(route("make a one-page site for my bass lessons and put it online").lane, "quick");
  assert.equal(route("build a landing page for halflight store and deploy it").lane, "quick");
  assert.equal(route("put it on autopilot: grow tact").lane, "autopilot");
});

test("the brain hosts a site from one call, sandboxed and inside its folder", async () => {
  const d = mkdtempSync(join(tmpdir(), "wm-sites-"));
  assert.equal(await publishSite(d, "Bass Lessons!", { html: "<h1>Bass</h1>" }), 1);
  const f = siteFile(d, "/s/bass-lessons/");
  assert.ok(f && /text\/html/.test(f.type));
  assert.equal(siteFile(d, "/s/bass-lessons/../../etc/passwd"), null);
  assert.equal(siteFile(d, "/s/bass-lessons/%2e%2e/%2e%2e/x"), null);
  const src = join(d, "build"); mkdirSync(join(src, "assets"), { recursive: true });
  writeFileSync(join(src, "index.html"), "<p>x</p>"); writeFileSync(join(src, "assets", "a.css"), "p{}");
  assert.equal(await publishSite(d, "built", { dir: src }), 2);
  assert.equal(siteFile(d, "/s/built/assets/a.css")?.type, "text/css");
  assert.match(SITE_CSP, /^sandbox /);
});

test("the brain backs up its database and reports real health", async () => {
  const { Wingman } = await import("../src/brain/wingman.js");
  const { openDb } = await import("../src/core/db.js");
  const { existsSync } = await import("node:fs");
  const d = mkdtempSync(join(tmpdir(), "wm-bk-"));
  const w = new Wingman({ dataDir: d, db: openDb(join(d, "w.db")) });
  for (const day of ["2026-01-01", "2026-01-02", "2026-01-03", "2026-01-04", "2026-01-05", "2026-01-06", "2026-01-07", "2026-01-08"]) w.backup(day);
  assert.ok(existsSync(join(d, "backups", "wingman-2026-01-08.db")));
  assert.ok(!existsSync(join(d, "backups", "wingman-2026-01-01.db")), "keeps seven");
  const h = w.brainHealth();
  assert.equal(h.db, true);
});

test("stop also cancels background work the stopped request had just handed off", async () => {
  const { Wingman } = await import("../src/brain/wingman.js");
  const { openDb } = await import("../src/core/db.js");
  const d = mkdtempSync(join(tmpdir(), "wm-stop-"));
  const w = new Wingman({ dataDir: d, db: openDb(join(d, "w.db")) });
  (w as any).running.set(9001, { lane: "quick", text: "research card sets", started: Date.now() });
  const mine = w.enqueueAutopilot("research card sets", undefined, 9001);
  const other = w.enqueueAutopilot("weekly newsletter", undefined, 42);
  await w.handle("stop everything");
  const st = (id: number) => (w.db.prepare("select status from queue where id=?").get(id) as any).status;
  assert.equal(st(mine), "cancelled");
  assert.notEqual(st(other), "cancelled");
});
