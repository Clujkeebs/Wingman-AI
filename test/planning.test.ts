import {test} from "node:test";
import assert from "node:assert/strict";
import {runInNewContext} from "node:vm";
import {readFileSync} from "node:fs";
import * as src from "../src/core/planning.ts";
const app=runInNewContext(readFileSync("ios/Wingman/Local/mini.js","utf8")+"\n;Mini") as typeof src;
for(const [label,m] of [["source",src],["bundle",app]] as const) {
 const row=(name:string,amount:string,fees:string,from=0,to=2)=>({name,amount,fees,start:from*60000,end:to*60000});
 test(label+" compares delivered cost and refuses incomplete quotes",()=>{
   const a=row("Offer A","9.99","4.02"),b=row("Offer B","12,50","0");
   const r=m.planDraft("shopping",[a,b],"14");
   assert.match(r,/saves \$1.51/);assert.ok(r.indexOf("Offer B")<r.indexOf("Offer A"));assert.match(r,/14.01 · over budget/);
   for(const fee of ["","-10","0.001","1e6"]) assert.match(m.planDraft("shopping",[{...a,fees:fee}]),/needs/);
   assert.match(m.planDraft("shopping",[a,a]),/tied/);
 });
 test(label+" trip budget and full overlap detection, no calendar effects",()=>{
   const r=m.planDraft("trip",[row("B","0.20","0",2,5),row("A","0.10","0.00",1,4)],"0.25");
   assert.match(r,/total \$0.30 · \$0.05 over/);assert.match(r,/Overlap with A · 2 min/);
   assert.match(m.planDraft("schedule",[row("A","","",1,3),row("B","","",3,4)]),/No overlaps/);
   assert.match(m.planDraft("schedule",[row("A","","",4,3)]),/end after/);
   const dst={...row("Flight","",""),start:Date.parse("2026-11-01T01:30:00-04:00"),end:Date.parse("2026-11-01T01:30:00-05:00")};
   assert.match(m.planDraft("schedule",[dst]),/60 min/);
   assert.match(m.planningAdvice("plan my trip"),/transfer buffers/);
   assert.match(m.planningAdvice("compare prices"),/permission/);
   assert.match(m.planningAdvice("meeting times"),/Clarify/);
   assert.equal(m.planningAdvice("write a haiku"),"");
 });
}
