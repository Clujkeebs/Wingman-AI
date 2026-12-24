import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { COMMON, DEFAULT_VOICE, parts, Speech, speakable, useSpeech, wav, type SpeechEngine } from "../src/brain/speech.ts";
import { Wingman } from "../src/brain/wingman.ts";
import { startServer } from "../src/brain/server.ts";

/** A stand-in for the model. Nothing downloads. */
class Fake implements SpeechEngine {
  made: string[] = []; voices: string[] = []; loads = 0; running = 0; peak = 0; onExit?: () => void;
  gate?: Promise<void>; failLoad = false; failNext = false; samples = 50;
  async load() { this.loads++; if (this.failLoad) throw new Error("no network"); }
  async make(text: string, voice: string) {
    this.running++; this.peak = Math.max(this.peak, this.running); this.made.push(text); this.voices.push(voice);
    await (this.gate ?? new Promise(r => setTimeout(r, 2)));
    this.running--;
    if (this.failNext) { this.failNext = false; throw new TypeError(`bad: ${text}`); }
    return new Float32Array(this.samples).fill(0.5);
  }
}
const loaded = async (f: Fake, opts = {}, log?: (s: string) => void) => { const s = new Speech(f, log, opts); await s.warm([]); return s; };
const status = (n: number) => (e: any) => e.status === n;

test("markdown, links and code are taken out before speaking", () => {
  assert.equal(speakable("## **Done.** I opened [the _listing_](https://example.com/a_b?c=1) 🎉"), "Done. I opened the listing");
  assert.equal(speakable("See https://example.com/x_y/z?q=1. Then stop."), "See a link. Then stop.");
  assert.equal(speakable("- [x] Run `npm test` now"), "Run npm test now");
  assert.equal(speakable("Use `a => {b;}` here"), "Use here");
  assert.equal(speakable("Before\n```js\nconst a = 1;\n```\nafter"), "Before after");
  assert.equal(speakable("Before ```const a"), "Before");
  assert.equal(speakable("| Item | Price |\n|---|---|\n| Card | $18 |"), "Item, Price Card, $18");
  assert.equal(speakable("It costs $18.50, 5 < 6, and I’m sure."), "It costs $18.50, 5 < 6, and I'm sure.");
  assert.equal(speakable("***"), "");
});

test("long text is split at pauses without losing words", () => {
  const t = Array.from({ length: 12 }, (_, i) => `Sentence number ${i} is about this long, more or less.`).join(" ");
  const p = parts(t);
  assert.ok(p.length > 1 && p.every(x => x.length <= 120 && x.endsWith(".")));
  assert.equal(p.join(" "), t);
  assert.equal(parts("x".repeat(600)).join(""), "x".repeat(600));
});

test("the clip is mono 16-bit PCM with the long silences trimmed", () => {
  const a = new Float32Array(48_000); a[24_000] = 2; a[24_001] = -2;
  const b = wav([a]);
  assert.equal(b.toString("latin1", 0, 4) + b.toString("latin1", 8, 12), "RIFFWAVE");
  assert.deepEqual([b.readUInt16LE(20), b.readUInt16LE(22), b.readUInt32LE(24), b.readUInt16LE(34)], [1, 1, 24_000, 16]);
  assert.equal(b.readUInt32LE(40), b.length - 44);
  assert.equal(b.readUInt32LE(4), b.length - 8);
  assert.equal((b.length - 44) / 2, 720 + 2 + 3600);
  const top = b.readInt16LE(44 + 720 * 2); assert.ok(top > 1000 && top < 0.9 * 32767, "too loud is brought down whole, not cut off");
});

test("one clip is made at a time, in order, and the queue is short", async () => {
  const f = new Fake(), s = await loaded(f, { maxQueue: 2 });
  const all = ["one", "two", "three"].map(t => s.say(t));
  await assert.rejects(s.say("four"), status(503));
  await Promise.all(all);
  assert.deepEqual(f.made, ["one", "two", "three"]); assert.equal(f.peak, 1);
});

