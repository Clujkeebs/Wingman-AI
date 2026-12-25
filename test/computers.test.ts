// Their own Mac or PC: one line brings it in, its key opens nothing else, and what is said about it is done there and nowhere else.
import { test, after } from "node:test";
import assert from "node:assert/strict";
import { execFile, execFileSync, spawn } from "node:child_process";
import { promisify } from "node:util";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync, chmodSync, symlinkSync, utimesSync } from "node:fs";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { WebSocket } from "ws";
import { openDb } from "../src/core/db.ts";
import { deskWords, sought } from "../src/core/desk.ts";
import { route } from "../src/core/router.ts";
import { script } from "../src/brain/helper.ts";
import { People } from "../src/brain/people.ts";
import { startServer } from "../src/brain/server.ts";
import { Wingman } from "../src/brain/wingman.ts";

process.env.WINGMAN_QUIET = "1"; process.env.WINGMAN_WARM = "0"; process.env.WINGMAN_TZ = "America/New_York"; process.env.WINGMAN_TOKEN = "owner-token-that-is-long-enough-for-this-test"; process.env.CLAUDE_CODE_OAUTH_TOKEN = "stand-in";
const dir = mkdtempSync(join(tmpdir(), "wm-pc-")), w: any = new Wingman({ dataDir: dir, db: openDb(join(dir, "w.db")) }), people = new People(w.db, dir, { publicUrl: "https://brain.example", command: ["true"], doors: w.doors }), srv = startServer(w, 0, people);
await new Promise<void>(r => srv.listening ? r() : srv.once("listening", () => r())); const at = `http://127.0.0.1:${(srv.address() as AddressInfo).port}`, owner = { authorization: `Bearer ${process.env.WINGMAN_TOKEN}` };
after(() => { people.stopAll(); srv.close(); srv.closeAllConnections(); });
const call = async (path: string, o: { method?: string; body?: unknown; h?: Record<string, string> } = {}) => { const r = await fetch(at + path, { method: o.method ?? (o.body ? "POST" : "GET"), headers: { ...(o.body ? { "content-type": "application/json" } : {}), ...o.h }, body: o.body ? JSON.stringify(o.body) : undefined }), t = await r.text(); let j: any = t; try { j = JSON.parse(t); } catch { /* words */ } return { code: r.status, body: j }; };
const ticket = async (h: Record<string, string> = owner) => { const l = (await call("/v1/doors/helper", { method: "POST", h })).body; return { ...l, word: String(l.mac).match(/helper\/([\w-]+)/)![1]! } as { mac: string; windows: string; word: string }; };
const until = async (ok: () => boolean) => { for (let i = 0; i < 200; i++) { if (ok()) return; await new Promise(r => setTimeout(r, 25)); } throw new Error("it never came"); };

/** A program that answers what it is told to, and remembers what it was asked. */
async function program(key: string, answers: Record<string, (a: any) => unknown>, os = "darwin") {
  const ws = new WebSocket(`${at.replace("http", "ws")}/v1/computer`, { headers: { authorization: `Door ${key}` } }), did: [string, any][] = []; await new Promise((yes, no) => { ws.on("open", yes); ws.on("error", no); });
  ws.on("message", async raw => { const m = JSON.parse(String(raw)); did.push([m.do, m.args]); try { ws.send(JSON.stringify({ id: m.id, ok: true, value: await answers[m.do]?.(m.args) ?? null })); } catch (e: any) { ws.send(JSON.stringify({ id: m.id, ok: false, error: e.message })); } });
  ws.send(JSON.stringify({ hello: { name: "Studio", os, version: "1", can: ["open", "find", "list", "read", "send", "save", "bin", "apps", "quit", "look", "volume", "media", "lock", "sleep", "copy", "pasted", "note"] } })); await until(() => w.computers.there); return { ws, did, last: () => did.at(-1) };
}
const FILES = [{ path: "~/Documents/Invoice March.pdf", name: "Invoice March.pdf", size: 240_000, changed: Date.now() - 86_400_000 }, { path: "~/Documents/Taxes/Invoice march old.pdf", name: "Invoice march old.pdf", size: 9000, changed: Date.now() - 40 * 86_400_000 }];
const say = (t: string, o: object = {}) => w.handle(t, { source: "voice", ...o });

