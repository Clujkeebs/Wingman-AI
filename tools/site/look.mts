// The pictures for /look: the real page of this repository, in a real browser, with a brain behind it that knows only made-up things and has no AI.
// Run it again when the page looks different: npx tsx tools/site/look.mts [name]    It writes web/pictures/look-*.webp.
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { chromium, type Page } from "playwright-core";

for (const k of ["OPENROUTER_API_KEY", "ANTHROPIC_API_KEY", "GITHUB_TOKEN", "TACT_MCP_TOKEN"]) delete process.env[k];
Object.assign(process.env, { WINGMAN_QUIET: "1", WINGMAN_WARM: "0", WINGMAN_TZ: "America/New_York", WINGMAN_TOKEN: "only-for-the-pictures-only-for-the-pictures", CLAUDE_CODE_OAUTH_TOKEN: "stand-in", WINGMAN_PUBLIC_URL: "http://127.0.0.1", WINGMAN_PARALLEL: "6" });
const { openDb } = await import("../../src/core/db.ts"), { Wingman } = await import("../../src/brain/wingman.ts"), { startServer } = await import("../../src/brain/server.ts");
const dir = mkdtempSync(join(tmpdir(), "wm-look-")), w: any = new Wingman({ dataDir: dir, db: openDb(join(dir, "w.db")) }), srv: any = startServer(w, 0); await new Promise<void>(r => srv.address() ? r() : srv.once("listening", () => r()));
const at = `http://127.0.0.1:${srv.address().port}`, wait = (ms: number) => new Promise(r => setTimeout(r, ms)), only = process.argv[2]; w.notices.setQuiet("off");

// ---------- who is there, and what they do. The same six as on the front page. ----------
const WORKS: Record<string, string> = { Scout: "Looking at shop 7 of 10", Knox: "Running the tests, 25 of 48 pass" };
const SAYS: Record<string, string> = {
  Posy: "Eleven mails came in overnight. **Two need you**, and both answers are written.", Olive: "Chapter 4 is short now: half a page, and three questions for you.",
  Rosa: "Both get you there on Friday, May 14. The train takes the day and is half the price.\nQUESTION: Train or flight to Montreal?\nOPTIONS: Train, $79 | Flight, $164", Bill: "All 23 receipts are in the table. The water bill is due on Friday.",
};
w.runAgent = async (_w: any, a: any, run: any) => {
  const out = { text: "", sessionId: "s", tokensIn: 4200, tokensOut: 300, costUsd: 0, ms: 1, ok: true, rateLimited: false, model: "m" }; if (WORKS[a.name]) { run.onStep?.(WORKS[a.name], "tool", "doing"); await new Promise<void>(r => run.signal.aborted ? r() : run.signal.addEventListener("abort", () => r(), { once: true })); return { ...out, ok: false, error: "stopped" }; }
  run.onAnswer?.(SAYS[a.name] ?? "Done."); return { ...out, text: SAYS[a.name] ?? "Done." };
};
const make = (name: string, shape: string, kin: string, role: string, first?: string) => { const a = w.makeAgent({ name, role }, first); w.setBird(a, { shape, kin }); return a; };
const scout = make("Scout", "toucan", "cobalt", "Watches the price of one bike in ten shops", "Tell me when the blue bike costs less than $400"), knox = make("Knox", "woodpecker", "tangerine", "Builds the new checkout", "Build my shop a new checkout");
make("Posy", "pelican", "lagoon", "Reads the mail and writes the answers", "Go through what came in overnight"); const rosa = make("Rosa", "flamingo", "raspberry", "Plans the trip to Montreal", "Find the best way to Montreal in May"); make("Bill", "duck", "sun", "Turns receipts into one table", "Put this month’s receipts in the table"); make("Olive", "owl", "leaf", "Reads long chapters and makes them short", "Make chapter 4 short");
for (const [what, done] of [["Read all the code and write a plan", "plan.md"], ["Build the form and the total", "both work"], ["Fix what breaks on phones", "tried at 390 wide"], ["Run all tests until they pass", ""]] as const) { const i = w.runs.add(knox.id, what, "it is shown", "you"); if (done) w.runs.close(i.id, knox.id, "done", done); }
for (const [what, done] of [["Write down ten shops", "ten are in the table"], ["Look at each one", ""]] as const) { const i = w.runs.add(scout.id, what, "it is in the table", "you"); if (done) w.runs.close(i.id, scout.id, "done", done); }
w.tables.add(scout.id, "Prices", [["Mon", 449], ["Tue", 449], ["Wed", 439], ["Thu", 439], ["Fri", 425], ["Sat", 419]].map(([day, price]) => ({ day, shop: "Harbor Cycles", price })));
w.known.add(scout.id, "The blue one, size M", "owner"); w.known.add(scout.id, "Only shops that deliver", "owner"); w.routines.add(scout, { task: "Look at the ten shops", schedule: "daily 07:00", title: "Look at the ten shops" });
w.agents.say(scout.id, "agent", "It’s **$419** at Harbor Cycles today, $6 less than yesterday. The other nine haven’t moved.\n\nI’ll keep looking every morning."); w.show({ kind: "chart", title: "The blue one, this week", type: "line", unit: "$", series: [{ points: [["Mon", 449], ["Tue", 449], ["Wed", 439], ["Thu", 439], ["Fri", 425], ["Sat", 419]] }] }, { agent: scout });
await wait(700); w.show({ kind: "table", title: "New York to Montreal, May 14", columns: ["", "Leaves", "There at", "Price"], rows: [["Train", "8:15 AM", "7:10 PM", "$79"], ["Flight", "9:30 AM", "11:05 AM", "$164"]] }, { agent: rosa });

