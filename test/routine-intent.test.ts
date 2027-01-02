import {test,type TestContext} from "node:test";
import assert from "node:assert/strict";
import {local} from "./audit-rig.ts";
import {kvGet,kvSet} from "../src/core/db.ts";

process.env.WINGMAN_LOOK=process.env.WINGMAN_NIGHTLY=process.env.WINGMAN_WEEKLY="off";
async function setup(t:TestContext){
  const f=await local(), w=f.w;
  const a=w.makeAgent({name:"Orchard",role:"Draft planting checklists."});
  t.after(async()=>{assert.equal(f.starts(),0);await f.close()});
  const path="agents/orchard/routines";
  const call=async (url="",method="GET",body?:object)=>{
    const r=await fetch("http://127.0.0.1:"+f.port+"/v1/"+path+url,{method,
      headers:{authorization:"Bearer test-local-audit","content-type":"application/json"},
      body:body?JSON.stringify(body):undefined});
    return {status:r.status,data:await r.json() as any};
  };
  const add=(say="Draft planting notes every Monday at 9")=>call("","POST",{say});
  const state=()=>({tasks:w.queueList().length, messages:w.agents.messages(a.id).length,
    timers:w.db.prepare("select id,active,next_at,spec from jobs where kind='agent' order by id").all(),
    events:w.whens.list().length, paused:w.paused});
  return {...f,a,call,add,state};
}

test("reading one schedule never resets its clock or changes its stored job identity",async t=>{
  const {add,call,state,w}=await setup(t);
  assert.equal((await add()).status,200);
  w.db.prepare("update jobs set next_at=12345 where kind='agent'").run();
  const before=state();
  const response=await call("/m1");
  assert.equal(response.status,200);
  assert.deepEqual(state(),before); assert.equal(response.data.routine.next,12345);
});
test("only the explicit Run now action can request a run",async t=>{
  const {add,call,state,w}=await setup(t);
  await add();kvSet(w.db,"paused","1");
  const before=state();
  for(const m of ["GET","PATCH","DELETE"]){
    const status=(await call("/m1/run",m)).status;
    assert.deepEqual(state(),before); assert.equal(status,405);
  }
  assert.equal((await call("/m1","POST")).status,405);
  assert.deepEqual(state(),before);
});
test("no eligible worker leaves a saved schedule intact and no hidden unstarted job",async t=>{
  const {add,call,state,w,a}=await setup(t);
  await add();const before=state(); assert.equal(w.agentWorkerEligible(a),false);
  const response=await call("/m1/run","POST");
  assert.deepEqual(state(),before);
  assert.match(response.data.error,/connect|choose/i);
  assert.equal(response.status,409);
});
test("a manual run cannot silently resume all work or displace a pending choice",async t=>{
  const {add,call,state,w,a}=await setup(t);
  await add();kvSet(w.db,"paused","1");
  const before=state(); const r=await call("/m1/run","POST");
  assert.deepEqual(state(),before);assert.equal(r.status,409);
  kvSet(w.db,"paused","0");
  w.agents.set(a.id,{status:"waiting"});
  const key="agent:options:"+a.id, question=JSON.stringify({id:"seeds",q:"Which seed?",options:["Sage","Fennel"]});
  kvSet(w.db,key,question);
  const held=state();const next=await call("/m1/run","POST");
  assert.equal(next.status,409);assert.match(next.data.error,/answer|waiting/i);
  assert.deepEqual(state(),held);assert.equal(kvGet(w.db,key),question);
});
for(const [description,text] of [
  ["timed change of mind","Draft field notes every Friday at 8, never mind"],
  ["mail rule retracted","When a new email arrives, draft a reply, cancel that."],
  ["trailing withdrawal past the old truncation","Every Monday at 9 draft "+"notes ".repeat(170)+", never mind"],
  ["overlong instruction without a withdrawal","Every Monday at 9 draft "+"notes ".repeat(170)],
  ["conditional proposal withdrawn before classification","If a meeting starts, send a note, actually wait."]
] as const)test(description+" does not admit, truncate or send a withdrawn proposal for model interpretation",async t=>{
  const {add,state,w}=await setup(t);
  if(description==="mail rule retracted")(w.mail as any).box=()=>({});
  let calls=0;
  w.routines.think=async()=>{calls++;return '{"title":"Weekly","on":{"kind":"meeting","minutes":5},"then":"Draft a note","once":false}'};
  const before=state();const response=await add(text);
  assert.deepEqual(state(),before);assert.equal(calls,0);assert.equal(response.status,400);
});
test("a withdrawn task edit preserves the previous version",async t=>{
  const {add,state,call}=await setup(t);
  await add();const before=state();const r=await call("/m1","PATCH",{task:"Email the list, cancel that."});
  assert.deepEqual(state(),before); assert.equal(r.status,400);
});
test("a delayed conditional routine cannot revive a stopped request or attach to a replacement agent",async t=>{
  const {w,a,add,state}=await setup(t);
  for(const end of ["stop","replace"]){
    let begin!:()=>void,release!:()=>void;
    const started=new Promise<void>(r=>begin=r),hold=new Promise<void>(r=>release=r);
    w.routines.think=async()=>{begin();await hold;return '{"title":"Read agenda","on":{"kind":"meeting","minutes":5},"then":"Draft a reminder","once":false}'};
    const wait=add("Before my meetings, draft a reminder");
    await started;
    if(end==="stop")w.work.cancelAll();
    else { w.removeAgent(a); w.makeAgent({name:"Orchard",role:"A different project"}); }
    const before=state();release();
    const out=await wait;
    assert.deepEqual(state(),before); assert.ok(out.status>=400);
  }
});
test("valid explicit additions, edits and disabling stay usable without a worker",async t=>{
  const {add,state,call}=await setup(t);
  const first=await add("Every weekday at 8, draft a list of bus stops");
  assert.equal(first.status,200);assert.equal(first.data.routine.schedule,"weekdays 08:00");
  assert.equal((await call("/m1","PATCH",{task:"Draft a bus schedule",schedule:"daily 19:00"})).data.routine.task,"Draft a bus schedule");
  assert.equal((await call("/m1","PATCH",{on:false})).data.routine.on,false);
  assert.equal((await call("/m1","DELETE")).status,200);
  assert.equal((await call()).data.length,0);
  assert.equal(state().messages,0);assert.equal(state().tasks,0);
});

