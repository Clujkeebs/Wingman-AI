import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { once } from "node:events";
import { Wingman } from "../src/brain/wingman.ts";
import { ChatGPT } from "../src/core/chatgpt.ts";
import { startServer } from "../src/brain/server.ts";
import { openDb } from "../src/core/db.ts";

process.env.WINGMAN_TOKEN = "test-token";
process.env.WINGMAN_QUIET = "1";
delete process.env.TACT_MCP_URL;

// A real child using the documented app-server and exec JSON lines, with no network or subscription.
function fixture(mode: "normal" | "network" | "silent" = "normal") {
  const dataDir = mkdtempSync(join(tmpdir(), "wingman-codex-"));
  const bin = join(dataDir, "fake-cli.cjs");
  writeFileSync(bin, `#!/usr/bin/env node
const args = process.argv.slice(2);
if (process.env.WINGMAN_TOKEN || process.env.OPENAI_API_KEY || process.env.CLAUDE_CODE_OAUTH_TOKEN || process.env.HOME !== process.env.CODEX_HOME) process.exit(2);
const send = value => console.log(JSON.stringify(value));
if (args[0] === "app-server") {
  let connected = false, timer;
  require("node:readline").createInterface({input:process.stdin}).on("line", line => {
    const {method,id,params} = JSON.parse(line);
    if (!id) return;
    let result = {};
    if (method === "account/read") result = {account:connected ? {type:"chatgpt",planType:"plus",email:"private@example.org"} : null};
    if (method === "account/login/start") {
      if (params.type !== "chatgptDeviceCode") process.exit(1);
      if ("${mode}" === "network") return send({id,error:{message:"error sending request for url private-test-only"}});
      result = {type:params.type,loginId:"id",verificationUrl:"https://auth.openai.com/codex/device",userCode:"TEST-1234"};
      timer = setTimeout(() => { connected = true; if ("${mode}" !== "silent") send({method:"account/login/completed",params:{loginId:"id",success:true}}); }, 250);
    }
    if (method === "account/login/cancel") clearTimeout(timer);
    if (method === "account/logout") connected = false;
    send({id,result});
  });
} else {
  if (!args.includes("--ephemeral") || !args.includes("read-only") || !args.includes("shell_tool") || args.includes("open safari")) process.exit(2);
  let input = "";
  process.stdin.on("data", d => input += d);
  process.stdin.on("end", () => {
    if (input.includes("wait forever")) return setInterval(()=>{},1000);
    const photo = args.indexOf("--image");
    if (photo > 0 && require("node:fs").readFileSync(args[photo+1]).length !== 8) process.exit(2);
    const text = photo > 0 ? args[photo+1] : input.includes("Previous exchange") ? "follow-up" : "advice";
    send({type:"item.completed",item:{type:"agent_message",text}});
  });
}`, { mode: 0o700 });
  const w = new Wingman({ dataDir, db: openDb(":memory:") });
  w.chatgpt = new ChatGPT(dataDir, bin);
  return w;
}

test("native ChatGPT is owner-only, pairs once, isolates commands and supports cancellation and logout", async t => {
  const w = fixture();
  const server = startServer(w, 0);
  await once(server, "listening");
  t.after(() => { server.close(); w.chatgpt.close(); });
  const base = "http://127.0.0.1:" + (server.address() as any).port + "/v1/";
  const headers = { authorization: "Bearer test-token", "content-type": "application/json" };
  const post = async (path: string, body = {}) => {
    const r = await fetch(base + path, { headers, method: "POST", body: JSON.stringify(body) });
    assert.equal(r.status, 200);
    assert.equal(r.headers.get("cache-control"), "no-store");
    return r.json() as Promise<any>;
  };
  assert.equal((await fetch(base + "codex/status")).status, 401);
  assert.equal((await fetch(base + "codex/login", { method:"POST" })).status, 401);
  assert.equal((await post("codex/ask", { text:"open safari" })).ok, false);
  const login = await post("codex/login");
  assert.deepEqual(login, { connected:false, userCode:"TEST-1234" });
  assert.deepEqual(await post("codex/login"), login);
  assert.deepEqual(await post("codex/cancel"), { connected:false });
  await post("codex/login");
  await new Promise(r => setTimeout(r, 350));
  const status = await (await fetch(base + "codex/status", { headers })).json();
  assert.deepEqual(status, { connected:true, plan:"plus" });
  const answer = await post("codex/ask", { text:"open safari", ref:"iphone-1" });
  assert.equal(answer.say, "advice");
  assert.equal(w.queueList().length, 0);
  assert.equal(w.db.prepare("select client_ref from tasks where id=?").get(answer.task)?.client_ref, "iphone-1");
  assert.equal((await post("codex/ask", { text:"why?", previous:answer.task })).say, "follow-up");
  const jpeg = Buffer.from([255,216,1,2,3,4,255,217]).toString("base64");
  const attached = await post("codex/ask", { text: "describe the attached diagram", jpeg });
  assert.ok(attached.ok);
  assert.match(attached.say, /wingman-.*jpg$/);
  assert.equal(existsSync(attached.say), false);
  assert.equal(w.db.prepare("select * from tasks where text like ? or reply like ?").get("%" + jpeg + "%", "%" + jpeg + "%"), undefined);
  const bad = await fetch(base + "codex/ask", { headers, method: "POST", body: JSON.stringify({text:"test",jpeg:"bad"}) });
  assert.equal(bad.status, 400);
  const pending = w.askChatGPT("wait forever");
  await new Promise(r => setTimeout(r, 100));
  await w.handle("stop everything");
  assert.equal((await pending).say, "Cancelled.");
  assert.deepEqual(await post("codex/logout"), { connected:false });
  assert.equal((await w.askChatGPT("anything")).ok, false);
});

