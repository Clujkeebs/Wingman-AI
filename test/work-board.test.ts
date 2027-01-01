import assert from "node:assert/strict";
import { test } from "node:test";
import { local } from "./audit-rig.ts";
import { randomUUID } from "node:crypto";
const tick = () => new Promise(r=>setTimeout(r,10));
async function until(pred:()=>boolean){for(let i=0;i<300;i++){if(pred())return;await tick()}assert.fail("pending milestone not reached")}
async function fixture(dir?:string) {
 const x=await local(dir), w=x.w as any;
 const {request}=x;
 const calls:string[]=[], histories:string[][]=[];
 const gates=new Map<string,()=>void>();
 const pending=new Map<string,string>();
 const binding=(await request("ais")).data.replyBinding;
 const make=(text:string,more={})=>({text,ref:randomUUID(),replyBinding:binding,...more});
 const send=(msg:unknown)=>request("work/say?json=1",msg);
 const board=async()=> (await request("work")).data;
 const stop=(ref:string)=>request("work/interrupt",{refs:[ref]});
 // Real HTTP, SQLite, routing, confirmation channel and task persistence. No tool or provider call.
 w.runLane=async(...args:any[])=>{
   const key=w.work?.current?.ref; calls.push(key);
   histories.push(w.history.map((x:any)=>x.text));
   const signal=w.stopSignal;
   if(pending.has(key)){
     const a=await w.askConfirm(pending.get(key),[],false);
     return {ok:a==="approved",say:String(a),tokens:0,model:"fixture"};
   }
   if(gates.has(key))await new Promise<void>(resolve=>{
     gates.set(key,resolve);signal.addEventListener("abort",()=>resolve(),{once:true});
   });
   return {ok:!signal.aborted,say:signal.aborted?"Stopped.":"Fixture response "+key,tokens:0,model:"fixture"};
 };
 const wait=(ref:string)=>gates.set(ref,()=>{});
 // Only wait for admission. Each scenario still verifies the visible board
 // or the exact result, independently of the timing of the HTTP requests.
 const admitted=(...refs:string[])=>until(()=>refs.every(ref=>w.work.state(ref)!==undefined));
 const close=async()=>{
   // An assertion before the explicit release must not leave the server
   // draining held fixture requests until the test deadline.
   for(const release of gates.values())release();
   gates.clear();
   await x.close();
 };
 return {...x,w,make,send,board,stop,calls,gates,pending,histories,wait,admitted,close};
}
test("owner jobs: casual question and B leave A running, duplicate joins, independent history",async()=>{
 const f=await fixture();
 try{
   const a=f.make("Draft a launch checklist for my app"), b=f.make("Draft a website outline"), side=f.make("Is this NBA 2K trade fair?",{source:"voice"});
   const first=await f.request("work");
   assert.equal(first.status,200);
   f.wait(a.ref);
   const p=f.send(a),duplicate=f.send(a);await until(()=>f.calls.length===1);
   const q=await f.send(side);assert.equal(q.data.ok,true);
   const r=await f.send(b);assert.equal(r.data.ok,true);
   const mid=await f.board();assert.equal(mid.jobs.find((j:any)=>j.ref===a.ref).state,"running");
   assert.equal(new Set(mid.jobs.map((j:any)=>j.thread)).size,3);
   assert.equal((await f.send({...a,text:"another request"})).status,409);
   f.gates.get(a.ref)!();
   const [one,two]=await Promise.all([p,duplicate]);
   assert.equal(one.data.task,two.data.task);assert.equal(one.data.ok,true);
   assert.deepEqual(f.calls,[a.ref,side.ref,b.ref]);assert.deepEqual(f.histories,[[a.text],[side.text],[b.text]]);
   assert.equal((await f.board()).jobs.filter((j:any)=>j.state==="completed").length,3);
   assert.equal((await f.request("work",undefined,"bad-key")).status,401);
 }finally{await f.close()}
});

