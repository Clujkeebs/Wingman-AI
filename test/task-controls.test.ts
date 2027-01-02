import { test } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { local } from "./audit-rig.ts";
import { COOKIE } from "../src/brain/doors.ts";

async function until(check:()=>boolean) {
  for(let i=0;i<300;i++){ if(check())return; await new Promise(r=>setTimeout(r,10)) }
  assert.fail("job transition missing");
}
async function rig(dir?:string) {
  const f=await local(dir), w=f.w as any, base="http://127.0.0.1:"+f.port;
  const calls:string[]=[], releases=new Map<string,()=>void>();
  const owner=w.doors.make("Phone"), second=w.doors.make("Tablet");
  const binding=w.replyBinding();
  const make=(text:string,more={})=>({text,ref:randomUUID(),originDevice:"ipad",replyBinding:binding,...more});
  const send=(m:unknown)=>f.request("work/say?json=1",m);
  w.runLane=async()=>{
    const ref=w.work.current?.ref??"casual", signal=w.stopSignal;
    calls.push(ref);
    if(ref!=="casual") await new Promise<void>(resolve=>{
      releases.set(ref,resolve);signal.addEventListener("abort",()=>resolve(),{once:true});
    });
    return {ok:!signal.aborted,say:signal.aborted?"Stopped.":"Draft ready",model:"fixture",tokens:0};
  };
  const control=async(payload?:unknown,device=owner,headers={},suffix="")=>{
    const r=await fetch(base+"/v1/task-controls"+suffix,{method:payload?"POST":"GET",headers:{
      cookie:COOKIE+"="+device.key,origin:base,"sec-fetch-site":"same-origin","x-wingman-task-view":"1","content-type":"application/json",...headers
    },body:payload?JSON.stringify(payload):undefined});
    return {status:r.status,data:await r.json().catch(()=>({})),cache:r.headers.get("cache-control")};
  };
  const find=async(ref:string,device=owner)=>{
    const board=await control(undefined,device);
    assert.equal(board.status,200); assert.match(board.cache??"",/no-store/);
    return board.data.jobs.find((j:any)=>j.ref===ref);
  };
  const snapshot=()=>{
    const dest=mkdtempSync(join(tmpdir(),"wm-paused-"));
    w.db.exec("VACUUM INTO '"+join(dest,"test.db").replaceAll("'","''")+"'");
    return dest;
  };
  return {...f,w,make,owner,second,send,control,calls,find,releases,snapshot};
}
test("paired control requires exact owner, origin, live scope, selected action and confirmation", async t=>{
  const f=await rig(), other=await rig();
  const a=f.make("Draft a short invitation"), b=f.make(a.text);
  const pa=f.send(a), pb=f.send(b);
  t.after(async()=>{for(const done of f.releases.values())done();await Promise.all([pa,pb]);await f.close();await other.close()});
  await until(()=>f.calls.length===2);
  const job=await f.find(a.ref), alt=await f.find(b.ref);
  assert.ok(job.cancel);assert.ok(!job.restart);assert.ok(job.task>0);
  assert.ok(!JSON.stringify(job).includes("fingerprint"));
  const write={ref:job.ref,action:"cancel",proof:job.cancel,confirmed:true};
  const guest=f.w.doors.make("Guest",9), helper=f.w.doors.make("Helper",0,"helper");
  for (const d of [guest,helper,other.owner]) {
    assert.ok([401,403].includes((await f.control(undefined,d)).status));
    assert.ok([401,403].includes((await f.control(write,d)).status));
  }
  assert.equal((await other.control(write)).status,409);
  for (const h of [{origin:"https://different.invalid"},{origin:""},{authorization:"Bearer test-local-audit"},{"sec-fetch-site":"cross-site"},{"x-wingman-task-view":""},{"content-type":"text/plain"}])
    assert.equal((await f.control(write,f.owner,h)).status,403);
  assert.equal((await f.control(write,f.owner,{},"?token=ignored")).status,403);
  assert.equal((await f.control(write,f.second)).status,409);
  assert.equal((await f.control({...write,confirmed:false})).status,400);
  assert.equal((await f.control({...write,more:"unsafe"})).status,400);
  assert.equal((await f.control({...write,ref:alt.ref})).status,409);
  assert.equal((await f.control({...write,action:"restart",text:a.text})).status,409);
  assert.equal((await f.find(a.ref)).state,"running");
  const legacy=await fetch("http://127.0.0.1:"+f.port+"/v1/say?json=1",{
    method:"POST",headers:{origin:"http://127.0.0.1:"+f.port,cookie:COOKIE+"="+f.owner.key,"content-type":"application/json"},
    body:JSON.stringify({text:"cancel",pairedChat:false})});
  assert.equal(legacy.status,409);assert.equal(f.w.work.state(a.ref),"running");
  const casual=await f.request("say?json=1",{text:"Is this basketball trade fair?",ref:randomUUID()});
  assert.equal(casual.data.ok,true);
  const queued=f.make("Draft a packing list"), pq=f.send(queued);
  await until(()=>f.w.work.state(queued.ref)==="queued");
  const pending=await f.find(queued.ref);
  const same=await Promise.all([f.control(write),f.control(write)]);
  assert.deepEqual(same.map(x=>x.status),[202,202]);assert.deepEqual(same[0].data,same[1].data);
  assert.equal((await pa).data.ok,false);
  await until(()=>f.calls.includes(queued.ref));
  assert.equal((await f.control({...write,ref:queued.ref,proof:pending.cancel})).status,409);
  assert.equal((await f.find(a.ref)).state,"cancelled");
  assert.equal((await f.find(b.ref)).state,"running");
  f.releases.get(queued.ref)!();assert.equal((await pq).data.ok,true);
  f.w.doors.close(0,f.owner.door.id);
  assert.equal((await f.control(write)).status,403);
  f.releases.get(b.ref)!();assert.equal((await pb).data.ok,true);
  assert.equal(f.calls.length,4);
});
test("only never-started exact native text can restart, across lost ACK and reopen", async t=>{
 const f=await rig();
 const a=f.make("Draft ideas for the weekend"),b=f.make("Draft an agenda"),c=f.make("Draft a checklist for Friday only");
 const pa=f.send(a),pb=f.send(b);await until(()=>f.calls.length===2);
 const pc=f.send(c),voice=f.make("Draft another list",{source:"voice",listen:{private:"not-for-disk"}});
 const pv=f.send(voice);
 await until(()=>f.w.work.state(c.ref)==="queued"&&f.w.work.state(voice.ref)==="queued");
 const original=await f.find(c.ref), dest=f.snapshot();
 const g=await rig(dest);
 t.after(async()=>{
   for(const done of g.releases.values())done();
   f.w.work.cancelAll();await Promise.all([pa,pb,pc,pv]);await g.close();await f.close();
 });
 const lost=await g.find(a.ref), held=await g.find(c.ref);
 assert.equal(lost.state,"uncertain");assert.ok(!lost.cancel&&!lost.restart);
 assert.ok(!(await g.find(voice.ref)).restart);
 assert.equal(held.thread,original.thread);assert.ok(held.restart);assert.equal(held.task,null);
 assert.ok(!JSON.stringify(held).includes(c.text));
 assert.ok(!JSON.stringify(g.w.db.prepare("SELECT * FROM owner_work_resume").all()).includes(c.text));
 const resume={ref:c.ref,action:"restart",text:c.text,confirmed:true,proof:held.restart};
 assert.equal((await g.control({...resume,text:c.text+" and Monday"})).status,409);
 assert.equal((await g.control({...resume,ref:a.ref})).status,409);
 const route=g.w.replyBinding;g.w.replyBinding=()=>"e".repeat(64);
 assert.equal((await g.control(resume)).status,409);assert.ok(!(await g.find(c.ref)).restart);
 g.w.replyBinding=route;
 assert.equal(g.calls.length,0);
 const second=await g.find(c.ref,g.second);
 const r=await g.control(resume);assert.equal(r.status,202);
 assert.deepEqual((await g.control(resume)).data,r.data);
 assert.equal((await g.control({...resume,text:"Different"})).status,409);
 assert.equal((await g.control({...resume,proof:second.restart},g.second)).status,409);
 await until(()=>g.calls.length===1);
 assert.equal(g.w.db.prepare("SELECT COUNT(*) AS n FROM owner_work_resume WHERE ref=?").get(c.ref).n,0);
 g.releases.get(c.ref)!();
 await until(()=>g.w.work.state(c.ref)==="completed");
 assert.ok(!(await g.find(c.ref)).restart);
 assert.equal((await g.send({...c,resume:true})).data.duplicate,true);
 assert.deepEqual(g.calls,[c.ref]);
 const after=await rig(g.snapshot());
 try {
   assert.equal((await after.control(resume,g.owner)).status,409);
   assert.equal((await after.find(c.ref)).task,(await g.find(c.ref)).task);
   assert.equal(after.calls.length,0);
 } finally {await after.close()}
});

