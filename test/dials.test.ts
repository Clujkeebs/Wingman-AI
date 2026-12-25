// Volume, brightness and what is playing: understood without a model, done by the app itself, and what is said is what the device answered.
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { dial, dialed } from "../src/core/dials.ts";
import { route } from "../src/core/router.ts";
import { openDb } from "../src/core/db.ts";
import { Wingman } from "../src/brain/wingman.ts";

process.env.WINGMAN_QUIET = "1"; process.env.WINGMAN_WARM = "0";
for (const k of ["CLAUDE_CODE_OAUTH_TOKEN", "OPENROUTER_API_KEY", "ANTHROPIC_API_KEY", "TACT_MCP_TOKEN"]) delete process.env[k];

test("how people say it", () => {
  const is = (said: string, want: object | null) => assert.deepEqual(dial(said), want, said);
  is("turn the volume down", { what: "volume", by: -0.15 }); is("turn down the volume a little", { what: "volume", by: -0.08 }); is("volume up", { what: "volume", by: 0.15 }); is("turn it up a lot", { what: "volume", by: 0.3 }); is("turn the volume all the way up", { what: "volume", to: 1 });
  is("set the volume to 30 percent", { what: "volume", to: 0.3 }); is("volume 40", { what: "volume", to: 0.4 }); is("volume at 25%", { what: "volume", to: 0.25 }); is("full volume", { what: "volume", to: 1 }); is("turn the volume down to 10", { what: "volume", to: 0.1 }); is("lower the volume", { what: "volume", by: -0.15 }); is("volume 300", null);
  is("louder", { what: "volume", by: 0.15 }); is("it's too loud", { what: "volume", by: -0.15 }); is("mute", { what: "volume", mute: true }); is("unmute the ipad", { what: "volume", mute: false });
  is("make the screen brighter", { what: "brightness", by: 0.15 }); is("dim the screen a bit", { what: "brightness", by: -0.08 }); is("brightness to half", { what: "brightness", to: 0.5 }); is("the screen is too bright", { what: "brightness", by: -0.15 }); is("max brightness", { what: "brightness", to: 1 });
  is("pause the music", { what: "sound", play: false }); is("stop the song", { what: "sound", play: false }); is("resume the podcast", { what: "sound", play: true }); is("play the music again", { what: "sound", play: true });
  for (const s of ["turn it off", "turn down the offer", "play some music", "pause", "stop", "loud", "what's the volume of a sphere", "turn up at the party", "turn the volume down and open Spotify", "stop the video call", "mute her on Instagram", "pause the agent", "make it brighter", "volume of sales last week"]) is(s, null);
});

test("only an app that can do it gets it, and never before an open question", () => {
  assert.equal(route("Can you turn the volume down?", { dials: true }).lane, "dial"); assert.notEqual(route("turn the volume down").lane, "dial"); assert.equal(route("pause", { dials: true }).lane, "control"); assert.equal(route("stop", { dials: true }).lane, "control"); assert.equal(route("yes", { dials: true, question: "Send it" }).lane, "control");
});

test("the app does it, and the answer is what the device says", async () => {
  const d = mkdtempSync(join(tmpdir(), "wdl-")), w: any = new Wingman({ dataDir: d, db: openDb(join(d, "w.db")) }), got: any[] = []; let back: unknown = 0.35, ok = true;
  w.canDo({}, "ipad", ["dial", "open"], (o: any) => { got.push([o.do, o.args]); setTimeout(() => w.answered(o.id, ok, back), 1); });
  const r = await w.handle("turn the volume down"); assert.equal(r.say, "Volume 35 percent."); assert.equal(r.ok, true); assert.deepEqual(got[0], ["dial", { turn: "volume", by: -0.15 }]);
  back = "still"; assert.match((await w.handle("pause the music")).say, /didn't let me/); back = "The volume can't be changed here."; ok = false; const no = await w.handle("volume 50"); assert.equal(no.ok, false); assert.match(no.say, /can't be changed/);
  assert.equal(dialed({ what: "volume", mute: true }, 0), "Muted."); assert.equal(dialed({ what: "brightness", to: 1 }, 1), "Brightness is all the way up."); assert.equal(dialed({ what: "sound", play: false }, "done"), "Paused.");
});
