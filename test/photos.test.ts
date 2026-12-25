// Their own photos: which ones a sentence means, and that nothing but what is needed leaves the device.
import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { Wingman } from "../src/brain/wingman.ts";
import { openDb } from "../src/core/db.ts";
import { photos, span } from "../src/core/photos.ts";
import { route } from "../src/core/router.ts";

const now = Date.UTC(2026, 11, 25, 15, 0), tz = "America/New_York", ask = (s: string, shown = false) => photos(s, now, tz, shown);
const day = (t?: number) => t == null ? null : new Date(t).toLocaleString("en-CA", { timeZone: tz, dateStyle: "short", timeStyle: "short", hourCycle: "h23" }).replace(", ", " ");
const days = (s: string) => { const x = span(s, now, tz); return x && [day(x.from), day(x.to), x.said]; };

test("days that were, on their clock", () => {
  assert.deepEqual(days("last weekend"), ["2026-12-19 00:00", "2026-12-21 00:00", "from last weekend"]); assert.deepEqual(days("last week"), ["2026-12-14 00:00", "2026-12-21 00:00", "from last week"]); assert.deepEqual(days("yesterday"), ["2026-12-24 00:00", "2026-12-25 00:00", "from yesterday"]); assert.deepEqual(days("july"), ["2026-07-01 00:00", "2026-08-01 00:00", "from July"]);
  assert.deepEqual(days("last december"), ["2025-12-01 00:00", "2026-01-01 00:00", "from December"]); assert.deepEqual(days("last summer"), ["2026-06-01 00:00", "2026-09-01 00:00", "from last summer"]); assert.deepEqual(days("older than a month"), [null, "2026-11-25 00:00", "older than a month"]); assert.deepEqual(days("christmas"), ["2026-12-25 00:00", null, "from Christmas"]); assert.deepEqual(days("last christmas"), ["2025-12-25 00:00", "2025-12-26 00:00", "from Christmas"]); assert.deepEqual(days("friday"), ["2026-12-18 00:00", "2026-12-19 00:00", "from Friday"]);
  for (const s of ["tomorrow", "paris", "the dog", "next week"]) assert.equal(days(s), null, s);
});
test("the day after a holiday it was yesterday, and before a month is before its first day", () => {
  const on = (s: string, t: number) => { const x = span(s, t, tz); return x && [day(x.from)?.slice(0, 10), day(x.to)?.slice(0, 10)]; };
  assert.deepEqual(on("christmas", Date.UTC(2026, 11, 26, 15)), ["2026-12-25", "2026-12-26"]); assert.deepEqual(on("last christmas", Date.UTC(2026, 11, 26, 15)), ["2025-12-25", "2025-12-26"]); assert.deepEqual(on("july 4", Date.UTC(2026, 6, 5, 15)), ["2026-07-04", "2026-07-05"]); assert.deepEqual(on("halloween", Date.UTC(2026, 0, 5, 15)), ["2025-10-31", "2025-11-01"]); assert.deepEqual(on("last halloween", Date.UTC(2026, 11, 26, 15)), ["2026-10-31", "2026-11-01"]);
  assert.deepEqual(on("before last year", now), [undefined, "2025-01-01"]); assert.deepEqual(on("before last month", now), [undefined, "2026-11-01"]); assert.deepEqual(on("before christmas", Date.UTC(2026, 11, 26, 15)), [undefined, "2026-12-25"]); assert.equal(span("over a month old", now, tz), null);
});
test("what they ask of their photos", () => {
  assert.deepEqual(ask("show me the last photo i took"), { do: "show", kind: "photo", last: 1 }); assert.equal(ask("show me my photos from last weekend")?.span?.said, "from last weekend"); assert.deepEqual(ask("find the photo of the dog"), { do: "show", kind: "photo", about: "dog", maybe: true }); assert.deepEqual(ask("find my photo of the dog"), { do: "show", kind: "photo", about: "dog" }); assert.deepEqual(ask("search my photos for the wifi password"), { do: "show", kind: "photo", about: "wifi password" });
  const both = ask("show me my photos of the dog from last summer"); assert.equal(both?.about, "dog"); assert.equal(both?.span?.said, "from last summer"); assert.deepEqual(ask("how many screenshots do i have"), { do: "count", kind: "screenshot" }); assert.deepEqual(ask("delete all my screenshots"), { do: "delete", kind: "screenshot" }); assert.deepEqual(ask("delete my last 3 photos"), { do: "delete", kind: "photo", last: 3 }); assert.equal(ask("delete those", true)?.those, true);
});
test("the world's pictures, a page's pictures and everything they have are left alone", () => {
  for (const s of ["show me pictures of paris", "show me my photos", "find a photo of a cat for my website", "delete all my photos", "delete the photo", "delete the photo on the page", "delete photos of my ex", "delete those", "how many pictures are in a roll of film", "what's in my last photo", "list the last photo i took on ebay", "show me videos about card grading", "show me the latest pictures of the new iphone", "show me pictures of the parade from yesterday", "find the video of the moon landing", "show me the last video mrbeast uploaded", "show me the latest videos", "show me the newest pictures", "show me the last video", "show me videos from yesterday"]) assert.equal(ask(s), null, s);
  assert.equal(route("delete all my screenshots", { photos: "there" }).lane, "photos"); assert.notEqual(route("delete all my screenshots", {}).lane, "photos"); assert.equal(route("yes", { photos: "shown", question: "Send it" }).lane, "control");
});

