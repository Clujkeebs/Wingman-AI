import {test,type TestContext} from "node:test";
import assert from "node:assert/strict";
import {randomUUID} from "node:crypto";
import {COOKIE} from "../src/brain/doors.ts";
import {kvGet} from "../src/core/db.ts";
import {local} from "./audit-rig.ts";

process.env.WINGMAN_LOOK=process.env.WINGMAN_NIGHTLY=process.env.WINGMAN_WEEKLY="off";
const day=86400000, at=Date.parse("2026-08-03T09:00:00Z");
const title="Draft a planting checklist", task=title+" every day at 9", query="Which tray?", answer="Tray one";
async function rig(t:TestContext,ready=true) {
  t.mock.timers.enable({apis:["Date"],now:at-1000});
  const f=await local(),w=f.w;
  const a=w.makeAgent({name:"Orchard",role:"Help with garden notes"});
  const calls:string[]=[];let traffic=0,ask=false;
  w.ais.fetcher=async()=>{traffic++;throw Error("No provider")};
  w.runAgent=async (_w:any,_a:any,o:any)=>{
    calls.push(o.first);
    o.onAnswer(ask&&calls.length===1?"QUESTION: "+query+"\nOPTIONS: Tray one | Tray two":"Tray one needs water.");
    return {text:"",sessionId:"fixture",tokensIn:1,tokensOut:1,costUsd:0,ms:1,ok:true,rateLimited:false,model:"fixture",acted:false};
  };
  const connect=()=>{
    const id=Number(w.db.prepare("insert into ais(preset,name,url,model,key,ok) values('openrouter','Workshop','https://example.invalid/v1','spruce-1','',1)").run().lastInsertRowid);
    w.agentAi(a,id);
    assert.ok(w.agentWorkerEligible(w.agents.byId(a.id)!,title));
  };
  if(ready)connect();
  const base="http://127.0.0.1:"+f.port, path="/v1/agents/orchard";
  const phone=w.doors.make("Phone"),tablet=w.doors.make("Tablet");
  async function call(url:string,payload?:unknown,device=phone){
    const r=await fetch(base+path+url,{method:payload?"POST":"GET",headers:{cookie:COOKIE+"="+device.key,origin:base,"sec-fetch-site":"same-origin","content-type":"application/json"},body:payload?JSON.stringify(payload):undefined});
    return {status:r.status,data:await r.json() as any};
  }
  const add=async(say=task)=>{
    const r=await call("/routines",{local:{say,tz:"UTC"}});
    assert.equal(r.status,200);assert.equal(r.data.routine.next,at);
    return r.data.routine.id as string;
  };
  const read=async(id="m1")=>(await call("/routines/"+id,undefined,tablet)).data.routine;
  const question=()=>JSON.parse(kvGet(w.db,"agent:options:"+a.id)??"null");
  const queue=()=>w.db.prepare("select status from queue where lane='agent' order by id").all().map(x=>x.status);
  const idle=async()=>{for(let i=0;i<150&&w.agentBusy(a.id);i++)await new Promise(r=>setTimeout(r,10));assert.equal(w.agentBusy(a.id),false)};
  async function proposal(text:string,device=phone){
    const view=await call("",undefined,device);
    return {text,direct:true,ref:randomUUID(),model:view.data.chat.model,to:view.data.chat.to};
  }
  const wait=async()=>{
    ask=true;
    const r=await call("/chat",await proposal("Draft a seed label"));
    assert.equal(r.status,200);
    await idle();assert.equal(calls.length,1);assert.equal(w.agents.byId(a.id)?.status,"waiting");
    assert.ok(question()?.id);assert.equal(question()?.q,query);
    return question();
  };
  const tick=async(when=at)=>{t.mock.timers.setTime(when);await w.tick(when)};
  t.after(async()=>{await f.close();assert.equal(traffic,0)});
  return {w,a,tablet,call,add,read,question,queue,idle,proposal,wait,tick,connect,calls};
}

