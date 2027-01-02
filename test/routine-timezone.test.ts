import {test, type TestContext} from "node:test";
import assert from "node:assert/strict";
import {local} from "./audit-rig.ts";
import {kvGet,kvSet} from "../src/core/db.ts";

process.env.WINGMAN_TZ="America/New_York";
process.env.WINGMAN_LOOK=process.env.WINGMAN_NIGHTLY=process.env.WINGMAN_WEEKLY="off";
const pacific="America/Los_Angeles", eastern="America/New_York", india="Asia/Kolkata";
async function fixture(t:TestContext,now="2026-03-06T20:00:00Z") {
  t.mock.timers.enable({apis:["Date"],now:Date.parse(now)});
  const f=await local(),{w}=f,agent=w.makeAgent({name:"Orchard",role:"Garden planning"});
  t.after(async()=>{await f.close();assert.equal(f.starts(),0)});
  const list=()=>w.routines.list(agent);
  const endpoint="agents/orchard/routines";
  const add=(say:string,tz:string)=>f.request(endpoint,{local:{say,tz}});
  const legacy=(say:string)=>f.request(endpoint,{say});
  const jobs=()=>w.db.prepare("select * from jobs where kind='agent' and active in (1,2) order by id").all() as any[];
  const patch=async(id:string,body:unknown)=>{
    const res=await fetch("http://127.0.0.1:"+f.port+"/v1/"+endpoint+"/"+id,{method:"PATCH",headers:{authorization:"Bearer test-local-audit","content-type":"application/json"},body:JSON.stringify(body)});
    return {status:res.status,data:await res.json() as any};
  };
  return {...f,endpoint,list,jobs,legacy,add,patch,agent};
}
const monday="Draft notes every Monday at 9";
const tuesday="Draft a list every Tuesday at 9";
for (const [where,now,next] of [
  [pacific,"2026-03-06T20:00:00Z","2026-03-09T16:00:00Z"],
  [pacific,"2026-10-30T20:00:00Z","2026-11-02T17:00:00Z"],
  [india,"2026-03-08T22:30:00Z","2026-03-09T03:30:00Z"],
  ["Pacific/Auckland","2026-03-08T18:00:00Z","2026-03-08T20:00:00Z"],
  ["UTC","2026-03-09T09:00:00Z","2026-03-16T09:00:00Z"]
] as const) test("anchor 9 AM to the creating device across owner and server clocks: "+where+" "+now,async t=>{
  const {w,add,jobs,request}=await fixture(t,now);
  kvSet(w.db,"owner:tz",eastern);
  const reply=await add(monday,where);assert.equal(reply.status,200);
  const r=reply.data.routine;
  assert.equal(r.next,Date.parse(next));assert.equal(r.timezone,where);
  assert.equal(kvGet(w.db,"owner:tz"),eastern);
  assert.equal(jobs().length,1);assert.equal(jobs()[0].next_at,r.next);
  assert.equal(JSON.parse(jobs()[0].spec).timezone,where);
  const read=(await request("agents/orchard")).data.routines[0];
  assert.equal(read.timezone,where);assert.equal(read.next,r.next);
});
for(const extra of [false,true])test("retain "+(extra?"secondary":"primary")+" job identity, last run, zone and next instant on a title or task edit",async t=>{
  const {w,agent,jobs,patch,legacy}=await fixture(t);
  kvSet(w.db,"owner:tz",pacific);
  await legacy(monday);if(extra)await legacy(tuesday);
  const key=extra?"t"+jobs().at(-1)!.id:"m1";
  const original=jobs().at(-1)!;
  w.db.prepare("update jobs set last_at=10001, next_at=123456 where id=?").run(original.id);
  kvSet(w.db,"owner:tz",india);
  const title=await patch(key,{title:"My list"});
  assert.equal(title.status,200);
  const after=jobs().at(-1)!;
  assert.equal(after.id,original.id);assert.equal(after.next_at,123456);assert.equal(after.last_at,10001);
  assert.equal(title.data.routine.timezone,pacific);
  const task=await patch(key,{title:"My list",task:"Draft a review",schedule:original.schedule});
  assert.equal(task.data.routine.next,123456);
  const edited=jobs().at(-1)!;assert.equal(edited.id,original.id);assert.equal(edited.last_at,10001);
  assert.equal(JSON.parse(edited.spec).task,"Draft a review");
  if(!extra)assert.equal(w.agents.byId(agent.id)!.task,"Draft a review");
});
for (const extra of [false,true])test("changing the time, pausing, resuming and restarting keep the original zone "+(extra?"secondary":"primary"),async t=>{
  const {w,legacy,jobs,patch,dataDir}=await fixture(t);
  kvSet(w.db,"owner:tz",pacific);
  await legacy(monday);if(extra)await legacy(tuesday);
  const key=extra?"t"+jobs().at(-1)!.id:"m1";
  kvSet(w.db,"owner:tz",india);
  const edit=await patch(key,{schedule:"weekly wed 10:30"});
  const expected=Date.parse("2026-03-11T17:30:00Z");
  assert.equal(edit.status,200);assert.equal(edit.data.routine.next,expected);
  const off=await patch(key,{on:false});
  assert.equal(off.data.routine.next,null);assert.equal(off.data.routine.timezone,pacific);
  kvSet(w.db,"owner:tz",eastern);
  const resumed=await patch(key,{on:true});
  assert.equal(resumed.data.routine.next,expected);assert.equal(resumed.data.routine.timezone,pacific);
  assert.equal(JSON.parse(jobs().at(-1)!.spec).timezone,pacific);
  // A second independent server instance reads the same persisted clock.
  const other=await local(dataDir);
  try {
    const actual=(await other.request("agents/orchard/routines/"+key)).data.routine;
    assert.deepEqual(actual,resumed.data.routine);assert.equal(other.starts(),0);
  }finally{await other.close()}
});
test("stale old-client zone cannot silently override a saved server-clock row missing timezone metadata",async t=>{
  const {w,legacy,patch,jobs}=await fixture(t);
  await legacy(monday);
  w.db.prepare("update jobs set spec=json_remove(spec,'$.timezone') where kind='agent'").run();
  kvSet(w.db,"owner:tz",india);
  const response=await patch("m1",{schedule:"weekly tue 10:00"});
  assert.equal(response.status,200);assert.equal(response.data.routine.next,Date.parse("2026-03-10T14:00:00Z"));
  assert.equal(JSON.parse(jobs()[0].spec).timezone,eastern);
});
test("invalid or conflicting local clock instructions never fall back to a legacy write",async t=>{
  const {endpoint,request,jobs}=await fixture(t);
  for(const body of [{local:{say:monday,tz:"Moon/Crater"}},{local:{say:monday}},{local:{say:monday,tz:42}},{say:monday,local:{say:tuesday,tz:pacific}},{local:{say:monday,tz:""}}]){
    const response=await request(endpoint,body);assert.equal(response.status,400);assert.deepEqual(jobs(),[]);
  }
});
test("named zone text is never repurposed as part of the task after the time",async t=>{
  const {legacy,jobs}=await fixture(t);
  for(const tail of ["PST","Eastern time","Pacific","America/Chicago","UTC+2","CET"]){
    const response=await legacy(monday+" "+tail);
    assert.equal(response.status,400);assert.match(response.data.error,/zone/i);assert.deepEqual(jobs(),[]);
  }
  assert.equal((await legacy("Draft notes for the Pacific team every Monday at 9")).status,200);
});
test("successive agent ticks obey the original clock through DST and an owner-zone change",async t=>{
  const {w,jobs,add}=await fixture(t);
  const out=await add("Draft notes every day at 9",pacific);assert.equal(out.status,200);
  kvSet(w.db,"owner:tz",india);
  // The due clock now checks worker eligibility before offering a run.
  // Put an eligible fixture behind the existing capture; keep the exact DST assertions.
  const agent=w.agents.get("orchard")!;
  const model=Number(w.db.prepare("insert into ais(preset,name,url,model,key,ok) values('openrouter','Workshop','https://example.invalid/v1','spruce-1','',1)").run().lastInsertRowid);
  w.ais.fetcher=async()=>{throw Error("No provider in this test")};
  w.agentAi(agent,model);
  assert.equal(w.agentWorkerEligible(w.agents.byId(agent.id)!,"Draft notes"),true);
  const heard:string[]=[];w.tellAgent=(_a,text)=>{heard.push(text)};
  const saturday=Date.parse("2026-03-07T17:00:00Z"),sunday=Date.parse("2026-03-08T16:00:00Z");
  assert.equal(jobs()[0].next_at,saturday);
  await w.tick(saturday-1);assert.equal(heard.length,0);
  await w.tick(saturday);assert.equal(heard.length,1);assert.equal(jobs()[0].next_at,sunday);
  await w.tick(sunday);assert.equal(heard.length,2);assert.equal(jobs()[0].next_at,Date.parse("2026-03-09T16:00:00Z"));
});

test("a named zone in front of the repeat is not silently discarded",async t=>{
  const {legacy,jobs}=await fixture(t);
  for(const words of ["Draft notes at 9 PST every Friday","Draft notes at 10am Eastern time every Monday","At 9:00 UTC every Monday draft notes","Every day at 9 in America/Chicago draft notes"]){
    const response=await legacy(words);
    assert.equal(response.status,400,words);assert.match(response.data.error,/zone/i);assert.deepEqual(jobs(),[]);
  }
});
