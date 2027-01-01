import { test, type TestContext } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { once } from "node:events";
import { setTimeout as delay } from "node:timers/promises";
import { Wingman } from "../src/brain/wingman.ts";
import { runGPT } from "../src/brain/gpt.ts";
import { ChatGPT } from "../src/core/chatgpt.ts";
import { FakeRunner } from "../src/ictrl/fake-runner.ts";
import { HttpTransport } from "../src/ictrl/client.ts";
import { startServer } from "../src/brain/server.ts";
import { openDb } from "../src/core/db.ts";

process.env.WINGMAN_TOKEN = "gpt-test";
process.env.WINGMAN_QUIET = "1";
for (const key of ["WINGMAN_CODEX", "TACT_MCP_TOKEN", "CLAUDE_CODE_OAUTH_TOKEN", "ANTHROPIC_API_KEY", "OPENROUTER_API_KEY"]) delete process.env[key];

const waitFor = async (ready: () => boolean) => {
  for (let i = 0; i < 250; i++) { if (ready()) return; await delay(20); }
  assert.fail("timed out");
};

// Real RPC over stdio. A scripted model drives Wingman's actual tools and the
// existing simulated iPad. No network, API keys or real subscription required.
async function fixture(t: TestContext, pair = true) {
  const dataDir = mkdtempSync(join(tmpdir(), "wingman-gpt-"));
  const bin = join(dataDir, "cli.cjs");
  writeFileSync(bin, '#!/usr/bin/env node\n' + String.raw`
const send = x => console.log(JSON.stringify(x));
let tools = [], pending = [], goal = "", answer = "", n = 10, label, ok = true;
const base = {threadId:"one",turnId:"t"};
const finish = () => {
  const text = ok ? answer : "mock claim despite failed tool";
  send({method:"item/agentMessage/delta",params:{...base,delta:text}});
  send({method:"item/completed",params:{...base,item:{type:"agentMessage",text}}});
  send({method:"turn/completed",params:{...base,turn:{id:"t",status:"completed"}}});
};
const next = last => {
  if (!pending.length) return finish();
  let [tool,args={}] = pending.shift();
  if (tool === "tap") {
    const row = last.split("\n").find(row => row.includes('"'+label+'"'));
    args = {number:parseInt(row,10)};
  }
  send({id:++n,method:"item/tool/call",params:{...base,callId:"call"+n,tool,arguments:args}});
};
require("node:readline").createInterface({input:process.stdin}).on("line", line => {
  const {method,id,params:p,result} = JSON.parse(line);
  if (id == null) return;
  const reply = result => send({id,result});
  if (method === "initialize") return reply({});
  if (method === "account/read") return reply({account:{type:"chatgpt",planType:"plus"}});
  if (method === "thread/start") {
    if (!p.isolatedDynamicTools || !p.ephemeral || p.environments.length || process.env.WINGMAN_TOKEN) process.exit(1);
    tools = p.dynamicTools.map(t=>t.name);
    if (tools.includes("shell") || !tools.includes("save_draft")) process.exit(2);
    return reply({thread:{id:"one"},model:"fixture-gpt",isolatedDynamicTools:true});
  }
  if (method === "turn/start") {
    reply({turn:{id:"t"}});
    const input = p.input[0].text;
    goal = input.split("Current owner goal:\n").pop();
    answer = "Verified";
    if (goal.includes("WAIT_FOREVER")) return;
    if (goal.includes("FAKE_SEND")) {
      answer = "I’ve sent the email.";
    } else if (goal.includes("DRAFT_CASE")) {
      if (tools.includes("handoff") || tools.includes("tap")) process.exit(3);
      pending = [["save_draft",{title:"Roadmap",body:"A case-sensitive goal\n"+goal}]];
    } else if (goal.includes("NO_VERIFY")) {
      pending = [["open_app",{app:"Calculator"}]];
    } else if (goal.includes("Mail")) {
      label = "Send";
      pending = [["read_screen"],["open_app",{app:"Mail"}],["read_screen"],["tap"],["read_screen"]];
    } else if (goal.includes("Calculator")) {
      label = "7";
      pending = [["read_screen"],["open_app",{app:"Calculator"}],["read_screen"],["tap"],["read_screen"]];
    } else if (goal.includes("BAD_TOOL")) {
      pending = [["shell",{command:"unsupported"}]];
    } else {
      answer = input + " " + tools.join(",");
    }
    return next("");
  }
  if (result) {
    if (!result.success) ok = false;
    return next(result.contentItems[0].text);
  }
});
`, {mode:0o700});
  const runner = new FakeRunner();
  const w = new Wingman({dataDir,db:openDb(":memory:"),transport:new HttpTransport(await runner.listen())});
  w.chatgpt = new ChatGPT(dataDir,bin);
  t.after(async () => { w.chatgpt.close(); await runner.close(); });
  if (pair) await w.hands.client.pair("test");
  assert.equal((await w.gptAccount()).connected,true);
  // Connecting is not choosing: Claude stays the default until the owner switches.
  assert.equal(w.settings().active,false);
  assert.equal(w.configureGPT({use:true}).active,true);
  return {w,runner};
}

