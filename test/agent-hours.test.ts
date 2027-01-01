import {test, type TestContext} from "node:test";
import assert from "node:assert/strict";
import {randomUUID} from "node:crypto";
import {kvSet} from "../src/core/db.ts";
import {local} from "./audit-rig.ts";

const west="America/Los_Angeles",east="America/New_York";
const routes=["say-bound","say","work/say"] as const;
const morning="2027-01-01T12:13:00Z";
async function rig(t:TestContext,route:typeof routes[number],at=morning,where=east,origin=west) {
  t.mock.timers.enable({apis:["Date"],now:Date.parse(at)});
  const f=await local(),{w}=f;
  const a=w.makeAgent({name:"Scout",role:"Review the garden"});
  t.after(async()=>{await f.close();assert.equal(f.starts(),0)});
  kvSet(w.db,"owner:tz",where);
  w.scheduleAgent(a,"daily 08:00","Review tomato prices",origin);
  const read=()=>w.routines.list(w.agents.byId(a.id)!);
  const main=()=>read().find(r=>r.id==="m1")!;
  const ask=async(text:string,zone=where)=>{
    const r=await f.request(route+"?json=1",{text,ref:randomUUID(),originDevice:"phone",
      ...(route==="say-bound"?{}:{tz:zone}),replyBinding:w.replyBinding()});
    assert.equal(r.status,200,r.data.error);assert.equal(r.data.ok,true,r.data.say);
    return r.data.say as string;
  };
  const status=async()=>{
    const before=read();
    const s=await ask("when does Scout run again");
    assert.deepEqual(read(),before);
    return s;
  };
  return {w,a,ask,read,main,status};
}

for(const route of routes){
  test(route+" always answers a schedule question with an actual clock, including the final minute",async t=>{
    const {status}=await rig(t,route,morning,east,east);
    const responses=[await status()];
    t.mock.timers.tick(47*60000-1000);
    responses.push(await status());
    t.mock.timers.tick(8*60000+1000);
    responses.push(await status());
    console.log("NEAR",JSON.stringify({route,responses}));
    assert.equal(responses[0],"Scout runs every day at 8 AM. The next recurring run is scheduled for today at 8 AM.");
    assert.equal(responses[1],responses[0]);
    assert.match(responses[2]!,/due today at 8 AM/i);
    assert.doesNotMatch(responses[2]!,/\bnext\b|in 1 minute|has run|ran /);
  });

  test(route+" day-only change keeps the original wall clock, task and instant, including undo",async t=>{
    const {w,a,ask,main,status}=await rig(t,route);
    const clock=()=>{const r=main();return {schedule:r.schedule,task:r.task,zone:r.timezone,next:r.next&&new Date(r.next).toISOString()}};
    const before=clock();
    const s=await status();
    const reply=await ask("make it run only on weekdays");
    const edit=clock();
    const undo=await ask("undo", "Europe/Paris");
    const restored=clock();
    console.log("EDIT",JSON.stringify({route,before,s,reply,edit,undo,restored}));
    assert.deepEqual(before,{schedule:"daily 08:00",task:"Review tomato prices",zone:west,next:"2027-01-01T16:00:00.000Z"});
    assert.deepEqual(edit,{...before,schedule:"weekdays 08:00"});
    assert.deepEqual(restored,before);
    assert.match(s,/every day at 8 AM Los Angeles time.*today at 11 AM New York time/);
    assert.match(reply,/every weekday at 8 AM Los Angeles time/);
    assert.match(undo,/every day at 8 AM Los Angeles time/);
    assert.equal(w.agents.messages(a.id).length,0);
  });
}

for(const [at,next] of [
  ["2027-03-12T16:15:00Z","2027-03-15T15:00:00.000Z"],
  ["2027-11-05T15:15:00Z","2027-11-08T16:00:00.000Z"]
] as const)test("the first Monday after daylight saving uses the stored clock / "+at,async t=>{
  const {main,ask}=await rig(t,"say",at);
  const reply=await ask("make scout run only on weekdays");
  const r=main();
  console.log("MONDAY",JSON.stringify({at,reply,zone:r.timezone,next:r.next&&new Date(r.next).toISOString()}));
  assert.equal(r.schedule,"weekdays 08:00");assert.equal(r.timezone,west);
  assert.equal(r.next,Date.parse(next));
});

