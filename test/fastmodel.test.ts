import { test, type TestContext } from "node:test";
import assert from "node:assert/strict";
import { fastChat, openrouterChat, FAST_FALLBACK, FAST_MODEL } from "../src/core/models.ts";

/** Each entry answers one request: pieces of text, then how it ends. */
type Script = { parts?: string[]; end?: "close" | "break" | "hang"; status?: number };
function serve(t: TestContext, ...scripts: Script[]) {
  const seen: any[] = [], real = globalThis.fetch;
  t.after(() => { globalThis.fetch = real; });
  globalThis.fetch = (async (_u: any, init: any) => {
    seen.push(JSON.parse(init.body));
    const s = scripts.shift()!, enc = new TextEncoder();
    if (s.status) return new Response("no", { status: s.status });
    return new Response(new ReadableStream({ start(c) {
      init.signal.addEventListener("abort", () => { try { c.error(init.signal.reason); } catch { /* closed */ } });
      for (const p of s.parts ?? []) c.enqueue(enc.encode(`data: ${JSON.stringify({ choices: [{ delta: { content: p } }] })}\n`));
      if (s.end === "break") setTimeout(() => c.error(new Error("reset")), 10); else if (s.end !== "hang") c.close();
    } }));
  }) as any;
  return seen;
}
const msg = [{ role: "user" as const, content: "x" }];

test("fast model: the second model is asked only when the first said nothing", async t => {
  const seen = serve(t, { status: 500 }, { parts: ["home\n"] }, { parts: ["tap 1\n"], end: "break" }, { parts: [] }, { parts: ["home\n"] });
  const used: string[] = [], onUse = (o: any) => used.push(o.model);
  assert.equal((await fastChat(msg, { onUse })).text, "home\n");
  assert.deepEqual(seen.map(s => s.model), [FAST_MODEL(), FAST_FALLBACK()]);
  assert.deepEqual(seen.map(s => s.reasoning), [{ effort: "minimal" }, { effort: "none" }]);
  const cut = await fastChat(msg, { onUse });
  assert.equal(cut.cut, true); assert.equal(cut.text, "tap 1\n"); assert.equal(seen.length, 3); assert.ok(cut.input > 0);
  await fastChat(msg, { onUse }); assert.equal(seen.length, 5); assert.equal(used.length, 4);
});

test("fast model: a silent model gives way, a long one is cut, a caller's signal does not switch the limits off", async t => {
  const caller = new AbortController();
  const seen = serve(t, { end: "hang" }, { parts: ["home\n"] }, { parts: ["wait 1\n"], end: "hang" });
  assert.equal((await fastChat(msg, { firstMs: 30, signal: caller.signal })).text, "home\n"); assert.equal(seen.length, 2);
  assert.equal((await fastChat(msg, { totalMs: 40, signal: caller.signal })).cut, true); assert.equal(seen.length, 3);
});

test("fast model: ending early is an answer, a cancel is not", async t => {
  const seen = serve(t, { parts: ["home\n"], end: "hang" }, { parts: ["home\n"], end: "hang" });
  const stop = new AbortController(), out = await fastChat(msg, { stop: stop.signal, onDelta: () => stop.abort() });
  assert.deepEqual([out.stopped, out.text], [true, "home\n"]);
  const cancel = new AbortController();
  await assert.rejects(fastChat(msg, { signal: cancel.signal, onDelta: () => cancel.abort() })); assert.equal(seen.length, 2);
});

test("other callers still get an error for a broken reply, never half an answer", async t => {
  serve(t, { parts: ["The answer is"], end: "break" });
  await assert.rejects(openrouterChat(msg), /reset/);
});
