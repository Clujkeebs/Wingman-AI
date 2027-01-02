// Which of Wingman's own changes wait for the owner. Git and the database are real.
import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { openDb } from "../src/core/db.ts";
import { Wingman } from "../src/brain/wingman.ts";
import { guarded, shipSelf } from "../src/brain/ship.ts";

process.env.WINGMAN_QUIET = "1"; process.env.WINGMAN_WARM = "0"; delete process.env.GITHUB_TOKEN;

const g = (cwd: string, ...a: string[]) => execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@example.com", ...a], { cwd, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();

test("a protected file that was moved and edited still needs a yes", async () => {
  const data = mkdtempSync(join(tmpdir(), "wm-ship-")), w = new Wingman({ dataDir: data, db: openDb(join(data, "w.db")) });
  const far = mkdtempSync(join(tmpdir(), "wm-far-")), seed = mkdtempSync(join(tmpdir(), "wm-seed-"));
  g(far, "init", "--bare", "-q", "-b", "live"); g(seed, "init", "-q", "-b", "live"); mkdirSync(join(seed, "test"));
  const body = Array.from({ length: 20 }, (_, i) => `// check ${i}`).join("\n") + "\n";
  writeFileSync(join(seed, "test/approvals.test.ts"), body); g(seed, "add", "-A"); g(seed, "commit", "-qm", "start"); g(seed, "remote", "add", "origin", far); g(seed, "push", "-q", "origin", "live");
  const a = w.agents.create({ name: "Wingman", role: "x", kind: "code", repo: "o/r", base: "live", branch: "wingman/self", origin: "wingman" }), dir = join(w.workdir("agent-wingman"), "repo");
  g(join(dir, ".."), "clone", "-q", "--branch", "live", far, "repo"); g(dir, "checkout", "-qb", "wingman/self");
  g(dir, "mv", "test/approvals.test.ts", "test/moved.test.ts"); writeFileSync(join(dir, "test/moved.test.ts"), body.replace("// check 3\n", "")); g(dir, "add", "-A"); g(dir, "commit", "-qm", "Tidy");
  const r = await shipSelf(w, a, { check: async () => ({ ok: true, log: "" }) });
  assert.equal(r.how, "needs", r.say);
  assert.deepEqual(r.needs, ["test/approvals.test.ts"]);
  assert.match(g(far, "ls-tree", "-r", "--name-only", "live"), /test\/approvals\.test\.ts/);
});

test("the code that asks the owner and records the answer is protected", () => {
  const files = ["src/brain/wingman.ts", "src/brain/agent.ts", "src/core/agents.ts", "src/core/steps.ts"];
  assert.deepEqual(guarded(files), files);
  for (const f of files) assert.ok(existsSync(join(import.meta.dirname, "..", f)), `${f} is there under that name`);
});