test("two slots and a waiting dependency, stop targets only A, B completes",async()=>{
 const f=await fixture();
 try{
  const a=f.make("Draft ideas for hiking"), b=f.make("Draft ideas for skating"), c=f.make("Explain baseball");
  f.wait(a.ref); f.wait(b.ref);
  const pa=f.send(a),pb=f.send(b);
  await until(()=>f.calls.length===2);
  const ta=(await f.board()).jobs.find((x:any)=>x.ref===a.ref).thread;
  const d=f.make("Draft a follow-up",{thread:ta,after:a.ref});
  const pd=f.send(d),pc=f.send(c);
  await f.admitted(c.ref,d.ref); const board=await f.board();
  assert.equal(board.jobs.find((x:any)=>x.ref===c.ref)?.state,"queued");
  assert.equal(board.jobs.find((x:any)=>x.ref===d.ref)?.reason,"dependency");
  assert.equal(f.calls.length,2);
  assert.deepEqual((await f.stop(a.ref)).data.stopped,[a.ref]);
  assert.equal((await pa).data.ok,false);assert.equal((await pd).data.ok,false);
  assert.equal((await pc).data.ok,true);
  assert.equal((await f.board()).jobs.find((x:any)=>x.ref===b.ref).state,"running");
  f.gates.get(b.ref)!();assert.equal((await pb).data.ok,true);
  assert.ok(!f.calls.includes(d.ref));assert.deepEqual((await f.stop(a.ref)).data.stopped,[]);
 }finally{await f.close()}
});
test("approval cards are isolated, voice yes cannot approve; stop invalidates just its own card",async()=>{
 const f=await fixture();
 try{
  const a=f.make("Draft a proposal"),b=f.make("Draft another proposal");
  f.pending.set(a.ref,"First?");f.pending.set(b.ref,"Second?");
  const pa=f.send(a),pb=f.send(b);
  await until(()=>f.w.pendingApprovals().length===2);
  const rows=f.w.pendingApprovals();
  assert.equal((await f.board()).jobs.filter((j:any)=>j.reason==="approval").length,2);
  assert.equal((await f.request("say?json=1",{text:"yes",source:"voice",ref:randomUUID()})).status,409);
  assert.equal(f.w.pendingApprovals().length,2);
  await f.stop(a.ref);
  const answer=(q:string)=>f.request("confirm",{id:rows.find((r:any)=>r.text===q).id,ok:true});
  assert.equal((await answer("First?")).data.ok,false);
  assert.equal((await answer("Second?")).data.ok,true);
  assert.equal((await pa).data.ok,false);assert.equal((await pb).data.ok,true);
  assert.equal(f.w.pendingApprovals().length,0);
 }finally{await f.close()}
});
test("dependency runs after completion and only sees parent context; explicit replace is scoped",async()=>{
 const f=await fixture();
 try{
  const a=f.make("Draft the first chapter");f.wait(a.ref);const pa=f.send(a);
  await until(()=>f.calls.length===1);
  const thread=(await f.board()).jobs[0].thread;
  const child=f.make("Draft a sequel",{thread,after:a.ref});
  const pb=f.send(child);await f.admitted(child.ref);assert.equal(f.calls.length,1);
  f.gates.get(a.ref)!();await pa;assert.equal((await pb).data.ok,true);
  assert.deepEqual(f.histories[1],[a.text,"Fixture response "+a.ref,child.text]);
  const next=f.make("Draft a preface",{thread});f.wait(next.ref);
  const pn=f.send(next);await until(()=>f.calls.length===3);
  assert.equal((await f.send(f.make("Draft a replacement",{thread:randomUUID(),replace:next.ref}))).status,409);
  const r=f.make("Draft something shorter",{thread,replace:next.ref});
  assert.equal((await f.send(r)).data.ok,true);assert.equal((await pn).data.ok,false);
  assert.equal((await f.send(r)).data.duplicate,true);assert.equal(f.calls.length,4);
 }finally{await f.close()}
});
test("automatic project title, focus change and durable pin/manual name; no secrets or extra model turns",async()=>{
 const f=await fixture();let msg:any,thread:string="";
 try{
  msg=f.make("Hello");await f.send(msg);thread=(await f.board()).jobs[0].thread;
  const send=(t:string)=>f.send(f.make(t,{thread}));
  const current=async()=> (await f.board()).threads.find((x:any)=>x.id===thread);
  assert.equal((await current()).title,"Conversation");
  await send("Build an app called Maple");await send("Implement login for the app called Maple");
  assert.equal((await current()).title,"Building Maple");
  await send("Is this NBA 2K trade fair?");await send("Design an app called Orchard");
  assert.equal((await current()).title,"Building Maple");
  await send("Build the app called Orchard");assert.equal((await current()).title,"Building Orchard");
  const change=async(p:any)=>f.request("work/thread",{id:thread,revision:(await current()).revision,...p});
  assert.equal((await change({pinned:true})).status,200);
  await send("Build an app called Birch");await send("Design an app called Birch");
  assert.equal((await current()).title,"Building Orchard");
  assert.equal((await change({pinned:false,title:"Design notes"})).status,200);
  assert.equal((await change({title:"password 12345"})).status,409);
  await send("Create an app called Secret token 12345");
  await send("Build an app called Elm");await send("Build the app called Elm");
  assert.equal((await current()).title,"Design notes");
  // Greeting uses the actual local control path; ten subsequent jobs reach runLane.
  assert.deepEqual(f.w.db.prepare("select lane,count(*) n from tasks group by lane order by lane").all().map((r:any)=>[r.lane,r.n]),[["local",1],["quick",10]]);
  assert.equal(f.calls.length,10);
  assert.equal(JSON.stringify(await f.board()).includes("12345"),false);
 }finally{await f.close()}
 const g=await fixture(f.dataDir);
 try{
  assert.equal((await g.board()).threads[0].title,"Design notes");
  assert.equal((await g.send(msg)).data.duplicate,true);
  assert.equal(g.calls.length,0);
 }finally{await g.close()}
});
test("loss of process: hold unstarted work, never rerun a possible effect; explicit resume only",async()=>{
 const f=await fixture();const a=f.make("Draft a note"),b=f.make("Draft a summary"),c=f.make("Draft a plan");
 let reopened:any;
 try{
  f.wait(a.ref);f.wait(b.ref);const pa=f.send(a),pb=f.send(b);
  await until(()=>f.calls.length===2);const pc=f.send(c);await f.admitted(c.ref);
  assert.equal((await f.board()).jobs.length,3);
  const {mkdtempSync}=await import("node:fs"),{tmpdir}=await import("node:os"),{join}=await import("node:path");
  const dir=mkdtempSync(join(tmpdir(),"work-loss-"));
  f.w.db.exec("VACUUM INTO '"+join(dir,"test.db").replaceAll("'","''")+"'");
  reopened=await fixture(dir);
  const jobs=(await reopened.board()).jobs;
  assert.equal(jobs.filter((j:any)=>j.state==="uncertain").length,2);
  assert.equal(jobs.find((j:any)=>j.ref===c.ref).reason,"resume");
  assert.equal((await reopened.send({...a,resume:true})).status,409);
  assert.equal((await reopened.send(c)).status,409);
  assert.equal((await reopened.send({...c,resume:true,text:"Edited!"})).status,409);
  assert.equal((await reopened.send({...c,resume:true})).data.ok,true);
  assert.deepEqual(reopened.calls,[c.ref]);
  f.gates.get(a.ref)!();f.gates.get(b.ref)!();await Promise.all([pa,pb,pc]);
 }finally{if(reopened)await reopened.close();await f.close()}
});