test("the clock cannot take over a question, including while a second device holds the answer",async t=>{
  const {w,a,add,read,call,question,queue,idle,proposal,wait,tick,tablet,calls}=await rig(t);
  await add();const q=await wait(),before=queue();
  const response={...await proposal(answer,tablet),intent:"answer",question:q.id};
  await tick();await idle();
  const row=await read();
  console.log("pending tick",{workers:calls.length,stillPending:question()?.id===q.id,last:row.last,next:row.next,queue:queue()});
  assert.equal(calls.length,1);assert.deepEqual(queue(),before);
  assert.deepEqual(question(),q);assert.equal(w.agents.byId(a.id)?.status,"waiting");
  assert.equal(row.last,null);assert.equal(row.next,at+day);
  assert.equal(row.missed?.reason,"question");
  const wrong=await call("/chat",{...response,ref:randomUUID()});
  assert.equal(wrong.data.kind,"blocked");assert.deepEqual(question(),q);
  const a1=await call("/chat",response,tablet);assert.equal(a1.status,200);assert.equal(a1.data.kind,"answer");await idle();
  assert.equal(calls.length,2);assert.ok(calls[1]!.includes(answer));assert.ok(!calls[1]!.includes(title));
  assert.deepEqual((await call("/chat",response,tablet)).data,a1.data);
  await tick(at+3000);await idle();assert.equal(calls.length,2);
  await tick(at+day);await idle();assert.equal(calls.length,3);assert.ok(calls[2]!.includes(title));
  const next=await read();assert.equal(next.missed,undefined);assert.equal(next.last,at+day);
});
test("an unavailable agent cannot silently replay a missed recurring slot when an AI connects",async t=>{
  const {w,a,add,read,queue,idle,tick,connect,calls,call}=await rig(t,false);
  await add();assert.equal(w.agentWorkerEligible(a,title),false);
  await tick();
  const row=await read(),waiting=queue(),messages=w.agents.messages(a.id);
  connect();await tick(at+10000);await idle();
  console.log("no model at due time",{queue:waiting,last:row.last,notes:messages.length,afterConnect:calls.length});
  assert.deepEqual(waiting,[]);assert.equal(messages.length,0);assert.equal(calls.length,0);
  assert.equal(row.missed?.reason,"model");assert.equal(row.last,null);assert.equal(row.next,at+day);
  assert.equal((await call("/routines/m1/run",{})).status,200);await idle();
  assert.equal(calls.length,1);assert.match(calls[0]!,/owner wants this run now/i);assert.equal((await read()).next,at+day);
});
test("two different scheduled notes at one time both reach the eligible worker once",async t=>{
  const {add,read,queue,tick,idle,calls}=await rig(t);
  await add();const other=await add("Compare seed prices every day at 9");
  await tick();await idle();await tick(at+1);await idle();
  assert.equal(calls.join("\n").split(title).length,2);assert.equal(calls.join("\n").split("Scheduled run: Compare seed prices. Compare seed prices").length,2);
  assert.ok(queue().every(s=>s==="done"));assert.equal((await read()).last,at);assert.equal((await read(other)).last,at);
});
test("a permission stays open and its missed one-time job is available only by deliberate request",async t=>{
  const {w,a,call,read,idle,tick,calls}=await rig(t);
  w.runAgentAt(a,at,title);
  const pending=w.agents.ask(a.id,"test","Allow a fictional draft?",["send"]);
  const id=w.routines.list(a).find(r=>r.id.startsWith("o"))!.id;
  await tick();await idle();
  const row=await read(id);
  assert.equal(calls.length,0);assert.equal(row.missed?.reason,"question");assert.equal(row.next,null);
  assert.equal(row.last,null);assert.equal(w.agents.openAsks()[0]?.id,pending.id);
  assert.equal((await call("/routines/"+id+"/run",{})).status,409);
  w.agents.close(a.id,"test");
  await tick(at+10000);await idle();assert.equal(calls.length,0);assert.deepEqual(w.onceOf(a.id),[]);
  assert.equal((await call("/routines/"+id+"/run",{})).status,200);
  await idle();assert.equal(calls.length,1);assert.ok(calls[0]!.includes(title));
  assert.equal(w.routines.list(a).find(r=>r.id===id),undefined);
  await tick(at+day);assert.equal(calls.length,1);
});
test("paused recurring work never advances the last request timestamp",async t=>{
  const {w,a,add,read,tick,calls}=await rig(t);
  await add();w.pauseAgent(w.agents.byId(a.id)!,true);await tick();
  const row=await read();assert.equal(row.last,null);assert.equal(row.missed?.reason,"paused");
  assert.equal(calls.length,0);assert.equal(w.agents.messages(a.id).length,0);
});
test("a due timer cannot interrupt a worker with an unrelated job in progress",async t=>{
  const {w,a,add,read,tick,calls}=await rig(t);
  await add();
  const id=Number(w.db.prepare("insert into queue(ts,lane,status,task) values(?,'agent','running',?)").run(at-100,JSON.stringify({agent:a.id,why:"message"})).lastInsertRowid);
  await tick();
  const row=await read();
  assert.equal(row.missed?.reason,"busy");assert.equal(row.last,null);
  assert.equal(calls.length,0);assert.equal(w.agents.messages(a.id).length,0);
  assert.equal(w.db.prepare("select status from queue where id=?").get(id)?.status,"running");
  assert.equal(w.db.prepare("select count(*) n from queue where lane='agent'").get()?.n,1);
});
test("a failed queue write rolls back both the slot and its note",async t=>{
  const {w,a,add,read,tick,idle,calls,queue}=await rig(t);
  await add();
  w.db.exec("create temp trigger reject_schedule before insert on queue when new.lane='agent' begin select raise(abort, 'synthetic queue unavailable'); end");
  await assert.rejects(tick(),/synthetic queue unavailable/);
  assert.equal((await read()).next,at);assert.equal((await read()).last,null);
  assert.equal(w.agents.messages(a.id).length,0);assert.deepEqual(queue(),[]);
  w.db.exec("drop trigger reject_schedule");
  await tick(at+1);await idle();assert.equal(calls.length,1);assert.equal((await read()).next,at+day);
});
test("previously read slots cannot recreate an edited or already consumed task",async t=>{
  const {w,a,add,read,idle,calls}=await rig(t);
  await add();
  const snapshot=()=>w.jobs.due(at).find(j=>j.kind==="agent")!;
  const old=snapshot();assert.ok(old);
  w.routines.change(a,"m1",{task:"Draft a crop plan"});
  t.mock.timers.setTime(at);
  const job=snapshot();
  // Simulate a previously read row becoming stale while the loop awaits a watch.
  w.jobs.due=()=>[old];await w.tick(at);await idle();
  assert.equal((await read()).next,at);assert.equal(w.agents.messages(a.id).length,0);
  w.jobs.due=()=>[job];await w.tick(at);await idle();
  await w.tick(at);await idle();
  assert.equal(calls.length,1);assert.match(calls[0]!,/Draft a crop plan/);
  assert.doesNotMatch(calls[0]!,/planting checklist/);
});
test("a second tick cannot turn a legacy withdrawn routine into a request",async t=>{
  const {w,a,add,read,tick,calls,queue}=await rig(t);
  await add();w.db.prepare("update jobs set spec=json_set(spec,'$.task',?) where kind='agent'").run("Draft the order. Wait, cancel that.");
  await tick();await tick(at+1000);
  assert.equal((await read()).missed?.reason,"review");
  assert.equal(w.agents.messages(a.id).length,0);assert.deepEqual(queue(),[]);assert.equal(calls.length,0);
});
test("a held one-time note survives server reopen and runs only once on owner recovery",async t=>{
  t.mock.timers.enable({apis:["Date"],now:at});
  const before=await local();
  const a=before.w.makeAgent({name:"Orchard",role:"Draft planting checklists"});
  before.w.runAgentAt(a,at,title);
  const id=before.w.routines.list(a).find(r=>r.id.startsWith("o"))!.id;
  await before.w.tick(at);await before.close();
  assert.equal(before.starts(),0);
  const after=await local(before.dataDir),w=after.w;
  t.after(async()=>{await after.close()});
  const route="agents/orchard/routines/"+id;
  const held=await after.request(route);
  assert.equal(held.status,200);assert.equal(held.data.routine.missed?.reason,"model");
  assert.equal(held.data.routine.missed?.at,at);assert.equal(held.data.routine.next,null);
  assert.equal((await after.request(route+"/run",{})).status,409);
  const model=Number(w.db.prepare("insert into ais(preset,name,url,model,key,ok) values('openrouter','Lab','https://example.invalid/v1','cypress','',1)").run().lastInsertRowid);
  w.ais.fetcher=async()=>{throw Error("No provider")};w.agentAi(w.agents.byId(a.id)!,model);
  const calls:string[]=[];
  w.runAgent=async(_w:any,_a:any,o:any)=>{
    calls.push(o.first);o.onAnswer("Seed spacing draft.");
    return {text:"",sessionId:"fixture",tokensIn:0,tokensOut:0,costUsd:0,ms:1,ok:true,rateLimited:false,model:"fixture",acted:false};
  };
  await w.tick(at+2000);assert.equal(calls.length,0);assert.equal(w.agentBusy(a.id),false);
  const replies=await Promise.all([after.request(route+"/run",{}),after.request(route+"/run",{})]);
  assert.deepEqual(replies.map(r=>r.status).sort(),[200,409]);
  for(let i=0;i<150&&w.agentBusy(a.id);i++)await new Promise(r=>setTimeout(r,10));
  assert.equal(calls.length,1);assert.ok(calls[0]!.includes(title));
  assert.equal(w.routines.list(a).some(r=>r.id===id),false);
});
test("one recurring missed slot has a single reachable admission across two devices and a readback",async t=>{
  const {w,a,add,tick,calls,idle,call,connect,read,tablet,queue}=await rig(t,false);
  await add();await tick();
  connect();
  const pending=await read();
  const from=async(device?:typeof tablet)=>{
    const view=(await call("",undefined,device)).data;
    const reminder=view.routines.find((x:any)=>x.id==="m1");
    assert.ok(reminder.recovery.slot);
    return ()=>call("/routines/m1/recover",{slot:reminder.recovery.slot,model:view.chat.model,to:view.chat.to},device);
  };
  const click=await from(),repeat=await from(tablet);
  const one=await click();await idle();
  assert.equal(one.status,200);assert.equal(calls.length,1);
  const two=await repeat();await idle();
  const after=await read();
  console.log("separate owner devices",{starts:calls.length,queue:queue(),notes:w.agents.messages(a.id).filter(x=>x.who==="note").length,
    wasMissed:!!pending.missed,seen:!!after.recovery?.accepted,secondStatus:two.status});
  assert.equal(calls.length,1);
  assert.equal(two.data.duplicate,true);assert.equal(after.recovery?.accepted,true);
  assert.equal(after.next,at+day);
});
async function recovery(r:Awaited<ReturnType<typeof rig>>,id="m1",device?:ReturnType<typeof r.w.doors.make>) {
  const view=(await r.call("",undefined,device)).data;
  const reminder=view.routines.find((x:any)=>x.id===id);
  assert.match(reminder.recovery.slot,/^[a-f0-9]{64}$/);
  return {slot:reminder.recovery.slot,model:view.chat.model,to:view.chat.to};
}
test("an edited task, obsolete AI, previous phone or stopped agent cannot reuse a recovery",async t=>{
  const r=await rig(t,false),{w,a,add,call,tablet,connect,tick,calls,queue,read}=r;
  const path="/routines/m1/recover";
  await add();await tick();
  const old=await recovery(r);
  connect();
  const current=await recovery(r);
  assert.equal((await call(path,old)).status,409);
  assert.equal((await call(path,current,tablet)).status,409);
  assert.equal((await call(path,{slot:current.slot})).status,400);
  assert.equal((await call(path,{...current,task:"Go ahead"})).status,400);
  w.stopAgent(w.agents.byId(a.id)!);
  assert.equal((await call(path,current)).status,409);
  const afterStop=await recovery(r);
  w.routines.change(a,"m1",{task:"Draft a spinach list"});
  assert.equal((await call(path,afterStop)).status,409);
  assert.equal((await read()).recovery,undefined);
  assert.equal((await read()).task,"Draft a spinach list");
  assert.deepEqual(queue(),[]);assert.equal(calls.length,0);
});
test("two concurrent recoveries get one receipt, and a future due slot is independent",async t=>{
  const r=await rig(t,false),{w,a,call,add,queue,idle,tick,connect,calls,tablet,read}=r;
  await add();await tick();connect();
  const phone=await recovery(r),pad=await recovery(r,"m1",tablet);
  const path="/routines/m1/recover";
  const replies=await Promise.all([call(path,phone),call(path,pad,tablet)]);
  await idle();
  assert.equal(replies.every(x=>x.status===200&&x.data.slot===phone.slot&&x.data.accepted===true),true);
  assert.deepEqual(replies.map(x=>x.data.duplicate).sort(),[false,true]);
  assert.equal((await call("/routines/m1/run",{})).status,409);
  assert.equal((await read()).recovery.accepted,true);assert.equal(queue().length,1);
  assert.equal(w.agents.messages(a.id).filter(m=>m.who==="note").length,1);
  await tick(at+day);await idle();
  assert.equal(calls.length,2);assert.equal((await read()).recovery,undefined);
  assert.equal((await call(path,phone)).status,409);assert.equal(queue().length,2);
  assert.equal((await call("/routines/m1/run",{})).status,200);await idle();assert.equal(calls.length,3);
});
test("a refused recovery and a failed queue insertion leave the same slot available",async t=>{
  const r=await rig(t,false),{w,a,call,add,tick,connect,queue,calls,read,idle}=r;
  await add();await tick();connect();
  const request=await recovery(r),path="/routines/m1/recover";
  const ask=w.agents.ask(a.id,"test","Allow synthetic notes?",["send"]);
  assert.equal((await call(path,request)).status,409);
  assert.equal(w.agents.openAsks()[0]?.id,ask.id);w.agents.close(a.id,"test");
  w.db.exec("create temp trigger no_queue before insert on queue begin select raise(abort,'test write interruption'); end");
  assert.equal((await call(path,request)).status,409);
  assert.equal((await read()).recovery.accepted,false);
  assert.equal(w.agents.messages(a.id).length,0);assert.deepEqual(queue(),[]);
  w.db.exec("drop trigger no_queue");
  assert.equal((await call(path,request)).status,200);await idle();
  assert.equal(calls.length,1);assert.equal((await read()).recovery.accepted,true);
});
test("a second timer with the same deadline keeps its own recovery",async t=>{
  const r=await rig(t,false),{call,add,tick,connect,idle,calls,read}=r;
  await add();const id=await add("Review thyme every day at 9");await tick();connect();
  const p=await recovery(r),q=await recovery(r,id);
  assert.notEqual(p.slot,q.slot);
  assert.equal((await call("/routines/"+id+"/recover",p)).status,409);
  assert.equal((await call("/routines/"+id+"/recover",q)).status,200);await idle();
  assert.equal((await read(id)).recovery.accepted,true);
  assert.equal((await read()).recovery.accepted,false);
  assert.equal((await call("/routines/m1/recover",p)).status,200);await idle();
  assert.equal(calls.length,2);assert.match(calls[0]!,/thyme/);assert.match(calls[1]!,/planting checklist/);
});
test("an admitted slot survives restart, even when the original response was lost",async t=>{
  t.mock.timers.enable({apis:["Date"],now:at-1000});
  const f=await local(),{w,request}=f;
  const base="agents/orchard/routines/m1",path=base+"/recover";
  const a=w.makeAgent({name:"Orchard",role:"Draft notes"});
  w.routines.add(a,{task:title,schedule:"daily 09:00",timezone:"UTC"});
  t.mock.timers.setTime(at);await w.tick(at);
  const model=Number(w.db.prepare("insert into ais(preset,name,url,model,key,ok) values('openrouter','Workshop','https://example.invalid/v1','spruce-1','',1)").run().lastInsertRowid);
  w.ais.fetcher=async()=>{throw Error("No provider")};w.agentAi(a,model);
  let starts=0;
  w.runAgent=async(_w:any,_a:any,o:any)=>{
    starts++;o.onAnswer("Draft ready.");
    return {text:"",sessionId:"fixture",tokensIn:0,tokensOut:0,costUsd:0,ms:1,ok:true,rateLimited:false,model:"fixture",acted:false};
  };
  const slot=(await request(base)).data.routine.recovery.slot;
  assert.ok([401,403].includes((await request(path,{slot},"wrong")).status));
  assert.equal((await request(path,{slot})).status,200);
  for(let i=0;i<150&&w.agentBusy(a.id);i++)await new Promise(r=>setTimeout(r,10));
  assert.equal(starts,1);await f.close();
  const g=await local(f.dataDir);
  t.after(async()=>{await g.close();assert.equal(g.starts(),0)});
  const seen=(await g.request(base)).data.routine;
  assert.equal(seen.recovery.accepted,true);assert.equal(seen.next,at+day);
  assert.equal((await g.request(base+"/run",{})).status,409);
  const replay=await g.request(path,{slot:seen.recovery.slot});
  assert.equal(replay.data.duplicate,true);
  assert.equal(g.w.agents.messages(a.id).filter(m=>m.who==="note").length,1);
});

