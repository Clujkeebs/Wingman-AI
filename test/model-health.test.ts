import {test,type TestContext} from "node:test";
import assert from "node:assert/strict";
import {local} from "./audit-rig.ts";

const signal=()=>{let release!:()=>void;const ready=new Promise<void>(r=>release=r);return {release,ready}};
const reply=(status:number,text="Ready to help.")=> status===200
  ? new Response("data: "+JSON.stringify({choices:[{index:0,delta:{content:text},finish_reason:"stop"}]})+"\n\ndata: [DONE]\n\n")
  : Response.json({error:{message:"Synthetic service detail."}},{status});
async function setup(t:TestContext){
 const f=await local(),w=f.w;
 const add=(name:string,model:string)=>Number(w.db.prepare(
  "insert into ais(preset,name,url,model,key,ok) values('openai',?,'https://example.invalid/v1',?,'',1)"
 ).run(name,model).lastInsertRowid);
 const id=add("Meadow","cedar"), other=add("Stream","pine"), calls:string[]=[];
 w.chooseReply(id);
 let status=200;
 const held=signal(),resume=signal();
 let stall=false;
 w.ais.fetcher=async(url,options)=>{
   assert.equal(url,"https://example.invalid/v1/chat/completions");
   assert.equal(options?.method,"POST");
   calls.push(JSON.parse(String(options?.body)).model);
   const code=status;
   if(stall){stall=false;held.release();await resume.ready;return reply(code,"Earlier model said hello.")}
   return reply(code);
 };
 t.after(async()=>{resume.release();await f.close();assert.equal(f.starts(),0)});
 const view=async()=>{
   const result=await f.request("ais");
   assert.equal(result.status,200);
   const row=result.data.list.find((x:{id:number})=>x.id===id);
   return {chosen:result.data.replyChoice,binding:result.data.replyBinding,model:row?.model,
     name:row?.name,ok:row?.ok,why:row?.why};
 };
 const check=(code:number,park=false)=>{status=code;stall=park;return f.request("ais/"+id+"/test",{})};
 const edit=async(v:object,key=id)=>{
   const res=await f.request("ais/"+key,v);assert.equal(res.status,200);
 };
 return {f,w,id,other,held,resume,view,check,calls,edit};
}

for(const [what,setting] of [["rename",{name:"Practice"}],["reselect",{model:"cedar"}],["empty edit",{}]] as const)
test("a failed model stays unavailable after "+what,{timeout:12000},async t=>{
 const {view,id,check,calls,edit}=await setup(t);
 assert.equal((await check(401)).status,400);
 const before=await view();
 assert.equal(before.ok,false);assert.equal(before.chosen,id);assert.match(before.why,/key/i);
 await edit(setting);
 const next=await view();
 console.log("SETTINGCHECK",JSON.stringify({what,ok:next.ok,same:next.binding===before.binding,calls:calls.length}));
 assert.deepEqual(next,{...before,name:what==="rename"?"Practice":"Meadow"});
 assert.deepEqual(calls,["cedar"]);
 const verified=await check(200);
 assert.equal(verified.status,200);assert.equal(verified.data.ok,true);
 assert.equal((await view()).ok,true);assert.equal((await view()).why,"");
 assert.deepEqual(calls,["cedar","cedar"]);
});