test("Fictional app survives a 2K tangent, explicit return, second approval and fresh client", async()=>{
 const f=await fixture();
 let project="", build="",second="", waiting="", checkpoint=0;
 try {
  const hello=await f.send(f.make("Hello"));
  project=hello.data.thread;assert.ok(project);
  const a=f.make("Build an app called Lantern",{thread:project});build=a.ref;
  f.wait(a.ref);
  const pa=f.send(a);await until(()=>f.calls.includes(a.ref));
  const original=(await f.board()).jobs.find((j:any)=>j.ref===build);
  assert.equal((await f.board()).threads.find((t:any)=>t.id===project).title,"Building Lantern");
  checkpoint=original.task;
  assert.ok(checkpoint>0);
  const side=await f.send(f.make("Is this NBA 2K trade fair?",{source:"voice"}));
  assert.ok(side.data.thread && side.data.thread!==project);
  const follow=f.make("Design navigation for the app called Lantern",{thread:project,after:a.ref});
  const continuing=f.send(follow);
  const b=f.make("Draft a separate invitation");second=b.ref;
  f.pending.set(b.ref,"Use the proposed guest list?");
  const pb=f.send(b);await until(()=>f.w.pendingApprovals().length===1);
  waiting=f.w.pendingApprovals()[0].id;
  const during=(await f.board()).jobs;
  const same=during.find((j:any)=>j.ref===build);
  assert.deepEqual([same.task,same.thread,same.state],[checkpoint,project,"running"]);
  assert.equal(during.find((j:any)=>j.ref===second).reason,"approval");
  assert.equal((await f.request("say?json=1", {ref:randomUUID(),text:"yes",source:"voice"})).status,409);
  f.gates.get(a.ref)!();
  assert.equal((await pa).data.task,checkpoint);
  assert.equal((await continuing).data.ok,true);
  assert.ok(f.histories.at(-1)?.includes(a.text));
  assert.equal(f.histories.at(-1)?.some(t=>t.includes("NBA")||t.includes("invitation")),false);
  // Reconstruct a new HTTP client from only its own server address and synthetic owner credential.
  const fresh=async(path:string,body?:object)=>{
   const r=await fetch("http://127.0.0.1:"+f.port+"/v1/"+path,{method:body?"POST":"GET",headers:{authorization:"Bearer test-local-audit",connection:"close"},body:body?JSON.stringify(body):undefined});
   assert.equal(r.status,200);return r.json() as Promise<any>;
  };
  const opened=await fresh("work");
  assert.equal(opened.threads.find((t:any)=>t.id===project).title,"Building Lantern");
  assert.equal(opened.jobs.find((j:any)=>j.ref===second).reason,"approval");
  const history=await fresh("work/history?id="+project);
  assert.deepEqual(history.turns.map((i:any)=>i.id),[follow.ref,a.ref,hello.data.ref]);
  assert.equal(JSON.stringify(history).includes("NBA"),false);
  assert.deepEqual((await fresh("work/interrupt",{refs:[second]})).stopped,[second]);
  assert.equal((await pb).data.ok,false);
  assert.equal((await fresh("confirm",{id:waiting,ok:true})).ok,false);
  assert.equal((await f.board()).jobs.find((j:any)=>j.ref===build).state,"completed");
  assert.equal(f.starts(),0);
 } finally {await f.close()}
 const g=await fixture(f.dataDir);
 try{
  const snap=await g.board();
  assert.equal(snap.threads.find((t:any)=>t.id===project).title,"Building Lantern");
  assert.equal(snap.jobs.find((j:any)=>j.ref===build).task,checkpoint);
  assert.equal(snap.jobs.find((j:any)=>j.ref===second).state,"cancelled");
  assert.equal(g.calls.length,0);
 }finally{await g.close()}
});
test("work receipts cannot cross owner databases or bypass typed ingress; route changed before queued execution",async()=>{
 const f=await fixture(), g=await fixture();
 try {
  const a=f.make("Draft a cover note");f.wait(a.ref);
  const pa=f.send(a);await until(()=>f.calls.length===1);
  const thread=(await f.board()).jobs[0].thread;
  assert.equal((await g.request("work/history?id="+thread)).status,404);
  assert.equal((await g.send(g.make("Draft a spy note",{thread}))).status,409);
  assert.equal((await f.request("work/history?id="+thread,undefined,"wrong-owner")).status,401);
  const next=f.make("Draft the next paragraph",{thread,after:a.ref});
  const p=f.send(next);await f.admitted(next.ref);assert.equal((await f.board()).jobs.length,2);
  assert.equal((await f.request("say?json=1",next)).status,409);
  f.w.replyBinding=()=>"f".repeat(64);
  f.gates.get(a.ref)!();await pa;assert.equal((await p).status,409);
  assert.deepEqual(f.calls,[a.ref]);assert.equal(g.calls.length,0);
 }finally{await f.close();await g.close()}
});
test("distinct held device jobs survive two messages and cancel by parent only",async()=>{
 const f=await fixture();
 try{
  Object.defineProperty(f.w,"canTap",{get:()=>true});
  Object.defineProperty(f.w,"woken",{get:()=>"behind"});
  f.w.runLane=async()=>{f.w.queueDevice({goal:"Read the current screen",scope:"me"});return {ok:true,say:"Waiting",tokens:0,model:"fixture"}};
  const a=f.make("Describe the first chart"),b=f.make("Describe the other chart");
  for(const msg of [a,b])assert.equal((await f.send(msg)).data.ok,false);
  const rows=()=>f.w.db.prepare("select status from queue order by id").all().map((r:any)=>r.status);
  assert.deepEqual(rows(),["queued","queued"]);
  assert.equal((await f.board()).jobs.every((j:any)=>j.reason==="device"),true);
  assert.deepEqual((await f.stop(a.ref)).data.stopped,[a.ref]);
  assert.deepEqual(rows(),["cancelled","queued"]);
  const original=await f.request("deliveries/"+b.ref);
  assert.equal(original.data.workState,"waiting");
  assert.equal(original.data.ok,undefined);assert.equal(original.data.row,undefined);
  assert.equal((await f.board()).jobs.find((j:any)=>j.ref===b.ref).state,"waiting");
  f.w.db.prepare("UPDATE queue SET status='done',result='Synthetic device receipt' WHERE status='queued'").run();
  f.w.work.reconcile();
  const final=await f.request("deliveries/"+b.ref);
  assert.equal(final.data.ok,1);assert.equal(final.data.row.reply,"Synthetic device receipt");
  assert.equal((await f.board()).jobs.find((j:any)=>j.ref===a.ref).state,"cancelled");
 }finally{await f.close()}
});
test("linked project receipt never reports a queued worker as finished; crash quarantine prevents replay", async()=>{
 const f=await fixture();let dir="";
 try {
  f.w.runLane=async()=>{
    f.w.db.prepare("insert into queue(ts,lane,task,needs_device) values(?,?,?,0)").run(Date.now(),"project-day",JSON.stringify({parentTask:f.w.parentTask.getStore(),project:"test-only"}));
    return {ok:true,say:"accepted",model:"fixture",tokens:0};
  };
  const a=f.make("Draft a project brief");
  const result=await f.send(a);assert.equal(result.data.ok,false);
  const job=(await f.board()).jobs[0];
  assert.deepEqual([job.state,job.reason],["waiting","worker"]);
  f.w.db.prepare("update queue set status='running'").run();
  assert.equal((await f.board()).jobs[0].state,"running");
  dir=f.dataDir;
 }finally{await f.close()}
 const g=await fixture(dir);
 try{
  assert.equal((await g.board()).jobs[0].state,"uncertain");
  assert.equal(g.w.db.prepare("select status from queue").get().status,"failed");
  assert.equal(g.calls.length,0);assert.deepEqual(g.w.history,[]);
 }finally{await g.close()}
});
test("no false completion when Stop All drains queued successors; no duplicate automatic title vote",async()=>{
 const f=await fixture();
 try{
  const a=f.make("Build an app named Fir"),b=f.make("Draft a note"),c=f.make("Explain the rules");
  f.wait(a.ref);f.wait(b.ref);
  const pa=f.send(a),pb=f.send(b);await until(()=>f.calls.length===2);
  const pc=f.send(c);
  // Wait for server admission. A ten millisecond sleep can run before the HTTP body arrives.
  await until(()=>f.w.work.state(c.ref)==="queued");
  f.w.work.cancelAll();
  await Promise.all([pa,pb,pc]);
  assert.equal(f.calls.length,2);
  assert.equal((await f.board()).jobs.every((j:any)=>j.state==="cancelled"),true);
  assert.equal(f.w.db.prepare("select votes from work_threads where title='Building Fir'").get().votes,1);
 }finally{await f.close()}
});