// ---------- what was said to Wingman ----------
const TALK: [string, string, object?][] = [
  ["How much did I spend on food this month?", "$412 so far, $38 less than last month at this point.", { kind: "chart", title: "Food, week by week", type: "bar", unit: "$", series: [{ points: [["Week 1", 118], ["Week 2", 96], ["Week 3", 107], ["Week 4", 91]] }] }],
  ["What do I still need for Saturday’s market?", "Three things. The rest is packed.", { kind: "checklist", title: "Before Saturday", items: ["Print the price tags", "Change for the cash box", "Ask Dana about the second table"] }],
];
w.quick = async (g: string, task: number) => { const t = TALK.find(x => g.includes(x[0].slice(0, 20))) ?? TALK[2]!; if (t[2]) w.show(t[2], { task }); return { task, lane: "quick", say: t[1], ok: true, tokens: 1, model: "x" }; };
for (const [ask] of TALK) await w.handle(ask, { source: "voice", device: "ipad" }).catch((e: any) => console.log(ask, e.message));

// ---------- the pictures ----------
const b = await chromium.launch({ headless: true, chromiumSandbox: false, ...(process.env.WINGMAN_CHROMIUM ? { executablePath: process.env.WINGMAN_CHROMIUM } : {}) });
/** As webp, which the browser itself can write. */
async function keep(p: Page, name: string, scale: number) {
  const png = await p.screenshot({ type: "png" }), c = await b.newContext(), q = await c.newPage(); await q.goto("about:blank");
  const s = await q.evaluate(async src => { const i = new Image(); i.src = src; await i.decode(); const c = document.createElement("canvas"); c.width = i.naturalWidth; c.height = i.naturalHeight; c.getContext("2d")!.drawImage(i, 0, 0); return [c.toDataURL("image/webp", .82), i.naturalWidth, i.naturalHeight] as const; }, `data:image/png;base64,${png.toString("base64")}`); await c.close();
  const f = Buffer.from(s[0].split(",")[1]!, "base64"); writeFileSync(new URL(`../../web/pictures/look-${name}.webp`, import.meta.url), f); console.log(`look-${name}.webp  ${s[1]}x${s[2]} (${Math.round(s[1] / scale)} wide)  ${Math.round(f.length / 1000)} kB`);
}
async function shot(name: string, width: number, height: number, o: { scale: number; dark?: boolean; touch?: boolean }, go: (p: Page) => Promise<unknown>) {
  if (only && only !== name) return; const c = await b.newContext({ viewport: { width, height }, deviceScaleFactor: o.scale, colorScheme: o.dark ? "dark" : "light", reducedMotion: "reduce", isMobile: !!o.touch && width < 500, hasTouch: !!o.touch, locale: "en-US", timezoneId: "America/New_York" }), p = await c.newPage(); p.setDefaultTimeout(20_000);
  await c.request.post(`${at}/door/key`, { data: { key: process.env.WINGMAN_TOKEN } }); await p.goto(`${at}/app`); await p.waitForSelector(".desk"); await wait(900); await go(p); await wait(900); await keep(p, name, o.scale); await c.close();
}
const who = (p: Page, name: string) => p.click(`.who:has-text("${name}")`), bottom = (p: Page) => p.evaluate(() => document.querySelectorAll(".log, .talk .scroll, .thread").forEach(x => { x.scrollTop = x.scrollHeight; }));
await shot("computer", 1440, 900, { scale: 1.5 }, bottom);
await shot("agent", 1440, 900, { scale: 1.5 }, p => who(p, "Scout"));
await shot("ipad", 1180, 820, { scale: 1.5, touch: true }, async p => { await who(p, "Rosa"); });
await shot("phone", 390, 844, { scale: 2, touch: true }, bottom);
await shot("phone-list", 390, 844, { scale: 2, touch: true, dark: true }, async p => { await p.tap(".head .back"); });
await b.close(); w.kill.abort(); srv.close(); srv.closeAllConnections?.(); rmSync(dir, { recursive: true, force: true }); process.exit(0);