test("a stale recovery proposal cannot fall through to a fresh manual run",async t=>{
  const r=await rig(t,false),{add,tick,call,connect,calls,queue,idle}=r;
  await add();await tick();connect();
  const view=(await call("")).data;
  const reply=await call("/routines/m1/recover",{slot:"0".repeat(64),model:view.chat.model,to:view.chat.to});
  await idle();
  console.log("stale proposal",{status:reply.status,starts:calls.length,queued:queue().length});
  assert.ok([400,404,409].includes(reply.status));assert.deepEqual(queue(),[]);assert.equal(calls.length,0);
});
test("revoking a device denies its previously valid proposal before admission",async t=>{
  const r=await rig(t,false),{w,add,call,tick,tablet,connect,queue,calls}=r;
  await add();await tick();connect();
  const offer=await recovery(r,"m1",tablet);
  assert.equal(w.doors.close(0,tablet.door.id),1);
  assert.ok([401,403].includes((await call("/routines/m1/recover",offer,tablet)).status));
  assert.deepEqual(queue(),[]);assert.equal(calls.length,0);
});
test("a one-time recovery cannot run on an unbound route after an AI switch",async t=>{
  const r=await rig(t,false),{w,a,call,tick,connect,queue,idle,calls}=r;
  w.runAgentAt(a,at,title);
  await tick();
  const id=w.routines.list(a)[0]!.id;
  const path="/routines/"+id+"/recover";
  const previous=await recovery(r,id);
  connect();
  assert.equal((await call(path,previous)).status,409);
  const current=await recovery(r,id);
  const reply=await call(path,current);
  assert.equal(reply.data.slot,current.slot);assert.equal(reply.data.duplicate,false);
  await idle();
  assert.equal((await call(path,current)).status,409);
  assert.deepEqual(w.routines.list(a),[]);
  assert.equal(calls.length,1);assert.equal(queue().length,1);
});