test("a named project survives generic app follow-ups, a tangent, restart and a real change of focus",async()=>{
 const f=await fixture();
 let thread="";
 try{
  const hello=await f.send(f.make("Hello"));thread=hello.data.thread;
  const send=(text:string)=>f.send(f.make(text,{thread}));
  const title=async()=>(await f.board()).threads.find((t:any)=>t.id===thread).title;
  await send("Build an app called Juniper");
  assert.equal(await title(),"Building Juniper");
  await send("Implement onboarding for this app");
  await send("Is this NBA 2K trade fair?");
  await send("Design the settings for the application");
  assert.equal(await title(),"Building Juniper");
  await send("Draft help text for this app");
  await send("Write the app description");
  assert.equal(await title(),"Building Juniper");
  const next=f.make("Build an app called Violet",{thread});
  await f.send(next);assert.equal((await f.send(next)).data.duplicate,true);
  assert.equal(await title(),"Building Juniper");
  await send("Implement a detail view for this app");
  await send("Build an app called Violet");
  assert.equal(await title(),"Building Juniper");
  assert.equal(f.starts(),0);
 }finally{await f.close()}
 const g=await fixture(f.dataDir);
 try{
  const current=async()=>(await g.board()).threads.find((t:any)=>t.id===thread);
  assert.equal((await current()).title,"Building Juniper");
  const prior=await current();
  await g.send(g.make("Design the app named Violet",{thread}));
  assert.equal((await current()).title,"Building Violet");
  assert.equal((await g.request("work/thread",{id:thread,revision:prior.revision,title:"Outdated edit"})).status,409);
  assert.equal(g.calls.length,1);
 }finally{await g.close()}
});

