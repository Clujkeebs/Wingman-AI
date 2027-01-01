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
function fixture(mode: "normal" | "network" | "silent" | "delayed" | "lateCancel" | "stale" | "initFailure" | "unavailable" = "normal") {
  const dataDir = mkdtempSync(join(tmpdir(), "wingman-codex-"));
  const bin = join(dataDir, "fake-cli.cjs");
  writeFileSync(bin, `#!/usr/bin/env node
const args = process.argv.slice(2);
if (process.env.WINGMAN_TOKEN || process.env.OPENAI_API_KEY || process.env.CLAUDE_CODE_OAUTH_TOKEN || process.env.HOME !== process.env.CODEX_HOME) process.exit(2);
const send = value => console.log(JSON.stringify(value));
if (args[0] === "app-server") {
  let connected = false, timer, reads = 0;
  require("node:readline").createInterface({input:process.stdin}).on("line", line => {
    const {method,id,params} = JSON.parse(line);
    if (!id) return;
    let result = {};
    if ("${mode}" === "initFailure") {
      const fs = require("node:fs");
      if (method === "initialize" && !fs.existsSync("./started")) {
        fs.writeFileSync("./started","1");
        return send({id,error:{message:"initialize failed private-test-only"}});
      }
      if (method === "initialize") connected = true;
      if (!connected) return send({id,error:{message:"not initialized"}});
    }
    if (method === "account/read" && params.refreshToken && "${mode}" === "stale") connected=false;
    if (method === "account/read") result = {account:connected && ("${mode}" !== "delayed" || ++reads >= 3) ? {type:"chatgpt",planType:"plus",email:"private@example.org"} : null};
    if (method === "account/login/start") {
      if (params.type !== "chatgptDeviceCode") process.exit(1);
      if ("${mode}" === "unavailable") return send({id,error:{message:"method unavailable private-test-only"}});
      if ("${mode}" === "network") return send({id,error:{message:"error sending request for url private-test-only"}});
      result = {type:params.type,loginId:"id",verificationUrl:"https://auth.openai.com/codex/device",userCode:"TEST-1234"};
      timer = setTimeout(() => { connected = true; if ("${mode}" !== "silent") send({method:"account/login/completed",params:{loginId:"id",success:true}}); }, 250);
    }
    if (method === "account/login/cancel") {
      clearTimeout(timer);
      if ("${mode}" === "lateCancel") send({method:"account/login/completed",params:{loginId:"id",success:true}});
    }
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

test("device approval requires fresh readback without reissuing a code or selecting a provider", async t => {
  const w = fixture("delayed");
  t.after(() => w.chatgpt.close());
  assert.ok((await w.gptAccount("login")).userCode);
  await new Promise(r => setTimeout(r, 380));
  for (const action of ["status","login"] as const) {
    const result = await w.gptAccount(action);
    assert.equal(result.connected, false);
    assert.equal(result.userCode, undefined);
    assert.equal((result as any).verifying, true);
  }
  assert.equal((await w.gptAccount()).connected, true);
  assert.equal(w.settings().use, false);
  assert.equal(w.settings().active, false);
});

test("late completion during device cancellation cannot revive the attempt", async t => {
  const w = fixture("lateCancel");
  t.after(() => w.chatgpt.close());
  let events = 0;
  w.chatgpt.onLogin = () => { events++; };
  await w.gptAccount("login");
  assert.equal((await w.gptAccount("cancel")).connected, false);
  assert.equal(events, 0);
  assert.ok((await w.gptAccount("login")).userCode);
});

test("direct agent status preserves a blocked queue across HTTP retry and restart", async () => {
  const dataDir = mkdtempSync(join(tmpdir(), "wingman-status-"));
  const path = join(dataDir, "fixture.db");
  let receipt: any, runs = 0;
  for (const restart of [false, true]) {
    const w = new Wingman({ dataDir, db: openDb(path) });
    (w as any).runQueue = async () => { runs++; };
    assert.equal(w.smallProvider(), null);
    const a = w.agents.get("scout") ?? w.agents.create({name: "Scout", role: "Summarize supplied text"});
    if (!restart) w.db.prepare("insert into queue(ts,lane,task) values(1,'agent',?)").run(JSON.stringify({agent:a.id,why:"manual"}));
    const original = w.db.prepare("select * from queue").all();
    const server = startServer(w, 0);
    await once(server, "listening");
    try {
      const base = "http://127.0.0.1:" + (server.address() as any).port + "/v1";
      const url = base + "/agents/" + a.slug;
      const headers = {authorization:"Bearer test-token","content-type":"application/json"};
      // Recover via GET alone, including after reopening the same database. Never re-submit work.
      const denied = await fetch(url + "/deliveries/status-001");
      assert.equal(denied.status,401);
      const check = async (ref: string, slug = a.slug) => {
        const r = await fetch(base + "/agents/" + slug + "/deliveries/" + ref, {headers});
        assert.equal(r.status, 200);
        assert.match(r.headers.get("cache-control") ?? "", /no-store/);
        return await r.json();
      };
      const other = w.agents.get("other") ?? w.agents.create({name:"Other",role:"Unrelated"});
      if (restart) {
        assert.deepEqual(await check("no-worker-001"),{ok:false,kind:"blocked",reason:"worker",ref:"no-worker-001"});
        assert.equal((await check("status-001") as any).replyId,receipt.replyId);
      }
      const send = (text: string) => fetch(url + "/say", {
        method:"POST", headers,
        body:JSON.stringify({text,ref:"status-001",direct:true})
      });
      for (let i=0;i<2;i++) {
        const res = await send("Status?");
        assert.equal(res.status, 200);
        const reply: any = await res.json();
        assert.equal(reply.ref,"status-001");
        assert.equal(reply.state,"queued");
        assert.equal(reply.workerEligible,false);
        assert.equal(reply.queueId,original[0]!.id);
        receipt ??= reply;
        assert.deepEqual(reply,receipt);
      }
      assert.equal((await send("Different request")).status,409);
      const view: any = await (await fetch(url + "?n=80",{headers})).json();
      assert.equal(view.directReceipt,1);
      assert.deepEqual(view.messages.map((m: any) => m.id), [receipt.ownerId,receipt.replyId]);
      const refusal: any = await (await fetch(url + "/say", {
        headers, method:"POST",body:JSON.stringify({ref:"no-worker-001",text:"Write a draft",direct:true})
      })).json();
      assert.deepEqual(refusal,{ok:false,kind:"blocked",ref:"no-worker-001",reason:"worker"});
      const old = await fetch(base + "/deliveries/no-worker-001",{headers});
      assert.deepEqual(await old.json(), {received:false});
      assert.deepEqual(await check("no-worker-001"), refusal);
      assert.deepEqual(await check("status-001"), {kind:"status",ref:"status-001",ownerId:receipt.ownerId,
        replyId:receipt.replyId,answer:view.messages[1].text});
      assert.deepEqual(await check("status-001",other.slug), {kind:"unknown",ref:"status-001"});
      assert.deepEqual(await check("unknown-001"), {kind:"unknown",ref:"unknown-001"});
      const rows = w.db.prepare("select id,who,text,taken from agent_msgs where agent=? order by id").all(a.id);
      assert.deepEqual(rows.map(x => x.id),[receipt.ownerId,receipt.replyId]);
      assert.deepEqual(rows.map(x => x.who),["owner","agent"]);
      assert.equal(rows[0]!.taken,1);
      assert.match(String(rows[1]!.text),/queued.*eligible/i);
      assert.deepEqual(w.db.prepare("select * from queue").all(),original);
      await new Promise(r=>setImmediate(r));
      assert.equal(runs,0);
      if (restart) {
        w.db.prepare("delete from agent_msgs where id=?").run(receipt.replyId);
        assert.deepEqual(await check("status-001"),{kind:"received",ref:"status-001"});
        assert.equal(w.agents.messages(a.id,10).length,1);
        assert.equal(runs,0);
      }
    } finally {
      server.close(); await once(server,"close"); w.chatgpt.close();
      // Allow the real 60 ms agents-event observer to inspect SQLite before closing it.
      await new Promise(r => setTimeout(r,100));
      w.db.close();
    }
  }
});

test("owner choice is read back and a revoked ChatGPT route cannot fall through to ordinary work", async t => {
  const w = fixture();
  const server = startServer(w,0);
  await once(server,"listening");
  t.after(() => { server.close(); w.chatgpt.close(); });
  let ordinary = 0;
  (w as any).handle = async () => { ordinary++; return { ok:false }; };
  const root = "http://127.0.0.1:" + (server.address() as any).port + "/v1/";
  const headers = { authorization:"Bearer test-token","content-type":"application/json" };
  const post = (path:string, body:object) => fetch(root + path,{method:"POST",headers,body:JSON.stringify(body)});
  assert.ok([400,409].includes((await post("ais/reply",{choice:"chatgpt"})).status));
  assert.equal((await post("codex/login",{})).status,200);
  await new Promise(r => setTimeout(r,400));
  const verified: any = await (await fetch(root+"codex/status",{headers})).json();
  assert.equal(verified.connected,true);
  assert.equal((await post("ais/reply",{choice:"chatgpt"})).status,200);
  const selected: any = await (await fetch(root+"assistant",{headers})).json();
  assert.equal(selected.use,true);
  assert.equal(selected.active,true);
  await w.chatgpt.account("logout"); // revoke without updating Wingman's cached preference
  const refused = await post("say?json=1",{text:"Draft a note",ref:"revoked-001",requireCodex:true});
  assert.equal(ordinary,0);
  assert.equal(selected.codexGuard,true);
  assert.equal(refused.status,409);
  assert.equal(w.queueList().length,0);
});

test("owner verification refreshes a stale managed account before route selection and never chooses a fallback",async t=>{
 const w=fixture("stale"),server=startServer(w,0);
 await once(server,"listening");
 t.after(()=>{server.close();w.chatgpt.close()});
 const url="http://127.0.0.1:"+(server.address() as any).port+"/v1/";
 const headers={authorization:"Bearer test-token"};
 const post=(path:string,body={})=>fetch(url+path,{method:"POST",headers,body:JSON.stringify(body)});
 assert.equal((await post("codex/login")).status,200);
 await new Promise(resolve=>setTimeout(resolve,450));
 assert.equal((await w.gptAccount()).connected,true);
 assert.equal((await post("ais/reply",{choice:"chatgpt"})).status,409);
 assert.equal(w.settings().active,false);
 assert.equal(w.settings().use,false);
 const verify=await post("codex/verify");
 assert.equal(verify.status,200);
 assert.equal(verify.headers.get("cache-control"),"no-store");
 assert.equal((await verify.json() as any).connected,false);
 assert.notEqual((await fetch(url+"codex/verify",{method:"POST"})).status,200);
});

test("recheck opens a fresh Codex child after initialization fails without enabling ChatGPT", async t => {
  const w = fixture("initFailure"), server = startServer(w,0);
  await once(server,"listening");
  t.after(()=>{ server.close(); w.chatgpt.close(); });
  const url="http://127.0.0.1:"+(server.address() as any).port+"/v1/codex/status";
  const status=()=>fetch(url,{headers:{authorization:"Bearer test-token"}});
  const first = await status();
  assert.equal(first.ok, false);
  assert.doesNotMatch(await first.text(),/private-test-only/);
  const next = await status();
  assert.equal(next.status,200);
  assert.deepEqual(await next.json(), {connected:true,plan:"plus"});
  assert.equal(w.settings().use,false);
});

test("an unavailable device-code method does not blame user settings or reveal RPC text", async t=>{
  const w=fixture("unavailable");
  t.after(()=>w.chatgpt.close());
  const result=await w.gptAccount("login");
  assert.equal(result.connected,false);
  assert.match(result.message ?? "", /server/i);
  assert.doesNotMatch(result.message ?? "", /private-test-only|enable device code/i);
  assert.equal(w.settings().active,false);
});

test("paired browser checks local Codex before ACK, even after a silent login and later revocation",async t=>{
  const w=fixture("silent"),server=startServer(w,0);
  await once(server,"listening");
  t.after(async()=>{server.close();await once(server,"close");w.chatgpt.close()});
  const origin="http://127.0.0.1:"+(server.address() as any).port;
  const headers={authorization:"Bearer test-token","content-type":"application/json"};
  const owner=(path:string,body:object={})=>fetch(origin+"/v1/"+path,{method:"POST",headers,body:JSON.stringify(body)});
  const pair=await fetch(origin+"/door/key",{method:"POST",headers:{origin},body:JSON.stringify({key:"test-token"})});
  assert.equal(pair.status,200);await pair.json();
  const cookie=pair.headers.get("set-cookie")!.split(";")[0]!;
  assert.equal((await owner("codex/login")).status,200);
  // The synthetic server does not send a login-completed notification.
  const until=Date.now()+3000;
  while(!w.settings().connected && Date.now()<until){
    await new Promise(r=>setTimeout(r,50));
    await w.gptAccount("status");
  }
  assert.equal(w.settings().connected,true);
  assert.equal(w.settings().use,false);
  assert.equal((await owner("ais/reply",{choice:"chatgpt"})).status,200);
  const replyBinding=w.replyBinding(),ref="chat-browser-revoked";
  await w.chatgpt.account("logout");
  assert.equal(w.settings().active,true,"cached choice intentionally stale");
  const send=await fetch(origin+"/v1/say",{method:"POST",headers:{cookie,origin,"content-type":"application/json"},
    body:JSON.stringify({ack:true,desk:true,text:"Explain why autumn leaves change colour.",ref,replyBinding})});
  const data=await send.json() as any;
  assert.equal(send.status,409);assert.equal(data.beforeDispatch,"model");
  assert.doesNotMatch(JSON.stringify(data),/private@|TEST-1234|verificationUrl|planType/);
  assert.equal(w.settings().active,false);assert.equal(w.settings().use,true);
  assert.equal(w.db.prepare("select 1 from tasks where client_ref=?").get(ref),undefined);
  assert.equal(w.db.prepare("select 1 from kv where k=?").get("turn:v1:"+ref),undefined);
  assert.equal(w.queueList().length,0);
});
