import {test} from "node:test";
import assert from "node:assert/strict";
import {local} from "./audit-rig.ts";
import {kvSet} from "../src/core/db.ts";

const questions = ["Status?","What's the status of this task?","Any updates on this?","What are you waiting for?","Why this option?"];
test("typed progress, unrelated work and stale decisions survive HTTP retry and database reopen",async()=>{
  const original = await local();
  for (const restart of [false,true]) {
    const {w,request,close,starts}=restart?await local(original.dataDir):original;
    try {
      const a=w.agents.get("scout")??w.agents.create({name:"Scout",role:"Draft"});
      const path="agents/"+a.slug,post=(text:string,ref:string,x={})=>request(path+"/say",{text,ref,direct:true,...x});
      assert.equal((await request(path+"/seen",{})).status,200);
      const options={id:"rev01",q:"Which color?",options:["Red","Blue"]};
      if(!restart){
        w.agents.set(a.id,{status:"waiting"});
        kvSet(w.db,"agent:options:"+a.id,JSON.stringify(options));
        w.agents.say(a.id,"agent",options.q);
      }
      for(const [i,t] of questions.entries()){
        const r=await post(t,"inspect-00"+i);
        assert.equal(r.data.kind,"status",t);
        assert.equal(r.data.state,"blocked");
        assert.deepEqual(r,await post(t,"inspect-00"+i));
        assert.deepEqual((await request(path)).data.asks,options);
      }
      for(const [i,t] of ["Thanks","Yes","Change the brief","Start a new report"].entries()) {
        const r=await post(t,"unknown-00"+i);
        assert.equal(r.data.kind,"blocked");assert.equal(r.data.reason,"question");
      }
      const old=await post("Red","stale-0001",{question:"rev00"});
      assert.equal(old.status,409);assert.match(old.data.error,/question changed/i);
      assert.deepEqual(old,await post("Red","stale-0001",{question:"rev00"}));
      assert.equal((await request("deliveries/stale-0001")).data.received,false);
      assert.equal((await post("Red","fresh-001",{question:"rev01"})).data.reason,"worker");
      assert.deepEqual((await request(path)).data.asks,options);
      assert.equal((await request(path+"/status")).data.state,"blocked");
      assert.equal(w.agents.messages(a.id,40).length,1+2*questions.length);
      assert.equal(w.agentBusy(a.id),false);
      assert.equal(starts(),0);
      if(restart){
        await post("Stop","stop-0001");
        assert.equal((await request(path+"/status")).data.state,"idle");
        assert.equal((await request(path)).data.asks,null);
      }
    }finally{await close()}
  }
});
test("only one bound answer can reserve work and receipts survive replay",async()=>{
 const {w,request,close}=await local();
 try{
  const a=w.agents.create({name:"Color",role:"Names"}),path="agents/"+a.slug+"/say";
  w.agentWorkerEligible=()=>true;
  w.agents.set(a.id,{status:"waiting"});
  kvSet(w.db,"agent:options:"+a.id,JSON.stringify({id:"choice",q:"Which?",options:["Blue","Red"]}));
  const body=(i:number)=>({question:"choice",text:i?"Red":"Blue",direct:true,ref:"concurrent-"+i});
  const results=await Promise.all([0,1].map(i=>request(path,body(i))));
  assert.deepEqual(results.map(x=>x.status).sort(),[200,409]);
  for(const i of [0,1])assert.deepEqual(await request(path,body(i)),results[i]);
  assert.equal(w.agents.messages(a.id,10).length,1);
  assert.equal(w.db.prepare("select count(*) n from queue").get()!.n,1);
  assert.notEqual(w.agents.byId(a.id)!.status,"waiting");
 }finally{await close()}
});

test("two live agent steps stay separate, and a finished action cannot remain current after HTTP refresh", async()=>{
  const {w,request,close,starts}=await local();
  try {
    const setup=(name:string)=>{
      const a=w.agents.create({name,role:"Synthetic test"});
      w.agents.set(a.id,{status:"working"});
      const id=Number(w.db.prepare("insert into queue(ts,lane,task,status) values(?,'agent',?,'running')").run(Date.now(),JSON.stringify({agent:a.id})).lastInsertRowid);
      return {id,read:async()=>{
        const result=await request("agents/"+a.slug);
        assert.equal(result.status,200);
        assert.equal(result.data.run,id);
        return result.data.step;
      }};
    };
    const a=setup("Research"), b=setup("Build");
    w.step(a.id,"Searching public sources","doing");
    w.step(b.id,"Editing the app","doing");
    assert.equal(await a.read(),"Searching public sources");
    assert.equal(await b.read(),"Editing the app");
    w.step(a.id,"Found two sources","done");
    assert.equal(await a.read(),null);
    assert.equal(await b.read(),"Editing the app");
    assert.equal((w.db.prepare("select text from steps where qid=?").get(a.id) as any).text,"Found two sources");
    w.step(a.id,"Comparing three stores");
    assert.equal(await a.read(),"Comparing three stores");
    w.step(a.id,"Finished the comparison","done");
    assert.equal(await a.read(),null);
    w.step(b.id,"Working","quiet");
    assert.equal(await b.read(),null);
    assert.equal(starts(),0);
  } finally {await close()}
});