test("a later Stop All or replacement while the sheet submits prevents a stale schedule",async t=>{
  for(const intervention of ["stop","replace"]){
    const f=await setup(t);
    const finish=await partial(f,"/v1/agents/orchard/routines",{say:"Draft a list every Tuesday at noon"},{authorization:"Bearer test-local-audit"});
    if(intervention==="stop")f.w.work.cancelAll();
    else {f.w.removeAgent(f.a);f.w.makeAgent({name:"Orchard",role:"Completely different"})}
    const before=f.state();
    const outcome=await finish();
    assert.deepEqual(f.state(),before,intervention); assert.equal(outcome,409,intervention);
  }
});
test("a manual request with an eligible worker produces a real agent run, once",async t=>{
  const f=await setup(t), {w,a,add,call}=f;
  const id=Number(w.db.prepare("insert into ais(preset,name,url,model,key,ok) values('openrouter','Workshop','https://example.invalid/v1','spruce-1','',1)").run().lastInsertRowid);
  w.agents.set(a.id,{ai:id});w.ais.fetcher=async()=>{throw Error("No network in this fixture")};
  const requests:string[]=[];
  w.runAgent=async (_w:any,_a:any,o:any)=>{
    requests.push(o.first);
    o.onAnswer("Tray one: sage and fennel.");
    return {text:"",sessionId:"fixture",tokensIn:1,tokensOut:1,costUsd:0,ms:1,ok:true,rateLimited:false,model:"fixture",acted:false};
  };
  assert.ok(w.agentWorkerEligible(w.agents.byId(a.id)!,"Draft planting notes"));
  await add();const before=f.state().timers;
  const run=await call("/m1/run","POST");
  assert.equal(run.status,200);
  for(let i=0;i<200 && w.agentBusy(a.id);i++)await new Promise(r=>setTimeout(r,10));
  assert.equal(requests.length,1);
  assert.match(requests[0]!,/Draft planting notes/);
  assert.equal(w.agents.messages(a.id).at(-1)?.text,"Tray one: sage and fennel.");
  assert.deepEqual(f.state().timers,before);
});
async function partial(f:Awaited<ReturnType<typeof setup>>,path:string,data:unknown,headers:Record<string,string>){
  const {request}=await import("node:http"),{once}=await import("node:events");
  const bytes=Buffer.from(JSON.stringify(data));
  const reading=new Promise<void>(resolve=>f.server.once("request",req=>req.once("readable",()=>resolve())));
  const req=request("http://127.0.0.1:"+f.port+path,{method:"POST",headers:{
    ...headers,"content-type":"application/json","content-length":bytes.length
  }});
  const reply=once(req,"response");
  req.write(bytes.subarray(0,-1));await reading;
  return async()=>{req.end(bytes.subarray(-1));const [r]=await reply;r.resume();return r.statusCode};
}

