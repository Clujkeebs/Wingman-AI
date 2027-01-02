import {test,type TestContext} from "node:test";
import assert from "node:assert/strict";
import {randomUUID} from "node:crypto";
import {local} from "./audit-rig.ts";

async function setup(t:TestContext){
 const fixture=await local(),w=fixture.w;
 const add=w.db.prepare("insert into ais(preset,name,url,model,key,ok) values('openai','Workshop','https://example.invalid/v1',?,'',1)");
 const one=Number(add.run("spruce").lastInsertRowid),two=Number(add.run("maple").lastInsertRowid);
 w.chooseReply(one);
 let calls=0;
 w.ais.fetcher=async()=>{calls++;throw new Error("No live model calls")};
 let open=true;
 const close=async()=>{if(open){open=false;await fixture.close()}};
 t.after(async()=>{await close();assert.equal(calls,0);assert.equal(fixture.starts(),0)});
 const read=async(id=one)=>{
   const result=await fixture.request("ais");
   assert.equal(result.status,200);
   return result.data.list.find((row:{id:number})=>row.id===id) as {model:string,editRevision?:string};
 };
 return {...fixture,one,two,read,close};
}
const edit=(revision:string|undefined, model:string)=>({edit:{revision,model}});

test("each connection has one current edit, saving twice cannot apply twice",async t=>{
 const {w,read,request,one,two}=await setup(t);
 const old=await read(), independent=await read(two);
 assert.match(old.editRevision??"",/^[a-f0-9-]{36}$/);
 assert.notEqual(old.editRevision,independent.editRevision);
 assert.deepEqual(await read(),old);
 const path="ais/"+one;
 const writes=await Promise.all(["chestnut","laurel"].map(model=>request(path,edit(old.editRevision,model))));
 const now=await read();
 assert.deepEqual(writes.map(r=>r.status).sort(),[200,409]);
 assert.equal(now.model,writes[0]!.status===200?"chestnut":"laurel");
 assert.notEqual(now.editRevision,old.editRevision);
 assert.deepEqual(await read(two),independent);
 assert.equal((await request(path,edit(old.editRevision,"chestnut"))).status,409);
 assert.equal((await request(path,edit(independent.editRevision,"pine"))).status,409);
 assert.deepEqual(await read(),now);
 assert.equal(w.replyView().replyChoice,one);
});

for(const change of ["edit","round trip","name","availability","restart"] as const)
test("an older editor stays read-only after "+change,async t=>{
 const first=await setup(t),{one,w}=first;
 const old=await first.read(),path="ais/"+one;
 let send=first.request,read=first.read;
 switch(change){
   case "edit":assert.equal((await send(path,{model:"sage"})).status,200);break;
   case "round trip":w.ais.set(one,{model:"sage"});w.ais.set(one,{model:old.model});break;
   case "name":assert.equal((await send(path,{name:"Garden"})).status,200);break;
   case "availability":w.ais.mark(w.ais.get(one)!,"The model is offline.");break;
   case "restart":{
     await first.close();
     const reopened=await local(first.dataDir);
     t.after(async()=>{await reopened.close();assert.equal(reopened.starts(),0)});
     send=reopened.request;
     read=async()=> (await send("ais")).data.list.find((x:{id:number})=>x.id===one);
     break;
   }
 }
 const current=await read();
 const stale=await send(path,edit(old.editRevision,"stale"));
 assert.equal(stale.status,409);
 assert.match(stale.data.error,/changed/i);
 assert.deepEqual(await read(),current);
 assert.notEqual(current.editRevision,old.editRevision);
 assert.equal((await send(path,edit(current.editRevision,"reviewed"))).status,200);
 assert.equal((await read()).model,"reviewed");
});

test("no permission from an edit token, invalid forms fail closed, legacy clients can save",async t=>{
 const {read,request,one}=await setup(t),path="ais/"+one;
 const row=await read(),ok=edit(row.editRevision,"new");
 const denied=await request(path,ok,"test-no-access");
 assert.ok([401,403].includes(denied.status));
 assert.equal((await request(path,edit(randomUUID(),"new"))).status,409);
 for(const body of [edit(undefined,"new"),edit(row.editRevision,""),{...ok,model:"other"},{edit:{...ok.edit,role:"agents"}}])
   assert.equal((await request(path,body)).status,400);
 assert.deepEqual(await read(),row);
 assert.equal((await request(path,{model:row.model})).status,200);
 assert.deepEqual(await read(),row);
 assert.equal((await request(path,{model:"native-choice",name:"Saved"})).status,200);
 const legacy=await read();
 assert.equal(legacy.model,"native-choice");
 assert.equal((await request(path,ok)).status,409);
 assert.deepEqual(await read(),legacy);
});

test("a current model editor still cannot redirect a queued agent",async t=>{
 const prior=process.env.WINGMAN_PARALLEL;
 process.env.WINGMAN_PARALLEL="0";
 t.after(()=>{if(prior===undefined)delete process.env.WINGMAN_PARALLEL;else process.env.WINGMAN_PARALLEL=prior});
 const {w,read,request}=await setup(t);
 const connected=Number(w.db.prepare("insert into ais(preset,name,url,model,key,ok) values('openrouter','Studio','https://example.invalid/v1','pine','',1)").run().lastInsertRowid);
 const agent=w.makeAgent({name:"Orchard",role:"Draft seed labels"});
 w.agentAi(agent,connected);
 w.tellAgent(w.agents.byId(agent.id)!,"Draft a fictional label");
 assert.equal(w.agentBusy(agent.id),true);
 const before=await read(connected);
 const body=edit(before.editRevision,"cedar");
 const answer=await request("ais/"+connected,body);
 assert.equal(answer.status,423);assert.match(answer.data.error,/queued or running/i);
 assert.deepEqual(await read(connected),before);
 assert.equal(w.agentBusy(agent.id),true);
 assert.equal(w.replyWhileBusy(w.agents.byId(agent.id)!,"Stop"),true);
 assert.equal((await request("ais/"+connected,body)).status,200);
 assert.equal((await read(connected)).model,"cedar");
});

test("a blank or line-broken model from a catalogue cannot replace the selected reply model",async t=>{
 const {read,request,one,w}=await setup(t);
 const row=await read(), binding=w.replyBinding();
 for(const model of ["   ","two\nchoices","\t","\u0000"]){
   const answer=await request("ais/"+one,edit(row.editRevision,model));
   assert.equal(answer.status,400);
   assert.deepEqual(await read(),row);
   assert.equal(w.replyBinding(),binding);
 }
});