for(const change of ["replace","return","remove","later test","independent","reselect"] as const)
for(const early of [200,401] as const)
test("in-flight model check / "+change+" / "+early,{timeout:12000},async t=>{
 const {w,id,other,held,resume,view,check,calls,edit}=await setup(t);
 const stale=early===200?"ready":"failed";
 // For an old success, make sure clearing a previous error is a real write.
 if(early===200)assert.equal((await check(404)).status,400);
 const delayed=check(early,true);
 await held.ready;
 const overlap=["later test","replace","return"].includes(change);
 if(change==="replace"||change==="return")await edit({model:"spruce"});
 if(change==="return")await edit({model:"cedar"});
 if(change==="remove")w.removeConnection(id);
 if(change==="independent")await edit({model:"fir"},other);
 if(change==="reselect")await edit({model:"cedar"});
 if(overlap) {
   const fresh=await check(early===200?401:200);
   assert.equal(fresh.status,early===200?400:200);
 }
 const before=await view();
 resume.release();
 const finished=await delayed;
 const after=await view();
 console.log("SETTINGCHECK",JSON.stringify({change,stale,status:finished.status,calls,before:before.ok,after:after.ok,unchanged:after.binding===before.binding}));
 const expected=early===200?["cedar","cedar"]:["cedar"];
 if(overlap)expected.push(change==="replace"?"spruce":"cedar");
 assert.deepEqual(calls,expected);
 if(change==="independent"||change==="reselect"){
    assert.equal(finished.status,early===200?200:400);
    assert.equal(after.chosen,id);assert.equal(after.ok,early===200);
    if(early===200)assert.equal(finished.data.text,"Earlier model said hello.");
    else assert.match(finished.data.error,/key/i);
 }else{
    assert.deepEqual(after,before);
    assert.equal(finished.status,409);
    assert.match(finished.data.error,/check again|test again/i);
    assert.doesNotMatch(JSON.stringify(finished.data),/Earlier model|Synthetic service|example\.invalid|didn.t accept/);
    assert.equal(finished.data.ok,undefined);
 }
});
for(const verdict of [200,401] as const)
test("an older reply on a reconfigured account keeps its own outcome without marking the new model / "+verdict,{timeout:12000},async t=>{
 const {w,check,view,id,edit,calls}=await setup(t);
 const blocked=verdict===200;
 if(blocked)assert.equal((await check(404)).status,400);
 const original=w.ais.get(id)!;
 const start=signal(),finish=signal();
 const wired=w.ais.fetcher;
 let first=true;
 w.ais.fetcher=async(url,init)=>{
    if(!first)return wired(url,init);
    first=false;
    assert.equal(JSON.parse(String(init?.body)).model,"cedar");
    start.release();await finish.ready;return reply(verdict,"Owned by the first request.");
 };
 const result=w.ais.chat(original,[{role:"user",content:"Which tree has cones?"}])
  .then(out=>out.text,e=>String(e.message));
 await start.ready;
 await edit({model:"spruce"});
 if(blocked)assert.equal((await check(401)).status,400);
 const before=await view();
 finish.release();
 const outcome=await result;
 const after=await view();
 console.log("SETTINGCHECK",JSON.stringify({ordinary:verdict,model:after.model,before:before.ok,after:after.ok}));
 if(blocked)assert.equal(outcome,"Owned by the first request.");
 else assert.match(outcome,/key/i);
 assert.deepEqual(after,before);
 assert.deepEqual(calls,blocked?["cedar","spruce"]:[]);
});
for(const scenario of ["interrupted","unexpected proposal","ordinary failure","unrelated photo"] as const)
test("only evidence for this model can restore a failed reply connection / "+scenario,{timeout:12000},async t=>{
 const {w,id,view,check}=await setup(t);
 assert.equal((await check(401)).status,400);
 const before=await view();
 assert.equal(before.ok,false);
 const ai=w.ais.get(id)!;
 let calls=0;
 w.ais.fetcher=async()=>{
   calls++;
   if(scenario==="unexpected proposal"){
     const delta={tool_calls:[{index:0,id:"one",type:"function",function:{name:"show",arguments:"{}"}}]};
     return new Response("data: "+JSON.stringify({choices:[{delta,finish_reason:"tool_calls"}]})+"\n\ndata: [DONE]\n\n");
   }
   return reply(scenario==="ordinary failure"?429:200);
 };
 if(scenario==="unexpected proposal"){
   const result=await check(200);
   assert.notEqual(result.data.ok,true);
 }else if(scenario==="interrupted"){
   const stop=new AbortController();
   const output=await w.ais.chat(ai,[{role:"user",content:"Give a greeting."}],{stop:stop.signal,onDelta(){stop.abort()}});
   assert.equal(output.stopped,true);
 }else if(scenario==="unrelated photo"){
   const output=await w.ais.chat(ai,[{role:"user",content:[{type:"image",mime:"image/png",data:"AA=="}]}]);
   assert.equal(output.text,"Ready to help.");
 }else{
   await assert.rejects(w.ais.chat(ai,[{role:"user",content:"Give a greeting."}]),/over its limit/);
 }
 const after=await view();
 console.log("SETTINGCHECK",JSON.stringify({scenario,ok:after.ok,calls}));
 assert.equal(calls,1);
 assert.deepEqual(after,before);
});