test("signed-in Command uses numbered screen controls and verifies the change with no API key", async t => {
  const {w,runner} = await fixture(t);
  assert.deepEqual(w.meter.choose("fast"),["codex"]);
  assert.deepEqual(w.meter.choose("reason"),["codex"]);
  const result = await w.handle("Open Calculator and tap 7");
  assert.equal(result.say,"Verified");
  assert.equal(result.ok,true);
  assert.equal(runner.ipad.calc,"7");
  assert.equal(runner.ipad.taps,1);
  assert.equal(w.hands.last?.app,"com.apple.calculator");
  assert.equal(w.meter.today()[0].provider,"codex");
});

test("a denied Send tap blocks the model's success claim", async t => {
  const {w,runner} = await fixture(t);
  const pending = w.handle("In Mail tap Send");
  await waitFor(() => !!w.pendingApprovals().length);
  const decision = w.pendingApprovals()[0];
  assert.match(decision.text,/Send/);
  w.answerConfirm(decision.id,false);
  const r = await pending;
  assert.equal(r.ok,false);
  assert.match(r.say,/^You said no, so I stopped before tapping Send\.$/);
  assert.equal(runner.ipad.taps,0);
});

test("a changed display invalidates a previously approved control", async t => {
  const {w,runner} = await fixture(t);
  const pending = w.handle("In Mail tap Send");
  await waitFor(() => !!w.pendingApprovals().length);
  // Another message is open now, with a Send button in the same place.
  const mail = runner.ipad.apps.find(a => a.name === "Mail")!, buttons = mail.screen;
  mail.screen = () => [...buttons(),{kind:"StaticText",label:"To: somebody else",x:100,y:100,w:300,h:40}];
  runner.ipad.foreground = "com.apple.springboard";
  w.answerConfirm(w.pendingApprovals()[0].id,true);
  const r = await pending;
  assert.equal(runner.ipad.taps,0);
  assert.equal(r.ok,false);
});

test("an approved control is tapped on the screen it was approved on, once, after going back to it", async t => {
  const {w,runner} = await fixture(t);
  const pending = w.handle("In Mail tap Send");
  await waitFor(() => !!w.pendingApprovals().length);
  runner.ipad.foreground = "com.apple.springboard"; // the owner left the app to answer
  const from = runner.calls.length;
  w.answerConfirm(w.pendingApprovals()[0].id,true);
  assert.equal((await pending).ok,true);
  assert.equal(runner.ipad.taps,1);
  assert.deepEqual(runner.calls.slice(from).filter(c => c !== "page_source" && c !== "device_info"),["launch_app","tap"]);
});

test("the owner sees what happens on the device in plain words, and never a tap that was refused", async t => {
  const {w} = await fixture(t);
  const said: string[] = [], step = (text: string, phase?: string) => { said.push(`${phase}: ${text}`); };
  const job = {goal:"Open Calculator and tap 7",scope:"me",device:w.device,signal:new AbortController().signal,step};
  assert.equal((await runGPT(w,job)).ok,true);
  assert.deepEqual(said,["doing: Opening Calculator","done: Opened Calculator","doing: Tapping the screen","done: Tapped the screen"]);
  said.length = 0;
  const pending = runGPT(w,{...job,goal:"In Mail tap Send"});
  await waitFor(() => !!w.pendingApprovals().length);
  w.answerConfirm(w.pendingApprovals()[0].id,false);
  assert.equal((await pending).ok,false);
  assert.deepEqual(said,["doing: Opening Mail","done: Opened Mail"]);
});

