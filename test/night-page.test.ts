// Schedule and withdraw work from a phone.
import { test, after } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { chromium } from "playwright-core";
import { openDb } from "../src/core/db.ts";
import { Browsers } from "../src/hands/browser.ts";
import { startServer } from "../src/brain/server.ts";
import { Wingman } from "../src/brain/wingman.ts";

process.env.WINGMAN_QUIET = "1"; process.env.WINGMAN_WARM = "0"; process.env.WINGMAN_TZ = "America/New_York"; process.env.WINGMAN_TOKEN = "owner-token-that-is-long-enough-for-this-test"; process.env.CLAUDE_CODE_OAUTH_TOKEN = "stand-in";
const skip = Browsers.here ? false : "no browser is installed here";
async function desk(set: (w: any) => void, size = { width: 1300, height: 860 }, first?: (p: any) => Promise<unknown>) {
  const dir = mkdtempSync(join(tmpdir(), "wm-desk-")), w: any = new Wingman({ dataDir: dir, db: openDb(join(dir, "w.db")) }), srv = startServer(w, 0); await new Promise<void>(r => srv.listening ? r() : srv.once("listening", () => r())); set(w);
  const b = await chromium.launch({ headless: true, chromiumSandbox: false, ...(process.env.WINGMAN_CHROMIUM ? { executablePath: process.env.WINGMAN_CHROMIUM } : {}) }), p = await (await b.newContext({ viewport: size })).newPage(), wrong: string[] = [];
  after(async () => { await b.close(); srv.close(); srv.closeAllConnections(); }); p.setDefaultTimeout(8000); p.on("pageerror", e => wrong.push(e.message)); await first?.(p);
  await p.goto(`http://127.0.0.1:${(srv.address() as AddressInfo).port}/app`); await p.waitForFunction(() => /\d{3} \d{3}/.test(document.querySelector(".digits")?.textContent ?? "")); await w.handle(`connect my computer ${(await p.textContent(".digits"))!}`, { source: "voice" }); await p.waitForSelector(".desk");
  return { w, p, wrong, sees: (sel: string, re: RegExp) => p.waitForFunction(([s, r]: any) => [...document.querySelectorAll(s)].some(e => new RegExp(r).test(e.textContent ?? "")), [sel, re.source]) };
}
test("Tonight on a phone: the owner adds work, changes the limit and takes the job back", { skip }, async () => {
  const { w, p, wrong, sees } = await desk(() => {}, { width: 390, height: 844 });
  await p.click(".head .back"); await p.click(".things"); await p.click('.page .line:has-text("Tonight")');
  await p.fill('[aria-label="Work for tonight"]', "Compare the prices of bicycles");
  await p.click('button:text-is("Add to tonight")'); await sees(".page .box", /prices of bicycles/);
  assert.equal(await p.evaluate(() => document.querySelector(".page")!.scrollWidth <= document.querySelector(".page")!.clientWidth), true);
  await p.fill('.page input[type="number"]', "25"); await p.click('button:text-is("Save hours and limit")');
  await p.waitForFunction(() => !document.querySelector('.page button[disabled]'));
  assert.equal(w.night.share, 25);
  await p.click('button:text-is("Leave out")'); await p.waitForSelector('button:text-is("Leave out")', { state: "detached" });
  assert.equal(w.night.view().items.length, 0); assert.deepEqual(wrong, []);
});
