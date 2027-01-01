import { test, type TestContext } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { local } from "./audit-rig.ts";
import { kvGet, kvSet } from "../src/core/db.ts";
import { COOKIE } from "../src/brain/doors.ts";

process.env.WINGMAN_LOOK=process.env.WINGMAN_NIGHTLY=process.env.WINGMAN_WEEKLY="off";
const path="work/new-job", task={goal:"Prepare a draft list of indoor activities",device:"ipad"};
const recurring={...task,schedule:"weekdays 08:30",timezone:"America/Chicago"};
async function setup(t:TestContext,dir?:string) {
  const f=await local(dir);
  kvSet(f.w.db,"backup_day",new Date().toISOString().slice(0,10));
  let closed=false;
  const close=async()=>{if(!closed){closed=true;assert.equal(f.starts(),0);await f.close()}};
  t.after(close);
  return {...f,close,count:()=>[f.w.queueList().length,f.w.jobs.list().filter(j=>j.kind==="routine").length]};
}
for(const schedule of [false,true]) {
  const what=schedule?"recurring":"one-off";
  test(what+" creation with a lost reply reads back the same admission across restart",async t=>{
    const f=await setup(t), spec=schedule?recurring:task, ref=randomUUID();
    const payload={...spec,ref};
    // Discard the first response completely, as if the phone lost the connection after commit.
    const base="http://127.0.0.1:"+f.port+"/v1/";
    const lost=await fetch(base+path,{method:"POST",headers:{authorization:"Bearer test-local-audit","content-type":"application/json"},body:JSON.stringify(payload)});
    await lost.body?.cancel();
    assert.deepEqual(f.count(),schedule?[0,1]:[1,0]);
    const original=schedule?f.w.jobs.list().find(j=>j.kind==="routine")!.id:f.w.queueList()[0]!.id;
    await f.close();
    const after=await setup(t,f.dataDir), info=await after.request(path+"/"+ref);
    assert.equal(info.status,200); assert.equal(info.data.ref,ref);
    assert.equal(info.data.id,original);assert.equal(info.data.accepted,true);
    assert.equal(info.data.state,schedule?"scheduled":"queued");
    assert.doesNotMatch(JSON.stringify(info.data),/indoor|activities/);
    assert.doesNotMatch(kvGet(after.w.db,"delivery:"+ref)??"",/indoor|activities/);
    const retries=await Promise.all(Array.from({length:4},()=>after.request(path,payload)));
    for(const r of retries){assert.equal(r.status,200); assert.deepEqual(r.data,info.data)}
    assert.deepEqual(after.count(),schedule?[0,1]:[1,0]);
    if(schedule){
      const saved=(await after.request("routines")).data[0];
      assert.equal(saved.goal,task.goal);assert.equal(saved.timezone,recurring.timezone);
      assert.equal(saved.device,task.device); assert.equal(saved.schedule,recurring.schedule);
      assert.ok(!JSON.stringify(saved).includes(ref));
      assert.equal((await after.request("routines/"+original+"/stop",{})).data.ok,true);
    } else {
      assert.equal((await after.request("queue/"+original+"/cancel",{})).data.ok,true);
    }
    const stopped=await after.request(path,payload);
    assert.equal(stopped.data.state,"stopped"); assert.equal(stopped.data.id,original);
    assert.equal(after.w.queueList().filter(q=>q.status==="queued").length,0);
    assert.equal(after.w.jobs.list().filter(j=>j.kind==="routine").length,0);
  });
}
test("identical intentional jobs stay distinct, an edited retry cannot change time, target, mode or goal",async t=>{
  const f=await setup(t);
  const original={...recurring,ref:randomUUID()};
  const out=await Promise.all(Array.from({length:6},()=>f.request(path,original)));
  assert.deepEqual(out.map(x=>x.status),Array(6).fill(200));
  assert.equal(new Set(out.map(x=>x.data.id)).size,1);
  for(const other of [{goal:"Plan lunch"},{device:"iphone"},{timezone:"America/New_York"},{schedule:"daily 08:30"},{schedule:undefined,timezone:undefined}]){
    assert.equal((await f.request(path,{...original,...other})).status,409);
  }
  const another=await f.request(path,{...original,ref:randomUUID()});
  assert.equal(another.status,200); assert.notEqual(another.data.id,out[0]!.data.id);
  assert.deepEqual(f.count(),[0,2]);
});
test("a cleared result cannot be mistaken for a new job with the reused SQLite ID",async t=>{
  const f=await setup(t),payload={...task,ref:randomUUID()};
  const sent=await f.request(path,payload); assert.equal(sent.status,200);
  const id=sent.data.id; assert.ok(f.w.cancelQueued(id));
  await f.request("queue/clear",{});
  const another=await f.request(path,{...task,ref:randomUUID()});
  assert.equal(another.data.id,id);
  for(const view of [await f.request(path,payload),await f.request(path+"/"+payload.ref)]){
    assert.equal(view.data.state,"archived");assert.equal(view.data.id,undefined);
  }
  assert.deepEqual(f.count(),[1,0]);assert.equal(f.w.queueList()[0]!.status,"queued");
});
test("a receipt and its queue row or schedule either both commit or neither does",async t=>{
  const f=await setup(t);
  for(const spec of [task,recurring]) {
    const payload={...spec,ref:randomUUID()};
    f.w.db.exec("create temp trigger no_receipt before insert on kv when new.k like 'delivery:%' begin select raise(abort,'synthetic storage fault'); end");
    const before=f.count();
    assert.ok((await f.request(path,payload)).status>=500);
    assert.deepEqual(f.count(),before);
    f.w.db.exec("drop trigger no_receipt");
    assert.equal((await f.request(path+"/"+payload.ref)).data.state,"unknown");
    assert.equal((await f.request(path,payload)).status,200);
  }
  assert.deepEqual(f.count(),[1,1]);
});
test("only the authorized owner can queue or read a new job, and a different database has no knowledge of its reference",async t=>{
  const f=await setup(t), other=await setup(t);
  const payload={...task,ref:randomUUID()}, refPath=path+"/"+payload.ref;
  assert.equal((await f.request(path,payload,"wrong")).status,401);
  assert.equal((await f.request(path,payload)).status,200);
  assert.equal((await f.request(refPath,undefined,"wrong")).status,401);
  const door=f.w.doors.make("Synthetic browser"), base="http://127.0.0.1:"+f.port;
  for(const [url,method] of [[path,"POST"],[refPath,"GET"]] as const){
    const r=await fetch(base+"/v1/"+url,{method,headers:{cookie:COOKIE+"="+door.key,origin:base,"content-type":"application/json"},body:method==="POST"?JSON.stringify({...task,ref:randomUUID()}):undefined});
    assert.equal(r.status,403);assert.match(r.headers.get("cache-control")??"",/no-store/);
  }
  assert.equal((await other.request(refPath)).data.state,"unknown");
  assert.deepEqual(other.count(),[0,0]);assert.deepEqual(f.count(),[1,0]);
});
test("a retracted request, malformed time or conflicting reference creates no new work",async t=>{
  const f=await setup(t);
  for(const invalid of [{goal:""},{device:"not my device"},{schedule:"daily 32:00"},{...recurring,timezone:"Fake/Timezone"},{schedule:"daily 08:00"},{timezone:"UTC"},{project:"test"},{ref:"x"},{ref:undefined}]){
    assert.equal((await f.request(path,{...task,ref:randomUUID(),...invalid})).status,400);
  }
  for(const goal of ["Draft a report, never mind","Prepare a draft, cancel that.","Run this, actually wait."]){
    assert.equal((await f.request(path,{...recurring,ref:randomUUID(),goal})).status,409);
  }
  for(const domain of ["turn:v1:", "delivery:"]){
    const ref=randomUUID(); kvSet(f.w.db,domain+ref,JSON.stringify({target:"other"}));
    assert.equal((await f.request(path,{...task,ref})).status,409);
    assert.equal((await f.request(path+"/"+ref)).data.state,"unknown");
  }
  assert.deepEqual(f.count(),[0,0]);
});
test("Stop All while a scheduling request uploads leaves no schedule or live ref",async t=>{
  const f=await setup(t),payload={...recurring,ref:randomUUID()};
  const finish=await partial(f,"/v1/"+path,payload,{authorization:"Bearer test-local-audit"});
  f.w.work.cancelAll();
  assert.equal(await finish(),409); assert.deepEqual(f.count(),[0,0]);
  assert.equal((await f.request(path+"/"+payload.ref)).data.state,"unknown");
  assert.equal((await f.request(path,{...recurring,ref:randomUUID()})).status,200);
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