test("missing Codex installation is reported without exposing server paths", async () => {
  const c = new ChatGPT(mkdtempSync(join(tmpdir(), "wm-")), "/missing/private/path");
  await assert.rejects(c.account(), {message:"Codex is unavailable. Check the Wingman server and try again."});
  c.close();
});

test("voice and meeting routes require owner bearer auth and never cache status or accept empty commands", async t => {
  const w = fixture(), server = startServer(w, 0);
  await once(server, "listening");
  t.after(() => { server.close(); w.chatgpt.close(); });
  const base = "http://127.0.0.1:" + (server.address() as any).port + "/v1/";
  const headers = { authorization: "Bearer test-token", "content-type": "application/json" };
  assert.equal((await fetch(base + "calls/status")).status, 401);
  for (const path of ["calls/status", "codex/status"]) {
    assert.equal((await fetch(base + path + "?token=test-token")).status, 403);
  }
  for (const path of ["calls/status", "oauth/github/status"]) {
    const resp = await fetch(base + path, { headers });
    assert.equal(resp.status, 200);
    assert.equal(resp.headers.get("cache-control"), "no-store");
  }
  const post = (path: string) => fetch(base + path, { method:"POST", headers, body:"{}" });
  assert.equal((await post("calls/meeting")).status, 409);
  assert.equal((await post("calls/answer")).status, 400);
});

test("in-app voice uses the explicitly selected subscription for answers only and respects logout", async t => {
  const w = fixture(), server = startServer(w,0);
  await once(server,"listening");
  t.after(() => { server.close(); w.chatgpt.close(); });
  const base = "http://127.0.0.1:" + (server.address() as any).port + "/v1/";
  const headers = { authorization:"Bearer test-token", "content-type":"application/json" };
  const post = (path:string, data:object={}) => fetch(base+path,{headers,method:"POST",body:JSON.stringify(data)});
  await post("codex/login");
  await new Promise(r => setTimeout(r,350));
  await fetch(base+"codex/status",{headers});
  assert.equal(w.meter.subscription,false);
  await post("assistant",{use:true});
  assert.equal(w.meter.subscription,true);
  assert.equal((await (await fetch(base+"calls/status",{headers})).json() as any).voice,true);
  const result = await post("calls/answer",{text:"open safari",prior:""});
  assert.deepEqual(await result.json(),{answer:"advice"});
  assert.equal(w.queueList().length,0);
  await post("codex/logout");
  assert.equal(w.meter.subscription,false);
});

test("ChatGPT reads the account after a lost completion event and never reissues the old code", async t => {
  const w = fixture("silent");
  t.after(() => w.chatgpt.close());
  assert.equal((await w.gptAccount("login")).userCode, "TEST-1234");
  await new Promise(resolve => setTimeout(resolve, 400));
  assert.deepEqual(await w.gptAccount(), { connected: true, plan: "plus" });
  assert.equal(w.chooseReply("chatgpt").reply, "ChatGPT");
  assert.equal(w.settings().active, true);
});

test("ChatGPT distinguishes network problems from device-code setup without leaking RPC errors", async t => {
  const w = fixture("network");
  t.after(() => w.chatgpt.close());
  const r = await w.gptAccount("login");
  assert.match(r.message!, /reach OpenAI/);
  assert.doesNotMatch(JSON.stringify(r), /private-test-only|Enable device/);
});
