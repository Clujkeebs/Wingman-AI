import {test,type TestContext} from "node:test";
import assert from "node:assert/strict";
import {local} from "./audit-rig.ts";

async function held(t:TestContext,queued=false) {
  const f=await local(), {w,request}=f;
  const previous=process.env.WINGMAN_PARALLEL;
  process.env.WINGMAN_PARALLEL="0";
  let network=0;
  w.ais.fetcher=async()=>{network++;throw Error("offline test")};
  t.after(async()=>{
    await f.close();
    if(previous===undefined) delete process.env.WINGMAN_PARALLEL;
    else process.env.WINGMAN_PARALLEL=previous;
    assert.equal(network,0);assert.equal(f.starts(),0);
  });
  const add=w.db.prepare("insert into ais(preset,name,url,model,key,ok) values('openrouter',?,'https://example.invalid/v1',?,'',1)");
  const spare=Number(add.run("Spruce","spruce-1").lastInsertRowid);
  const old=Number(add.run("Maple","maple-2").lastInsertRowid);
  const a=w.makeAgent({name:"Orchard",role:"Write a short seed label"});
  const other=w.makeAgent({name:"Pond",role:"List plants"});
  w.agentAi(a,old);w.agentAi(other,spare);
  const current=()=>w.agents.byId(a.id)!;
  const root="agents/"+a.slug, path=root+"/model?recovery=1";
  if(queued)w.tellAgent(current(),"Draft a seed label for basil");
  const auth={authorization:"Bearer test-local-audit"};
  const url="http://127.0.0.1:"+f.port+"/v1/";
  const before=(await request(root)).data;
  assert.equal(before.needsModel,undefined);assert.equal(before.modelReview,undefined);
  assert.equal((await fetch(url+"ais/"+old,{method:"DELETE",headers:auth})).status,200);
  assert.equal(current().status,"paused");
  const read=async()=>{const r=await request(path);assert.equal(r.status,200);return r.data};
  const select=async()=>request(path,{choice:spare,binding:(await read()).binding});
  return {w,root,path,request,read,select,spare,other,current,a,url};
}

test("the original native owner model edit and wake controls cannot clear a disconnected hold",async t=>{
  const {request,root,spare,current}=await held(t);
  const choice=await request(root,{ai:spare});
  const wake=await request(root,{paused:false});
  console.log("LEGACY",choice.status,wake.status,current().status);
  assert.equal(choice.status,423);assert.equal(wake.status,409);assert.equal(current().status,"paused");
});

test("the agent shown on the device matches its recovery view, with no service addresses",async t=>{
  const {request,root,read,other}=await held(t);
  const agent=(await request(root+"?n=80")).data;
  const home=(await request("home")).data;
  const first=await read();
  assert.equal(agent.needsModel,true);assert.equal(first.reconnect,true);assert.equal(first.resumeReview,false);
  assert.match(agent.modelReview,/^[a-f0-9]{64}$/);
  assert.equal(first.modelReview,agent.modelReview);
  assert.equal(home.agents.find((x:any)=>x.slug===agent.slug).modelReview,first.modelReview);
  assert.equal(home.agents.find((x:any)=>x.slug===other.slug).modelReview,undefined);
  assert.doesNotMatch(JSON.stringify(first),/example\.invalid|test-local-audit/);
});

for(const stage of ["choice","resume"] as const)
test("editing the job elsewhere invalidates the earlier "+stage+" review",async t=>{
  const {root,path,request,read,select,spare,current}=await held(t);
  if(stage==="resume")assert.equal((await select()).status,200);
  const old=await read();
  const prior=current().ai;
  assert.equal((await request(root,{role:"Plan the next season instead"})).status,200);
  const x=await request(path,{binding:old.binding,...(stage==="resume"?{resume:true}:{choice:spare})});
  console.log("STALE",stage,x.status,current().status);
  assert.equal(x.status,409);assert.equal(current().status,"paused");assert.equal(current().ai,prior);
  assert.notEqual((await read()).modelReview,old.modelReview);
});

test("native review is owner-only and cannot be used as a general model editor",async t=>{
  const {request,path,read,other,url,spare,current}=await held(t);
  const initial=await read();
  assert.equal((await request(path,undefined,"not-paired")).status,401);
  const cookie="wingman="+("a".repeat(42));
  assert.equal((await fetch(url+path+"&token=test-local-audit",{headers:{cookie}})).status,403);
  assert.equal((await request("agents/"+other.slug+"/model?recovery=1")).status,409);
  assert.equal((await request(path,{binding:initial.binding,choice:spare,resume:true})).status,400);
  assert.equal((await request(path,{binding:initial.binding,resume:true})).status,409);
  assert.equal(current().status,"paused");
});

test("lost save acknowledgement, re-read and deliberate resume dispatch just one pending message",async t=>{
  const {w,path,request,read,spare,current,other}=await held(t,true);
  const first=await read();
  const choose={binding:first.binding,choice:spare};
  assert.equal((await request(path,choose)).status,200); // discard body
  const saved=await read();
  assert.equal(saved.resumeReview,true);assert.equal(saved.selected,spare);
  assert.equal(saved.modelReview,first.modelReview);assert.notEqual(saved.binding,first.binding);
  assert.equal((await request(path,choose)).status,409);
  assert.equal(current().status,"paused");assert.equal(w.agentBusy(current().id),false);
  assert.equal(w.agents.hasNew(current().id),true);
  const starts:string[]=[];
  w.runAgent=async(_w:any,row:any,o:any)=>{
    starts.push(row.slug+" "+o.ai?.model);o.onAnswer("Basil · full sun");
    return {text:"",sessionId:"sample",tokensIn:1,tokensOut:1,costUsd:0,ms:1,ok:true,rateLimited:false,model:"fixture",acted:false};
  };
  process.env.WINGMAN_PARALLEL="1";
  const resume={binding:saved.binding,resume:true};
  const statuses=await Promise.all([request(path,resume),request(path,resume)]);
  assert.deepEqual(statuses.map(s=>s.status).sort(),[200,409]);
  assert.deepEqual(statuses.find(s=>s.status===200)?.data,{resumed:true});
  for(let i=0;i<250&&w.agentBusy(current().id);i++)await new Promise(r=>setTimeout(r,15));
  console.log("RESUMED",statuses.map(s=>s.status).sort(),starts);
  assert.deepEqual(starts,["orchard spruce-1"]);assert.equal(w.agents.hasNew(current().id),false);
  assert.equal(w.agents.byId(other.id)?.ai,spare);assert.equal(w.modelHold(current().id),undefined);
  assert.equal((await request(path,resume)).status,409);
});
