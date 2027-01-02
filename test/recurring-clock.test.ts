import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import * as mini from "../src/core/mini.ts";
import { when } from "../src/core/when.ts";
import { nextRun } from "../src/core/schedule.ts";

const built = runInNewContext(readFileSync("ios/Wingman/Local/mini.js","utf8")+";Mini") as typeof mini;
const ny = "America/New_York";
const fri = "2026-12-25T15:00:00Z";
const monFri = ["mon","tue","wed","thu","fri"];
const daily = ["sun",...monFri,"sat"];
// Exact instants calculated as local civil time. No host timezone, current clock or provider.
const clockCases = [
  [fri,ny,"at 8 on weekdays","2026-12-28T13:00:00Z",monFri],
  [fri,ny,"every weekday at 7","2026-12-28T12:00:00Z",monFri],
  ["2026-12-26T10:15:00Z",ny,"at 8 every weekday","2026-12-28T13:00:00Z",monFri],
  ["2026-12-27T10:15:00Z",ny,"every weekday at 8 am","2026-12-28T13:00:00Z",monFri],
  ["2026-12-28T11:00:00Z",ny,"every weekday at 7","2026-12-28T12:00:00Z",monFri],
  ["2026-12-28T12:00:00Z",ny,"every weekday at 7","2026-12-29T12:00:00Z",monFri],
  ["2026-03-06T17:00:00Z",ny,"every weekday at 7","2026-03-09T11:00:00Z",monFri],
  ["2026-10-30T17:00:00Z",ny,"every weekday at 7","2026-11-02T12:00:00Z",monFri],
  ["2026-12-26T01:00:00Z","Asia/Tokyo","every weekday at 6:30","2026-12-27T21:30:00Z",monFri],
  ["2026-12-28T10:30:00Z",ny,"every morning at 7","2026-12-28T12:00:00Z",daily],
  ["2026-12-29T03:30:00Z",ny,"every night at 9","2026-12-30T02:00:00Z",daily],
  [fri,ny,"every Monday at 7","2026-12-28T12:00:00Z",["mon"]],
  [fri,ny,"daily at 7","2026-12-26T12:00:00Z",daily],
  [fri,ny,"at 7 on Mondays","2026-12-28T12:00:00Z",["mon"]],
  [fri,ny,"each weekday at 8","2026-12-28T13:00:00Z",monFri],
  [fri,ny,"in 1 hour and 20 minutes","2026-12-25T16:20:00Z",[]],
  [fri,ny,"every day at 7","2026-12-26T12:00:00Z",daily],
  [fri,ny,"tomorrow at 7","2026-12-26T12:00:00Z",[]],
] as const;
for(const [name,m] of [["source",mini],["bundle",built]] as const){
 for(const [now,tz,phrase,expected,repeat] of clockCases){
  test(name+" next alarm "+phrase+" from "+now+" in "+tz,()=>{
   const at=Date.parse(now), said="wake me "+phrase;
   const plans=[m.first(said,at,tz),m.plan(JSON.stringify({do:"alarm",when:phrase,title:""}),{said:[said]},at,tz)];
   for(const p of plans){
    assert.ok(p?.do==="run",JSON.stringify(p));
    assert.equal(p.steps.length,1);
    const step=p.steps[0]!;
    assert.equal(step.tool,"alarm");
    assert.deepEqual(Array.from((step.args.repeat as string[])??[]),repeat);
    assert.equal(step.args.at,expected);
    assert.equal(step.at,Date.parse(expected));
    if (repeat===monFri){
     const hm=new Intl.DateTimeFormat("en-GB",{timeZone:tz,hour:"2-digit",minute:"2-digit",hourCycle:"h23"}).format(Date.parse(expected));
     assert.equal(step.at,nextRun("weekdays "+hm,at,tz));
    }
    if(now===fri&&phrase==="every weekday at 7")
     assert.match(m.told(step,{id:"synthetic"},at,tz),/Monday at 7 AM/);
   }
  });
 }
 test(name+" invalid clocks, withdrawn, incomplete or changed repeats cannot set an alarm",()=>{
  const now=Date.parse(fri);
  for(const [said,w] of [
   ["wake me at 13 pm","at 13 pm"],["wake me at 0 am","at 0 am"],
   ["wake me at 7 or 8","at 7"],["wake me every weekday at 7 unless it’s a holiday","every weekday at 7"],
   ["wake me at 8 on weekends","at 8"],["wake me every weekday at 7 and eight","every weekday at 7"],
   ["wake me tomorrow at 7 and again at 9","tomorrow at 7"],
   ["wake me every day at 7 for two weeks","every day at 7"],
   ["wake me at 6:90","at 6:90"],["wake me every weekday at 9 except Fridays","every weekday at 9"],
   ["wake me every weekday at 7, never mind","every weekday at 7"],["don't wake me every weekday at 7","every weekday at 7"],
   ["wake me every Friday at 7 and Monday at 8","every Friday at 7"],
  ] as const){
   assert.notEqual(m.first(said,now,ny)?.do,"run",said);
   assert.notEqual(m.plan(JSON.stringify({do:"alarm",when:w,title:""}),{said:[said]},now,ny).do,"run",said+" shortened plan");
  }
 });
 test(name+" an omitted repeat must never silently become a one-off alarm",()=>{
  for (const [said,w] of [["wake me every weekday at 7","at 7"],["wake me at 8 on weekdays","at 8"],["wake me at 7 on Mondays","at 7"]] as const)
   assert.notEqual(m.plan(JSON.stringify({do:"alarm",when:w,title:""}),{said:[said]},Date.parse(fri),ny).do,"run",said);
 });
 test(name+" compound timer remains one interval",()=>{
   const timer=m.first("set a timer for 1 hour and 20 minutes",Date.parse(fri),ny);
   assert.ok(timer?.do==="run");
   assert.equal(timer.steps.length,1);
   assert.equal(timer.steps[0]?.args.at,"2026-12-25T16:20:00Z");
 });
}
test("reject invalid 12-hour times without losing 24-hour clock support",()=>{
 for(const bad of ["at 13 pm","at 00:30 am","at 18:20 p.m."]) assert.equal(when(bad,Date.parse(fri),ny),null,bad);
 assert.equal(when("at 18:20",Date.parse(fri),ny)?.at,Date.parse("2026-12-25T23:20:00Z"));
});
