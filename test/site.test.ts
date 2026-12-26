// The public website: every page says what search engines, AI crawlers and link previews need, nothing leads nowhere, and what the questions claim
// is still so in the code.
import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdtempSync, readdirSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { brotliDecompressSync, gunzipSync } from "node:zlib";
import { get as ask } from "node:http";
import { chromium } from "playwright-core";
import { openDb } from "../src/core/db.ts";
import { PRESETS } from "../src/core/ais.ts";
import { CATALOG } from "../src/brain/catalog.ts";
import { Browsers } from "../src/hands/browser.ts";
import { changes, faq, markdown, PAGES, PUBLIC } from "../src/brain/site.ts";
import { startServer } from "../src/brain/server.ts";
import { Wingman } from "../src/brain/wingman.ts";

process.env.WINGMAN_QUIET = "1"; process.env.WINGMAN_WARM = "0"; process.env.WINGMAN_TZ = "America/New_York"; process.env.WINGMAN_TOKEN = "test-token-test-token-test-token"; for (const k of ["OPENROUTER_API_KEY", "ANTHROPIC_API_KEY", "CLAUDE_CODE_OAUTH_TOKEN", "WINGMAN_CONTACT"]) delete process.env[k];
const root = join(import.meta.dirname, ".."), BASE = "https://wingman.example", skip = Browsers.here ? false : "no browser is installed here";
async function open(t: any, dir = mkdtempSync(join(tmpdir(), "wm-site-")), base = BASE) {
  process.env.WINGMAN_PUBLIC_URL = base; const w: any = new Wingman({ dataDir: dir, db: openDb(join(dir, "w.db")) }); delete process.env.WINGMAN_PUBLIC_URL; const srv: any = startServer(w, 0); await new Promise<void>(r => srv.address() ? r() : srv.once("listening", r)); const shut = () => { srv.close(); srv.closeAllConnections?.(); w.kill.abort(); }; t.after(shut);
  const at = `http://127.0.0.1:${srv.address().port}`; return { w, at, dir, shut, get: (p: string, headers = {}, method = "GET") => fetch(at + p, { headers, method, redirect: "manual" }) };
}
const meta = (html: string, name: string) => html.match(new RegExp(`<meta (?:name|property)="${name}" content="([^"]*)">`))?.[1];
/** Width and height of a JPEG, PNG or WebP. */
function sizeOf(f: Buffer): [number, number] { if (f.readUInt32BE(0) === 0x89504e47) return [f.readUInt32BE(16), f.readUInt32BE(20)]; if (f.toString("latin1", 0, 4) === "RIFF") return f.toString("latin1", 12, 16) === "VP8X" ? [1 + f.readUIntLE(24, 3), 1 + f.readUIntLE(27, 3)] : [f.readUInt16LE(26) & 0x3fff, f.readUInt16LE(28) & 0x3fff]; for (let i = 2; i < f.length;) { const m = f[i + 1]!; if (m >= 0xc0 && m <= 0xc3) return [f.readUInt16BE(i + 7), f.readUInt16BE(i + 5)]; i += 2 + f.readUInt16BE(i + 2); } return [0, 0]; }