test("an ordinary reply-only connection cannot silently stand in for an agent worker",async t=>{
  const {w,add,state,call}=await setup(t);
  const id=Number(w.db.prepare("insert into ais(preset,name,url,model,key,ok) values('openai','Workshop','https://example.invalid/v1','spruce-1','',1)").run().lastInsertRowid);
  w.ais.setRole("answers",id);
  await add();
  const before=state(),r=await call("/m1/run","POST");
  assert.equal(r.status,409);assert.match(r.data.error,/connect|choose/i);
  assert.deepEqual(state(),before);
});

test("another agent can be added while the original sheet finishes",async t=>{
  const f=await setup(t);
  const finish=await partial(f,"/v1/agents/orchard/routines",{say:"Draft a list every Tuesday at noon"},{authorization:"Bearer test-local-audit"});
  const other=f.w.makeAgent({name:"Workshop",role:"Different project"});
  assert.equal(await finish(),200);
  assert.equal(f.w.routines.list(f.a).length,1);assert.equal(f.w.routines.list(other).length,0);
});

test("the Automations switch accepts only a boolean on, preserves content, never starts a run",async t=>{
  const {add,call,w,a,state,request}=await setup(t);
  await add();await add("Compare basil prices every Sunday at 8");
  const others=(await request("flows")).data.others;
  assert.equal(others.length,2);
  for(const row of others){
    const id=row.path.split("/").pop();
    const old=w.routines.get(a,id),before=state();
    for(const extra of [{},{on:"no"},{on:false,title:"Change"},{task:"Change"},{on:true,run:true}]){
      const denied=await call("/"+id,"POST",extra);
      assert.equal(denied.status,405);
      assert.deepEqual(state(),before);assert.deepEqual(w.routines.get(a,id),old);
    }
    const off=await call("/"+id,"POST",{on:false});
    assert.equal(off.status,200);assert.equal(w.routines.get(a,id).on,false);
    assert.equal(w.routines.get(a,id).title,old.title);assert.equal(w.routines.get(a,id).task,old.task);
    assert.equal(w.routines.get(a,id).schedule,old.schedule);
    const on=await call("/"+id,"POST",{on:true});
    assert.equal(on.status,200);assert.equal(w.routines.get(a,id).on,true);
    assert.equal(w.routines.get(a,id).task,old.task);
    assert.equal(state().messages,0);assert.equal(state().tasks,0);
  }
});

for(const [method,body] of [["POST",{on:false}],["PATCH",{on:false}],["PATCH",{on:true}],["PATCH",{title:"Renamed"}]] as const){
  test("one-time routine refuses a misleading switch or edit via "+method+" "+JSON.stringify(body),async t=>{
    const {w,a,call,state}=await setup(t);
    w.runAgentAt(a,Date.now()+3600000,"Check the north trays");
    const timer=w.routines.list(a)[0]!;
    assert.ok(timer.id.startsWith("o"));
    const before=state();
    const response=await call("/"+timer.id,method,body);
    console.log("ONCE",method,body,response.status,w.onceOf(a.id).length);
    assert.deepEqual(state(),before);assert.equal(response.status,400);
    assert.match(response.data.error,/one.time/i);
    assert.equal((await call("/"+timer.id,"DELETE")).status,200);
    assert.deepEqual(w.onceOf(a.id),[]);
    assert.equal(w.queueList().length,0);
  });
}
