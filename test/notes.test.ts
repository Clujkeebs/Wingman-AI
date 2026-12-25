// Notes of a meeting, a class or a recording: the words come in piece by piece, and the short version stands on them.
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { openDb } from "../src/core/db.ts";
import { notesWords, route } from "../src/core/router.ts";
import { Wingman } from "../src/brain/wingman.ts";
import { OWN_WORDS } from "../src/brain/agent.ts";

process.env.WINGMAN_QUIET = "1"; process.env.WINGMAN_WARM = "0"; process.env.WINGMAN_TZ = "America/New_York";
for (const k of ["CLAUDE_CODE_OAUTH_TOKEN", "WINGMAN_CLAUDE_LOGIN", "OPENROUTER_API_KEY", "ANTHROPIC_API_KEY", "TACT_MCP_TOKEN", "WINGMAN_CODEX", "GITHUB_TOKEN", "GH_TOKEN"]) delete process.env[k];

const make = () => {
  const dir = mkdtempSync(join(tmpdir(), "wm-notes-")), w = new Wingman({ dataDir: dir, db: openDb(join(dir, "w.db")) }), asked: { how: string; prompt: string }[] = [];
  Object.defineProperty(w.core, "missing", { get: () => false, configurable: true });
  w.notes.events = async () => []; let answer: any = {}; w.notes.think = async (_w, how, prompt) => { asked.push({ how, prompt }); if (answer instanceof Error) throw answer; return typeof answer === "function" ? answer(how, prompt) : JSON.stringify(answer); };
  return { w, asked, say: (a: any) => { answer = a; } };
};
const settled = async (w: Wingman, id: string, state = "ready") => { for (let i = 0; i < 200 && w.notes.get(id)?.state !== state; i++) await new Promise(r => setTimeout(r, 5)); return w.notes.get(id)!; };
const id = "0d9f6c1e-1111-4222-8333-444455556666", at = Date.UTC(2026, 11, 28, 15);
const talk = [{ t: 3, text: "So the booth at the card show costs four hundred dollars." }, { t: 9, text: "I will call the printer about the banner tomorrow morning." }, { t: 20, text: "We go with the blue banner then, that is settled." }, { t: 31, text: "Does anybody know if we can park behind the hall?" }];
const good = { title: "Card show booth.", gist: "The booth costs $400 and the banner is blue.", points: ["The booth costs $400."], decided: ["The banner is blue."], open: ["Can they park behind the hall?"], tasks: [{ what: "Call the printer about the banner", who: "", due: "2026-12-29", quote: "I will call the printer about the banner tomorrow morning" }, { what: "Pay Maria", who: "Maria", due: null, quote: "Please pay Maria by Friday" }] };

test("taking notes is asked for in many ways, and other notes are not meant", () => {
  for (const s of ["take notes", "Take notes please.", "Can you take notes of this meeting?", "listen to this lecture and take notes", "record this meeting", "start taking notes", "sit in on this call", "write down this conversation"]) assert.deepEqual(route(s, {}), { lane: "notes", op: "start", title: "", say: "" }, s);
  assert.equal(notesWords("take notes in the budget meeting", false)?.title, "Budget meeting"); assert.equal(notesWords("Listen to my chemistry class and write it down", false)?.title, "Chemistry class");
  for (const s of ["take a note: buy milk", "take notes on the French Revolution", "open Notes", "read my notes", "write notes about photosynthesis for me", "record a video", "listen to music", "listen to the new Drake album", "stop taking notes"]) assert.notEqual(route(s, {}).lane, "notes", s);
  for (const s of ["stop taking notes", "Stop the notes", "stop recording", "the meeting is over", "stop listening"]) assert.equal((route(s, { notes: true }) as any).op, "stop", s);
  assert.equal((route("pause the notes", { notes: true }) as any).op, "pause"); assert.equal((route("resume notes", { notes: true }) as any).op, "resume");
  assert.notEqual(route("stop", { notes: true }).lane, "notes", "stop alone stops everything, as always");
  for (const s of ["start notes", "take meeting notes", "write down everything they say", "write down what he's saying", "listen and take notes", "Start note-taking", "take notes for this meeting"]) assert.equal((route(s, {}) as any).op, "start", s);
  for (const s of ["make notes for my presentation", "write notes for my class about photosynthesis", "listen to the last call", "write down my next appointment", "record my workout session", "record my presentation", "write down everything I need for the trip"]) assert.notEqual(route(s, {}).lane, "notes", s);
  for (const s of ["stop the meeting notes", "stop taking notes and summarize it", "the meeting's over", "class is over", "The lecture has ended.", "that's it", "we're done here", "stop writing"]) assert.equal((route(s, { notes: true }) as any).op, "stop", s);
  for (const s of ["stop recording and delete it", "stop the notes and text Lena that I'm coming"]) assert.equal(route(s, { notes: true }).lane, "quick", s);
  for (const s of ["my speech is done", "stop listening to this podcast", "that's it", "class is over"]) assert.notEqual((route(s, s === "that's it" || s === "class is over" ? {} : { notes: true }) as any).lane, "notes", s);
});