test("an earlier one-off is identified separately from the primary hours",async t=>{
  const {w,a,status}=await rig(t,"say");
  w.runAgentAt(a,Date.now()+10*60_000,"Check reports");
  const s=await status();
  console.log("ONCE",JSON.stringify(s));
  assert.match(s,/every day at 8 AM Los Angeles time/);
  assert.match(s,/one-time.*today at 7:23 AM New York time/i);
  assert.doesNotMatch(s,/next in /);
});

test("different schedules name the zone of the earliest saved slot, including a half-hour offset",async t=>{
  const {w,a,status}=await rig(t,"say",morning,east,"Asia/Kolkata");
  w.routines.add(a,{title:"Count",task:"Compare potato counts",schedule:"daily 09:00",timezone:east});
  const s=await status();
  console.log("TWO",JSON.stringify(s));
  assert.match(s,/8 AM (?:Kolkata|Calcutta) time/);
  assert.match(s,/every day at 9 AM New York time \(Count\)/);
  assert.match(s,/The next recurring run is scheduled for today at 9 AM New York time\./);
});

test("a switched-off routine is still identifiable and a day change never turns it back on",async t=>{
  const {w,a,main,status}=await rig(t,"say");
  w.routines.change(a,"m1",{on:false});
  const before=main();
  const s=await status();
  const r=await w.handle("make it run only on weekdays",{ref:randomUUID(),tz:east});
  const after=main();
  console.log("OFF",JSON.stringify({s,reply:r.say,zone:after?.timezone,on:after?.on,when:after?.when}));
  assert.equal(after?.on,false);
  assert.deepEqual(after,before);
  assert.match(s,/8 AM Los Angeles time/);
  assert.match(s,/switched off/i);
  assert.doesNotMatch(s,/next|only runs when you ask/);
  assert.match(r.say,/switched off/i);assert.equal(r.ok,false);
});

for (const change of ["off","new task","replacement"] as const)
test("undo from a different device cannot overwrite the later "+change,async t=>{
  const {w,a,ask,read}=await rig(t,"say");
  await ask("make scout run only on weekdays");
  const id=w.back.last()!.id;
  if(change==="off") w.routines.change(a,"m1",{on:false});
  if(change==="new task") w.routines.change(a,"m1",{task:"Count herb trays"});
  if(change==="replacement"){
    w.routines.change(a,"m1",{on:false});
    w.routines.change(a,"m1",{on:true});
  }
  const before=read();
  const r=await w.back.take(id);
  console.log("LATE",JSON.stringify({change,ok:r.ok,reply:r.say,unchanged:JSON.stringify(before)===JSON.stringify(read())}));
  assert.deepEqual(read(),before);
  assert.equal(r.ok,false);
  assert.match(r.say,/changed/);
  assert.equal(w.back.last()?.id,id);
});

test("asking a second time for the same hours does not move a due slot or manufacture another undo",async t=>{
  const {w,a,ask,main}=await rig(t,"say",morning,east,east);
  t.mock.timers.tick(60*60000);
  const before=main();
  const history=w.back.last();
  const beforeJob=w.routines.list(a,true)[0]!.edit;
  const s=await ask("make scout run every day at 8");
  console.log("SAME",JSON.stringify({s,original:before.next,after:main().next,revision:w.routines.list(a,true)[0]!.edit===beforeJob}));
  assert.deepEqual(main(),before);assert.equal(w.routines.list(a,true)[0]!.edit,beforeJob);
  assert.deepEqual(w.back.last(),history);
  assert.match(s,/already/);
});