test("unknown tool and unverified side effect fail closed", async t => {
  const {w} = await fixture(t);
  assert.equal((await w.handle("BAD_TOOL")).ok,false);
  const r = await w.handle("tap NO_VERIFY");
  assert.equal(r.ok,false);
  assert.match(r.say,/not verified/);
});

test("GPT Autopilot creates a private draft, preserves case and tracks the result while device access is off", async t => {
  const {w} = await fixture(t,false);
  await w.handle("pause autopilot");
  const queued = await w.handle("Autopilot: DRAFT_CASE ProjectAlpha\nLine Two!");
  assert.match(queued.say,/paused/);
  assert.equal(w.db.prepare("select status from queue").get()?.status,"queued");
  await w.handle("resume autopilot");
  await waitFor(() => w.db.prepare("select status from queue").get()?.status === "done");
  const draft = w.db.prepare("select * from drafts").get();
  assert.equal(draft?.scope,"inbox");
  assert.match(String(draft?.body),/ProjectAlpha\nLine Two!/);
  assert.ok(w.tact.stats().done >= 2);
  assert.ok(w.db.prepare("select id from reports where kind='done'").get());
});

test("Autopilot uses a paired device only when enabled and never approves Send on behalf of the owner", async t => {
  const {w,runner} = await fixture(t);
  w.configureGPT({unattended:true});
  const id = w.enqueueAutopilot("Open Calculator and tap 7");
  const status = (id:number) => w.db.prepare("select status from queue where id=?").get(id)?.status;
  await waitFor(() => status(id) === "done");
  assert.equal(runner.ipad.calc,"7");
  const other = w.enqueueAutopilot("In Mail tap Send");
  await waitFor(() => status(other) === "failed");
  assert.equal(runner.ipad.taps,1);
  assert.equal(w.pendingApprovals().length,0);
  assert.ok(w.db.prepare("select id from reports where kind='needs'").get());
});

test("Tact lessons and saved context reach GPT without a runner, reset excludes previous exchanges", async t => {
  const {w} = await fixture(t,false);
  await w.tact.lesson("Always lead with the takeaway");
  await w.memory.add("semantic","My timezone is Pacific",{scope:"me"});
  await w.handle("ZebraMarker");
  const first = await w.handle("What does this text mean?");
  assert.equal(first.ok,true);
  assert.match(first.say,/ZebraMarker/);
  assert.match(first.say,/lead with the takeaway/);
  assert.match(first.say,/timezone is Pacific/);
  assert.doesNotMatch(first.say,/view_screen/);
  w.resetContext();
  w.configureGPT({vision:true});
  const second = await w.handle("What is my timezone?");
  assert.doesNotMatch(second.say,/ZebraMarker/);
  assert.match(second.say,/view_screen/);
  assert.equal(w.configureGPT({use:false}).active,false);
  assert.deepEqual(w.meter.choose("reason"),[]);
});

test("stop interrupts a running ChatGPT turn", async t => {
  const {w} = await fixture(t,false);
  const pending = w.handle("WAIT_FOREVER");
  await delay(125);
  await w.handle("stop");
  assert.equal((await pending).ok,false);
  assert.equal(w.paused,true);
});

test("drafts and assistant controls require the owner and never cache private data", async t => {
  const {w} = await fixture(t,false);
  const server = startServer(w,0);
  await once(server,"listening");
  t.after(() => server.close());
  const base = "http://127.0.0.1:"+(server.address() as any).port+"/v1/";
  const headers = {authorization:"Bearer gpt-test","content-type":"application/json"};
  const post = (path:string,data:object) => fetch(base+path,{method:"POST",headers,body:JSON.stringify(data)});
  const get = async (path:string) => {
    assert.equal((await fetch(base+path)).status,401);
    const response = await fetch(base+path,{headers});
    assert.equal(response.headers.get("cache-control"),"no-store");
    assert.equal(response.status,200);
    return response.json() as Promise<any>;
  };
  assert.equal((await get("assistant")).active,true);
  assert.equal((await post("assistant",{unattended:"false"})).status,400);
  assert.equal((await post("tact/lesson",{text:"Use metric units"})).status,200);
  const {lessons} = await get("context");
  assert.equal(lessons[0].body,"Use metric units");
  await post("context/forget",{id:lessons[0].id,kind:"lesson"});
  assert.equal((await get("context")).lessons.length,0);
  w.db.prepare("insert into drafts values(1,1,'me','Draft','Body')").run();
  assert.equal((await get("drafts"))[0].body,undefined);
  assert.equal((await get("drafts/1")).body,"Body");
});