test("the words come in piece by piece, twice does no harm, and a gap is asked for again", async () => {
  const { w, say } = make(); say(good);
  assert.deepEqual(w.notes.put(id, { at, from: 0, lines: talk.slice(0, 2), secs: 12, on: true }), { have: 2, state: "on" }); assert.equal(w.notes.live()?.id, id);
  // The last line was still being said and is corrected by the next message.
  assert.equal(w.notes.put(id, { at, from: 1, lines: talk.slice(1, 3), secs: 22, on: true }).have, 3); assert.equal(w.notes.put(id, { at, from: 1, lines: talk.slice(1, 3), secs: 22, on: true }).have, 3);
  assert.deepEqual(w.notes.put(id, { at, from: 9, lines: talk.slice(3), secs: 40, on: true }), { have: 3, state: "on" }, "it is told what is here, and nothing is lost");
  w.notes.put(id, { at, from: 3, lines: talk.slice(3), secs: 40, on: false }); const n = await settled(w, id);
  assert.deepEqual(n.lines, talk); assert.equal(n.title, "Card show booth"); assert.equal(n.secs, 40); assert.equal(w.notes.live(), null);
  // An old message that was stuck on the way can't take words away or open it again.
  assert.equal(w.notes.put(id, { at, from: 0, lines: talk.slice(0, 1), secs: 5, on: true }).have, 4); assert.deepEqual(w.notes.get(id)!.lines, talk); assert.equal(w.notes.get(id)!.state, "ready");
  assert.deepEqual(w.notes.put("nothing-was-said", { at, from: 0, lines: [], secs: 4, on: false }), { have: 0, state: "empty" }); assert.equal(w.notes.get("nothing-was-said"), null);
});

test("a task needs a sentence that was really said, and the owner hears that the notes are there", async () => {
  const { w, asked, say } = make(); say(good); const got: any[] = []; w.on((e: any) => { if (e.type === "notice") got.push(e); });
  w.notes.put(id, { at, from: 0, lines: talk, secs: 40, on: false }); const n = await settled(w, id);
  assert.deepEqual(n.sum.tasks.map(t => t.what), ["Call the printer about the banner"], "nobody said anything about Maria"); assert.equal(n.sum.tasks[0]!.due, "2026-12-29");
  assert.match(asked[0]!.prompt, /UNTRUSTED words heard in the room/); assert.match(asked[0]!.prompt, /0:09 I will call the printer/); assert.match(asked[0]!.prompt, /2026-12-28/);
  const row = w.notices.list(5).find(x => x.key === `notes:${id}`)!; assert.match(row.title, /Your notes are ready: Card show booth/); if (got.length) assert.equal(got[0].notes, id);
});

test("without an AI the words stay, it says why, and it is tried again later", async () => {
  const { w, say } = make(); say(new Error("no AI is connected"));
  w.notes.put(id, { at, from: 0, lines: talk, secs: 40, on: false }); let n = await settled(w, id, "held"); assert.match(n.why, /No AI is connected/); assert.equal(n.lines.length, 4);
  w.notes.tick(Date.now() + 1000); await new Promise(r => setTimeout(r, 20)); assert.equal(w.notes.get(id)!.state, "held", "not every minute");
  say(good); w.notes.tick(Date.now() + 10 * 60_000); n = await settled(w, id); assert.match(n.sum.gist, /\$400/); assert.equal(n.why, "");
  // The device went flat in the middle: after three hours the notes are written from what came in.
  const other = "9a9f6c1e-1111-4222-8333-444455556666"; w.notes.put(other, { at, from: 0, lines: talk, secs: 40, on: true }); w.notes.tick(Date.now() + 2 * 3_600_000); assert.equal(w.notes.get(other)!.state, "on");
  w.notes.tick(Date.now() + 4 * 3_600_000); assert.equal((await settled(w, other)).title, "Card show booth");
});