test("a waiting approval keeps its reachable thread after the recent window fills",async()=>{
 const f=await fixture();
 const a=f.make("Build an app named Larch");
 f.pending.set(a.ref,"Use the proposed layout?");
 const pa=f.send(a);
 try{
  await until(()=>f.w.pendingApprovals().length===1);
  const before=(await f.board()).jobs.find((j:any)=>j.ref===a.ref);
  const q=f.w.pendingApprovals()[0].id;
  const second=f.make("Draft a checklist");const b=await f.send(second);
  const thread=b.data.thread;
  const t=(await f.board()).threads.find((v:any)=>v.id===thread);
  assert.equal((await f.request("work/thread",{id:thread,revision:t.revision,pinned:true})).status,200);
  // Deterministic history only. The live approval and both user sends went through /work/say.
  const insert=f.w.db.prepare("INSERT INTO work_threads(id,title,updated) VALUES (?,?,?)");
  for(let n=0;n<205;n++)insert.run(randomUUID(),"Archive",before.created+n+100);
  const board=await f.board();
  assert.equal(board.threads.length,200);
  assert.equal(board.threads[0].id,thread);
  assert.equal(board.threads.find((v:any)=>v.id===before.thread)?.title,"Building Larch");
  assert.equal(board.threads[1].id,before.thread);
  assert.equal(board.jobs.find((v:any)=>v.ref===a.ref)?.reason,"approval");
  assert.equal(f.w.pendingApprovals()[0].id,q);
  assert.deepEqual((await f.stop(a.ref)).data.stopped,[a.ref]);
  assert.equal((await pa).data.ok,false);
  assert.equal((await f.request("confirm",{id:q,ok:true})).data.ok,false);
  assert.equal((await f.board()).jobs.find((v:any)=>v.ref===second.ref).state,"completed");
  assert.equal(f.starts(),0);
 }finally{await f.stop(a.ref);await pa;await f.close()}
});