test("native routines preserve timezone and target, do not duplicate a missed slot and can be stopped", async t => {
  const {w} = await fixture(t,false);
  const server = startServer(w,0);
  await once(server,"listening");
  t.after(() => server.close());
  const base = "http://127.0.0.1:"+(server.address() as any).port+"/v1/routines";
  const headers = {authorization:"Bearer gpt-test","content-type":"application/json"};
  const routine = {goal:"DRAFT_CASE weekly report",schedule:"weekdays 08:30",timezone:"America/Chicago",device:"iphone"};
  const post = (path:string,data:object) => fetch(base+path,{method:"POST",headers,body:JSON.stringify(data)});
  assert.equal((await fetch(base)).status,401);
  assert.equal((await post("",{...routine,schedule:"daily 32:00"})).status,400);
  assert.equal((await post("",{...routine,timezone:"Invalid/Zone"})).status,400);
  const id = ((await (await post("",routine)).json()) as any).id;
  const list = async () => await (await fetch(base,{headers})).json() as any[];
  const [row] = await list();
  assert.equal(row.id,id);
  assert.equal(row.timezone,routine.timezone);
  assert.equal(row.device,"iphone");
  const now = Date.now();
  w.db.prepare("update jobs set next_at=? where id=?").run(now-14*86400000,id);
  await w.handle("pause autopilot");
  await w.tick();
  assert.equal(w.queueList().length,0);
  const due = w.jobs.due().find(j => j.id === id)!;
  await w.handle("resume autopilot");
  await w.tick();
  w.jobs.fireRoutine(due, now);
  await waitFor(() => w.queueList()[0]?.status === "done");
  assert.equal(w.queueList().length,1);
  assert.equal(w.queueList()[0].device,"iphone");
  assert.ok((await list())[0].next>now);
  assert.equal(w.db.prepare("select scope from drafts").get()?.scope,"routine-"+id);
  assert.equal((await post("/"+id+"/stop",{})).status,200);
  assert.equal((await list()).length,0);
});

test("GPT project days receive previous project results and exclude other runs", async t => {
  const {w} = await fixture(t,false);
  w.autopilot.upsert({slug:"alpha",name:"Alpha",goal:"Write a checklist",metric:"views",schedule:"manual"});
  for (const slug of ["alpha","beta"]) {
    w.db.prepare("insert into queue(ts,lane,task,status,result) values(?,?,?,?,?)")
      .run(Date.now(),"project-day",JSON.stringify({project:slug}),"done",slug+"-previous-result");
  }
  const id = w.runProjectNow("alpha")!;
  // The mock only echoes the prompt. Its proposal must stay a draft.
  await waitFor(() => w.queueItem(id)?.status === "failed");
  assert.match(String(w.queueItem(id)?.result), /No actions ran/);
  const answer = String(w.db.prepare("select body from drafts").get()?.body);
  assert.match(answer,/alpha-previous-result/);
  assert.doesNotMatch(answer,/beta-previous-result/);
  assert.doesNotMatch(answer,/report kind=experiment/);
});

