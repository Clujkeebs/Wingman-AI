import {test} from "node:test";
import assert from "node:assert/strict";
import {local} from "./audit-rig.ts";
import {writeFileSync,unlinkSync} from "node:fs";

test("no receipt for an absent report or an unobserved send",async()=>{
 const {w,close}=await local();
 try {
   const a=w.agents.create({name:"Writer",role:"Draft"});
   w.goals.start(a,"Produce a local report and verify the file opens",{now:false});
   assert.throws(()=>w.goals.end(a,"done","The file exists"),/file/i);
   assert.ok(w.goals.on(a.id));
   w.goals.drop(a.id);
   w.goals.start(a,"Send the summary to the client",{now:false});
   assert.throws(()=>w.goals.end(a,"done","The draft is ready"),/receipt/i);
 } finally {await close()}
});
test("all eight arbitrary yes claims fail at the list boundary",async()=>{
 const {w,close}=await local();
 try {
   const a=w.agents.create({name:"Maker",role:"Draft"});
   const g=w.goals.start(a,"Produce a report and launch",{launch:true,now:false});
   const accepted=g.launch!.filter(id=>{try{return w.runs.close(id,a.id,"done","yes")}catch{return false}});
   assert.deepEqual(accepted,[]);
   assert.equal(w.runs.items(a.id).length,8);
   assert.throws(()=>w.goals.end(a,"done","The file exists"));
 } finally {await close()}
});
test("read back only delivered bytes from this agent and this mission, once",async()=>{
 const {w,close}=await local();
 try{
   const a=w.agents.create({name:"Writer",role:"Draft"}),b=w.agents.create({name:"Other",role:"Draft"});
   const start=()=>w.goals.start(a,"Write report.txt and verify the file opens",{now:false});
   const end=()=>w.goals.end(a,"done","Report is ready");
   const g=start();
   const make=(text:string)=>w.shelf.made("report.txt",Buffer.from(text),a.id);
   const f=make("A report");
   assert.throws(()=>w.goals.recordFile(b,g.revision,f.id));
   w.goals.recordFile(a,g.revision,f.id);
   writeFileSync(w.shelf.open(f.id)!.path,"B report");
   assert.throws(end,/file/i);
   unlinkSync(w.shelf.open(f.id)!.path);
   assert.throws(end,/file/i);
   w.goals.drop(a.id);
   const next=start();
   const after=make("C report");
   assert.throws(()=>w.goals.recordFile(a,g.revision,after.id));
   assert.throws(end,/file/i);
   w.goals.recordFile(a,next.revision,after.id);
   assert.equal(end().state,"done");
   assert.equal(w.goals.view(a)?.evidence?.[0]?.id,after.id);
   assert.throws(end);
 }finally{await close()}
});
