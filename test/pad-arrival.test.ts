import { test } from "node:test";
import assert from "node:assert/strict";
import { createServer, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import { chromium, webkit } from "playwright-core";
import { Browsers } from "../src/hands/browser.ts";
import { PadPages } from "../src/hands/pad.ts";

const wk = process.env.WINGMAN_TEST_WEBKIT;
const options = { skip: !wk && !Browsers.here ? "No local browser" : false, timeout: 30_000 };

// A navigation can commit before the parser gets the body. Run the actual
// script sent over the wire. Only the test page knows when to finish parsing.
for (const stage of ["title", "partial", "held"]) {
  test("device page collection during parsing / " + stage, options, async t => {
    let response: ServerResponse | undefined, opened = 0, reads = 0;
    const finish = () => { if (response && !response.writableEnded) response.end("<p>Ready for pickup.</p>"); };
    const server = createServer((q, r) => {
      if (q.url !== "/") { r.writeHead(404); r.end(); return; }
      response = r;
      r.setHeader("content-type", "text/html; charset=utf-8");
      r.write("<!doctype html><html><head><title>Receipt</title><script>window.headParsed = true</script></head>" + " ".repeat(4096)
        + (stage === "title" ? "" : "<body><button>In progress</button>"));
    });
    await new Promise<void>(resolve => server.listen(0, "127.0.0.1", resolve));
    t.after(() => { finish(); server.close(); server.closeAllConnections(); });
    const engine = wk ? webkit : chromium;
    const browser = await engine.launch({ headless: true, executablePath: wk || process.env.WINGMAN_CHROMIUM });
    t.after(() => browser.close());
    const page = await browser.newPage();
    const url = "http://127.0.0.1:" + (server.address() as AddressInfo).port + "/";
    await page.exposeFunction("releaseBody", () => { setTimeout(finish, 120); });
    const pages = new PadPages(async a => {
      if (a.op === "open") {
        opened++;
        await page.goto(url, { waitUntil: "commit" });
        await page.waitForFunction(() => document.title === "Receipt" && (window as any).headParsed, undefined, { timeout: 5000, polling: 25 });
        return { url };
      }
      assert.equal(a.op, "run");
      assert.equal(a.settle, false);
      const first = ++reads === 1;
      const before = first ? `
        if(document.readyState !== "loading") throw Error("Not a streaming page");
        ${stage !== "held" ? "void window.releaseBody();" : ""}` : "";
      const value = await page.evaluate(`(async () => { ${before} ${a.js} })()`);
      return { url, value };
    }, async host => host === "127.0.0.1" ? host : null);
    let seen = await pages.open("me", url);
    if (stage === "held") {
      assert.match(seen.text, /still loading/);
      assert.doesNotMatch(seen.text, /In progress|was done/);
      assert.equal(seen.elements.length, 0);
      assert.throws(() => pages.spot("me", 1), /nothing to use/);
      finish();
      await page.waitForLoadState("domcontentloaded");
      seen = await pages.read("me");
    }
    assert.match(seen.text, /Ready for pickup/);
    assert.equal(opened, 1);
    assert.equal(reads, stage === "held" ? 2 : 1);
  });
}

const firstPage = { items: [{ i: 0, k: "Button", names: ["Continue"], b: [0, 0, 80, 44] }] };
const control = { kind: "Button", names: ["Continue"] };
const start = "https://example.invalid/start";
for (const stage of ["read", "look", "focus", "after click", "parsing after click"]) {
  test("a previous page cannot supply a usable control while moving / " + stage, async () => {
    let reads = 0, effects = 0;
    const pages = new PadPages(async a => {
      if (a.op === "open") return { url: start };
      assert.equal(a.op, "run");
      if (a.settle) { effects++; return { url: start, value: JSON.stringify("ok") }; }
      if (++reads === 1) return { url: start, value: JSON.stringify(firstPage) };
      if (stage.endsWith("click") && reads === 2) return { url: start, value: JSON.stringify(control) };
      if (stage === "parsing after click") return { url: start, value: "null" };
      // The app rechecks navigation when it constructs its answer. A value
      // from the outgoing document can coexist with the late flag.
      return { url: start, late: true, value: JSON.stringify(stage === "look" ? control :
        stage === "focus" ? { on: "form", button: control } : firstPage) };
    }, async host => host === "example.invalid" ? host : null);
    await pages.open("me", start);
    if (stage === "look") await assert.rejects(pages.click("me", 1), /still loading/);
    else if (stage === "focus") await assert.rejects(pages.focus("me"), /still loading/);
    else {
      const state = stage === "read" ? await pages.read("me") : await pages.click("me", 1);
      assert.match(state.text, /still loading/);
      assert.doesNotMatch(state.text, /Continue/);
      if (stage !== "read") assert.match(state.text, /It was done.*Do not do it again/);
      else assert.doesNotMatch(state.text, /It was done/);
    }
    assert.equal(effects, stage.endsWith("click") ? 1 : 0);
    assert.throws(() => pages.spot("me", 1), /nothing to use/);
  });
}