test("Stop All during a native upload blocks that stale dispatch, not later sends",async t=>{
  const f=await rig();
  t.after(async()=>{f.w.work.cancelAll();await f.close()});
  const slow=f.make("Draft a list of indoor games");
  const wait=partial(f,"/v1/work/say?json=1",slow,{authorization:"Bearer test-local-audit"});
  const finish=await wait;
  assert.equal(f.w.work.owns(slow.ref),false);
  f.w.work.cancelAll();
  // An unprotected admission would start a run and wait for its provider.
  f.w.runLane=async()=>{f.calls.push(f.w.work.current.ref);return {ok:true,say:"Ready",model:"fixture",tokens:0}};
  assert.equal(await finish(),409);
  assert.equal(f.w.work.owns(slow.ref),false);assert.deepEqual(f.calls,[]);
  const later=f.make("Draft an outdoor plan");
  assert.equal((await f.send(later)).data.ok,true);assert.deepEqual(f.calls,[later.ref]);
});

test("revoking a pairing during the confirmation body prevents cancellation",async t=>{
  const f=await rig(), a=f.make("Draft a guest list");
  const pending=f.send(a);
  t.after(async()=>{f.w.work.cancelAll();await pending;await f.close()});
  await until(()=>f.calls.length===1);
  const j=await f.find(a.ref);
  const finish=await partial(f,"/v1/task-controls",{ref:a.ref,action:"cancel",confirmed:true,proof:j.cancel},{
    origin:"http://127.0.0.1:"+f.port,cookie:COOKIE+"="+f.owner.key,"x-wingman-task-view":"1","sec-fetch-site":"same-origin"
  });
  f.w.doors.close(0,f.owner.door.id);
  assert.equal(await finish(),403);assert.equal(f.w.work.state(a.ref),"running");
  f.releases.get(a.ref)!();assert.equal((await pending).data.ok,true);
});

// Synchronize on the real server receiving a partial request, not a timer.
async function partial(f:Awaited<ReturnType<typeof rig>>,path:string,data:unknown,headers:Record<string,string>){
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
