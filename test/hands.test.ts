import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { FakeRunner } from "../src/ictrl/fake-runner.ts";
import { HttpTransport } from "../src/ictrl/client.ts";
import { Hands } from "../src/hands/hands.ts";
import { parsePageSource, compactElements } from "../src/ictrl/pagesource.ts";
import { sealRequest, openRequest, recordFromKey, sealResponse, openResponse } from "../src/ictrl/crypto.ts";
import { randomBytes } from "node:crypto";

test("envelope round trip", () => {
  const rec = recordFromKey(randomBytes(32));
  const { env, nonce } = sealRequest(rec, { jsonrpc: "2.0", method: "tap", params: { x: 1 }, id: 1 });
  const { body } = openRequest(rec, env);
  assert.equal(body.method, "tap");
  assert.deepEqual(openResponse(rec, nonce, sealResponse(rec, nonce, { result: { ok: 1 } })), { result: { ok: 1 } });
  const bad = { ...env, ct: Buffer.from("x").toString("base64") };
  assert.throws(() => openRequest(rec, bad));
});

test("parses a real iCTRL page_source (Stardive fixture)", () => {
  const src = JSON.parse(readFileSync(new URL("./fixtures/calculator-page_source.json", import.meta.url), "utf8")).source;
  const nodes = parsePageSource(src);
  assert.ok(nodes.length > 20);
  const els = compactElements(nodes, nodes[0].frame);
  assert.ok(els.find(e => e.text.includes("Open Parenthesis")));
  assert.ok(els.every(e => e.x >= 0 && e.y >= 0));
});

test("wingman-hands drives the fake iPad over the real protocol (pair, read, tap, type)", async () => {
  const runner = new FakeRunner();
  const host = await runner.listen();
  try {
    const hands = new Hands(new HttpTransport(host), null);
    await hands.client.pair("test");
    assert.ok(hands.paired);
    await hands.openApp("Calculator");
    let { screen } = await hands.read();
    assert.equal(screen.app, "com.apple.calculator");
    const n = (label: string) => screen.elements.find(e => e.text === label)!.n;
    await hands.tap([n("1"), n("2"), n("Multiply"), n("1"), n("2"), n("Equals")]);
    ({ screen } = await hands.read());
    assert.ok(screen.text.includes("144"), screen.text);
    await hands.openApp("Notes");
    ({ screen } = await hands.read());
    await hands.tap([screen.elements.find(e => e.text === "New Note")!.n]);
    await hands.type("buy milk");
    ({ screen } = await hands.read());
    assert.ok(screen.text.includes("buy milk"));
    await hands.runShortcut("Start Timer", "10 minutes");
    assert.deepEqual(runner.ipad.ranShortcuts, ["Start Timer"]);
  } finally { await runner.close(); }
});
