// Ways an action could get past the owner, or run twice.
import { test, type TestContext } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { FakeRunner } from "../src/ictrl/fake-runner.ts";
import { HttpTransport } from "../src/ictrl/client.ts";
import { Wingman } from "../src/brain/wingman.ts";
import { route } from "../src/core/router.ts";
import { Rules } from "../src/core/rules.ts";
import { toolCard } from "../src/core/steps.ts";
import { openDb } from "../src/core/db.ts";
import { fakeMessages } from "../src/evals/fake-messages.ts";

process.env.WINGMAN_QUIET = "1"; process.env.WINGMAN_NIGHTLY = "off"; process.env.WINGMAN_WARM = "0";
for (const k of ["CLAUDE_CODE_OAUTH_TOKEN", "OPENROUTER_API_KEY", "ANTHROPIC_API_KEY", "TACT_MCP_TOKEN", "WINGMAN_RUNNER", "WINGMAN_CONFIRM_TIMEOUT_MS"]) delete process.env[k];
const wait = (ms: number) => new Promise(r => setTimeout(r, ms));
const until = async (f: () => unknown) => { for (let i = 0; i < 300 && !f(); i++) await wait(10); assert.ok(f(), "timed out waiting"); };

async function rig(t: TestContext) {
  const runner = new FakeRunner(), host = await runner.listen(), dir = mkdtempSync(join(tmpdir(), "wm-"));
  t.after(() => runner.close());
  const w = new Wingman({ dataDir: dir, db: openDb(join(dir, "w.db")), transport: new HttpTransport(host) });
  await w.hands.client.pair("t"); runner.log.length = 0;
  return { w, runner, did: (m: string) => runner.log.filter(c => c.method === m).length };
}
const answer = async (w: Wingman, ok: boolean) => { await until(() => w.pendingApprovals().length); w.answerConfirm(w.pendingApprovals()[0]!.id, ok); };
const line = (text: string) => ({ text, input: 1, output: 1, model: "fake", ms: 1, firstTokenMs: 1 });

test("dictation that needs a yes types nothing after a no, a block or a changed screen, and never says it was sent", async t => {
  const { w, runner, did } = await rig(t); w.setAskLevel("everything"); runner.ipad.foreground = "com.apple.MobileSMS";
  const no = w.handle("type pay him 40 dollars and send"); await answer(w, false);
  const r = await no; assert.equal(did("type"), 0); assert.equal(r.ok, false); assert.match(r.say, /You said no/); assert.doesNotMatch(r.say, /Typed/);
  const blocked = await w.flow("my password is hunter two", { submit: true }); assert.equal(blocked.inserted, false); assert.equal(did("type"), 0);
  const moved = w.flow("pay him 40 dollars", { submit: true }); await until(() => w.pendingApprovals().length);
  runner.ipad.apps.find(a => a.bundle === "com.apple.MobileSMS")!.screen = () => [{ kind: "StaticText", label: "Someone else", x: 0, y: 0, w: 200, h: 40 }, { kind: "TextField", label: "iMessage", x: 200, y: 900, w: 800, h: 40 }];
  await answer(w, true); const m = await moved; assert.equal(m.inserted, false); assert.equal(did("type"), 0, "a yes is for the screen it was asked on");
  const yes = w.handle("type pay him 40 dollars and send"); await answer(w, true); assert.equal((await yes).say, "Typed and sent."); assert.equal(did("type"), 2);
});

test("a no also ends an action of the same request that was already cleared and waiting", async t => {
  const { w, did } = await rig(t); w.rules.add("Ask before Send", { words: ["send"] }, "confirm");
  await (w as any).parentTask.run(7, async () => {
    const ask = w.gateHand("type", { text: "send it" }, "me"), other = w.hands.openApp("Notes").then(() => "ran", e => e.message);
    await wait(20); await answer(w, false); await ask; assert.match(await other, /You said no/);
  });
  assert.equal(did("launch_app"), 0);
});

test("a second card that opens while a waiting tap looks again is waited for too", async t => {
  const { w, runner } = await rig(t); await w.hands.openApp("Calculator"); await w.hands.read();
  void w.askConfirm("One?", [], false);
  const tap = w.hands.tap([{ x: 250, y: 440 }]).then(() => "ran", e => e.message), dispatch = runner.ipad.dispatch.bind(runner.ipad); let opened = false;
  runner.ipad.dispatch = (m, p) => { if (m === "page_source" && !opened) { opened = true; void w.askConfirm("Two?", [], false); } return dispatch(m, p); };
  await wait(20); w.answerConfirm(w.pendingApprovals()[0]!.id, true); await until(() => opened); await wait(40);
  assert.equal(runner.ipad.taps, 0); await answer(w, true); assert.equal(await tap, "ran"); assert.equal(runner.ipad.taps, 1);
});

