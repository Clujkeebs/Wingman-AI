import {test, type TestContext} from "node:test";
import assert from "node:assert/strict";
import {randomUUID} from "node:crypto";
import {AsyncLocalStorage} from "node:async_hooks";
import {baseOptions} from "../src/brain/agent.ts";
import {local} from "./audit-rig.ts";

type Gate=(label:string,signal?:AbortSignal)=>Promise<"allow"|"deny">;
type Lane={gate:Gate,finish:()=>void,inside:<T>(fn:()=>T)=>T};
const wait=()=>new Promise<void>(r=>setTimeout(r,10));

// The real SDK permission hook is exercised without a model or a tool invocation.
// Its only example input is a local text card. The owner has asked to see a question.
async function rig(t:TestContext){
  const f=await local(),w=f.w;
  const lanes=new Map<string,Lane>(),requests:Promise<unknown>[]=[];
  w.rules.add("Check volunteer writing",{words:["volunteer"]},"confirm");
  (w as any).runLane=async()=>{
    const scope=w.work.current!;
    const opts=baseOptions(w,"me");
    const gate:Gate=async (label,signal=AbortSignal.timeout(6000))=>{
      const input={card:{kind:"text",text:label}};
      const permission=await opts.canUseTool!("mcp__wingman__show",input,{signal,toolUseID:randomUUID(),requestId:randomUUID()});
      assert.ok(permission);
      return permission.behavior;
    };
    const run=AsyncLocalStorage.snapshot();
    await new Promise<void>(finish=>lanes.set(scope.ref,{gate,finish,inside:fn=>run(fn)}));
    return {ok:true,say:"The example is over.",model:"fixture",tokens:0};
  };
  t.after(async()=>{
    for(const item of w.pendingApprovals())w.answerConfirm(item.id,false);
    for(const lane of lanes.values())lane.finish();
    await Promise.allSettled(requests);await f.close();
  });
  async function submit(label:string){
    const ref=randomUUID(),text="Draft a note for the "+label+" club.";
    const pending=f.request("work/say?json=1",{text,ref,replyBinding:w.replyBinding(),originDevice:"ipad"});
    requests.push(pending);
    for(let i=0;i<250&&!lanes.has(ref);i++)await wait();
    const lane=lanes.get(ref);assert.ok(lane);
    return {...lane,ref,pending};
  }
  async function question(call:()=>ReturnType<Gate>){
    const previous=new Set(w.pendingApprovals().map(q=>q.id));
    const permission=call();
    for(let i=0;i<100;i++){
      const prompt=w.pendingApprovals().find(q=>!previous.has(q.id));
      if(prompt)return {permission,id:prompt.id};
      await wait();
    }
    assert.fail("Waiting for a scoped approval");
  }
  const answer=async(id:string,ok=true)=>(await f.request("confirm",{id,ok})).data.ok;
  return {...f,submit,question,answer};
}
test("two detached permission questions stay with their respective jobs and a late decision cannot approve a stopped job",async t=>{
 const {w,submit,request,question,answer,starts}=await rig(t);
 const a=await submit("garden"), b=await submit("lantern");
 const first=await question(()=>a.gate("Volunteer note A"));
 const second=await question(()=>b.gate("Volunteer note B"));
 assert.notEqual(first.id,second.id);
 const held=[a,b].map(x=>w.work.state(x.ref));
 const stop=await request("work/interrupt",{refs:[a.ref]});
 assert.deepEqual(stop.data.stopped,[a.ref]);
 a.finish();await a.pending;
 const left=w.pendingApprovals().map(q=>q.id===first.id?"stopped":q.id===second.id?"other":"unknown");
 const late=await answer(first.id),valid=await answer(second.id);
 const decisions=await Promise.all([first.permission,second.permission]);
 const resumed=w.work.state(b.ref);
 b.finish();await b.pending;
 console.log("BOUNDASK",JSON.stringify({held,left,late,valid,decisions,resumed}));
 assert.deepEqual(held,["waiting","waiting"]);assert.deepEqual(left,["other"]);
 assert.equal(late,false);assert.equal(valid,true);assert.deepEqual(decisions,["deny","allow"]);
 assert.equal(resumed,"running");assert.equal(w.work.state(a.ref),"cancelled");
 assert.equal(w.work.state(b.ref),"completed");assert.equal(starts(),0);
});
test("an old permission callback cannot approve a new operation after its job has ended",async t=>{
 const {submit,w}=await rig(t);
 const a=await submit("garden");
 const before=await a.gate("Plain note");
 a.finish();await a.pending;
 const after=await a.gate("Plain note");
 console.log("BOUNDCLOSED",JSON.stringify({before,after,open:w.pendingApprovals().length}));
 assert.equal(before,"allow");assert.equal(after,"deny");assert.equal(w.pendingApprovals().length,0);
});
test("a permission callback cannot borrow a second managed context",async t=>{
 const {submit,w}=await rig(t);
 const a=await submit("garden"),b=await submit("lantern");
 const crossed=await b.inside(()=>a.gate("Plain note"));
 const original=await a.inside(()=>a.gate("Plain note"));
 const sibling=await b.gate("Plain note");
 console.log("BOUNDCROSS",JSON.stringify({crossed,original,sibling}));
 assert.equal(crossed,"deny");assert.equal(original,"allow");assert.equal(sibling,"allow");
 assert.equal(w.pendingApprovals().length,0);
});
test("withdrawing a single permission prompt clears it and leaves the job able to ask again",async t=>{
 const {submit,w,question,answer}=await rig(t);
 const job=await submit("garden"), cancel=new AbortController();
 const first=await question(()=>job.gate("Volunteer note",cancel.signal));
 const parallel=await job.gate("Plain note");
 cancel.abort();await wait();
 const left=w.pendingApprovals().length;
 const late=await answer(first.id),decision=await first.permission;
 const state=w.work.state(job.ref);
 const second=await question(()=>job.gate("Volunteer revision"));
 const revised=await answer(second.id),next=await second.permission;
 console.log("BOUNDABORT",JSON.stringify({parallel,left,late,decision,state,revised,next}));
 assert.notEqual(first.id,second.id);assert.equal(left,0);assert.equal(late,false);
 assert.equal(decision,"deny");assert.equal(parallel,"deny");assert.equal(state,"running");
 assert.equal(revised,true);assert.equal(next,"allow");
});

