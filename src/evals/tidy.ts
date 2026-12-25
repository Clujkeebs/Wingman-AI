// The tests make thousands of folders with databases in them. Each process gets one place for all of its own and takes it away when it ends,
// so that a server that checks its own changes doesn't fill its disk. Loaded before a test file (package.json) and by the evals.
import { chmodSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

export function tidy(): string {
  const dir = mkdtempSync(join(tmpdir(), "wt-")); chmodSync(dir, 0o1777); // like /tmp itself: some tests start programs as other users
  process.env.TMPDIR = dir;
  process.on("exit", () => { try { rmSync(dir, { recursive: true, force: true, maxRetries: 2, retryDelay: 50 }); } catch { /* something in it is still open */ } }); return dir;
}
// Tapping in other apps is off until somebody wants it (wingman.ts, taps). The tests and evals are mostly about when it is on.
process.env.WINGMAN_TAPS ??= "1"; process.env.WINGMAN_SHARPEN ??= "off"; // no model in tests
if (process.env.NODE_TEST_CONTEXT) tidy();