test("a held approval stays ahead of its queued follow-up and unresolved history cannot crowd it out",async()=>{
 const f=await fixture();
 const a=f.make("Build an app named Elm");
 f.pending.set(a.ref,"Include a diagram?");
 const pa=f.send(a);
 let child:Promise<any>|undefined;
 try{
  await until(()=>f.w.pendingApprovals().length===1);
  const thread=(await f.board()).jobs[0].thread;
  const b=f.make("Draft notes for the app",{thread,after:a.ref});child=f.send(b);
  await until(()=>f.w.work.state(b.ref)==="waiting");
  assert.equal((await f.board()).jobs.find((v:any)=>v.thread===thread)?.ref,a.ref);
  const db=f.w.db;
  const threadRow=db.prepare("INSERT INTO work_threads(id,title,updated) VALUES (?,?,?)");
  const jobRow=db.prepare("INSERT INTO owner_work(ref,thread,state,reason,fingerprint,created) VALUES (?,?,'uncertain','Check original','fixture',?)");
  for(let i=0;i<102;i++){
    const id=randomUUID(),ts=Date.now()+100+i;
    threadRow.run(id,"Archive",ts);jobRow.run(randomUUID(),id,ts);
  }
  const current=await f.board();
  assert.equal(current.jobs.length,100);
  assert.equal(current.jobs.find((v:any)=>v.thread===thread)?.ref,a.ref);
  assert.equal(current.jobs.find((v:any)=>v.ref===b.ref)?.reason,"dependency");
  assert.equal(current.jobs.filter((v:any)=>v.state==="uncertain").length,98);
  assert.equal(db.prepare("SELECT count(*) n FROM owner_work WHERE state='uncertain'").get().n,102);
  assert.deepEqual(f.calls,[a.ref]);
  assert.equal(f.w.pendingApprovals().length,1);
 }finally{await f.stop(a.ref);await pa;await child;await f.close()}
});