test("undo survives a server restart using the schedule clock, never the reconnecting tablet clock",async t=>{
  t.mock.timers.enable({apis:["Date"],now:Date.parse(morning)});
  const f=await local();
  try {
    kvSet(f.w.db,"owner:tz",east);
    const a=f.w.makeAgent({name:"Scout",role:"Review plants"});
    f.w.scheduleAgent(a,"daily 08:00","Inspect tomato seedlings",west);
    const r=await f.request("say?json=1",{text:"make Scout run only on weekdays",ref:randomUUID(),originDevice:"tablet",tz:east,replyBinding:f.w.replyBinding()});
    assert.equal(r.data.ok,true);
    assert.equal(f.w.routines.get(a,"m1").schedule,"weekdays 08:00");
    assert.equal(f.starts(),0);
  } finally {await f.close()}
  const second=await local(f.dataDir);
  try{
    const w=second.w,a=w.agents.get("scout")!;
    const result=await second.request("say?json=1",{text:"undo",ref:randomUUID(),originDevice:"phone",tz:"Asia/Tokyo",replyBinding:w.replyBinding()});
    const restored=w.routines.get(a,"m1");
    console.log("REOPEN",JSON.stringify({ok:result.data.ok,say:result.data.say,zone:restored.timezone,schedule:restored.schedule}));
    assert.equal(result.data.ok,true);
    assert.equal(restored.timezone,west);
    assert.equal(restored.schedule,"daily 08:00");
    assert.equal(restored.task,"Inspect tomato seedlings");
    assert.equal(restored.next,Date.parse("2027-01-01T16:00:00Z"));
    assert.equal(second.starts(),0);
  }finally{await second.close()}
});

test("agent page answers the same weekday request in its own voice with its saved clock",async t=>{
  const {a,w,main}=await rig(t,"say");
  const s=await w.crew.here(w.agents.byId(a.id)!,"only run on weekdays");
  assert.equal(s,true);
  const message=w.agents.messages(a.id).at(-1)!.text;
  const record=main();
  console.log("OWNPAGE",JSON.stringify({message,zone:record.timezone}));
  assert.equal(record.timezone,west);
  assert.equal(message,"I now run every weekday at 8 AM Los Angeles time.");
  assert.equal(await w.crew.here(w.agents.byId(a.id)!,"only run on weekdays"),true);
  assert.equal(w.agents.messages(a.id).at(-1)?.text,"I already run every weekday at 8 AM Los Angeles time.");
});

test("when scheduling fails the original routine and the undo history remain untouched",async t=>{
  const {a,w,main}=await rig(t,"say");
  const before=main();
  const last=w.back.last();
  w.db.exec("create trigger deny_test_hours before insert on jobs when new.kind='agent' begin select raise(abort,'fixture: storage unavailable');end");
  const r=await w.handle("make Scout run only on weekdays",{ref:randomUUID(),tz:east});
  console.log("REJECTED",JSON.stringify({ok:r.ok,untouched:JSON.stringify(main())===JSON.stringify(before),undoUnchanged:JSON.stringify(w.back.last())===JSON.stringify(last)}));
  assert.equal(r.ok,false);
  assert.deepEqual(main(),before);
  assert.deepEqual(w.back.last(),last);
  assert.equal(w.agents.byId(a.id)?.schedule,"daily 08:00");
});

for (const off of [true,false])test("bringing Scout back keeps the original clock and switch / "+off,async t=>{
  const {w,a,ask,read}=await rig(t,"say");
  if(off)w.routines.change(a,"m1",{on:false});
  const before=read();
  const gone=await ask("delete scout");
  assert.equal(w.agents.get("scout"),null);
  const message=await ask("undo","Asia/Tokyo");
  console.log("RETURNED",JSON.stringify({off,gone,message,rows:read().map(r=>[r.id,r.timezone,r.on,r.next])}));
  assert.equal(read().length,1);
  assert.deepEqual(read().map(r=>[r.task,r.timezone,r.on,r.next,r.schedule,r.title]),before.map(r=>[r.task,r.timezone,r.on,r.next,r.schedule,r.title]));
  assert.equal(w.agents.byId(a.id)?.status,"idle");
});