test("permission must still be current after awaiting a genuine approval",async t=>{
 const {submit,w,question}=await rig(t);
 const job=await submit("lantern");
 const held=await question(()=>job.gate("Volunteer notice"));
 // Synchronous decision, then a stop before the asynchronous permission callback returns.
 assert.equal(w.answerConfirm(held.id,true),true);
 assert.equal(w.work.cancel(job.ref),true);
 const decision=await held.permission;
 job.finish();await job.pending;
 console.log("BOUNDRACE",JSON.stringify({decision,state:w.work.state(job.ref)}));
 assert.equal(decision,"deny");assert.equal(w.work.state(job.ref),"cancelled");
});

test("ordinary chat outside a managed session still requires the exact owner decision",async t=>{
 const {w,question,answer,starts}=await rig(t);
 const options=baseOptions(w,"me");
 const gate:Gate=async label=>{
   const permission=await options.canUseTool!("mcp__wingman__show",{card:{kind:"text",text:label}},
      {signal:AbortSignal.timeout(6000),toolUseID:randomUUID(),requestId:randomUUID()});
   assert.ok(permission);
   return permission.behavior;
 };
 const first=await question(()=>gate("Volunteer sign"));
 assert.equal(await answer(first.id,false),true);
 assert.equal(await first.permission,"deny");
 const second=await question(()=>gate("Volunteer sign"));
 assert.equal(await answer(first.id),false);assert.equal(await answer(second.id),true);
 assert.equal(await second.permission,"allow");
 assert.equal(starts(),0);
});
