// Tapping inside other apps is off until somebody turns it on. Then nothing ever starts the helper that makes Apple show its notice, and
// what was asked is done another way.
import { test } from "node:test";
import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { openDb } from "../src/core/db.ts";
import { route } from "../src/core/router.ts";
import { buildServers } from "../src/brain/agent.ts";
import { TAPS_OFF } from "../src/hands/hands.ts";
import { buildSystem, Wingman } from "../src/brain/wingman.ts";

process.env.WINGMAN_QUIET = "1"; process.env.WINGMAN_NIGHTLY = "off"; process.env.WINGMAN_WARM = "0"; process.env.WINGMAN_TAPS = "";
for (const k of ["CLAUDE_CODE_OAUTH_TOKEN", "OPENROUTER_API_KEY", "ANTHROPIC_API_KEY", "TACT_MCP_TOKEN", "WINGMAN_RUNNER"]) delete process.env[k];

class Sock extends EventEmitter {
  OPEN = 1; readyState = 1; sent: any[] = [];
  send(s: string) { const m = JSON.parse(s); this.sent.push(m); if (m.path) setImmediate(() => this.say({ id: m.id, error: "runner unreachable: Could not connect to the server. (-1004)" })); }
  say(m: object) { this.emit("message", JSON.stringify(m)); }
  ping() {} terminate() {}
}
/** An app that could start the helper, paired and all, as the owner has it. */
function rig(t: any, how: (urls: string[]) => string = () => "opened") {
  const d = mkdtempSync(join(tmpdir(), "wm-taps-")), w: any = new Wingman({ dataDir: d, db: openDb(join(d, "w.db")) }), s = new Sock(), thought: string[] = [];
  w.relay.attach(s); s.say({ type: "hello", bundle: "com.example.wingman", starts: true, front: true }); s.say({ type: "runner", up: false });
  w.canDo({}, "ipad", ["open", "contacts", "web"], (o: any) => setImmediate(() => w.answered(o.id, true, how(o.args.urls ?? []))));
  w.hands.client.record = { tok: "t" }; w.hands.client.call = () => w.relay.post("/rpc", {}, 1000);
  w.quick = async (goal: string) => { thought.push(goal); return { say: "Done.", ok: true, tokens: 0, model: "test" }; };
  t.after(() => w.kill.abort());
  return { w, s, thought, starts: () => s.sent.filter(m => m.type === "start").length };
}

test("nothing starts the helper: a request about a page in an app goes to the model that has other ways", async t => {
  const { w, thought, starts } = rig(t); assert.equal(w.taps, false, "off for everybody, also with everything set up");
  for (const said of ["tap the blue button", "like this post", "order the red kettle on Amazon", "what's on my screen"]) { const r = await w.handle(said); assert.equal(r.ok, true, said); assert.notEqual(r.lane, "screen", said); }
  assert.equal(thought.length, 4); const s = await w.handle("scroll down"); assert.equal(s.ok, false); assert.match(s.say, /turn on screen control/); assert.doesNotMatch(s.say, /Settings, then/);
  const r = await w.screenTask("tap Send in Messages", "me"); assert.equal(r.ok, false); assert.equal(r.summary, TAPS_OFF); assert.ok(!r.final, "it may try another way");
  assert.equal(starts(), 0); assert.equal(w.db.prepare("select count(*) n from queue where needs_device=1").get().n, 0, "and nothing waits for it");
});
test("an app that no link opens is no reason to start it either", async t => {
  const { w, thought, starts } = rig(t, () => "none"); const r = await w.handle("open Zebra Notes"); assert.equal(r.ok, true); assert.equal(thought.length, 1, "the model finds a way"); assert.equal(starts(), 0);
  await assert.rejects(w.hands.openApp("Zebra Notes"), (e: any) => e.code === "TAPS_OFF" && !e.sent);
});
test("the model neither sees nor is offered what can't be done", async t => {
  const { w } = rig(t), names = () => { const s: any = buildServers(w, "me"); return [...Object.keys(s.hands.instance._registeredTools), ...Object.keys(s.wingman.instance._registeredTools)]; };
  assert.deepEqual(names().filter(n => /^(?:tap|type|swipe|screenshot|screen_read|screen_task|home)$/.test(n)), []); assert.ok(names().includes("open_app") && names().includes("run_shortcut") && names().includes("browser"));
  assert.match(w.screenLine(), /don't offer to/); assert.match(buildSystem(w), /You don't tap inside their other apps/); assert.doesNotMatch(buildSystem(w), /then screen_task/);
  w.setTaps(true); assert.ok(names().includes("screen_task") && names().includes("tap")); assert.match(buildSystem(w), /then screen_task/);
});
test("they turn it on and off by saying so", async t => {
  for (const s of ["turn on screen control", "switch on control", "turn screen control back on", "you can tap in my apps", "I allow you to use my screen"]) assert.equal((route(s) as any).op, "taps", s);
  for (const s of ["turn off screen control", "get rid of the watermark", "hide that automation running thing", "never use my screen again"]) assert.equal((route(s) as any).op, "untap", s);
  for (const s of ["let go of my iPad", "stop using my screen"]) assert.equal((route(s) as any).op, "letgo", `${s}: only now`);
  for (const s of ["turn on control center", "you can stop now", "turn on the lights"]) assert.notEqual((route(s) as any).op, "taps", s);
  const { w, starts } = rig(t); let r = await w.handle("turn on screen control"); assert.equal(r.ok, true); assert.match(r.say, /Automation Running/); assert.equal(w.taps, true); assert.equal(starts(), 0, "only when it is needed");
  assert.equal(await Promise.race([w.relay.wake("x"), new Promise(x => setTimeout(() => x("asked"), 30))]), "asked"); assert.equal(starts(), 1);
  r = await w.handle("turn off screen control"); assert.match(r.say, /Apple's notice stays away/); assert.equal(w.taps, false); assert.equal(w.keeps(), false);
});
test("it is honest about a focus session: which app is open can't be seen", async t => {
  const { w, starts } = rig(t), say = w.startLock("the essay", 60 * 60_000, ["YouTube"]); assert.match(say, /I can't see which app you open/); assert.doesNotMatch(say, /I'll keep you off/); assert.equal(starts(), 0); w.endLock(false);
});

test("one-app upgrades ignore old tap grants and launch by name without an approval", async t => {
  const { w, s, starts } = rig(t);
  w.setTaps(true);
  s.say({ type: "hello", nativeOnly: true, front: true });
  assert.equal(w.taps, false);
  assert.equal(await w.relay.wake(), "off");
  assert.match((await w.handle("turn on screen control")).say, /Shortcut/);
  assert.match((await w.handle("scroll down")).say, /Shortcut/);
  assert.doesNotMatch(buildSystem(w), /turn on screen control|then screen_task/);
  assert.equal((await w.handle("open Mail")).ok, true);
  assert.equal(starts(), 0);
  assert.ok(!s.sent.some(m => m.path));
});