test("queued work is dropped when the client leaves", async () => {
  const f = new Fake(), s = await loaded(f); let open!: () => void; f.gate = new Promise(r => { open = r; });
  const first = s.say("one"), gone = new AbortController(), second = s.say("two", DEFAULT_VOICE, gone.signal), third = s.say("three");
  gone.abort();
  await assert.rejects(second);
  open(); await first; await third;
  assert.deepEqual(f.made, ["one", "three"]);
});

test("a client that leaves mid-way stops the rest of a long text", async () => {
  const f = new Fake(), s = await loaded(f); let open!: () => void; f.gate = new Promise(r => { open = r; });
  const gone = new AbortController(), long = s.say("This part is long enough to matter to the test. ".repeat(10), DEFAULT_VOICE, gone.signal), next = s.say("next");
  gone.abort(); open();
  await assert.rejects(long); await next;
  assert.equal(f.made.length, 2); assert.equal(f.made[1], "next");
});

test("short lines are cached within a size limit, oldest use first out", async () => {
  const f = new Fake(), one = 44 + f.samples * 2, s = await loaded(f, { cacheBytes: one * 2, cacheText: 10 });
  await s.say("a"); await s.say("b"); await s.say("a"); await s.say("c"); // b is the oldest use
  assert.equal(s.cacheBytes, one * 2);
  await s.say("a"); assert.deepEqual(f.made, ["a", "b", "c"]);
  await s.say("b"); assert.deepEqual(f.made, ["a", "b", "c", "b"]);
  await s.say("a", "af_heart"); assert.equal(f.made.at(-1), "a"); assert.equal(f.voices.at(-1), "af_heart");
  await s.say("a much longer line"); await s.say("a much longer line");
  assert.equal(f.made.filter(x => x.startsWith("a much")).length, 2);
});

test("common lines are made after warm-up and then cost nothing", async () => {
  const f = new Fake(), s = new Speech(f); await s.warm();
  assert.deepEqual(f.made, COMMON);
  await s.say("On it."); assert.equal(f.made.length, COMMON.length);
});

test("not ready, failed and crashed all answer 503, and the text is never logged", async () => {
  const log: string[] = [], f = new Fake(); f.failLoad = true;
  const s = new Speech(f, m => log.push(m), { retryMs: 0 });
  await assert.rejects(s.say("secret words"), status(503));
  await new Promise(r => setTimeout(r, 5)); assert.equal(s.ready, false);
  f.failLoad = false; await s.warm([]); assert.ok(s.ready);
  f.failNext = true; await assert.rejects(s.say("secret words"), status(503));
  await s.say("secret words");
  f.onExit!(); assert.equal(s.ready, false);
  await assert.rejects(s.say("other secret"), status(503));
  await new Promise(r => setTimeout(r, 50)); assert.ok(s.ready); assert.equal(f.loads, 3);
  assert.ok(log.length && !log.join("\n").includes("secret"));
});

test("a voice that keeps dying before it makes a clip is left alone for a while", async () => {
  const f = new Fake(), s = await loaded(f); f.gate = new Promise(() => {}); // no clip is ever finished, however slow this machine is
  for (let i = 0; i < 4; i++) { if (s.ready) f.onExit!(); await assert.rejects(s.say("hi"), status(503)); await new Promise(r => setTimeout(r, 40)); if (s.ready) { f.made.length = 0; } }
  assert.ok(f.loads <= 3, `loaded ${f.loads} times`);
});

test("a failed load is not retried on every request", async () => {
  const f = new Fake(); f.failLoad = true; const s = new Speech(f);
  for (let i = 0; i < 5; i++) { await assert.rejects(s.say("hi"), status(503)); await new Promise(r => setTimeout(r, 1)); }
  assert.equal(f.loads, 1);
});