test("a late tool call of a stopped answer does nothing, also after a new request began", async t => {
  const { w, did } = await rig(t); let started = false;
  w.fastChat = async () => { started = true; await wait(60); return line("done \"ok\"\n"); };
  const first = w.handle("scroll through my ipad and tap the news"); await until(() => started);
  const task = [...(w as any).running.keys()][0]; await w.handle("stop"); await first; await w.handle("what time is it", { tz: "Europe/Paris" });
  (w as any).fg = new AbortController(); (w as any).warm = { busy: true, currentTask: task };
  const before = did("home"); assert.notEqual(await w.hands.home().then(() => "ran", () => "stopped"), "ran"); assert.equal(did("home"), before); (w as any).warm = null;
});

test("a tap on a bare point is judged by what is there", async t => {
  const { w, runner } = await rig(t); runner.ipad.foreground = "com.apple.mobilemail";
  runner.ipad.apps.find(a => a.bundle === "com.apple.mobilemail")!.screen = () => [{ kind: "Button", label: "Delete", x: 100, y: 100, w: 80, h: 40 }];
  await w.hands.read(); const p = w.gateHand("tap", { targets: [{ x: 120, y: 110 }] }, "me");
  await until(() => w.pendingApprovals().length); assert.equal(w.pendingApprovals()[0]!.text, "Tap Delete in Mail"); await answer(w, false); assert.equal((await p).allow, false);
});

test("hidden characters inside a word do not hide it from the rules", () => {
  const rules = new Rules(openDb(":memory:"));
  for (const text of ["Bu\u200by now", "De\u00adlete", "P\u2060ay $5"]) assert.equal(rules.decide({ action: "tap", text, mutates: true, source: "owner" }).effect, "confirm", text);
});

test("a replay that stops fitting goes on from there, and a half run is not saved as the way to do it", async t => {
  const { w, did } = await rig(t); let goal = "";
  w.recipes.save("r-note", "tap out my note", [{ action: { op: "open", app: "Notes" }, fp: "" }, { action: { op: "tap", n: [1] }, target: "New Note", fp: "" }, { action: { op: "type", text: "hello" }, fp: "" }, { action: { op: "tap", n: [9] }, target: "Gone", fp: "" }] as any);
  w.fastChat = async (m, onDelta) => { goal = String(m[1]!.content); onDelta("done \"ok\"\n"); return line("done \"ok\"\n"); };
  assert.equal((await w.handle("tap out my note")).ok, true);
  assert.match(goal, /Done so far: open Notes; tap New Note; type "hello"/); assert.equal(did("type"), 1);
  assert.equal(w.recipes.get("r-note")!.steps.length, 4);
});

test("nothing done after orders on a screen is learned, and a repeat of a queued step keeps that mark", async t => {
  const { w } = await rig(t);
  w.fastChat = async (m, onDelta) => { const text = /Done so far: nothing/.test(String(m[1]!.content)) ? 'open "Notes"\n' : "done \"ok\"\n"; onDelta(text); return line(text); };
  const run = w.screenTask("tap notes", "me", undefined, undefined, true, { on: true }); await answer(w, true); assert.equal((await run).ok, true); assert.equal(w.recipes.list().length, 0);
  w.queueDevice({ goal: "x", scope: "me" }); w.queueDevice({ goal: "x", scope: "me", tainted: true });
  const q = w.db.prepare("select task from queue").all() as any[]; assert.equal(q.length, 1); assert.equal(JSON.parse(q[0].task).tainted, true);
});

test("a no in the queue does not end the answer the owner is waiting for", async t => {
  const { w } = await rig(t); w.rules.add("Ask before Notes", { words: ["notes"] }, "confirm"); (w as any).warm = { busy: true, currentTask: 42 };
  w.queueDevice({ steps: [{ tool: "run_shortcut", args: { name: "Notes" } }], title: "Notes" });
  const d = w.drainDeviceQueue(); await answer(w, false); await d; assert.equal((w as any).refused.size, 0); (w as any).warm = null;
});

test("a name is typed only once the search field has the keyboard", async t => {
  const { w, runner } = await rig(t), state = fakeMessages(runner.ipad, Array.from({ length: 12 }, (_, i) => `Person${"abcdefghijkl"[i]} Smith`), { open: "Persona Smith" });
  const app = runner.ipad.apps.find(a => a.bundle === "com.apple.MobileSMS")!, screen = app.screen;
  app.screen = () => screen().map(e => e.kind === "SearchField" ? { ...e, onTap: undefined } : e); // the tap misses
  w.fastChat = async (_m, onDelta) => { onDelta("ask \"?\"\n"); return line("ask \"?\"\n"); };
  await w.handle("go to my texts with Zoltan"); assert.equal(state.typed, "", "not into the open conversation");
});

test("ordinary sentences keep their old way", () => {
  for (const s of ["find my order on amazon", "find out what people think on reddit", "look up my last order on ebay", "open people's messages", "show me messages from both kids"]) { const l: any = route(s); assert.ok(l.lane === "quick" || (l.lane === "screen" && !l.op), s); }
  assert.equal((route("show me the message from sarah about dinner") as any).op, undefined);
  assert.equal(route("find me red shoes on ebay").lane, "direct"); assert.equal((route("show me messages from Sarah Jones") as any).name, "Sarah Jones");
});

test("a card for screen work says what will happen, not how it is called", () => {
  assert.equal(toolCard("mcp__wingman__screen_task", { goal: "tap Send" }).text, "On your device: tap Send");
});
