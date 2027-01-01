import {test,type TestContext} from "node:test";
import assert from "node:assert/strict";
import {randomUUID} from "node:crypto";
import {COOKIE} from "../src/brain/doors.ts";
import {kvGet} from "../src/core/db.ts";
import {local} from "./audit-rig.ts";

const ref=()=>randomUUID() as string;
async function rig(t:TestContext){
  const f=await local(),{w}=f,origin="http://127.0.0.1:"+f.port;
  const mine=w.doors.make("Tablet"),other=w.doors.make("Phone");
  const headers=(d=mine)=>({origin,cookie:COOKIE+"="+d.key,"sec-fetch-site":"same-origin"});
  const view=async(d=mine)=>{
    const h=await fetch(origin+"/v1/home",{headers:{...headers(d),"x-wingman-reply-view":"1"}});
    return (await h.json() as any).fileSetup;
  };
  const target=await view();
  const call=async(id:string,input?:unknown,d=mine,setup=target,extra={})=>{
    const r=await fetch(origin+"/v1/file-agent",{method:input?"POST":"GET",headers:{
      ...headers(d),"content-type":"application/json","x-wingman-file-setup":setup||"",
      ...(!input?{"x-wingman-setup-ref":id}:{}),...extra},
      body:input?JSON.stringify({ref:id,...input}):undefined});
    return {status:r.status,data:await r.json().catch(()=>null) as any};
  };
  t.after(async()=>{
    const jobs=w.queueList().length, rows=w.db.prepare("select count(*) n from agent_msgs").get()!.n;
    const actual={jobs,rows,runs:f.starts()};
    await f.close();
    assert.deepEqual(actual,{jobs:0,rows:0,runs:0});
  });
  return {...f,call,origin,headers,mine,other,view,target};
}
const draft={name:"Basil Helper"};
test("file setup API: simultaneous same request is one idle agent and no sent-message proof",async t=>{
  const {w,call,headers,origin,target}=await rig(t);
  const id=ref();let warm=0;
  w.refreshWarm=()=>{warm++};
  const [a,b]=await Promise.all([call(id,draft),call(id,draft)]);
  assert.equal(a.status,200);
  assert.deepEqual(a,b);assert.equal(a.data.kind,"prepared");
  assert.equal(a.data.ref,id);assert.equal(a.data.target,target);
  assert.deepEqual(await call(id),a);
  const agents=w.agents.list();
  assert.equal(agents.length,1);const agent=agents[0]!;
  assert.equal(agent.slug,"basil-helper");assert.equal(agent.status,"idle");
  assert.equal(agent.schedule,null);assert.equal(warm,0);
  const detail=await fetch(origin+"/v1/agents/basil-helper?n=80",{headers:headers()});
  assert.equal((await detail.json() as any).chat.to,a.data.to);
  const r=await fetch(origin+"/v1/deliveries/"+id,{headers:headers()});
  assert.equal((await r.json() as any).received,false);
  assert.equal((await call(id,{name:"Elsewhere"})).status,409);
  assert.equal((await call(ref(),{name:"BASIL helper"})).status,422);
  assert.equal(w.agents.list().length,1);
});
test("file setup API: setup accepts a name only with its current paired browser",async t=>{
  const {w,call,target,mine,other,view}=await rig(t);
  assert.match(target,/^[a-f0-9]{64}$/);
  assert.notEqual(target,await view(other));
  for(const [extra,input] of [[{origin:"https://elsewhere.invalid"},draft],
      [{authorization:"Bearer test-local-audit"},draft],
      [{}, {...draft,text:"Do this automatically"}],[{}, {...draft,start:true}],
      [{},{...draft,files:["private.txt"]}],[{},{name:"Shared"}],[{},{name:"Wingman"}],
      [{},{name:"Password is pretend"}],[{},{name:"API key pretend"}]] as const){
    const id=ref();
    const r=await call(id,input,mine,target,extra);
    assert.ok([400,403,422].includes(r.status),JSON.stringify(r));
    assert.ok(!kvGet(w.db,"delivery:"+id));
  }
  assert.equal((await call(ref(),draft,other)).status,403);
  w.doors.close(0,mine.door.id);
  assert.equal((await call(ref(),draft)).status,403);
  assert.equal(w.agents.list().length,0);
});
test("file setup API: only the originating browser can confirm a still-matching agent",async t=>{
  const {w,call,other,view}=await rig(t);
  const id=ref(),first=await call(id,draft);
  assert.equal(first.data.kind,"prepared");
  const otherTarget=await view(other);
  assert.equal((await call(id,undefined,other,otherTarget)).data.kind,"unknown");
  assert.equal((await call(id,draft,other,otherTarget)).status,409);
  const a=w.agents.get("basil-helper")!;
  w.removeAgent(a);
  const b=w.makeAgent({name:a.name,role:a.role});
  assert.notEqual(a.id,b.id);
  assert.deepEqual((await call(id)).data,{kind:"unknown"});
  const replay=await call(id,draft);
  assert.equal(replay.status,409);
  assert.ok(!replay.data.to,"a stale preparation cannot confirm a replacement");
  assert.equal(w.agents.list().length,1);
});
test("file setup API: a stop invalidates earlier preparation and revokes its receipt",async t=>{
  const {w,call,view,target}=await rig(t),id=ref();
  assert.equal((await call(id,draft)).status,200);
  w.work.cancelAll();
  assert.notEqual(await view(),target);
  assert.equal((await call(id)).status,403);
  const pending=ref();
  assert.equal((await call(pending,{name:"Later"})).status,403);
  assert.ok(!kvGet(w.db,"delivery:"+pending));
  assert.equal(w.agents.list().length,1);
});
test("file setup API: restart cannot reuse a setup ticket or create a duplicate",async()=>{
  const a=await local(),d=a.w.doors.make("Browser"),id=ref();
  const headers={cookie:COOKIE+"="+d.key,"sec-fetch-site":"same-origin","x-wingman-reply-view":"1","content-type":"application/json"};
  const home=async(origin:string)=>(await (await fetch(origin+"/v1/home",{headers:{...headers,origin}})).json() as any).fileSetup;
  const create=(origin:string,target:string)=>fetch(origin+"/v1/file-agent",{method:"POST",
    headers:{origin,...headers,"x-wingman-file-setup":target},body:JSON.stringify({...draft,ref:id})});
  let target:string;
  try{
    const origin="http://127.0.0.1:"+a.port;
    target=await home(origin);
    assert.equal((await create(origin,target)).status,200);
    assert.equal(a.starts(),0);
  }finally{await a.close()}
  const b=await local(a.dataDir);
  try{
    const origin="http://127.0.0.1:"+b.port;
    const current=await home(origin);
    assert.notEqual(current,target);
    assert.equal((await create(origin,target)).status,403);
    assert.equal((await create(origin,current)).status,409);
    assert.equal(b.w.agents.list().length,1);
    assert.equal(b.w.queueList().length+b.starts(),0);
  }finally{await b.close()}
});