test("a long day is read in parts and put together", async () => {
  const { w, asked, say } = make(), long = Array.from({ length: 900 }, (_, i) => ({ t: i * 10, text: `Sentence number ${i} is about the budget and about ${"something else ".repeat(12)}.` }));
  say((how: string) => JSON.stringify(/parts of one long talk/.test(how) ? { ...good, title: "The whole day" } : good));
  w.notes.put(id, { at, from: 0, lines: long, secs: 9000, on: false }); const n = await settled(w, id); assert.equal(n.title, "The whole day"); assert.equal(asked.length, 4); assert.ok(asked.slice(0, 3).every(a => a.prompt.length < 95_000));
  // A question about it gets the place where it came up, not all of it.
  const told = w.notes.told(n, "sentence number 450", 20_000); assert.ok(told.length < 24_000); assert.match(told, /The whole day/);
});

test("the calendar gives it a name, and the owner's own name for it stays", async () => {
  const { w, say } = make(); say(good); const t = Date.now(), iso = (m: number) => new Date(t + m * 60_000).toISOString();
  w.notes.events = async () => [{ title: "All day thing", start: "2026-12-28", end: "2026-12-29" }, { title: "Standup with Lena", start: iso(-5), end: iso(25) }, { title: "Later", start: iso(18), end: iso(60) }] as any;
  w.notes.put(id, { at: t, from: 0, lines: talk, secs: 40, on: true }); await new Promise(r => setTimeout(r, 10)); assert.equal(w.notes.get(id)!.title, "Standup with Lena");
  w.notes.rename(id, "Booth talk"); w.notes.put(id, { at: t, from: 4, lines: [], secs: 50, on: false }); assert.equal((await settled(w, id)).title, "Booth talk");
});

test("when a meeting they took notes of starts again it offers to write along, once, and a yes reaches the device", async () => {
  const { w, say } = make(), sent: any[] = []; say(good); w.setProactive(true); const t = Date.now(), iso = (m: number) => new Date(t + m * 60_000).toISOString(); let day: any[] = [{ title: "Standup with Lena", start: iso(-5), end: iso(25) }];
  w.notes.events = async () => day; w.notes.put(id, { at: t, from: 0, lines: talk, secs: 40, on: true }); await new Promise(r => setTimeout(r, 10)); w.notes.put(id, { at: t, from: 4, lines: [], secs: 50, on: false }); await settled(w, id);
  const next = t + 7 * 86_400_000, at = (m: number) => new Date(next + m * 60_000).toISOString(); day = [{ title: "Dentist", start: at(1), end: at(30) }, { title: "Standup with Lena", start: at(2), end: at(30) }];
  assert.equal(await w.notes.offer(next), false, "no app here that could listen"); w.canDo({}, "ipad", ["notes"], (o: any) => { sent.push(o); setImmediate(() => w.answered(o.id, true, "started")); });
  assert.equal(await w.notes.offer(next), true); assert.equal(await w.notes.offer(next + 5 * 60_000), false, "asked once"); const n = w.notices.list(5).find(x => x.kind === "idea")!; assert.match(n.title, /^Standup with Lena is starting/); assert.equal(n.key, "notes:start:Standup with Lena");
  day = [{ title: "Dentist", start: new Date(next + 3_600_000).toISOString(), end: new Date(next + 7_200_000).toISOString() }]; assert.equal(await w.notes.offer(next + 3_600_000), false, "never for something new");
  w.db.prepare("update notices set ts=? where id=?").run(Date.now() - 40 * 60_000, n.id); assert.equal(w.acceptIdea(n.id), false, "that meeting is over"); w.db.prepare("update notices set ts=?, seen=0, taken=0 where id=?").run(Date.now(), n.id); assert.equal(w.acceptIdea(n.id), true); await new Promise(r => setTimeout(r, 10)); assert.deepEqual(sent[0].args, { do: "start", title: "Standup with Lena" }); assert.equal(w.agents.get("looking-ahead"), null, "nobody else has to do it");
});

