import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { execFileSync } from "node:child_process";
import { openDb } from "../src/core/db.ts";
import { UsageMeter } from "../src/core/models.ts";

test("local usage report separates plans and custom routes, with no aliases, text, prices or writes", t => {
  const dir = mkdtempSync(join(tmpdir(), "wm-meter-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const path = join(dir, "fixture.db"), db = openDb(path);
  const meter = new UsageMeter(db);
  meter.record("own", "private alias", 42, 6);
  meter.record("claude-plan", "agent", 100, 8);
  meter.record("codex", "codex", 20, 1);
  meter.record("anthropic-api", "agent", 70, 15);
  meter.record("anthropic-api", "example", 30, 5);
  db.exec("insert into usage values('2001-01-01','other','untrusted',9000,0,1,0)");
  db.close();
  const report = () => JSON.parse(execFileSync(process.execPath, ["--no-warnings", "tools/usage-coverage.mjs", path], { encoding: "utf8" }));
  const first = report();
  assert.deepEqual(first, [
    { route: "Plan", requests: 2, input: 120, output: 9 },
    { route: "Anthropic API", requests: 2, input: 100, output: 20 },
    { route: "Custom provider", requests: 1, input: 42, output: 6 },
  ]);
  assert.deepEqual(report(), first);
});