test("one line lets it in, once, and its key opens its own line and nothing else", async () => {
  assert.equal((await call("/v1/doors/helper", { method: "POST" })).code, 401); const l = await ticket(); assert.match(l.mac, /^curl -fsSL http:\/\/[^ ]+\/helper\/[\w-]{24} \| sh$/); assert.match(l.windows, /^irm [^ ]+\.ps1 \| iex$/);
  const sh = (await call(`/helper/${l.word}`)).body, ps = (await call(`/helper/${l.word}.ps1`)).body; assert.match(sh, /shasum -a 256/); assert.match(sh, new RegExp(`join "http[^"]+" "${l.word}"`)); assert.match(ps, /Get-FileHash/); assert.match((await call(`/helper/${"x".repeat(24)}`)).body, /line is over/); assert.equal((await call("/helper/..%2f..%2fx")).code, 401);
  const join1 = (word: string, h = {}) => call("/door/helper", { body: { ticket: word, name: "Studio", os: "darwin" }, h }); assert.equal((await join1("y".repeat(24))).code, 410); assert.equal((await join1(l.word, { origin: "https://evil.example" })).code, 403);
  const k = await join1(l.word); assert.equal(k.code, 200); assert.equal((await join1(l.word)).code, 410, "a line works once"); const key = k.body.key; assert.equal(JSON.stringify(w.db.prepare("select * from doors").all()).includes(key), false);
  // Nothing of theirs can be read or said with it, in whichever way it is shown.
  for (const h of [{ authorization: `Door ${key}` }, { authorization: `Bearer ${key}` }, { cookie: `wingman_door=${key}`, "sec-fetch-site": "same-origin" }]) for (const p of ["/v1/home", "/v1/doors", "/v1/files", "/v1/me"]) assert.equal((await call(p, { h: h as any })).code, 401, p);
  const sock = (path: string, h: Record<string, string>) => new Promise<string>(r => { const s = new WebSocket(at.replace("http", "ws") + path, { headers: h }); s.on("open", () => { s.close(); r("open"); }); s.on("error", () => r("shut")); });
  assert.equal(await sock("/v1/dot?device=x", { authorization: `Door ${key}` }), "shut"); assert.equal(await sock("/v1/computer", { authorization: `Bearer ${process.env.WINGMAN_TOKEN}` }), "shut", "and the other keys don't pretend to be a computer"); assert.equal(await sock("/v1/computer", { authorization: `Door ${key}`, origin: "https://evil.example" }), "shut");
  assert.equal((await call(`/v1/computer/${"z".repeat(32)}`, { method: "POST", body: { a: 1 }, h: { authorization: `Door ${key}` } })).code, 400, "no file comes in that nobody asked for");
  const p = await program(key, {}); const list = (await call("/v1/doors", { h: owner })).body.list; assert.deepEqual([list[0].helper, list[0].on, list[0].name], [true, true, "Studio"]);
  const over = new Promise(r => p.ws.on("close", r)); assert.match((await say("sign my computers out")).say, /signed out/); await over; assert.equal(w.computers.there, false); assert.equal(await sock("/v1/computer", { authorization: `Door ${key}` }), "shut"); assert.match((await say("open Figma on my computer")).say, /one line to paste/);
});
test("what they say about their computer happens there", async () => {
  const key = (await call("/door/helper", { body: { ticket: (await ticket()).word, name: "Studio", os: "darwin" } })).body.key, up = async (a: any, body = "%PDF hello") => { const r = await fetch(`${at}/v1/computer/${a.to}`, { method: "POST", headers: { authorization: `Door ${key}`, "x-name": encodeURIComponent(a.path.split("/").at(-1)) }, body }); assert.equal(r.status, 200); return { path: a.path }; };
  let saved = ""; const p = await program(key, {
    open: a => { if (a.app && !/^figma$/i.test(a.app)) throw new Error(`there is no app called ${a.app} on this Mac`); return { opened: a.app ? "Figma" : a.url ?? a.path }; }, find: a => ({ files: /invoice/.test(a.words ?? "") ? FILES : a.kind === "picture" ? [FILES[0]] : [] }), list: () => ({ files: FILES }), send: a => up(a), save: async a => { saved = await (await fetch(`${at}/v1/computer/${a.to}`, { headers: { authorization: `Door ${key}` } })).text(); return { path: `~/Downloads/${a.name}` }; },
    apps: () => ({ apps: [{ name: "Safari", front: true, title: "Card prices" }, { name: "Notes" }] }), quit: a => ({ quit: a.app }), volume: a => ({ volume: a.volume ?? 40 + (a.by ?? 0), mute: !!a.mute }), look: () => ({ screens: [Buffer.from([0xff, 0xd8, 1, 2]).toString("base64")] }), pasted: () => ({ text: "sk-ant-api03-abcdefghijklmnopqrstuvwxyz0123456789" }), bin: () => null, lock: () => null });
  assert.equal((await say("open Figma on my computer")).say, "Opened Figma on your Mac."); assert.equal((await say("can you open ebay.com on my mac please")).say, "Opened ebay.com on your Mac."); assert.deepEqual(p.last(), ["open", { url: "https://ebay.com" }]);
  assert.equal((await say("open YouTube on my computer")).say, "Opened YouTube on your Mac."); assert.deepEqual(p.last(), ["open", { url: "https://www.youtube.com" }], "no app of that name, so its page");
  assert.equal((await say("open Figma and YouTube on my computer")).say, "Opened Figma and YouTube on your Mac."); const were = p.did.length; assert.match((await say("type hello into Slack on my computer")).say, /^I can't type on your Mac/); assert.equal(p.did.length, were);
  // Several fit: they pick, and the pick is understood.
  const r = await say("send me the invoice pdf from my mac"); assert.equal(r.say, "Which one? 2 fit."); const card = w.shelf.ofTask(r.task)[0].card; assert.equal(card.button, "Send me"); assert.deepEqual(card.items.map((i: any) => [i.title, i.value]), [["Invoice March.pdf", "240 kB"], ["Invoice march old.pdf", "9 kB"]]); assert.match(card.items[1].note, /^Documents, Taxes, on /);
  const sent = await say("Send me: Invoice March.pdf"); assert.match(sent.say, /^Here is Invoice March\.pdf, changed yesterday\.$/); const f = w.shelf.ofTask(sent.task)[0].card; assert.equal(f.kind, "file"); assert.equal(readFileSync(w.shelf.open(f.id).path, "utf8"), "%PDF hello");
  assert.equal((await say("put that on my computer")).say, "Invoice March.pdf is in Downloads on your Mac."); assert.equal(saved, "%PDF hello"); assert.match((await say("send Nothing.pdf to my computer")).say, /no file here called/);
  assert.equal((await say("what's open on my computer")).say, "Safari is in front, with “Card prices”. Also open: Notes."); assert.equal((await say("turn the volume up on my mac")).say, "Volume 55 percent on your Mac."); assert.equal((await say("mute my computer")).say, "Muted on your Mac."); assert.equal((await say("close Notes on my computer")).say, "Closed Notes on your Mac. If something wasn't saved, it asks you there."); assert.equal((await say("lock my computer")).say, "Your Mac is locked.");
  assert.match((await say("what's on my computer's clipboard")).say, /password or a key/); assert.match((await say("show me my computer's screen")).say, /Here it is/);
  // Thrown away only after a yes, and only into the bin.
  const gone = say("delete the invoice pdf from last month on my computer"); void gone; assert.match((await gone).say, /Which one/); const bin = say("Delete: Invoice march old.pdf"); await until(() => w.confirms.size > 0); assert.match([...w.confirms.values()][0].text, /Move “Invoice march old\.pdf” to the Trash on your Mac\?/); assert.notEqual(p.last()![0], "bin"); w.answerConfirm([...w.confirms.keys()][0], true); assert.match((await bin).say, /in the Trash/); assert.deepEqual(p.last(), ["bin", { path: "~/Documents/Taxes/Invoice march old.pdf" }]);
  // An agent looks there once its owner spoke of that computer to it, or said yes. That holds from then on.
  const q = w.agents.create({ name: "Receipts", role: "Sort receipts" }), dl = w.agents.create({ name: "Downloads", role: "Watch" }); w.startAgent = () => {}; assert.equal(w.mayUseComputer(q, "find receipt").allow, false); assert.equal(w.mayUseComputer(q, "find receipt").allow, false); const asks = w.agents.openAsks().filter((x: any) => x.agent === q.id); assert.equal(asks.length, 1); assert.match(asks[0].text, /^Receipts: Look at files on your Mac\?/); w.answerConfirm(`a${asks[0].id}`, true); assert.equal(w.mayUseComputer(q, "find receipt").allow, true);
  w.agents.say(dl.id, "owner", "watch the downloads folder on my computer"); assert.equal(w.mayUseComputer(dl, "list").allow, true); w.agentTaint(w.agents.byId(w.agents.create({ name: "Odd", role: "x" }).id)).on = true; assert.equal(w.mayUseComputer(w.agents.get("odd"), "list").allow, false); assert.equal(w.agents.openAsks().some((x: any) => x.key === "computer"), false);
  // A page on that computer: "open Figma" is enough. Said on the iPad it is the iPad's.
  const page = w.doors.make("Chrome on a Mac"), mine = w.db.prepare("select id from doors where kind='helper' order by id desc limit 1").get().id; const l = [...w.computers.lines.values()][0]; l.beside = page.door.id; assert.ok(mine);
  assert.equal((await say("open Figma", { source: "chat", desk: true, door: page.door.id })).say, "Opened Figma."); assert.equal((await say("turn it up", { source: "chat", desk: true, door: page.door.id })).say, "Volume 55 percent."); const n = p.did.length; await say("open Figma"); assert.equal(p.did.length, n);
  p.ws.close(); await until(() => !w.computers.there); assert.match((await say("open Figma on my computer")).say, /isn't there right now/); w.doors.close(0);
});
test("somebody who was invited brings in their own computer, never the owner's", async () => {
  const i = people.invite("Ana"), who = people.join(i.link.split("/").at(-1)!)!, t = await ticket({ authorization: `Bearer ${who.token}` }), key = (await call("/door/helper", { body: { ticket: t.word, name: "Ana's PC", os: "windows" } })).body.key;
  assert.deepEqual((await call("/v1/doors", { h: owner })).body.list, []); assert.equal(w.doors.who(key, "helper").person, i.id); assert.equal(w.computers.there, false); await people.remove(i.id); assert.equal(w.doors.who(key, "helper"), null);
});
test("the ways to say it, and what is something else", () => {
  const go = (s: string, c = {}) => { const a: any = deskWords(s, c); return a && [a.do, a.app ?? a.folder ?? a.what ?? a.ask ?? a.to ?? a.by ?? a.mute].filter(x => x !== undefined).join(" "); };
  for (const [s, want] of Object.entries({ "open Figma on my computer": "open Figma", "Can you open Google Chrome on my Mac please?": "open Google Chrome", "on my mac open Notes": "open Notes", "send me the last thing I downloaded on my computer": "send the last thing I downloaded", "where's my resume on my computer": "find my resume", "put this on my computer": "save this", "what's in my downloads on my computer": "list ~/Downloads", "quit Slack on my pc": "quit Slack", "volume 30 on my mac": "volume 30", "pause the music on my computer": "media playpause", "next song on my computer": "media next", "put my mac to sleep": "sleep", "what does the error on my computer screen say?": "look what does the error on my computer screen say", "use my computer": "how" })) assert.equal(go(s), want, s);
  for (const s of ["my computer is slow", "find me a computer under 500 dollars", "sell my computer", "open my computer science notes", "connect my computer", "sign out my computer", "remind me to restart my computer", "what's the best computer", "text Matt about my computer", "add milk to my computer list", "open Figma", "turn it up", "what's on my screen", "is my mac worth anything", "set up my laptop"]) assert.equal(go(s), null, s);
  for (const s of ["find me a good dentist", "find flights to Boston", "stop", "open it", "make an agent that watches prices", "remind me at 5 to call Matt", "what's the weather", "how much did I sell on eBay"]) assert.equal(go(s, { here: true }), null, s); assert.equal(go("open Figma", { here: true }), "open Figma"); assert.equal(go("what's on my screen", { here: true }), "look what's on my screen");
  assert.deepEqual(sought("the newest invoice pdf from last week"), { words: "invoice", kind: "pdf", days: 14, last: true }); assert.deepEqual(sought("the last thing I downloaded"), { words: "", folder: "~/Downloads", last: true }); assert.deepEqual(sought("Invoice March.pdf"), { words: "invoice march" });
  assert.equal(route("open Figma on my computer", {} as any).lane, "desk"); assert.equal(route("open Figma", { desk: { here: false, shown: [] } } as any).lane === "desk", false); assert.equal(script("https://x\"; rm", "a".repeat(24), false), null); assert.equal(script("https://x.example", "a\"b", true), null);
});
const go = (() => { try { execFileSync("go", ["version"], { stdio: "ignore" }); return true; } catch { return false; } })();
test("the real program, from the line that is pasted to a file that arrives", { skip: go ? false : "Go is not here", timeout: 240_000 }, async () => {
  const home = mkdtempSync(join(tmpdir(), "wm-pch-")), bin = join(home, "bin"), exe = join(home, "wingman"), env = { PATH: `${bin}:${process.env.PATH}`, HOME: home, WINGMAN_COMPUTER_DIR: join(home, ".wingman") }; mkdirSync(bin); mkdirSync(join(home, "Documents")); mkdirSync(join(home, ".ssh"));
  execFileSync("go", ["build", "-o", exe, "."], { cwd: new URL("../helper", import.meta.url).pathname, env: { ...process.env, CGO_ENABLED: "0" }, stdio: "inherit" }); writeFileSync(join(bin, "xdg-open"), `#!/bin/sh\necho "$1" >> "${home}/opened"\n`); chmodSync(join(bin, "xdg-open"), 0o755);
  writeFileSync(join(home, "Documents", "Trip plan.txt"), "Boston on Friday"); writeFileSync(join(home, "Documents", "Trip photos.zip"), "zip"); writeFileSync(join(home, ".ssh", "id_ed25519"), "KEY"); symlinkSync(join(home, ".ssh", "id_ed25519"), join(home, "Documents", "trip key.txt")); utimesSync(join(home, "Documents", "Trip photos.zip"), 1, 1);
  const t = await ticket(), said = (await promisify(execFile)(exe, ["join", at, t.word], { env })).stdout; assert.match(said, /can use this computer now/); assert.ok(existsSync(join(home, ".wingman", "computer.json"))); const c = spawn(exe, ["run"], { env, stdio: "inherit" }), over = new Promise(r => c.on("exit", r));
  try {
    await until(() => w.computers.there); assert.equal(w.computers.word(), "computer"); const r = await say("send me the trip plan from my computer"); assert.match(r.say, /^Here is Trip plan\.txt/); assert.equal(readFileSync(w.shelf.open(w.shelf.ofTask(r.task)[0].card.id).path, "utf8"), "Boston on Friday");
    assert.match((await say("open the trip plan file on my computer")).say, /^Opened Trip plan\.txt on your computer\.$/); assert.match(readFileSync(join(home, "opened"), "utf8"), /Documents\/Trip plan\.txt/); await say("open github.com on my computer"); assert.match(readFileSync(join(home, "opened"), "utf8"), /https:\/\/github\.com/);
    await assert.rejects(w.computers.fetch("~/.ssh/id_ed25519"), /stays private/); await assert.rejects(w.computers.fetch("~/Documents/trip key.txt"), /stays private/); await assert.rejects(w.computers.ask("run", { path: "x" }), /doesn't work/);
    await w.computers.put(w.shelf.take("Card list.csv", Buffer.from("a,b"))); assert.equal(readFileSync(join(home, "Downloads", "Card list.csv"), "utf8"), "a,b"); assert.match((await say("sign my computers out")).say, /signed out/); assert.equal(await Promise.race([over, new Promise(r => setTimeout(() => r("still there"), 15_000))]), 0); assert.equal(existsSync(join(home, ".wingman", "computer.json")), false, "it takes itself off");
  } finally { c.kill(); }
});