test("failed storage during undo preserves the whole edited schedule and allows deliberate recovery",async t=>{
  const {w,ask,read}=await rig(t,"say");
  await ask("make scout run only on weekdays");
  const before=read(),key=w.back.last()!.id;
  w.db.exec("create trigger deny_test_undo before insert on jobs when new.kind='agent' begin select raise(abort,'fixture: write failed');end");
  const r=await w.back.take(key);
  console.log("FAILEDUNDO",JSON.stringify({ok:r.ok,untouched:JSON.stringify(read())===JSON.stringify(before)}));
  assert.equal(r.ok,false);assert.deepEqual(read(),before);assert.equal(w.back.last()?.id,key);
  w.db.exec("drop trigger deny_test_undo");
  assert.equal((await w.back.take(key)).ok,true);
  assert.equal(read()[0]?.schedule,"daily 08:00");
  assert.equal(read()[0]?.timezone,west);
});

test("a non-whole offset keeps the correct local date and minute while returning the original hours",async t=>{
  const {main,status}=await rig(t,"work/say",morning,east,"Asia/Kolkata");
  const answer=await status();
  console.log("HALF",JSON.stringify({answer}));
  assert.equal(main().next,Date.parse("2027-01-02T02:30:00Z"));
  assert.match(answer,/every day at 8 AM (?:Kolkata|Calcutta) time\. The next recurring run is scheduled for today at 9:30 PM New York time\./);
});

for (const route of routes) test(route+" reports a missed recurrence and its next time without dispatch",async t=>{
  const {w,a,status,main}=await rig(t,route,morning,east,west);
  const due=Date.parse("2027-01-01T16:00:00Z");
  t.mock.timers.setTime(due+1000);
  await w.tick(Date.now());
  const row=main();
  assert.equal(row.missed?.reason,"model");
  assert.equal(row.next,due+86_400_000);
  const reply=await status();
  const again=await status();
  console.log("HOURSNOTICE",JSON.stringify({route,reply,again}));
  assert.equal(again,reply);
  assert.equal(w.agents.messages(a.id).length,0);
  assert.equal(reply,"Scout runs every day at 8 AM Los Angeles time. The next recurring run is scheduled for tomorrow at 11 AM New York time. Scout missed a run today at 11 AM New York time because no AI was available. Check the agent’s routines.");
  assert.doesNotMatch(reply,/tomato|next (?:today|tomorrow)|completed|queued|sent/i);
});

test("the local date rolls over at the viewer’s midnight without changing the saved instant",async t=>{
  const {main,status}=await rig(t,"say-bound","2027-03-14T04:59:00Z",east,west);
  const saved=main().next;
  assert.equal(saved,Date.parse("2027-03-14T15:00:00Z"));
  const late=await status();
  t.mock.timers.tick(60_000);
  const early=await status();
  console.log("HOURSNOTICE",JSON.stringify({late,early}));
  assert.equal(main().next,saved);
  assert.equal(late,"Scout runs every day at 8 AM Los Angeles time. The next recurring run is scheduled for tomorrow at 11 AM New York time.");
  assert.equal(early,late.replace("tomorrow","today"));
});

test("the stated recurring time does not supersede an earlier one-off across fall DST",async t=>{
  const {w,a,ask,status,main}=await rig(t,"say","2027-11-05T15:15:00Z");
  await ask("make scout run only on weekdays");
  w.runAgentAt(a,Date.now()+15*60_000,"Review the weather");
  const reply=await status();
  console.log("HOURSNOTICE",JSON.stringify({reply}));
  assert.equal(main().next,Date.parse("2027-11-08T16:00:00Z"));
  assert.equal(reply,"Scout runs every weekday at 8 AM Los Angeles time. The next recurring run is scheduled for Monday at 11 AM New York time. Scout has a one-time run today at 11:30 AM New York time.");
});

test("pausing keeps the missed run visible without promising a future start",async t=>{
  const {w,a,status,main}=await rig(t,"work/say",morning,east,east);
  w.pauseAgent(w.agents.byId(a.id)!,true);
  t.mock.timers.setTime(Date.parse("2027-01-01T13:01:00Z"));
  await w.tick(Date.now());
  assert.equal(main().missed?.reason,"paused");
  assert.equal(main().next,null);
  const reply=await status();
  console.log("HOURSNOTICE",JSON.stringify({reply}));
  assert.equal(reply,"Scout is paused. Its usual schedule is every day at 8 AM. Scout missed a run today at 8 AM because it was paused. Check the agent’s routines.");
});