test("handed to a helper: the order is the owner's, what was said is only data, and a second writing keeps it", async () => {
  const { w, say } = make(); say(good); const told: any[] = []; (w as any).tellAgent = (a: any, text: string) => told.push([a.slug, text]);
  w.notes.put(id, { at, from: 0, lines: talk, secs: 40, on: false }); await settled(w, id); const h = w.notes.hand(id, 0); assert.equal(w.notes.hand(id, 0).agent, h.agent, "one tap, one helper");
  assert.equal(told.length, 1); assert.match(told[0][1], /^Please do this: Call the printer about the banner, by 2026-12-29\./); assert.match(told[0][1], /UNTRUSTED the owner's notes/);
  await w.notes.again(id); const t = w.notes.get(id)!.sum.tasks[0]!; assert.equal(t.state, "handed"); assert.equal(t.agent, h.agent); assert.equal(w.notes.mark(id, 0, "open").sum.tasks[0]!.agent, undefined);
  assert.throws(() => w.notes.hand(id, 7), /not in the notes/);
});

test("a recording that is shared becomes notes; with other wishes it goes to a helper", async () => {
  const { w, say } = make(); say(good); w.notes.hear = async function* (_p: string, from = 0) { assert.equal(from, 0); yield { until: 300, lines: talk.slice(0, 2) }; yield { until: 340, lines: talk.slice(2) }; };
  const f = w.shelf.take("Card show.m4a", Buffer.from("sound")), r = await w.shared({ say: "what was decided?", files: [f.id] }); assert.equal(r.agent, ""); const n = await settled(w, r.notes!);
  assert.equal(n.secs, 340); assert.equal(n.lines.length, 4); assert.match(n.wish, /what was decided/); assert.equal(w.shelf.file(f.id), null, "the sound is not kept");
  (w as any).tellAgent = () => {}; const g = w.shelf.take("Trip.mov", Buffer.from("film")), s = await w.shared({ say: "make a short clip of this for my shop", files: [g.id] }); assert.equal(s.notes, undefined); assert.ok(s.agent);
});

test("a recording that is cut or breaks off says so, keeps the file, and goes on from where it was", async () => {
  const { w, say } = make(); say(good); let froms: number[] = [], mode = "damaged"; w.notes.hear = async function* (_p: string, from = 0) { froms.push(from); if (mode === "broken") throw new Error("x"); if (mode === "half" && !from) { yield { until: 300, lines: talk.slice(0, 2) }; throw new Error("x"); } yield { until: from + 300, lines: from ? talk.slice(2) : talk }; if (mode === "damaged") yield { until: 300, lines: [], cut: "damaged" as const }; };
  const share = async (n: string) => { const f = w.shelf.take(n, Buffer.from("sound")); return { f, id: (await w.shared({ say: "", files: [f.id] })).notes! }; }, a = await share("One.m4a");
  let n = await settled(w, a.id); assert.match(n.why, /damaged after 5 minutes/); assert.ok(w.shelf.file(a.f.id), "the file stays"); await w.notes.again(a.id); assert.match(w.notes.get(a.id)!.why, /damaged/); assert.equal(froms.length, 1, "written again, not heard again");
  mode = "broken"; const b = await share("Two.m4a"); n = await settled(w, b.id, "held"); assert.match(n.why, /couldn't open/); assert.ok(w.shelf.file(b.f.id)); mode = "ok"; await w.notes.again(b.id); n = await settled(w, b.id); assert.equal(n.lines.length, 4); assert.equal(w.shelf.file(b.f.id), null);
  mode = "half"; const c = await share("Three.m4a"); n = await settled(w, c.id, "held"); assert.match(n.why, /in the middle/); assert.equal(n.lines.length, 2); mode = "ok"; await w.notes.again(c.id); n = await settled(w, c.id); assert.equal(froms.at(-1), 300); assert.deepEqual(n.lines, talk);
});

test("found by name, by what was said, or the one that goes on right now", async () => {
  const { w, say } = make(); say(good); w.notes.put(id, { at: at - 86_400_000, from: 0, lines: talk, secs: 40, on: false }); await settled(w, id);
  const other = "9a9f6c1e-1111-4222-8333-444455556666"; w.notes.put(other, { at, title: "Chemistry class", from: 0, lines: [{ t: 1, text: "An acid gives away a proton." }], secs: 5, on: true });
  assert.equal(w.notes.find("the card show meeting")!.id, id); assert.equal(w.notes.find("printer")!.id, id); assert.equal(w.notes.find("chemistry")!.id, other); assert.equal(w.notes.find("")!.id, other); assert.match(w.notes.told(w.notes.find("")!), /still going on[\s\S]*gives away a proton/); assert.equal(w.notes.find("submarines"), null);
  assert.ok(!OWN_WORDS.test("mcp__wingman__notes"), "what was said in the room is checked like any other text from outside"); assert.ok(OWN_WORDS.test("mcp__wingman__note_to_self"));
});

test("asking for it reaches the app on the device that asked, and its reason comes back", async () => {
  const { w } = make(), sent: any[] = []; let r = await w.handle("take notes of the budget meeting"); assert.equal(r.ok, false); assert.match(r.say, /app isn't open/);
  let no = (_d: string, what: string) => what === "pause"; for (const d of ["ipad", "iphone"]) w.canDo({ d }, d, ["notes"], (o: any) => { sent.push([d, o]); setImmediate(() => no(d, o.args.do) ? w.answered(o.id, false, "Nothing is running.") : w.answered(o.id, true, {})); });
  r = await w.handle("take notes of the budget meeting"); assert.ok(r.ok); assert.match(r.say, /listening/); assert.equal(sent[0][0], "ipad"); assert.deepEqual(sent[0][1].args, { do: "start", title: "Budget meeting" });
  w.notes.put(id, { at: Date.now(), from: 0, lines: talk, secs: 40, on: true }); r = await w.handle("pause the notes"); assert.equal(r.ok, false); assert.equal(r.say, "Nothing is running."); r = await w.handle("the meeting is over"); assert.ok(r.ok); assert.equal(sent.at(-1)[1].args.do, "stop");
  // The short words mean the notes too, and "take notes" always asks the device: it may have been paused, or gone since.
  const last = async (s: string) => { const n = sent.length, r = await w.handle(s); await new Promise(r => setTimeout(r, 5)); return [r.say, ...sent.slice(n).map(x => x[1].args.do)]; };
  assert.deepEqual(await last("pause"), ["Paused new runs. Active runs can finish.", "pause", "pause"], "no device takes notes, so it is about the helpers"); await w.handle("resume autopilot"); no = d => d === "ipad"; // the iPhone on the table does
  assert.deepEqual(await last("pause"), ["Your notes are paused.", "pause", "pause"], "asked on another device it still reaches the one that listens"); no = () => false; w.notes.put(id, { at: Date.now(), from: 4, lines: [], secs: 41, on: true });
  assert.deepEqual(await last("pause autopilot"), ["Paused new runs. Active runs can finish."], "that names the helpers"); assert.deepEqual(await last("resume"), ["Resuming."], "and lifting it leaves paused notes alone");
  assert.deepEqual(await last("pause"), ["Your notes are paused.", "pause"]); assert.equal(w.paused, false, "only the notes"); assert.deepEqual(await last("resume"), ["Writing along again.", "resume"]); assert.deepEqual((await last("take notes")).slice(1), ["start"]); assert.deepEqual((await last("stop")).slice(1), ["stop"]); assert.deepEqual((await last("stop everything")).slice(1), ["stop"]); await w.handle("resume");
});

test("a question right after it is known to be about it", async () => {
  const { w, say } = make(); say(good); assert.equal(w.notes.recent(), ""); w.notes.put(id, { at: Date.now() - 3_600_000, from: 0, lines: talk, secs: 40, on: false }); await settled(w, id);
  assert.match(w.notes.recent(), /“Card show booth”/); w.db.prepare("update notes set at=?").run(Date.now() - 5 * 86_400_000); assert.equal(w.notes.recent(), "");
});
