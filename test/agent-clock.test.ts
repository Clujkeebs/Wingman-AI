import {test, type TestContext} from "node:test";
import assert from "node:assert/strict";
import {local} from "./audit-rig.ts";
import {split} from "../src/brain/routines.ts";
import {hours} from "../src/core/steer.ts";

process.env.WINGMAN_TZ="America/New_York";
process.env.WINGMAN_LOOK=process.env.WINGMAN_NIGHTLY=process.env.WINGMAN_WEEKLY="off";
async function fixture(t: TestContext) {
  t.mock.timers.enable({apis:["Date"],now:Date.parse("2026-12-25T15:00:00Z")});
  const f=await local(),{w}=f;
  const a=w.makeAgent({name:"Orchard",role:"Plan the garden"});
  let guesses=0;
  w.routines.think=async()=>{guesses++;return "{}"};
  t.after(async()=>{await f.close();assert.equal(f.starts(),0);assert.equal(guesses,0)});
  const jobs=()=>w.db.prepare("select * from jobs where kind='agent' order by id").all() as any[];
  const add=(say:string)=>f.request("agents/orchard/routines",{say});
  async function patch(extra:string,body:unknown){
    const r=await fetch("http://127.0.0.1:"+f.port+"/v1/agents/orchard"+extra,{method:"PATCH",headers:{"content-type":"application/json",authorization:"Bearer test-local-audit"},body:JSON.stringify(body)});
    return {status:r.status,data:await r.json() as any};
  }
  return {...f,a,jobs,add,patch};
}
for (const words of [
 "Draft notes every Monday at 9:85", "Every Tuesday at 27:00, draft notes",
 "Draft notes every week at 13 pm", "Draft notes every Monday at 0:30 am",
 "Draft notes every weekday at 9 and 27:95", "Draft notes every day at 9:6",
 "Every Monday at 9 and Wednesday at 10, draft a list", "Draft notes at 27:00 every day",
 "Check prices every day at 9 except Mondays", "Review the garden every Friday until May",
 "Make a list every weekday for two weeks", "Draft notes every week at 9:30:55",
 "Draft notes every Monday at 9 or 11", "Review the garden every day at 9 and every Friday at 9"
]) test("no partial recurring task from: "+words,async t=>{
  const {w,a,add,jobs}=await fixture(t);
  const response=await add(words);
  console.log(JSON.stringify({words,code:response.status,saved:jobs().map(x=>[x.schedule,JSON.parse(x.spec).task])}));
  assert.deepEqual(jobs(),[]);
  assert.equal(w.routines.list(a).length,0);assert.equal(response.status,400);
  assert.match(response.data.error,/time|repeat|schedule|clock|days/i);
});

for(const [words,task,when] of [
 ["Every Monday at 9 a.m., draft notes","Draft notes","weekly mon 09:00"],
 ["Draft notes every week at 8 p.m.","Draft notes","weekly mon 20:00"],
 ["Every day at 9, draft an agenda for 2 meetings","Draft an agenda for 2 meetings","daily 09:00"],
 ["Daily at 8, send a note to check if the greenhouse is cold","Send a note to check if the greenhouse is cold","daily 08:00"],
 ["Every other day review prices","Review prices","every 2d"],
 ["Draft a list daily at noon and midnight","Draft a list","daily 12:00, daily 00:00"],
 ["Draft notes every Monday, Wednesday and Friday at 08:30","Draft notes","weekly mon 08:30, weekly wed 08:30, weekly fri 08:30"],
 ["Draft a list every weekday at 9 and at 5 pm","Draft a list","weekdays 09:00, weekdays 17:00"],
 ["Draft a list every Monday at 9 and every Wednesday at 10","Draft a list","weekly mon 09:00, weekly wed 10:00"],
 ["Every day at 7 review orders at risk","Review orders at risk","daily 07:00"],
 ["Every 10 minutes, check for 2 overdue orders","Check for 2 overdue orders","every 10m"],
 ["Check inventory for three stores every 2 hours","Check inventory for three stores","every 2h"],
 ["Every morning, record what to skip this week","Record what to skip this week","daily 08:00"],
 ["Draft a note every Friday at 23:59","Draft a note","weekly fri 23:59"],
 ["At 12:10 am every Monday, draft notes","Draft notes","weekly mon 00:10"],
] as const)test("preserve explicit timing and complete task: "+words,()=>{
  assert.deepEqual(split(words),{task,schedule:when});
});
test("ambiguous meridiem is rejected without altering valid 24 hour schedules",()=>{
  assert.equal(hours("every day at 13 pm"),null);
  assert.equal(hours("every day at 0 am"),null);
  assert.equal(hours("every day at 13:00"),"daily 13:00");
  assert.equal(hours("every day at 00:00"),"daily 00:00");
});
for (const schedule of ["daily 19:60","weekdays 24:00","weekly sat 09:92","every 0m","every 99999999999999d",
 "daily 09:00, daily 9:00","every 60m, every 1h","daily 09:00, weekly mon 9:00","weekdays 07:00, weekly fri 07:00",
 "daily 9:00,","daily 08:00,,weekly sun 09:00",",,"," "])