test("POST /v1/speech: owner only, checked input, WAV out", async () => {
  process.env.WINGMAN_TOKEN = "owner-test-token-000000000000";
  const w = new Wingman({ dataDir: mkdtempSync(join(tmpdir(), "wm-speech-")) });
  const f = new Fake(), srv = startServer(w, 0); await new Promise(r => srv.once("listening", r));
  const off = process.env.WINGMAN_TTS; delete process.env.WINGMAN_TTS;
  const url = `http://127.0.0.1:${(srv.address() as any).port}/v1/speech`;
  const post = (b: unknown, auth = true, signal?: AbortSignal) => fetch(url, { method: "POST", signal, headers: auth ? { authorization: `Bearer ${process.env.WINGMAN_TOKEN}` } : {}, body: typeof b === "string" ? b : JSON.stringify(b) });
  try {
    useSpeech(await loaded(f));
    assert.equal((await post({ text: "Hello." }, false)).status, 401);
    const r = await post({ text: "**Hello.**" }), clip = Buffer.from(await r.arrayBuffer());
    assert.equal(r.status, 200); assert.equal(r.headers.get("content-type"), "audio/wav"); assert.equal(clip.toString("latin1", 0, 4), "RIFF");
    assert.deepEqual([f.made, f.voices], [["Hello."], ["am_puck"]]);
    for (const bad of ["{", {}, { text: "" }, { text: 5 }, { text: "x".repeat(601) }, { text: "Hi", voice: "../../etc/passwd" }, { text: "Hi", voice: "toString" }, { text: "```x```" }])
      assert.equal((await post(bad)).status, 400, JSON.stringify(bad));
    assert.equal(f.made.length, 1);

    let open!: () => void; f.gate = new Promise(r => { open = r; });
    const first = post({ text: "First." }); while (f.made.length < 2) await new Promise(r => setTimeout(r, 2));
    const leave = new AbortController(), second = post({ text: "Second." }, true, leave.signal).catch(() => "left");
    await new Promise(r => setTimeout(r, 50)); leave.abort(); assert.equal(await second, "left");
    await new Promise(r => setTimeout(r, 50)); open(); assert.equal((await first).status, 200);
    assert.ok(!f.made.includes("Second."));

    const cold = new Fake(); cold.failLoad = true; useSpeech(new Speech(cold));
    const c = await post({ text: "Hi." }); assert.equal(c.status, 503); assert.ok((await c.json() as any).error);
    process.env.WINGMAN_TTS = "off"; useSpeech(await loaded(f));
    assert.equal((await post({ text: "Hi." })).status, 503);
  } finally {
    useSpeech(undefined); if (off === undefined) delete process.env.WINGMAN_TTS; else process.env.WINGMAN_TTS = off;
    srv.closeAllConnections(); srv.close();
  }
});

test("one loudness for every line, nothing over full scale, and Puck keeps its sound while the melody is calmed", async () => {
  const { level, styleFor, MELODY, DEFAULT_VOICE } = await import("../src/brain/speech.ts");
  const loud = level(Float32Array.from({ length: 2400 }, (_, i) => 1.2 * Math.sin(i / 10))), soft = level(Float32Array.from({ length: 2400 }, (_, i) => 0.1 * Math.sin(i / 10)));
  const peak = (a: Float32Array) => a.reduce((m, x) => Math.max(m, Math.abs(x)), 0);
  assert.ok(peak(loud) <= 0.9 && peak(loud) / peak(soft) < 1.3); assert.ok(Math.abs(loud[0]!) < 0.05, "no click at the start");
  const a = new Float32Array(512).fill(1), b = new Float32Array(512).fill(0), s = styleFor(a, b, MELODY[DEFAULT_VOICE]!.share, 99);
  assert.ok(s.subarray(0, 128).every(x => x === 1)); assert.ok(s.subarray(128).every(x => x === 0.5)); assert.equal(s.length, 256);
});