test("every page has a head of its own, with whole addresses, and a picture that is there and has the right size", async t => {
  process.env.WINGMAN_SEARCH_GOOGLE = "abc_DEF-123456"; process.env.WINGMAN_SEARCH_BING = '"><script>'; t.after(() => { delete process.env.WINGMAN_SEARCH_GOOGLE; delete process.env.WINGMAN_SEARCH_BING; }); const { get } = await open(t), first = await (await get("/")).text(); assert.equal(meta(first, "google-site-verification"), "abc_DEF-123456"); assert.doesNotMatch(first, /msvalidate/);
  const titles = new Set<string>(), abouts = new Set<string>();
  for (const [p, x] of Object.entries(PAGES)) {
    const r = await get(p), html = await r.text(), title = html.match(/<title>(.*?)<\/title>/)![1]!, about = meta(html, "description")!; assert.equal(r.status, 200, p); assert.match(r.headers.get("content-security-policy")!, /script-src 'self'/); assert.doesNotMatch(html, /\{\{|<!--(?:head|top|foot|faq|changes)|undefined|lorem|TODO/i, p); assert.match(html, /^<!doctype html>\n<html lang="en">/); assert.equal(html.match(/<h1[ >]/g)?.length, 1, `${p} has one h1`);
    assert.ok(title.length >= 14 && title.length <= 72, `${p}: ${title.length} letters`); assert.ok(x.hidden || about.length >= 70 && about.length <= 175, `${p}: ${about.length} letters`); if (!x.hidden) { assert.ok(!titles.has(title) && !abouts.has(about), `${p} says something of its own`); titles.add(title); abouts.add(about); }
    if (x.hidden) { assert.match(html, /name="robots" content="noindex"/); assert.equal(r.headers.get("x-robots-tag"), "noindex"); assert.doesNotMatch(html, /rel="canonical"|ld\+json/); } else assert.match(html, new RegExp(`<link rel="canonical" href="${BASE}${p}">`));
    for (const k of ["og:title", "og:description", "og:url", "og:type", "og:site_name", "og:image:alt", "twitter:title", "twitter:image:alt"]) assert.ok(meta(html, k), `${p} ${k}`); assert.equal(meta(html, "twitter:card"), "summary_large_image");
    const img = meta(html, "og:image")!; assert.ok(img.startsWith(`${BASE}/`), "a link preview needs the whole address"); assert.equal(meta(html, "twitter:image"), img); const pic = await get(img.slice(BASE.length)); assert.equal(pic.status, 200, img); const f = Buffer.from(await pic.arrayBuffer()); assert.deepEqual(sizeOf(f), [1200, 630], img); assert.ok(f.length < 300_000, "small enough for every app that shows previews");
    // Headings go down one step at a time, and every picture says what is on it.
    let was = 1; for (const h of html.matchAll(/<h([1-6])[ >]/g)) { assert.ok(+h[1]! <= was + 1, `${p}: h${h[1]} after h${was}`); was = +h[1]!; } for (const i of html.matchAll(/<img\b[^>]*>/g)) { assert.match(i[0], /alt="[^"]{20,}"/); const at = i[0].match(/src="(.*?)"/)![1]!, [w, h] = [/width="(\d+)"/, /height="(\d+)"/].map(re => Number(i[0].match(re)![1])); assert.deepEqual(sizeOf(Buffer.from(await (await get(at)).arrayBuffer())), [w, h], at); }
  }
});

test("the facts for machines are true: no ratings, real questions, a path that exists", async t => {
  const { get } = await open(t), ld = async (p: string) => JSON.parse((await (await get(p)).text()).match(/<script type="application\/ld\+json">(.*?)<\/script>/)![1]!)["@graph"] as any[];
  const [site, org, app] = await ld("/"); assert.deepEqual([site["@type"], org["@type"], app["@type"]], ["WebSite", "Organization", "SoftwareApplication"]); assert.equal(app.offers.price, 0); assert.equal(app.license.includes("LICENSE-2.0"), /Version 2\.0/.test(readFileSync(join(root, "LICENSE"), "utf8"))); assert.doesNotMatch(JSON.stringify([site, org, app]), /ratingValue|aggregateRating|"review|founder/i); for (const u of [org.logo.url, app.image, ...app.screenshot]) assert.equal((await get(u.slice(BASE.length))).status, 200, u);
  const [page, crumbs] = await ld("/faq"), html = await (await get("/faq")).text(); assert.equal(page["@type"], "FAQPage"); assert.equal(page.mainEntity.length, faq().flatMap(t => t.list).length); for (const q of page.mainEntity) { const id = q.url.split("#")[1]; assert.ok(html.includes(`id="${id}"`)); assert.ok(html.includes(q.name.replace(/&/g, "&amp;"))); assert.doesNotMatch(q.acceptedAnswer.text, /\]\(/); }
  assert.deepEqual(crumbs.itemListElement.map((x: any) => x.item), [`${BASE}/`, `${BASE}/faq`]); assert.deepEqual((await ld("/partners/terms"))[1].itemListElement.map((x: any) => x.name), ["Wingman", "Partners", "Terms for partners"]);
});

test("every way on these pages leads somewhere, also to a place inside a page", async t => {
  const { get } = await open(t), pages: Record<string, string> = {}; for (const p of [...Object.keys(PAGES), "/app"]) pages[p] = await (await get(p)).text(); const files = new Set<string>();
  for (const [from, html] of Object.entries(pages)) { if (from === "/app") continue;
    for (const m of html.matchAll(/(?:href|src)="([^"]+)"/g)) { const to = m[1]!.replace(BASE, ""); if (/^(?:https?|mailto|blob):/.test(to)) { assert.match(to, /^https:\/\/(?:github\.com\/Clujkeebs\/|www\.apache\.org)|^mailto:/, `${from} leads to ${to}`); continue; } const [path, hash] = to.split("#") as [string, string?], on = path || from; if (hash && pages[on]) assert.ok(pages[on]!.includes(`id="${hash}"`), `${from} leads to ${to}`); if (path && !pages[path]) files.add(path); }
    for (const p of PUBLIC) if (p !== from && from !== "/partners/mine") assert.ok(html.includes(`href="${p}"`), `${from} leads to ${p}`); }
  for (const f of files) assert.ok([200, 302].includes((await get(f)).status), f); for (const m of readFileSync(join(root, "web/site.html"), "utf8").matchAll(/docs\/[\w.]+/g)) assert.ok(existsSync(join(root, m[0])));
  const lost = await get("/not-here", { accept: "text/html" }); assert.equal(lost.status, 404); assert.match(await lost.text(), /Nobody here/); assert.equal((await get("/not-here")).status, 401, "a program hears what it heard before"); assert.equal((await get("/v1/anything", { accept: "text/html" })).status, 401); const slash = await get("/faq/?r=abc"); assert.deepEqual([slash.status, slash.headers.get("location")], [301, "/faq?r=abc"]);
});

test("robots, sitemap, feed and the texts for AIs", async t => {
  const { get, w } = await open(t), text = async (p: string) => (await get(p)).text(), today = new Date().toISOString().slice(0, 10);
  const robots = await text("/robots.txt"), shut = [...robots.matchAll(/^Disallow: (.*)$/gm)].map(m => m[1]!); for (const p of ["/app", "/v1/", "/s/", "/i/", "/p/", "/l/", "/join/"]) assert.ok(shut.includes(p), p); for (const p of [...PUBLIC, "/?r=2222222222", "/pictures/card-faq.jpg", "/llms.txt"]) assert.ok(!shut.some(s => p.startsWith(s)), `${p} may be read`); for (const b of ["GPTBot", "OAI-SearchBot", "ClaudeBot", "PerplexityBot", "Google-Extended"]) assert.ok(robots.includes(`User-agent: ${b}\n`)); assert.ok(robots.endsWith(`Sitemap: ${BASE}/sitemap.xml\n`));
  const map = await text("/sitemap.xml"); assert.deepEqual([...map.matchAll(/<loc>(.*?)<\/loc>/g)].map(m => m[1]), PUBLIC.map(p => BASE + p)); assert.doesNotMatch(map, /partners\/mine|priority|changefreq/); for (const d of map.matchAll(/<lastmod>(.*?)<\/lastmod>/g)) assert.ok(/^\d{4}-\d\d-\d\d$/.test(d[1]!) && d[1]! <= today); assert.ok(map.includes(`${BASE}/changelog</loc><lastmod>${changes()[0]!.date}<`));
  const feed = await text("/changelog.xml"); assert.equal(feed.match(/<entry>/g)!.length, changes().length); assert.equal(new Set([...feed.matchAll(/<id>(.*?)<\/id>/g)].map(m => m[1])).size, changes().length + 1); assert.doesNotMatch(feed, /href=&quot;\/|\]\(/, "addresses in a feed are whole"); const ups = [...feed.matchAll(/<updated>(.*?)<\/updated>/g)].map(m => Date.parse(m[1]!)).slice(1); assert.ok(ups.every((u, i) => !i || u < ups[i - 1]!), "newest first");
  const llms = await text("/llms.txt"); assert.match(llms, /^# Wingman\n\n> /); for (const m of llms.matchAll(/\]\((https:\/\/wingman\.example[^)]+)\)/g)) assert.equal((await get(m[1]!.slice(BASE.length))).status, 200, m[1]); const full = await text("/llms-full.txt"); for (const q of faq().flatMap(t => t.list)) assert.ok(full.includes(q.q) && full.includes(q.a[0]!.replace(/\[([^\]]+)\]\([^)]+\)/g, "$1").slice(0, 60)), q.id); assert.doesNotMatch(full, /<\/?[a-z]+[ >]|&(?:amp|lt|quot);/); const md = await get("/faq.md"); assert.match(md.headers.get("content-type")!, /markdown/); assert.equal(md.headers.get("x-robots-tag"), "noindex"); assert.equal((await get("/partners/mine.md")).status, 401);
  void w; assert.equal(markdown('<main><h1>A  b</h1><p>One <b>two</b> <a href="/x">three</a> &amp; four.</p><ul><li>x</li><li>y</li></ul><p>z</p><table><tr><th>K</th><td>v</td></tr></table><form>no</form></main>', "https://h"), "# A b\n\nOne **two** [three](https://h/x) & four.\n\n- x\n- y\n\nz\n\n- **K**: v");
});

test("the day of a page is the day its words changed, not the day of a start", async t => {
  const one = await open(t), day = (m: string) => m.match(/\/faq<\/loc><lastmod>(.*?)</)![1]; await one.get("/sitemap.xml"); one.w.db.exec("update site_days set at='2026-12-20'; update site_days set sum='older words' where page='/terms'"); one.w.wipe(); one.shut(); one.w.db.close();
  const two = await open(t, one.dir), map = await (await two.get("/sitemap.xml")).text(); assert.equal(day(map), "2026-12-20", "also after a fresh start"); assert.ok(map.includes(`/terms</loc><lastmod>${new Date().toISOString().slice(0, 10)}<`), "other words, another day");
});

test("sent packed, once, and to a question for the head only the head", async t => {
  const { at, get } = await open(t), raw = (p: string, enc: string) => new Promise<{ how?: string; body: Buffer; tag: string; vary: string }>(ok => ask(at + p, { headers: { "accept-encoding": enc } }, r => { const l: Buffer[] = []; r.on("data", d => l.push(d)); r.on("end", () => ok({ how: r.headers["content-encoding"] as string, body: Buffer.concat(l), tag: r.headers.etag!, vary: r.headers.vary as string })); }));
  for (const p of ["/", "/faq", "/desk/site.css", "/desk/site.js"]) { const [n, b, g] = [await raw(p, "identity"), await raw(p, "gzip, br"), await raw(p, "gzip")]; assert.deepEqual([n.how, b.how, g.how], [undefined, "br", "gzip"]); assert.ok(brotliDecompressSync(b.body).equals(n.body) && gunzipSync(g.body).equals(n.body)); assert.ok(b.body.length < n.body.length / 2, p); assert.equal(b.vary, "accept-encoding"); assert.notEqual(b.tag, g.tag); assert.equal((await get(p, { "accept-encoding": "br", "if-none-match": b.tag })).status, 304); assert.equal((await get(p, { "accept-encoding": "br", "if-none-match": `W/${b.tag}` })).status, 304); }
  assert.equal((await raw("/desk/funnel-sans.woff2", "br")).how, undefined, "a font is packed already"); assert.match((await get("/desk/funnel-sans.woff2")).headers.get("cache-control")!, /max-age=\d{5}/); const h = await get("/faq", {}, "HEAD"); assert.equal(h.status, 200); assert.equal(await h.text(), ""); for (const p of ["/pictures/../index.html", "/pictures/x.svg", "/pictures/..%2Fsite.js"]) assert.notEqual((await get(p)).status, 200, p);
});

test("what the questions say is so: each one names its places in the code", () => {
  const all = faq().flatMap(t => t.list), text = (id: string) => all.find(q => q.id === id)!.a.join(" "); assert.ok(all.length >= 20 && all.length <= 32); assert.equal(new Set(all.map(q => q.id)).size, all.length);
  for (const q of all) { assert.match(q.id, /^[a-z-]+$/); assert.ok(q.q.endsWith("?")); assert.ok(q.a[0]!.length < 190, `${q.id}: the first sentence is the answer`); assert.ok(q.proof.length, `${q.id} names no proof`);
    for (const [file, words] of q.proof) { assert.ok(existsSync(join(root, file)), `“${q.q}” rests on ${file}, which is gone. Read the answer in web/faq.json again.`); assert.ok(readFileSync(join(root, file), "utf8").includes(words), `“${q.q}” rests on “${words}” in ${file}, which has changed. Read the answer in web/faq.json again and put it right.`); } }
  for (const q of all) for (const f of q.until ?? []) assert.ok(!existsSync(join(root, f)), `“${q.q}” was true until ${f} came. Write the answer in web/faq.json anew, and take the file out of "until".`);
  // The numbers and names in them.
  for (const p of PRESETS) if (!p.voices && p.id !== "other" && !p.free) assert.ok(text("which-ai").includes({ anthropic: "Claude", openai: "OpenAI" }[p.id] ?? p.name), `${p.name} can be picked, and the answer doesn't say so`); assert.ok(Math.abs(CATALOG.length - Number(text("connect").match(/About (\d+)/)![1])) <= 8, `there are ${CATALOG.length} now`);
  assert.doesNotMatch(JSON.stringify([faq(), changes()]), /[\u{1F300}-\u{1FAFF}]|\bseamless|revolution|best-in-class|world'?s (?:first|best)/iu);
});

test("what the pages to read say is so, too", () => {
  /** Page, words that stand on it, the file they rest on, and what stands there. No words: true only as long as the file is not there. */
  const RESTS: [string, string, string, string | null][] = [
    ["ipad-ai-agent", "iPadOS or iOS 18 or later", "ios/project.yml", 'iOS: "18.0"'], ["ipad-ai-agent", "Google doesn’t accept its own sign-in", "docs/AGENTS.md", "Google refuses its own sign-in in there"], ["ipad-ai-agent", "Your server only hears how many there are", "docs/EVERYDAY.md", "your server hears how many there are"], ["ipad-ai-agent", "The sound is never kept", "docs/EVERYDAY.md", "the sound is never kept"], ["ipad-ai-agent", "never learns where you are", "docs/EVERYDAY.md", "Your server never learns where"], ["ipad-ai-agent", "Apple’s own interfaces", "ios/Wingman/App/DeviceTools.swift", "EventKit"],
    ["self-hosted-ai-assistant", "WINGMAN_TACT=optional", "src/brain/main.ts", "WINGMAN_TACT=optional"], ["self-hosted-ai-assistant", "WINGMAN_PUBLIC_URL", "src/brain/wingman.ts", "process.env.WINGMAN_PUBLIC_URL"], ["self-hosted-ai-assistant", "/data", "Dockerfile", "WINGMAN_DATA=/data"], ["self-hosted-ai-assistant", "I set up this server myself", "web/desk.js", "I set up this server myself"], ["self-hosted-ai-assistant", "up to 25 people", "src/brain/people.ts", "MOST = 25"], ["self-hosted-ai-assistant", "system user of its own", "docs/AGENTS.md", "works as a system user of its own"], ["self-hosted-ai-assistant", "the agent doesn’t run and says why", "docs/AGENTS.md", "the agent does not run. It says why"], ["self-hosted-ai-assistant", "It isn’t built for thousands", "docs/LEAD.md", "For thousands of people the queue"],
    ["ai-automations", "looks every three minutes", "src/brain/agent.ts", "Mail is looked at every three minutes"], ["ai-automations", "waits up to two hours", "docs/EVERYDAY.md", "waits two hours for it"], ["ai-automations", "twenty times in a day", "src/brain/whens.ts", "const DAILY = 20"], ["ai-automations", "You get a web address with a long key in it", "src/brain/agent.ts", "/hooks/${id}?k=${w.hookKey(id)}"], ["ai-automations", "What stands in it can’t give orders", "src/core/jobs.ts", "asData(`watched"], ["ai-automations", "There’s no editor in which you connect steps by hand", "web/flows.js", null], ["ai-automations", "You don’t draw boxes and arrows", "web/flows.js", null],
    ["friends", "a week sooner", "src/core/referrals.ts", "SOONER = 7 * 86_400_000, FRIENDS = 10"], ["partners", "once a day for each visitor", "src/core/referrals.ts", "Once a day for each of them"], ["partners", "deleted within 30 days", "src/core/referrals.ts", "KEPT = 30 * DAY"], ["look", "page that opens in a browser", "tools/site/look.mts", "the real page of this repository"]];
  for (const [page, words, file, stands] of RESTS) { const html = readFileSync(join(root, `web/${page}.html`), "utf8"); if (!html.includes(words)) continue; const there = existsSync(join(root, file)); if (stands === null) assert.ok(!there, `web/${page}.html says “${words}”. That was true until ${file} came.`); else assert.ok(there && readFileSync(join(root, file), "utf8").includes(stands), `web/${page}.html says “${words}”, which rests on “${stands}” in ${file}. Read it again.`); }
});

test("what's new: dated, newest first, each with its own address, in words for people", () => {
  const l = changes(), today = new Date(Date.now() + 86_400_000).toISOString().slice(0, 10); assert.equal(new Set(l.map(c => c.id)).size, l.length); l.forEach((c, i) => { assert.match(c.id, /^[a-z0-9-]+$/); assert.match(c.date, /^\d{4}-\d\d-\d\d$/); assert.ok(c.date <= today && (!i || c.date <= l[i - 1]!.date), `${c.id} stands in the wrong place`); assert.ok(c.what.length && c.what.length <= 6); assert.doesNotMatch(`${c.title} ${c.what.join(" ")}`, /\b(?:refactor|commit|merge|CI|API route|endpoint|regex|\.ts)\b/); });
  assert.ok(readdirSync(join(root, "web/pictures")).length >= 16);
});

test("used in a real browser: find a question, get a link, see it count, ask to be a partner and hear the answer", { skip, timeout: 90_000 }, async t => {
  const { at, w } = await open(t, undefined, "http://127.0.0.1"), b = await chromium.launch({ headless: true, chromiumSandbox: false, ...(process.env.WINGMAN_CHROMIUM ? { executablePath: process.env.WINGMAN_CHROMIUM } : {}) }); t.after(() => b.close()); const wrong: string[] = [], AS = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 Chrome/140.0 Safari/537.36";
  const page = async (ip: string, o = {}) => { const c = await b.newContext({ userAgent: `${AS} ${ip}`, reducedMotion: "reduce", viewport: { width: 1200, height: 900 }, ...o }), p = await c.newPage(); p.setDefaultTimeout(9000); p.on("pageerror", e => wrong.push(e.message)); p.on("console", m => { if (m.type() === "error") wrong.push(`${m.text()} ${m.location().url}`); }); return { p, c }; }, here = (u: string) => u.replace("http://127.0.0.1/", `${at}/`);
  const { p, c } = await page("a"); await p.goto(`${at}/faq`); await p.fill("#seek", "my passwords"); await p.waitForFunction(() => document.querySelectorAll(".qa:not([hidden])").length < 6); assert.ok(await p.isVisible("#passwords")); assert.match((await p.textContent("#seek-say"))!, /^\d answers?$/); await p.fill("#seek", "zebra"); assert.match((await p.textContent("#seek-say"))!, /Nothing about that/); await p.evaluate(() => { location.hash = "cost"; }); await p.waitForSelector("#cost:not([hidden])"); assert.equal(await p.inputValue("#seek"), "");
  await p.goto(`${at}/friends`); await p.fill("#friend-mail", "kim"); await p.click("#friend-form button"); assert.match((await p.textContent("#friend-say"))!, /email address first/); await p.fill("#friend-mail", "kim@example.com"); await p.click("#friend-form button"); await p.waitForSelector("#friend .linkrow"); const link = await p.inputValue("#friend .linkrow input"), mine = await p.inputValue("#friend .linkrow >> nth=1 >> input"); assert.match(mine, /\/friends#[\w-]{32}$/);
  // A friend opens it, reads something else first, and asks on the front page. Who sent them went along without a cookie.
  const f = await page("b"); await f.p.goto(here(link)); await f.p.click('.top nav a[href^="/faq"]'); await f.p.waitForURL(/\/faq\?r=/); await f.p.click('.next a[href*="early"]'); await f.p.waitForURL(/\/\?r=.*#early/); await f.p.fill("#early-mail", "sam@example.com"); await f.p.click("#early-form button"); await f.p.waitForSelector(".yourlink .linkrow"); assert.deepEqual(await f.c.cookies(), []); assert.equal(await f.p.evaluate(() => localStorage.length + sessionStorage.length), 0);
  await p.goto(mine); await p.reload(); await p.waitForSelector(".sums"); assert.deepEqual(await p.locator(".sums b").allTextContents(), ["1", "1", "1"]); assert.equal(w.referrals.line().find((x: any) => x.email === "kim@example.com").friends, 1); await c.close();
  const k = await page("c", { viewport: { width: 390, height: 844 } }); await k.p.goto(`${at}/partners`); assert.ok(await k.p.evaluate(() => document.documentElement.scrollWidth <= innerWidth)); await k.p.fill("[name=name]", "<img src=x onerror=alert(1)>"); await k.p.fill("[name=email]", "k@example.com"); await k.p.fill("[name=place]", "kitchen.example.com"); await k.p.fill("[name=how]", "I film how I cook, and what helps me."); await k.p.click("#ask-form button"); assert.match((await k.p.textContent("#ask-say"))!, /Tick that/); await k.p.check("[name=terms]"); await k.p.click("#ask-form button"); await k.p.waitForFunction(() => /Tell us your name/.test(document.querySelector("#ask-say")?.textContent ?? "")); await k.p.fill("[name=name]", "Kim cooks"); await k.p.click("#ask-form button"); await k.p.waitForSelector("#ask .pill.dark:has-text('Open my page')"); const own = await k.p.inputValue("#ask .linkrow input");
  await k.p.goto(here(own)); await k.p.waitForSelector("text=Nobody has answered yet"); const id = w.referrals.all().partners[0].id; w.referrals.act({ do: "yes", id }); w.referrals.act({ do: "share", percent: 20, months: 12 }); await k.p.reload(); await k.p.click("text=I agree"); await k.p.waitForSelector("text=You agreed on"); w.referrals.act({ do: "earned", id, amount: "50", note: "January <b>" }); await k.p.reload(); await k.p.waitForSelector("td:has-text('USD 10.00')"); assert.equal(await k.p.locator("#mine td b").count(), 0); assert.ok(await k.p.evaluate(() => document.documentElement.scrollWidth <= innerWidth)); await k.c.close(); await f.c.close(); assert.deepEqual(wrong.filter(x => !/ 400 /.test(x)), []);
});

test("a phone can try sample work and design an animal without a session", { skip, timeout: 60000 }, async t => {
  const { at } = await open(t, undefined, "http://127.0.0.1");
  const b = await chromium.launch({ headless: true, chromiumSandbox: false, ...(process.env.WINGMAN_CHROMIUM ? { executablePath: process.env.WINGMAN_CHROMIUM } : {}) });
  t.after(() => b.close());
  const page = await b.newPage({ viewport: { width: 390, height: 844 }, colorScheme: "light", hasTouch: true });
  const errors: string[] = [];
  page.on("pageerror", e => errors.push(e.message));
  page.on("request", req => { if (new URL(req.url()).pathname.startsWith("/v1/")) errors.push(req.url()); });
  await page.goto(at + "/app");
  await page.click("text=Try in your browser");
  await page.getByRole("button", { name: "Add the train", exact: true }).click();
  await page.click("text=Board · 1 of 3");
  await page.waitForSelector("text=No ticket purchased", { timeout: 5000 });
  await page.goto(at + "/animals");
  // Check the shared drawing before it goes to the simulator. A 100-unit view box needs a visible silhouette.
  const { SHAPES, bird } = await import("../web/flock.js");
  const small = await page.evaluate(animals => {
    const stage = document.createElement("div");
    document.body.append(stage);
    const short = animals.filter(([, svg]) => {
      stage.innerHTML = svg;
      return stage.querySelector("svg")!.getBBox().height <= 70;
    }).map(([name]) => name);
    stage.remove();
    return short;
  }, SHAPES.map((name: string) => [name, bird(name, "leaf", { rest: true })]));
  assert.deepEqual(small, []);
  await page.selectOption("#studio select", "Safari");
  await page.click("button:text-is('Elephant')");
  await page.click('[aria-label="Violet"]');
  await page.waitForSelector("text=Violet Elephant");
  await page.click(".light-choice");
  await page.goto(at + "/");
  await page.waitForSelector('html[data-light="dim"]');
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  assert.deepEqual(errors, []);
});
