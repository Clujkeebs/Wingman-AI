import { test } from "node:test"; import assert from "node:assert/strict";
import { codeWords, label, toolWords, deviceWords, StepWatch, type OwnerStep , outline } from "../src/core/steps.ts";
const BANNED = /tact|mcp|_|tool|screen task|screen read|recall|runner|bundle|com\.apple/i;
test("internal calls say nothing", () => {
  for (const n of ["mcp__tact__start","mcp__tact__finish","mcp__railway__logs","mcp__wingman__recall","mcp__wingman__screen_task","mcp__hands__screen_read","mcp__hands__screenshot","Bash","Read","Edit","TodoWrite","Task","ToolSearch","mcp__new__thing"]) assert.equal(toolWords(n, { goal: "x", query: "y" }), null, n);
});
test("device and web calls read as plain English", () => {
  const cases: [string, any, string | undefined, string][] = [
    ["mcp__hands__open_app", { app: "com.apple.MobileSMS" }, undefined, "Opened Messages"], ["mcp__hands__open_app", { app: "messages" }, undefined, "Opened Messages"],
    ["mcp__hands__tap", { targets: [4] }, "Sam, Hey are you coming tonight?, 3:42 PM", "Tapped Sam"], ["mcp__hands__tap", { targets: [4] }, "\u2068Sam\u2069", "Tapped Sam"],
    ["mcp__hands__tap", { targets: [4] }, "482913", "Tapped the screen"], ["mcp__hands__tap", { targets: [{ x: 1, y: 2 }] }, undefined, "Tapped the screen"],
    ["mcp__hands__type", { text: "my secret" }, undefined, "Typed it in"], ["mcp__hands__open_url", { url: "https://www.ebay.com/sch?q=1" }, undefined, "Opened ebay.com"],
    ["WebSearch", { query: "x" }, undefined, "Searched the web"]];
  for (const [n, i, t, want] of cases) { const w = toolWords(n, i, t)!; assert.equal(w.done, want); assert.doesNotMatch(w.doing + w.done, BANNED); assert.doesNotMatch(w.doing + w.done, /secret|tonight/); }
});
test("a blocked or failed call is never reported as done", () => {
  const out: OwnerStep[] = []; const w = new StepWatch(s => out.push(s), n => n === 4 ? "Sam" : undefined);
  assert.equal(w.see({ type: "assistant", message: { content: [{ type: "tool_use", id: "a", name: "mcp__hands__tap", input: { targets: [4] } }, { type: "tool_use", id: "b", name: "mcp__tact__start", input: {} }] } }), true);
  w.see({ type: "user", message: { content: [{ type: "tool_result", tool_use_id: "a", is_error: true, content: "blocked" }, { type: "tool_result", tool_use_id: "b", content: "ok" }] } });
  assert.deepEqual(out.map(s => s.phase + ":" + s.text), ["doing:Tapping Sam", "quiet:Working"]);
  w.see({ type: "assistant", message: { content: [{ type: "tool_use", id: "c", name: "mcp__hands__tap", input: { targets: [4] } }] } });
  w.see({ type: "user", message: { content: [{ type: "tool_result", tool_use_id: "c", content: "ok" }] } });
  assert.equal(out.at(-1)!.text, "Tapped Sam");
});
test("names", () => { assert.equal(label("Mr. Smith"), "Mr. Smith"); assert.equal(label("Sam. Running late. 3 PM"), "Sam"); assert.equal(label("👨‍👩‍👧 Family"), "👨👩👧 Family"); });

test("the outline of a screen is numbers only, stays on the screen and skips what covers it", () => {
  const el = (kind: string, x: number, y: number, w: number, h: number) => ({ kind, x, y, w, h, text: "secret 123456" });
  const out = outline([el("Cell", 100, 50, 200, 100), el("StaticText", 990, 500, 100, 20), el("Image", 500, 500, 1000, 1000), el("Button", 5, 5, 0, 0)], 1000, 1000);
  assert.deepEqual(out, [[0, 0, 0.2, 0.1, 1], [0.94, 0.49, 0.06, 0.02, 0]]);
  assert.equal(outline(Array.from({ length: 200 }, () => el("Cell", 100, 50, 200, 100)), 1000, 1000).length, 60);
});

test("a coding session names the work, never what is in the command", () => {
  const d = (n: string, i: any = {}) => codeWords(n, i)?.done;
  assert.equal(d("Edit", { file_path: "secret.ts" }), "Changed the files"); assert.equal(d("Bash", { command: "npm test" }), "Ran the tests"); assert.equal(d("Bash", { command: "npx tsx --test a.ts" }), "Ran the tests");
  assert.equal(d("Bash", { command: "npm ci" }), "Installed what it needs"); assert.equal(d("Bash", { command: "git commit -m x" }), "Saved the work"); assert.equal(d("Bash", { command: "echo $TOKEN" }), undefined);
  assert.equal(d("WebSearch"), "Searched the web"); assert.equal(d("mcp__tact__start"), undefined);
});

test("an agent says where it looks and that it works something out, never the command", () => {
  const d = (command: string) => toolWords("Bash", { command })?.doing;
  assert.equal(d("for q in a b; do curl -s -G https://api.cards.example/v2/cards --data-urlencode \"q=$q\"; done"), "Looking at api.cards.example"); assert.equal(d("python3 - <<'E'\nprint(1)\nE"), "Working it out"); assert.equal(d("cd /tmp && node a.mjs"), "Working it out");
  for (const c of ["ls", "cat ~/.token", "curl http://localhost:8787/x", "echo https://a.example"]) assert.equal(d(c), undefined, c);
});