const jpg = (n: number) => Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(40, n), Buffer.from([0xff, 0xd9])]);
test("shown from the device, deleted by iOS, and handed over one by one", async () => {
  const d = mkdtempSync(join(tmpdir(), "wph-")), w: any = new Wingman({ dataDir: d, db: openDb(join(d, "w.db")) }), got: any[] = []; let gone = 3;
  w.canDo({}, "ipad", ["photos", "open"], (o: any) => { got.push(o.args); const a = o.args; let r: any = {};
    if (a.do === "find") r = { count: 3, items: [1, 2, 3].map(i => ({ id: `p${i}`, at: Date.now() - i * 60_000 })), limited: false };
    if (a.do === "get") { a.ids.forEach((id: string, i: number) => assert.equal(w.photos.take(a.ticket, i, jpg(Number(id.slice(1)))), true)); assert.equal(w.photos.take(a.ticket, 99, jpg(1)), false); r = "ok"; } if (a.do === "delete") r = { deleted: gone };
    setTimeout(() => w.answered(o.id, true, r), 1); });
  const r = await w.handle("show me my last 3 photos"); assert.equal(r.say, "The last 3."); assert.deepEqual(w.shelf.ofTask(r.task).map((c: any) => c.card), [{ kind: "photos", ids: ["p1", "p2", "p3"], count: 3 }]); assert.equal(got.length, 1); // only names, no picture
  const see = await w.photos.tool({ do: "look", which: "1,3" }); assert.deepEqual(see.pictures.map((p: Buffer) => p[10]), [1, 3]); assert.equal(w.eyes.last.length, 2); assert.equal(w.photos.take(got.at(-1).ticket, 0, jpg(9)), false); // the ticket is used up
  assert.match((await w.photos.tool({ do: "find", last: 3 })).text, /^3 found, newest first:\n1\. photo, /); await assert.rejects(() => w.photos.tool({ do: "look", which: "the red one" }), /by number/);
  await assert.rejects(() => w.photos.tool({ do: "delete" }), /which/); assert.equal((await w.handle("delete those")).say, "3 are deleted. For 30 days they lie in Recently Deleted."); assert.deepEqual(got.at(-1).ids, ["p1", "p2", "p3"]); gone = 0; assert.equal((await w.handle("delete my screenshots older than a month")).say, "Nothing was deleted."); assert.equal(got.at(-1).kind, "screenshot"); assert.ok(got.at(-1).to);
});
test("those are the ones that were found last, all of them, and none when the last search found nothing", async () => {
  const d = mkdtempSync(join(tmpdir(), "wpt-")), w: any = new Wingman({ dataDir: d, db: openDb(join(d, "w.db")) }), got: any[] = [];
  w.canDo({}, "ipad", ["photos", "open"], (o: any) => { const a = o.args; got.push(a); const n = a.kind === "video" ? 0 : 142; setTimeout(() => w.answered(o.id, true, a.do === "delete" ? { deleted: a.ids?.length ?? n, none: a.ids?.length === 0 } : { count: n, items: Array.from({ length: Math.min(n, 60) }, (_, i) => ({ id: `s${i}`, at: Date.now() })) }), 1); });
  assert.equal((await w.handle("how many screenshots do I have")).say, "142 screenshots."); assert.match((await w.handle("delete them")).say, /^142 are deleted/); const a = got.at(-1); assert.equal(a.ids, undefined); assert.equal(a.kind, "screenshot"); assert.ok(Date.parse(a.to) <= Date.now()); // none that was taken since
  await w.handle("show me my screenshots"); assert.equal((await w.handle("show me my videos from today")).say, "There are no videos from today."); assert.equal(w.photos.recent(), false); assert.notEqual(route("delete them", { photos: "there" }).lane, "photos");
});
test("photos of things go onto a list like things held up to the camera", async () => {
  const d = mkdtempSync(join(tmpdir(), "wpl-")), w: any = new Wingman({ dataDir: d, db: openDb(join(d, "w.db")) }); let n = 0;
  w.minis.save({ title: "Cards", one: "card", icon: "rectangle.stack", fields: [{ key: "name", label: "Name", type: "text", need: true }], totals: [], show: { title: "name", under: [] } });
  w.eyes.read = async (_ask: string, p: Buffer) => p[10] === 3 ? '{"things":[],"why":"nothing"}' : JSON.stringify({ things: [{ data: { name: `Card ${p[10]}` } }] });
  w.canDo({}, "ipad", ["photos", "open"], (o: any) => { const a = o.args; n++; if (a.do === "get") a.ids.forEach((id: string, i: number) => w.photos.take(a.ticket, i, jpg(Number(id.slice(1))))); setTimeout(() => w.answered(o.id, true, a.do === "find" ? { count: 3, items: [1, 2, 3].map(i => ({ id: `p${i}`, at: Date.now() })) } : "ok"), 1); });
  await w.photos.tool({ do: "find", last: 3 }); const r = await w.photos.tool({ do: "list", which: "all", app: "Cards" }); assert.match(r.text, /^2 written down: Card [12], Card [12]\. 1 photo had nothing to read on it\./); const m = w.minis.find("Cards"); assert.equal(w.minis.rows(m).length, 2); assert.equal(w.eyes.now, null); assert.ok(n >= 2);
});
