// What the owner points at is what gets tapped: without a wander through the app, also in apps nobody can name.
import { test, type TestContext } from "node:test";
import assert from "node:assert/strict";
import { FakeRunner } from "../src/ictrl/fake-runner.ts";
import { HttpTransport } from "../src/ictrl/client.ts";
import { compactElements, parsePageSource } from "../src/ictrl/pagesource.ts";
import { Hands, jpegSize, type Screen } from "../src/hands/hands.ts";
import { named, parseLine, screenLoop } from "../src/core/screenloop.ts";

const tree = (rows: string[]) => ["Application, label: 'Ledgerly', {{0.0, 0.0}, {1180.0, 820.0}}", ...rows.map(r => "  " + r)].join("\n");
const row = (kind: string, label: string, x: number, y: number, w = 200, h = 50) => `${kind}, label: '${label}', {{${x}.0, ${y}.0}, {${w}.0, ${h}.0}}`;
const screen = (rows: string[], more: Partial<Screen> = {}) => ({ app: "unnamed.ledgerly", elements: compactElements(parsePageSource(tree(rows)), { x: 0, y: 0, w: 1180, h: 820 }), text: "", fingerprint: "", keyboard: false, at: 0, ...more }) as Screen;

/** The smallest JPEG header with a size in it. */
const jpeg = (w: number, h: number) => Buffer.from([0xff, 0xd8, 0xff, 0xc0, 0, 17, 8, h >> 8, h & 255, w >> 8, w & 255, 3, 1, 0x11, 0, 2, 0x11, 0, 3, 0x11, 0, 0xff, 0xd9]).toString("base64");

test("a button with that name is found without a model, and a doubt is never guessed away", () => {
  const s = screen([row("Button", "Continue", 500, 600), row("Button", "Add to cart, $12", 500, 700), row("Other", "Subscribe", 900, 100), row("Button", "Save", 100, 100), row("Button", "Save", 700, 100), row("StaticText", "Continue reading below to learn more about it", 100, 400)]);
  for (const say of ["click continue", "Tap the Continue button right in front of me", "can you press continue please", "hit Continue for me"]) assert.equal(named(say, s)?.text, "Continue", say);
  assert.equal(named("click add to cart", s)?.text, "Add to cart, $12");
  assert.equal(named("click subscribe", s)?.text, "Subscribe", "a control iOS only calls Other counts");
  for (const say of ["click save", "click the blue button", "click the one on the left", "what does continue do", "click continue and then save"]) assert.equal(named(say, s), null, say);
  assert.equal(named("click continue", { ...s, blind: true }), null, "nothing is certain when the app can't be read");
});

test("a place in the picture is an action, also with words around it", () => {
  assert.deepEqual(parseLine('tap @640,400 "Subscribe"'), { op: "tap", n: [], at: { x: 640, y: 400 }, on: "Subscribe" });
  assert.deepEqual(parseLine('tap @(640, 400) "I agree" checkbox'), { op: "tap", n: [], at: { x: 640, y: 400 }, on: "I agree" });
  assert.equal(parseLine("scroll around and look"), null);
  assert.deepEqual(jpegSize(Buffer.from(jpeg(1180, 820), "base64")), { w: 1180, h: 820 }); assert.equal(jpegSize(Buffer.from("no picture")), null);
});

async function rig(t: TestContext) {
  const runner = new FakeRunner(), hands = new Hands(new HttpTransport(await runner.listen()), null);
  t.after(() => runner.close());
  await hands.client.pair("test"); runner.calls.length = 0;
  const pad = runner.ipad, real = pad.dispatch.bind(pad), front = { answer: {} as Record<string, unknown>, tapped: [] as number[][] };
  pad.dispatch = ((m: string, p: any) => {
    if (m === "page_source") return { ...(real(m, p) as object), ...front.answer };
    if (m === "screenshot") return { data: jpeg(1180, 820), mime: "image/jpeg" };
    if (m === "tap" || m === "tap_points") { front.tapped.push(p.points?.[0] ? [p.points[0].x, p.points[0].y] : [p.x, p.y]); return { ok: true, screen_changed: true }; }
    return real(m, p);
  }) as typeof pad.dispatch;
  return { hands, pad, front };
}

test("an app nobody can name: the Home Screen behind it is not taken for it, and the picture is used", async t => {
  const { hands, front } = await rig(t);
  front.answer = { source: tree([row("Icon", "Safari", 40, 40), row("Icon", "Mail", 140, 40)]), bundle_id: "com.apple.springboard", foreground_unknown: true };
  const { screen: s } = await hands.read();
  assert.equal(s.blind, true); assert.deepEqual(s.elements, []);
  const seen: unknown[] = [];
  const r = await screenLoop("click subscribe", { hands, gate: async () => ({ allow: true }), chat: async (m, on) => {
    seen.push(m.at(-1)!.content); const text = seen.length === 1 ? 'tap @640,400 "Subscribe" then done "Tapped Subscribe."' : 'done "Tapped Subscribe."';
    on(text); return { text, input: 1, output: 1, model: "m", ms: 1, firstTokenMs: 1 };
  } });
  assert.ok(JSON.stringify(seen[0]).includes("image/jpeg"), "the model sees the screen"); assert.ok(!JSON.stringify(seen[0]).includes("Safari"));
  assert.deepEqual(front.tapped, [[640, 400]], "one tap, where it is"); assert.equal(r.ok, true); assert.equal(r.steps.length, 1);
});

test("the new helper says what the app calls itself, and it keeps that name", async t => {
  const { hands, front } = await rig(t);
  front.answer = { source: tree([row("Button", "New invoice", 900, 40)]), bundle_id: undefined, front_unnamed: true, front_name: "Ledgerly" };
  const { screen: s } = await hands.read();
  assert.match(s.app, /^unnamed\./); assert.ok(!s.blind); assert.equal(named("click new invoice", s)?.text, "New invoice");
  assert.match((await hands.inFront()).app, /^unnamed\./);
});