// Manual requests use a per-tap reference. A missed slot has its own contract.
const tapPath=()=>"/routines/m1/requests/"+randomUUID();
async function offer(r:Awaited<ReturnType<typeof rig>>,device?:ReturnType<typeof r.w.doors.make>){
  const view=(await r.call("",undefined,device)).data;
  const {model,to}=view.chat,revision=view.routines.find((x:any)=>x.id==="m1").manual;
  assert.match(revision,/^[a-f0-9]{64}$/);
  return {model,to,revision};
}
test("manual request replay across sockets and after completion is scoped to the original device",async t=>{
  const r=await rig(t),{add,call,calls,idle,tablet,w,a,queue}=r;
  await add();
  const input=await offer(r),path=tapPath();
  assert.equal((await call(path)).status,404);
  const two=await Promise.all([call(path,input),call(path,input)]);
  assert.deepEqual(two.map(x=>x.status),[200,200]);
  assert.deepEqual(two.map(x=>x.data.duplicate).sort(),[false,true]);
  await idle();
  const receipt=(await call(path)).data;
  assert.deepEqual(receipt,{ok:true,accepted:true,ref:path.split("/").at(-1),revision:input.revision,duplicate:true});
  assert.deepEqual((await call(path,input)).data,receipt);
  assert.equal((await call(path,undefined,tablet)).status,404);
  assert.equal((await call(path,await offer(r,tablet),tablet)).status,409);
  assert.equal((await call(path,{...input,revision:"0".repeat(64)})).status,409);
  assert.equal((await call(path,{...input,to:"1".repeat(64)})).status,409);
  assert.equal(calls.length,1);assert.equal(queue().length,1);
  assert.equal(w.agents.messages(a.id).filter(x=>x.who==="note").length,1);
  // A deliberate new request after the first has finished remains possible.
  assert.equal((await call(tapPath(),await offer(r))).status,200);await idle();
  assert.equal(calls.length,2);assert.equal(queue().length,2);
});
test("manual request rejects changed task, model, stop and wrong device without starting work",async t=>{
  const r=await rig(t),{w,a,add,tablet,call,calls,queue,connect}=r;
  await add();
  const send=(body:unknown)=>call(tapPath(),body);
  const input=await offer(r);
  assert.equal((await call(tapPath(),input,tablet)).status,409);
  assert.equal((await send({revision:input.revision})).status,400);
  assert.equal((await send({...input,task:"Something else"})).status,400);
  w.routines.change(a,"m1",{task:"Draft a list for the other tray"});
  assert.equal((await send(input)).status,409);
  const revised=await offer(r);
  connect();
  assert.equal((await send(revised)).status,409);
  const withAI=await offer(r);
  w.stopAgent(w.agents.byId(a.id)!);
  assert.equal((await send(withAI)).status,409);
  const fromTablet=await offer(r,tablet);
  assert.equal(w.doors.close(0,tablet.door.id),1);
  assert.ok([401,403].includes((await call(tapPath(),fromTablet,tablet)).status));
  assert.equal(w.agents.messages(a.id).filter(x=>x.who==="note"&&x.text.includes("run now")).length,0);
  assert.equal(calls.length,0);assert.deepEqual(queue(),[]);
});
test("manual admission refusal is sticky, does not answer an approval and cannot become a late retry",async t=>{
  const r=await rig(t),{add,call,queue,calls,w,a,idle}=r;
  await add();
  const input=await offer(r),first=tapPath(),second=tapPath();
  const ask=w.agents.ask(a.id,"test","Approve these example notes?",["send"]);
  assert.equal((await call(first,input)).status,409);
  assert.equal(w.agents.openAsks()[0]?.id,ask.id);w.agents.close(a.id,"test");
  assert.equal((await call(first,input)).status,409);
  assert.equal((await call(first)).status,404);
  w.db.exec("create temp trigger no_queue before insert on queue begin select raise(abort,'test write interruption'); end");
  assert.equal((await call(second,input)).status,409);
  w.db.exec("drop trigger no_queue");
  assert.equal((await call(second,input)).status,409);
  assert.equal((await call(second)).status,404);
  assert.equal(w.agents.messages(a.id).length,0);
  assert.deepEqual(queue(),[]);assert.equal(calls.length,0);
  assert.equal((await call(tapPath(),await offer(r))).status,200);await idle();
  assert.equal(calls.length,1);
});
test("manual native receipt survives restart without re-queuing, losing scope or accepting a different revision",async t=>{
  const f=await local(),{w,request}=f;
  let open=true;
  t.after(async()=>{if(open)await f.close()});
  const a=w.makeAgent({name:"Orchard",role:"Draft notes"});
  w.routines.add(a,{task:title,schedule:"daily 09:00",timezone:"UTC"});
  const model=Number(w.db.prepare("insert into ais(preset,name,url,model,key,ok) values('openrouter','Workshop','https://example.invalid/v1','spruce-1','',1)").run().lastInsertRowid);
  w.ais.fetcher=async()=>{throw Error("No provider")};w.agentAi(a,model);
  let calls=0;
  w.runAgent=async(_w:any,_a:any,o:any)=>{
    calls++;o.onAnswer("Draft ready.");
    return {text:"",sessionId:"fixture",tokensIn:0,tokensOut:0,costUsd:0,ms:1,ok:true,rateLimited:false,model:"fixture",acted:false};
  };
  const path="agents/orchard"+tapPath(),revision=(await request("agents/orchard")).data.routines[0].manual;
  assert.ok([401,403].includes((await request(path,{revision},"wrong")).status));
  const first=await request(path,{revision});
  assert.equal(first.status,200);assert.equal(first.data.duplicate,false);
  for(let i=0;i<150&&w.agentBusy(a.id);i++)await new Promise(r=>setTimeout(r,10));
  assert.equal(calls,1);await f.close();open=false;
  const g=await local(f.dataDir);
  t.after(async()=>{await g.close();assert.equal(g.starts(),0)});
  const cached={...first.data,duplicate:true};
  assert.deepEqual((await g.request(path)).data,cached);
  assert.deepEqual((await g.request(path,{revision})).data,cached);
  const next=(await g.request("agents/orchard")).data.routines[0].manual;
  assert.notEqual(next,revision);
  assert.equal((await g.request(path,{revision:next})).status,409);
  assert.equal((await g.request("agents/orchard"+tapPath(),{revision})).status,409);
  assert.equal(g.w.agents.messages(a.id).filter(x=>x.who==="note").length,1);
  assert.equal(g.w.agentBusy(a.id),false);
});