test("rejected create leaves no agent, schedule or startup on "+JSON.stringify(schedule),async t=>{
  const {w,jobs,request}=await fixture(t),agents=w.agents.list();
  const result=await request("agents",{name:"Preview",role:"Draft notes",schedule,start:false});
  assert.deepEqual(w.agents.list(),agents);assert.deepEqual(jobs(),[]);assert.equal(result.status,400);
});
test("an invalid combined edit cannot partially change agent, title or date",async t=>{
  const {w,a,jobs,add,patch}=await fixture(t);
  await add("Draft notes every Monday at 9");await add("Check prices every Friday at 9");
  const before=jobs(), routines=w.routines.list(a),bird=w.birdOf(a);
  const response=await patch("",{name:"New one",schedule:"every 0m"});
  assert.deepEqual(w.agents.byId(a.id)?.name,a.name);assert.equal(response.status,400);
  assert.deepEqual(w.birdOf(a),bird);assert.deepEqual(jobs(),before);
  for (const r of routines) {
    const status=await patch("/routines/"+r.id,{title:"Changed",schedule:"daily 08:00, daily 29:59"});
    assert.deepEqual(jobs(),before); assert.deepEqual(w.routines.list(a),routines);
    assert.equal(status.status,400);
  }
});
test("legitimate multi-time jobs are separate, on time, in order and still removable",async t=>{
  const {w,a,patch,add,jobs}=await fixture(t);
  await add("Draft notes every Tuesday at 8");
  const change=await patch("/routines/m1",{schedule:"weekdays 07:00, weekly sat 07:00, weekly mon 20:00"});
  assert.equal(change.status,200);
  const expected=["2026-12-28T12:00:00Z","2026-12-26T12:00:00Z","2026-12-29T01:00:00Z"].map(x=>Date.parse(x));
  assert.deepEqual(jobs().filter(x=>x.active===1).map(x=>x.next_at),expected);
  assert.equal((await patch("",{schedule:""})).status,200);
  assert.deepEqual(w.routines.list(a),[]);
});

for (const extra of [false,true])test("a malformed stored "+(extra?"secondary":"primary")+" clock cannot run on every heartbeat and remains editable",async t=>{
  const {w,a,add,patch,jobs}=await fixture(t);
  await add("Draft seedlings every Monday at 9");
  if(extra)await add("Check prices every Friday at 9");
  const id=jobs().at(-1)!.id;
  const key=extra?"t"+id:"m1";
  // Model the exact data older servers could persist. No worker or real side effect.
  w.db.prepare("update jobs set schedule='every 0m',next_at=1 where id=?").run(id);
  if(!extra)w.agents.set(a.id,{schedule:"every 0m"});
  const original=jobs();
  const dispatch:string[]=[];
  w.tellAgent=(_a:any,t:string)=>{dispatch.push(t)};
  await w.tick();await w.tick();
  assert.deepEqual(dispatch,[]);assert.deepEqual(jobs(),original);
  const held=w.routines.get(a,key);
  assert.match(held.when,/check|fix|edit/i);assert.equal(held.on,false);assert.equal(held.next,null);
  const on=await patch("/routines/"+key,{on:true});
  assert.equal(on.status,400);assert.deepEqual(jobs(),original);
  const repaired=await patch("/routines/"+key,{schedule:"weekly sat 07:00",on:true});
  assert.equal(repaired.status,200);assert.equal(repaired.data.routine.next,Date.parse("2026-12-26T12:00:00Z"));
  assert.equal(repaired.data.routine.on,true);
});
