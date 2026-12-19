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

test("the brain hosts a site from one call, sandboxed and inside its folder", () => {
  const d = mkdtempSync(join(tmpdir(), "wm-sites-"));
  assert.equal(publishSite(d, "Bass Lessons!", { html: "<h1>Bass</h1>" }), 1);
  const f = siteFile(d, "/s/bass-lessons/");
  assert.ok(f && /text\/html/.test(f.type));
  assert.equal(siteFile(d, "/s/bass-lessons/../../etc/passwd"), null);
  assert.equal(siteFile(d, "/s/bass-lessons/%2e%2e/%2e%2e/x"), null);
  const src = join(d, "build"); mkdirSync(join(src, "assets"), { recursive: true });
  writeFileSync(join(src, "index.html"), "<p>x</p>"); writeFileSync(join(src, "assets", "a.css"), "p{}");
  assert.equal(publishSite(d, "built", { dir: src }), 2);
  assert.equal(siteFile(d, "/s/built/assets/a.css")?.type, "text/css");
  assert.match(SITE_CSP, /^sandbox /);
});