test("reading a missed schedule leaves the open question with its owner",async t=>{
  const r=await rig(t);
  await r.add();
  const q=await r.wait();
  await r.tick();
  const before=await r.read(), queue=r.queue();
  assert.equal(before.missed?.reason,"question");
  const reply=await r.w.handle("When does Orchard run again?",{ref:randomUUID(),tz:"UTC"});
  console.log("HOURSNOTICE",JSON.stringify({reply:reply.say}));
  assert.deepEqual(r.question(),q);
  assert.deepEqual(await r.read(),before);
  assert.deepEqual(r.queue(),queue);
  assert.equal(r.calls.length,1);
  assert.match(reply.say,/Orchard missed a run today at 9 AM because it needed your answer\. Check the agent’s routines\./);
});
test("an accepted recovery is distinct from a missing request or a verified result",async t=>{
  const r=await rig(t,false);
  await r.add();
  await r.tick();
  r.connect();
  const body=await recovery(r);
  assert.equal((await r.call("/routines/m1/run",body)).status,200);
  await r.idle();
  const before=await r.read();
  assert.equal(before.recovery?.accepted,true);
  const reply=await r.w.handle("When does Orchard run again?",{ref:randomUUID(),tz:"UTC"});
  console.log("HOURSNOTICE",JSON.stringify({reply:reply.say}));
  assert.deepEqual(await r.read(),before);
  assert.equal(r.calls.length,1);
  assert.match(reply.say,/Orchard missed a run today at 9 AM because no AI was available\. A catch-up request was accepted\. Check the agent’s chat for its status\./);
  assert.doesNotMatch(reply.say,/complete|successful|try again|run now|tray|planting/i);
});