test("Tact MCP receives redacted starts, finishes and owner corrections over Streamable HTTP", async t => {
  const {createServer} = await import("node:http");
  const {Tact} = await import("../src/core/tact.ts");
  const calls: any[] = [];
  const server = createServer(async (req,res) => {
    if (req.headers.authorization !== "Bearer fixture") { res.writeHead(401).end(); return; }
    if (req.method !== "POST") { res.writeHead(405).end(); return; }
    let raw = "";
    for await (const part of req) raw += part;
    const {method,id,params} = JSON.parse(raw);
    if (id == null) { res.writeHead(202).end(); return; }
    let result;
    if (method === "initialize") result = {protocolVersion:params.protocolVersion,capabilities:{tools:{}},serverInfo:{name:"fixture",version:"1"}};
    if (method === "tools/call") {
      calls.push(params);
      const data = params.name === "start" ? {run:"remote-1",brief:"Keep this brief",know:{preferences:["Use metric"]}} : {ok:true};
      result = {content:[{type:"text",text:JSON.stringify(data)}]};
    }
    res.writeHead(200,{"content-type":"application/json"}).end(JSON.stringify({jsonrpc:"2.0",id,result}));
  });
  server.listen(0,"127.0.0.1");
  await once(server,"listening");
  const db = openDb(":memory:");
  const tact = new Tact("http://127.0.0.1:"+(server.address() as any).port+"/mcp",()=>"fixture",true,db);
  t.after(()=>{tact.reset();server.close();});
  const run = await tact.start("Make a draft, password: example-only","alpha","grow");
  assert.match(run.brief ?? "",/Keep this brief/);
  assert.ok(run.rules?.includes("Use metric"));
  await tact.finish(run.run,{outcome:"done",summary:"Saved draft",proof:"Draft 1"});
  await tact.lesson("Lead with the shortest solution");
  assert.equal(tact.stats().done,1);
  assert.deepEqual(calls.map(c=>c.name),["start","finish","remember"]);
  assert.equal(calls[0].arguments.kind,"improve");
  assert.equal(calls[1].arguments.run,"remote-1");
  assert.equal(calls[2].arguments.scope,"wingman");
  assert.doesNotMatch(JSON.stringify(calls),/example-only/);
});

test("a model cannot announce a send before any tool ran", async t => {
  const { w } = await fixture(t, false), spoken: string[] = [];
  w.on(e => { if (e.type === "delta") spoken.push(e.text); });
  const result = await w.handle("Please help with FAKE_SEND today");
  assert.equal(result.ok, false);
  assert.match(result.say, /verify/);
  assert.doesNotMatch(spoken.join(""), /sent the email/);
});

test("bound native creation, receipt readback and a duplicate POST produce exactly one stored draft per intention", async t => {
  const {w,runner}=await fixture(t,false);
  const server=startServer(w,0);
  await once(server,"listening");
  t.after(()=>server.close());
  const { randomUUID }=await import("node:crypto");
  const base="http://127.0.0.1:"+(server.address() as any).port+"/v1/work/new-job";
  const headers={authorization:"Bearer gpt-test","content-type":"application/json"};
  const post=async (job:object)=>{
    const r=await fetch(base,{headers,method:"POST",body:JSON.stringify(job)});
    assert.equal(r.status,200);
    return await r.json() as any;
  };
  const seen=async (ref:string)=>await (await fetch(base+"/"+ref,{headers})).json() as any;
  for (const daily of [false,true]) {
    const goal="DRAFT_CASE "+(daily?"Daily field notes":"Single field notes");
    const ref=randomUUID(), job={ref,goal,device:"iphone",...(daily?{schedule:"daily 08:00",timezone:"America/Chicago"}:{})};
    const [one,two]=await Promise.all([post(job),post(job)]);
    assert.equal(one.id,two.id);
    if(daily){
      w.db.prepare("update jobs set next_at=? where id=?").run(Date.now()-1,one.id);
      await w.tick();
    }
    const scope=daily?"routine-"+one.id:"inbox";
    await waitFor(()=>w.queueList().length===(daily?2:1) && w.queueList().every(q=>q.status==="done"));
    const receipt=await seen(ref);
    assert.equal(receipt.state,daily?"scheduled":"done");
    assert.equal(receipt.id,one.id);
    assert.equal((await post(job)).id,one.id);
    await w.tick();
    const drafts=w.db.prepare("select body from drafts where scope=?").all(scope);
    assert.equal(drafts.length,1);
    assert.ok(String(drafts[0]!.body).includes(goal));
    assert.ok(w.queueList().every(q=>q.device==="iphone" && q.status==="done"));
  }
  assert.equal(w.queueList().length,2);
  assert.equal(w.db.prepare("select count(*) as count from drafts").get()!.count,2);
  assert.equal(runner.ipad.taps,0);
});
