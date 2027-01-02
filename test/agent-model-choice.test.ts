import {test,type TestContext} from "node:test";
import assert from "node:assert/strict";
import {local} from "./audit-rig.ts";

async function setup(t:TestContext){
  const f=await local(),w=f.w;
  const a=w.makeAgent({name:"Orchard",role:"Draft a planting guide"}),other=w.makeAgent({name:"Library",role:"Find books"});
  const add=w.db.prepare("insert into ais(preset,name,url,model,key,ok) values(?,'Workshop','https://example.invalid/v1',?,'',1)");
  const one=Number(add.run("openrouter","spruce-1").lastInsertRowid);
  const chat=Number(add.run("openai","birch-3").lastInsertRowid);
  const two=Number(add.run("openrouter","maple-2").lastInsertRowid);
  w.ais.setRole("answers",chat);
  w.agentAi(a,one);
  const before=w.replyView().replyBinding;
  let calls=0;w.ais.fetcher=async()=>{calls++;throw Error("no service here")};
  t.after(async()=>{
    assert.equal(w.replyView().replyBinding,before);assert.equal(calls,0);assert.equal(f.starts(),0);
    assert.equal(w.queueList().length,0);assert.equal(w.agents.byId(other.id)?.ai,null);await f.close();
  });
  const path="agents/orchard/model";
  const current=()=>w.agents.byId(a.id)?.ai;
  const view=async()=>{const x=await f.request(path);assert.equal(x.status,200);return x.data};
  const choose=(choice:number|null,binding:string)=>f.request(path,{choice,binding});
  return {...f,a,one,two,chat,other,path,add,current,view,choose};
}
test("only an authenticated owner-scoped agent model change with a matching snapshot can save",async t=>{
  const {w,one,two,chat,path,current,view,choose,request,other}=await setup(t);
  const before=await view();
  assert.equal(before.selected,one);assert.equal(before.choices.length,2);
  assert.deepEqual(before.choices.map((c:any)=>[c.id,c.name,c.model]),[[one,"Workshop","spruce-1"],[two,"Workshop","maple-2"]]);
  assert.doesNotMatch(JSON.stringify(before),/key"|https:|\/v1|trying|example\.invalid|birch-3|planting guide/);
  assert.equal((await request(path,{choice:two,binding:before.binding},"wrong")).status,401);
  assert.equal((await request(path,{choice:two})).status,400);
  assert.equal((await request(path,{choice:two,binding:before.binding,role:"new role"})).status,400);
  assert.equal((await choose(chat,before.binding)).status,409);
  assert.equal((await request("agents/"+other.slug+"/model",{choice:two,binding:before.binding})).status,409);
  assert.equal(current(),one);
  const r=await choose(two,before.binding);assert.equal(r.status,200);
  assert.equal(r.data.selected,two);assert.deepEqual(r.data,await view());assert.equal(current(),two);
  assert.equal((await choose(one,before.binding)).status,409);
  const restored=await choose(null,r.data.binding);assert.equal(restored.status,200);
  assert.equal(current(),null);assert.equal(w.ais.role("answers")?.id,chat);
});
for(const reason of ["different selection","model edited","same ID assigned again","same name restored","other agent removed"] as const)
test("save after "+reason+" respects the original agent and connection",async t=>{
  const {w,a,other,two,one,view,choose,current,add}=await setup(t);
  const {binding}=await view();
  if(reason==="different selection")w.agentAi(w.agents.get(a.slug)!,null);
  if(reason==="model edited")w.ais.set(two,{model:"almond-4"});
  if(reason==="same ID assigned again"){
    w.ais.remove(two);assert.equal(Number(add.run("openrouter","maple-2").lastInsertRowid),two);
  }
  if(reason==="same name restored"){
    w.removeAgent(a);const next=w.makeAgent({name:"Orchard",role:a.role});w.agentAi(next,one);
  }
  if(reason==="other agent removed")w.removeAgent(other);
  const start=w.agents.get(a.slug)!.ai;
  const actual=await choose(two,binding);
  if(reason==="other agent removed"){
    assert.equal(actual.status,200);assert.equal(current(),two);
  }else{
    assert.equal(actual.status,409);assert.equal(w.agents.get(a.slug)!.ai,start);
  }
});
test("empty or failed provider choices do not become a working selection",async t=>{
  const {w,two,view,choose,current,one}=await setup(t);
  w.ais.set(two,{model:""});
  const empty=await view();assert.equal((await choose(two,empty.binding)).status,409);
  w.ais.set(two,{model:"maple-2"});w.ais.mark(w.ais.get(two)!,"temporary failure");
  const failed=await view();assert.equal((await choose(two,failed.binding)).status,409);
  assert.equal(current(),one);assert.doesNotMatch(JSON.stringify(failed),/temporary failure/);
});
test("the next explicit agent run receives the selected model and leaves chat alone",async t=>{
  const f=await local(),w=f.w;
  t.after(f.close);
  const a=w.makeAgent({name:"Orchard",role:"Draft planting notes"});
  const add=w.db.prepare("insert into ais(preset,name,url,model,key,ok) values(?,'Workshop','https://example.invalid/v1',?,'',1)");
  const one=Number(add.run("openrouter","spruce-1").lastInsertRowid);
  const two=Number(add.run("openrouter","maple-2").lastInsertRowid);
  const chat=Number(add.run("openai","birch-3").lastInsertRowid);
  w.ais.setRole("answers",chat);w.agentAi(a,one);
  const initial=w.replyView().replyBinding;
  let network=0;w.ais.fetcher=async()=>{network++;throw Error("No external model")};
  const runs:any[]=[];
  w.runAgent=async (_w:any,row:any,o:any)=>{
    runs.push([row.slug,o.provider,o.ai?.env?.ANTHROPIC_MODEL]);
    o.onAnswer("Tray one: sage and fennel.");
    return {text:"",sessionId:"fixture",tokensIn:1,tokensOut:1,costUsd:0,ms:1,ok:true,rateLimited:false,model:"fixture",acted:false};
  };
  const path="agents/orchard/";
  const info=await f.request(path+"model");
  assert.equal(info.status,200);
  const change=await f.request(path+"model",{choice:two,binding:info.data.binding});
  assert.equal(change.status,200);
  assert.equal((await f.request(path+"routines",{say:"Draft planting notes every Monday at 9"})).status,200);
  assert.equal(runs.length,0);
  assert.equal((await f.request(path+"routines/m1/run",{})).status,200);
  for(let i=0;i<200&&w.agentBusy(a.id);i++)await new Promise(r=>setTimeout(r,10));
  assert.deepEqual(runs,[["orchard","own","maple-2"]]);
  assert.equal(w.agents.messages(a.id).at(-1)?.text,"Tray one: sage and fennel.");
  assert.equal(w.replyView().replyBinding,initial);assert.equal(network,0);
});
test("a failed inherited connection cannot silently replace a working pin",async t=>{
  const {w,two,one,current,view,choose}=await setup(t);
  w.ais.setRole("agents",two);
  w.ais.mark(w.ais.get(two)!,"Synthetic connection failure");
  const choice=await view();
  assert.equal((await choose(null,choice.binding)).status,409);
  assert.equal(current(),one);assert.equal(choice.fallback,null);
  w.ais.mark(w.ais.get(two)!,"");
  const fresh=await view();
  assert.match(fresh.fallback,/maple-2/);
  assert.equal((await choose(null,fresh.binding)).status,200);
  assert.equal(current(),null);
});

// The connection picker is also used via the native edit path and a
// conversational command. A single occupied worker is a real running job.
test("while one worker runs, changing its model cannot partially apply a native edit or block an unrelated agent",async t=>{
  const f=await local(),{w,request}=f;
  const a=w.makeAgent({name:"Orchard",role:"Draft labels"}),b=w.makeAgent({name:"Library",role:"List books"});
  const add=w.db.prepare("insert into ais(preset,name,url,model,key,ok) values('openrouter',?,'https://example.invalid/v1',?,'',1)");
  const one=Number(add.run("First","spruce-1").lastInsertRowid),two=Number(add.run("Second","maple-2").lastInsertRowid);
  w.agentAi(a,one);w.agentAi(b,one);
  const before=w.replyView().replyBinding,received:string[]=[];
  let calls=0;w.ais.fetcher=async()=>{calls++;throw Error("No external model")};
  let release!:()=>void;
  const gate=new Promise<void>(resolve=>release=resolve);
  const settle=async()=>{for(let i=0;i<200&&w.agentBusy(a.id);i++)await new Promise(r=>setTimeout(r,15))};
  t.after(async()=>{release();await settle();await f.close();assert.equal(calls,0)});
  w.runAgent=async(_w:any,row:any,o:any)=>{
    received.push(o.ai?.model);await gate;
    o.onAnswer("Draft ready.");
    return {text:"",sessionId:"fixture",tokensIn:1,tokensOut:1,costUsd:0,ms:1,ok:true,rateLimited:false,model:"fixture",acted:false};
  };
  const pick=async(slug:string,choice:number)=>{
    const path="agents/"+slug+"/model",view=await request(path);
    return request(path,{choice,binding:view.data.binding});
  };
  const proposal=(ai:number)=>fetch("http://127.0.0.1:"+f.port+"/v1/agents/orchard",{
    method:"PATCH",headers:{authorization:"Bearer test-local-audit","content-type":"application/json"},
    body:JSON.stringify({ai,name:"After the run",bird:{shape:changedShape,kin:existing.kin}})
  });
  const existing=w.birdOf(a),changedShape=existing.shape==="owl"?"pip":"owl";
  w.tellAgent(w.agents.byId(a.id)!,"Draft a seed label");
  for(let i=0;i<200&&!received.length;i++)await new Promise(r=>setTimeout(r,15));
  assert.deepEqual(received,["spruce-1"]);
  const response=await proposal(two);
  const saved=w.agents.byId(a.id)!;
  console.log("combined edit",{status:response.status,sameName:saved.name===a.name,sameModel:saved.ai===one,sameBird:w.birdOf(saved).shape===existing.shape});
  assert.equal(response.status,423);
  assert.equal(saved.ai,one);assert.equal(saved.name,a.name);assert.deepEqual(w.birdOf(saved),existing);
  assert.equal((await pick(a.slug,two)).status,423);
  assert.equal((await pick(a.slug,one)).status,200);
  assert.match(w.useAi("Second",a.name),/queued or running/);
  assert.throws(()=>w.agentAi(a,two),/queued or running/);
  assert.equal((await pick(b.slug,two)).status,200);
  assert.equal(w.agents.byId(b.id)?.ai,two);
  assert.equal(w.agents.byId(a.id)?.ai,one);
  assert.equal(w.replyView().replyBinding,before);
  release();await settle();assert.equal(w.agentBusy(a.id),false);
  assert.equal((await proposal(two)).status,200);
  const updated=w.agents.byId(a.id)!;
  assert.equal(updated.ai,two);assert.equal(updated.name,"After the run");assert.equal(w.birdOf(updated).shape,changedShape);
  assert.deepEqual(received,["spruce-1"]);
});


test("an explicit stop frees the queued connection without handing the message to a different model",async t=>{
  const f=await local(),{w}=f;
  t.after(async()=>{await f.close();assert.equal(f.starts(),0)});
  const a=w.makeAgent({name:"Orchard",role:"Draft seed labels"});
  const add=w.db.prepare("insert into ais(preset,name,url,model,key,ok) values('openrouter',?,'https://example.invalid/v1',?,'',1)");
  const first=Number(add.run("First","spruce-1").lastInsertRowid),second=Number(add.run("Second","maple-2").lastInsertRowid);
  w.agentAi(a,first);
  const original=w.agents.byId(a.id)!;
  w.tellAgent(original,"Draft a sample label");
  assert.equal(w.agentBusy(a.id),true);
  assert.match(w.useAi("Second",a.name),/queued or running/);
  assert.equal(w.replyWhileBusy(original,"Stop"),true);
  assert.equal(w.agentBusy(a.id),false);
  assert.match(w.useAi("Second",a.name),/runs on Second/);
  assert.equal(w.agents.byId(a.id)?.ai,second);
  await new Promise<void>(resolve=>setImmediate(resolve));
  assert.equal(w.agents.hasNew(a.id),false);
  assert.equal(w.agentBusy(a.id),false);
});

test("account changes hold only a busy agent's active route and don't change the owner reply model",async t=>{
  const f=await local(),{w,request}=f;
  const max=process.env.WINGMAN_PARALLEL;
  process.env.WINGMAN_PARALLEL="0";
  t.after(async()=>{
    await f.close();assert.equal(f.starts(),0);
    if(max===undefined)delete process.env.WINGMAN_PARALLEL;
    else process.env.WINGMAN_PARALLEL=max;
  });
  const add=w.db.prepare("insert into ais(preset,name,url,model,key,ok) values('openrouter',?,'https://example.invalid/v1',?,'',1)");
  const first=Number(add.run("Spruce","spruce-1").lastInsertRowid);
  const second=Number(add.run("Maple","maple-2").lastInsertRowid);
  const third=Number(add.run("Willow","willow-3").lastInsertRowid);
  const edit=(target:number,model:string)=>request("ais/"+target,{model});
  const role=(id:number|null)=>request("ais/roles",{role:"agents",id});
  w.ais.setRole("agents",first);w.ais.setRole("answers",third);
  const root=w.replyView().replyBinding;
  const a=w.makeAgent({name:"Orchard",role:"Draft seed labels"});
  w.tellAgent(a,"Draft a fictional label");
  assert.equal(w.agentBusy(a.id),true);
  assert.equal((await role(first)).status,200);
  assert.equal((await role(null)).status,423);
  assert.equal((await role(second)).status,423);
  assert.match(w.useAi("Maple","agents"),/queued or running/);
  assert.equal(w.ais.role("agents")?.id,first);
  assert.equal((await edit(first,"spruce-1")).status,200);
  assert.equal((await request("ais/"+first,{name:"Cedar"})).status,200);
  assert.equal((await edit(first,"spruce-7")).status,423);
  assert.equal(w.ais.get(first)?.name,"Cedar");
  assert.equal(w.ais.get(first)?.model,"spruce-1");
  assert.equal((await edit(second,"maple-4")).status,200);
  assert.equal(w.ais.get(second)?.model,"maple-4");
  assert.equal((await request("ais/roles",{role:"screen",id:second})).status,200);
  assert.ok(w.replyWhileBusy(a,"Stop"));
  w.agentAi(a,first);
  w.tellAgent(w.agents.byId(a.id)!,"New label");
  assert.equal(w.agentBusy(a.id),true);
  assert.equal((await role(second)).status,200);
  assert.equal(w.ais.role("agents")?.id,second);
  assert.equal((await edit(first,"spruce-8")).status,423);
  assert.ok(w.replyWhileBusy(a,"Stop"));
  assert.equal((await edit(first,"spruce-8")).status,200);
  assert.equal(w.replyView().replyBinding,root);
});

for(const change of ["none","stop","another request","model edit","remove and recreate","explicitly keep","failed run"] as const)
test("a future model change is bound to this one clean run: "+change,async t=>{
  const f=await local(),{w}=f;
  const a=w.makeAgent({name:"Orchard",role:"Draft sample messages"});
  const add=w.db.prepare("insert into ais(preset,name,url,model,key,ok) values('openrouter',?,'https://example.invalid/v1',?,'',1)");
  const first=Number(add.run("Spruce","spruce-1").lastInsertRowid);
  const next=()=>Number(add.run("Maple","maple-2").lastInsertRowid);
  const second=next();
  w.agentAi(a,first);
  let release!:()=>void;
  const gate=new Promise<void>(resolve=>release=resolve),seen:string[]=[];
  let calls=0;w.ais.fetcher=async()=>{calls++;throw Error("No providers")};
  const until=async(ok:()=>boolean)=>{
    for(let i=0;i<200&&!ok();i++)await new Promise(r=>setTimeout(r,15));
    assert.ok(ok());
  };
  t.after(async()=>{release();await until(()=>!w.agentBusy(a.id)&&!w.guards.has(a.id));await f.close();assert.equal(calls,0)});
  w.runAgent=async(_w:any,_row:any,o:any)=>{
    seen.push(o.ai?.model);
    await gate;
    if(change!=="failed run"&&!o.signal.aborted)o.onAnswer("Here is the label.");
    return {text:"",sessionId:"fixture",tokensIn:1,tokensOut:1,costUsd:0,ms:1,ok:change!=="failed run",rateLimited:false,model:"fixture",acted:false};
  };
  w.tellAgent(w.agents.byId(a.id)!,"Write a seed label");
  await until(()=>seen.length===1);
  assert.match(w.useAi("Maple",a.name),/only if this run finishes/);
  assert.equal(w.agents.byId(a.id)?.ai,first);
  if(change==="stop")assert.ok(w.replyWhileBusy(a,"Stop"));
  if(change==="model edit")w.ais.set(second,{model:"maple-4"});
  if(change==="remove and recreate"){w.ais.remove(second);assert.equal(next(),second)}
  if(change==="explicitly keep")w.agentAi(a,first);
  if(change==="another request")w.tellAgent(w.agents.byId(a.id)!,"Add a quantity line to the draft");
  release();await until(()=>!w.agentBusy(a.id)&&!w.guards.has(a.id));
  assert.equal(w.agents.byId(a.id)?.ai,change==="none"?second:first);
  assert.deepEqual(seen,change==="another request"?["spruce-1","spruce-1"]:["spruce-1"]);
  if(change==="none"){
    w.tellAgent(w.agents.byId(a.id)!,"What is the label?");
    await until(()=>!w.agentBusy(a.id));
    assert.deepEqual(seen,["spruce-1","maple-2"]);
  }
});

test("a removed agent connection cannot send earlier queued work after a restart, even if its SQL ID is reused",async t=>{
  let f=await local();
  const max=process.env.WINGMAN_PARALLEL;
  process.env.WINGMAN_PARALLEL="0";
  t.after(async()=>{await f.close();if(max===undefined)delete process.env.WINGMAN_PARALLEL;else process.env.WINGMAN_PARALLEL=max});
  const {w}=f;
  const add=(brain:typeof w,name:string)=>Number(brain.db.prepare("insert into ais(preset,name,url,model,key,ok) values('openrouter',?,'https://example.invalid/v1',?,'',1)").run(name,name+"-1").lastInsertRowid);
  const alternate=add(w,"Spruce"),old=add(w,"Maple");
  const a=w.makeAgent({name:"Orchard",role:"Draft labels"});
  w.agentAi(a,old);
  w.tellAgent(w.agents.byId(a.id)!,"Draft a seed label");
  const token="test-local-audit";
  const remove=async(auth:string)=>fetch("http://127.0.0.1:"+f.port+"/v1/ais/"+old,{method:"DELETE",headers:{authorization:"Bearer "+auth}});
  assert.equal((await remove("different-owner")).status,401);
  assert.ok(w.ais.get(old));assert.ok(w.agentBusy(a.id));
  const oldView=(await f.request("agents/orchard/model")).data;
  assert.equal((await remove(token)).status,200);
  assert.equal(w.ais.get(old),null);
  assert.equal(w.agents.byId(a.id)?.status,"paused");
  assert.equal(w.agentBusy(a.id),false);assert.equal(w.agents.hasNew(a.id),true);
  const dir=f.dataDir;
  assert.equal(f.starts(),0);await f.close();
  f=await local(dir);
  const current=f.w,read=()=>current.agents.byId(a.id)!;
  assert.equal(add(current,"Maple"),old);
  assert.equal(read().status,"paused");
  assert.equal(current.agentWorkerEligible(read()),false);
  assert.equal((await f.request("agents/orchard/model",{choice:old,binding:oldView.binding})).status,409);
  assert.equal((await f.request("agents/orchard",{paused:false})).status,409);
  current.pauseAgent(read(),false);
  current.startAgent(read(),"message");
  assert.equal(current.agentBusy(a.id),false);
  assert.equal(read().status,"paused");
  assert.equal(current.agents.hasNew(a.id),true);
  const view=(await f.request("agents/orchard/model")).data;
  assert.equal(view.reconnect,true);
  assert.equal((await f.request("agents/orchard/model",{choice:alternate,binding:view.binding})).status,200);
  assert.equal(read().ai,alternate);
  assert.equal(read().status,"paused");
  assert.equal(current.agentBusy(a.id),false);assert.equal(f.starts(),0);
  const attempts:string[]=[];
  current.runAgent=async(_w:any,_row:any,o:any)=>{
    attempts.push(o.ai?.model);o.onAnswer("Label prepared.");
    return {text:"",sessionId:"sample",tokensIn:1,tokensOut:1,costUsd:0,ms:1,ok:true,rateLimited:false,model:"fixture",acted:false};
  };
  process.env.WINGMAN_PARALLEL="1";
  const selected=(await f.request("agents/orchard/model")).data;
  assert.equal(selected.resumeReview,true);
  const resume=()=>f.request("agents/orchard/model",{resume:true,binding:selected.binding});
  assert.equal((await resume()).status,200);
  assert.equal((await resume()).status,409);
  for(let i=0;i<200&&current.agentBusy(a.id);i++)await new Promise(r=>setTimeout(r,15));
  assert.deepEqual(attempts,["Spruce-1"]);
  assert.equal(current.agents.hasNew(a.id),false);assert.equal(current.agentBusy(a.id),false);
});

test("connection removal during a worker stops late output and never replays an uncertain attempt on resume",async t=>{
  const f=await local(),{w}=f;
  const a=w.makeAgent({name:"Orchard",role:"Draft labels"});
  const add=w.db.prepare("insert into ais(preset,name,url,model,key,ok) values('openrouter',?,'https://example.invalid/v1',?,'',1)");
  const alt=Number(add.run("Spruce","spruce-1").lastInsertRowid),old=Number(add.run("Maple","maple-2").lastInsertRowid);
  w.agentAi(a,old);
  const jobs:string[]=[];
  let release!:()=>void;
  const held=new Promise<void>(resolve=>release=resolve);
  let active:AbortSignal|undefined;
  let consumed:string|null=null;
  w.runAgent=async(_w:any,_row:any,o:any)=>{
    active=o.signal;jobs.push(o.ai?.model);
    await held;
    consumed=o.more?.();
    o.onSession("late-session");o.onAnswer("Late fictional answer");
    return {text:"",sessionId:"late-session",tokensIn:1,tokensOut:1,costUsd:0,ms:1,ok:true,rateLimited:false,model:"fixture",acted:false};
  };
  const until=async(ok:()=>boolean)=>{
    for(let i=0;i<220&&!ok();i++)await new Promise(r=>setTimeout(r,15));
    assert.ok(ok());
  };
  t.after(async()=>{release();await until(()=>!w.guards.has(a.id));await f.close()});
  w.tellAgent(w.agents.byId(a.id)!,"Draft a fictional label");
  await until(()=>jobs.length===1);
  const deletion=await fetch("http://127.0.0.1:"+f.port+"/v1/ais/"+old,{method:"DELETE",headers:{authorization:"Bearer test-local-audit"}});
  release();await until(()=>!w.guards.has(a.id));
  const now=()=>w.agents.byId(a.id)!;
  const late=w.agents.messages(a.id).some(r=>r.text==="Late fictional answer");
  console.log("REMOVALACTIVE",{status:deletion.status,aborted:active?.aborted,late,session:now().session_id!==null,agent:now().status,unread:w.agents.hasNew(a.id)});
  assert.equal(deletion.status,200);assert.equal(active?.aborted,true);assert.equal(late,false);
  assert.equal(now().session_id,null);assert.equal(now().status,"paused");
  assert.equal(w.agents.hasNew(a.id),false);
  assert.equal(consumed,null);
  assert.equal(w.agents.messages(a.id).filter(r=>r.who==="owner").length,1);
  const view=(await f.request("agents/orchard/model")).data;
  assert.equal(view.reconnect,true);assert.equal(view.interrupted,true);
  assert.equal((await f.request("agents/orchard/model",{choice:alt,binding:view.binding})).status,200);
  const reviewed=(await f.request("agents/orchard/model")).data;
  assert.equal(reviewed.interrupted,true);
  assert.equal((await f.request("agents/orchard/model",{resume:true,binding:reviewed.binding})).status,200);
  await new Promise<void>(resolve=>setImmediate(resolve));
  assert.equal(w.agentBusy(a.id),false);assert.deepEqual(jobs,["maple-2"]);
});

test("disconnect in preparation retains the unsent text and leaves a different agent available",async t=>{
  const f=await local(),{w}=f;
  const a=w.makeAgent({name:"Orchard",role:"Draft notices"}),b=w.makeAgent({name:"Library",role:"List books"});
  const add=w.db.prepare("insert into ais(preset,name,url,model,key,ok) values('openrouter',?,'https://example.invalid/v1',?,'',1)");
  const alt=Number(add.run("Spruce","spruce-1").lastInsertRowid),old=Number(add.run("Maple","maple-2").lastInsertRowid);
  w.agentAi(a,old);w.agentAi(b,alt);
  let release!:()=>void,preparing=false;
  const gate=new Promise<void>(resolve=>release=resolve);
  const attempts:string[]=[];
  const until=async(ok:()=>boolean)=>{
    for(let i=0;i<250&&!ok();i++)await new Promise(r=>setTimeout(r,15));
    assert.ok(ok());
  };
  t.after(async()=>{release();await f.close()});
  w.sharpener=async()=>{preparing=true;await gate;return "SAME"};
  w.runAgent=async(_w:any,row:any,o:any)=>{
    attempts.push(row.name+" "+o.ai?.model);
    o.onAnswer("Here is the draft.");
    return {text:"",sessionId:"example",tokensIn:1,tokensOut:1,costUsd:0,ms:1,ok:true,rateLimited:false,model:"fixture",acted:false};
  };
  const words="Go through the whole list and draft a short notice for everybody that the library opens on Thursday at ten and the first five get a pack of bookmarks";
  w.tellAgent(w.agents.byId(a.id)!,words);
  await until(()=>preparing);
  const deletion=await fetch("http://127.0.0.1:"+f.port+"/v1/ais/"+old,{method:"DELETE",headers:{authorization:"Bearer test-local-audit"}});
  assert.equal(deletion.status,200);release();
  await until(()=>w.agents.hasNew(a.id));
  assert.deepEqual(attempts,[]);
  const read=()=>w.agents.byId(a.id)!;
  const path="agents/orchard",view=(await f.request(path+"/model")).data;
  assert.equal(view.reconnect,true);assert.equal(view.interrupted,false);
  assert.equal((await f.request(path,{ai:alt,name:"A stale edit",paused:false})).status,409);
  assert.equal((await f.request(path,{ai:alt})).status,423);
  assert.equal(read().name,"Orchard");assert.equal(read().status,"paused");
  assert.equal(w.agents.messages(a.id).filter(m=>m.text===words&&!m.taken).length,1);
  assert.equal(w.agentWorkerEligible(w.agents.byId(b.id)!),true);
  w.tellAgent(w.agents.byId(b.id)!,"List fictional books");
  await until(()=>!w.agentBusy(b.id));
  assert.deepEqual(attempts,["Library spruce-1"]);
  assert.equal((await f.request(path+"/model",{choice:alt,binding:view.binding})).status,200);
  const reviewed=(await f.request(path+"/model")).data;
  assert.equal((await f.request(path+"/model",{resume:true,binding:reviewed.binding})).status,200);
  await until(()=>!w.agentBusy(a.id));
  assert.deepEqual(attempts,["Library spruce-1","Orchard spruce-1"]);
  assert.equal(w.agents.hasNew(a.id),false);
});

test("when another device changes the replacement, Carry on must review the route a second time",async t=>{
  const f=await local(),{w,request}=f;
  const max=process.env.WINGMAN_PARALLEL;
  process.env.WINGMAN_PARALLEL="0";
  const wait=async()=>{for(let i=0;i<250&&w.guards.size;i++)await new Promise(r=>setTimeout(r,15))};
  t.after(async()=>{await wait();await f.close();if(max===undefined)delete process.env.WINGMAN_PARALLEL;else process.env.WINGMAN_PARALLEL=max});
  const a=w.makeAgent({name:"Orchard",role:"Draft labels"});
  const add=w.db.prepare("insert into ais(preset,name,url,model,key,ok) values('openrouter',?,'https://example.invalid/v1',?,'',1)");
  const alt=Number(add.run("Spruce","spruce-1").lastInsertRowid),old=Number(add.run("Maple","maple-2").lastInsertRowid);
  const starts:string[]=[];
  w.runAgent=async(_w:any,_row:any,o:any)=>{
    starts.push(o.ai?.model);o.onAnswer("Here is the draft label.");
    return {text:"",sessionId:"example",tokensIn:1,tokensOut:1,costUsd:0,ms:1,ok:true,rateLimited:false,model:"fixture",acted:false};
  };
  w.agentAi(a,old); w.tellAgent(w.agents.byId(a.id)!,"Draft a seed label");
  const path="agents/orchard/model";
  await fetch("http://127.0.0.1:"+f.port+"/v1/ais/"+old,{method:"DELETE",headers:{authorization:"Bearer test-local-audit"}});
  const disconnected=(await request(path)).data;
  const saved=await request(path,{binding:disconnected.binding,choice:alt});
  assert.equal(saved.status,200);
  assert.equal((await request("ais/"+alt,{model:"willow-4"})).status,200);
  process.env.WINGMAN_PARALLEL="1";
  const legacy=await request("agents/orchard",{paused:false});await wait();
  const stale=await request(path,{binding:saved.data.binding,resume:true});await wait();
  console.log("STALECARRY",JSON.stringify({legacy:legacy.status,stale:stale.status,starts}));
  assert.deepEqual(starts,[]);assert.equal(legacy.status,409);assert.equal(stale.status,409);
  assert.equal(w.agents.hasNew(a.id),true);
  const fresh=(await request(path)).data;
  const resume=()=>request(path,{binding:fresh.binding,resume:true});
  const results=await Promise.all([resume(),resume()]);await wait();
  assert.deepEqual(results.map(x=>x.status).sort(),[200,409]);
  assert.deepEqual(starts,["willow-4"]);
});

test("old device paths cannot act on a replaced account after a restart",async t=>{
  let f=await local();
  t.after(async()=>{await f.close()});
  let remote=0;
  const wire=()=>{
    f.w.ais.models=async()=>["sprout-1"];
    f.w.ais.chat=async()=>{remote++;throw new Error("No remote calls in this fixture")};
    f.w.ais.fetcher=async()=>{throw new Error("Only the local fixture is allowed")};
  };
  wire();
  const add=async(label:string)=>{
    const r=await f.request("ais",{preset:"openrouter",key:"synthetic-"+label+"-seed"});
    assert.equal(r.status,200);return Number(r.data.added);
  };
  const drop=async(id:number)=>fetch("http://127.0.0.1:"+f.port+"/v1/ais/"+id,{method:"DELETE",headers:{authorization:"Bearer test-local-audit"}});
  const a=await add("first"),old=await add("second");
  f.w.chooseReply(a);
  const {replyChoice:choice,replyBinding:binding}=f.w.replyView();
  const {name,model,preset}=f.w.ais.get(old)!;
  const oldReply={choice:old,previous:{choice,binding,target:{name,model,preset}}};
  assert.equal((await drop(old)).status,200);
  const root=f.dataDir;await f.close();
  f=await local(root);wire();
  const next=await add("replacement"),expected=f.w.ais.get(next)!;
  const path="ais/"+old;
  const list=(await f.request(path+"/models")).status;
  const testModel=(await f.request(path+"/test",{})).status;
  const reply=(await f.request("ais/reply",oldReply)).status;
  const pin=(await f.request("ais/roles",{role:"agents",id:old})).status;
  const save=(await f.request(path,{model:"fern-2"})).status;
  const removed=(await drop(old)).status;
  const verdict={old,next,list,testModel,reply,pin,save,removed,remote};
  console.log("OLDPATH",JSON.stringify(verdict));
  assert.deepEqual({list,testModel,reply,pin,save,removed,remote},
    {list:404,testModel:404,reply:409,pin:400,save:404,removed:404,remote:0});
  assert.notEqual(old,next);assert.deepEqual(f.w.ais.get(next),expected);
  assert.equal(f.w.ais.role("agents"),null);assert.equal(f.w.replyView().replyChoice,a);
  assert.equal((await f.request("ais/"+next,{model:"fern-2"})).status,200);
  assert.equal(f.w.ais.get(next)?.model,"fern-2");
  assert.equal((await f.request("ais/roles",{role:"agents",id:next})).status,200);
  assert.equal(f.w.ais.role("agents")?.id,next);assert.equal(f.starts(),0);
});

test("new connections do not recycle pre-upgrade ids or another simultaneous add",async t=>{
  const f=await local(),{w}=f;
  t.after(async()=>f.close());
  w.ais.models=async()=>["sprout-1"];
  w.db.prepare("insert into ais(id,preset,name,url,model,key) values(73,'openrouter','Workshop','https://example.invalid/v1','fern-2','')").run();
  w.ais.remove(73);
  const add=async(i:number)=>(await w.ais.add({preset:"openrouter",key:"synthetic-"+i})).id;
  const ids=await Promise.all(Array.from({length:75},(_,i)=>add(i)));
  assert.equal(new Set(ids).size,75);
  assert.ok(ids.every(id=>Number.isSafeInteger(id)&&id>73));
  const highest=Math.max(...ids);
  for(const id of ids.reverse())w.ais.remove(id);
  assert.ok(await add(77)>highest);
  assert.equal(w.ais.all().length,1);
});

test("bulk removal retires the highest connection number and rollback keeps the live account",async t=>{
  const f=await local(),{w}=f;
  t.after(async()=>f.close());
  w.ais.models=async()=>["sprout-1"];
  const add=async()=>(await w.ais.add({preset:"openrouter",key:"synthetic-bulk"})).id;
  await add();const old=await add();
  w.db.exec("savepoint preview; delete from ais; rollback to preview; release preview");
  assert.equal(w.ais.get(old)?.model,"sprout-1");
  assert.equal(w.db.prepare("select 1 from kv where k='ais:retired-through'").get(),undefined);
  w.db.exec("delete from ais");
  const fresh=await add();
  assert.ok(fresh>old);assert.equal(w.ais.get(old),null);
  assert.equal(w.ais.all().length,1);
});

for(const legacy of [false,true])
test("connection add keeps accepted work on the original route across restart, legacy "+legacy,async()=>{
  const previous=process.env.WINGMAN_PARALLEL;
  process.env.WINGMAN_PARALLEL="0";
  const first=await local();
  const ref="1bb84776-25dc-4e14-b3ae-e06bb1d160fd";
  const input={preset:"openrouter",key:"synthetic-model-check",...(legacy?{}:{addRef:ref})};
  let discoveries=0,agentId=0,jobId=0;
  try{
    try{
      const {w,request}=first;
      w.ais.models=async()=>{discoveries++;return ["meadow-3"]};
      const original=Number(w.db.prepare("insert into ais(preset,name,url,model,key,ok) values('kilo','Original','https://example.invalid/v1','spruce-1','',1)").run().lastInsertRowid);
      const a=w.makeAgent({name:"Orchard",role:"Draft seed labels"});
      agentId=a.id;
      const snapshot=w.agentModelView(a);
      const binding=w.replyBinding();
      w.tellAgent(a,"Write a sample label");
      assert.equal(w.agentBusy(a.id),true);
      jobId=w.queueList()[0]!.id;
      assert.ok(jobId>0);
      const denied=await request("ais",input,"wrong");
      assert.equal(denied.status,401);assert.equal(discoveries,0);
      const result=await request("ais",input);
      console.log("BUSYADD",JSON.stringify({legacy,status:result.status,count:w.ais.all().length,discoveries}));
      assert.equal(result.status,423);
      assert.doesNotMatch(JSON.stringify(result.data),/synthetic-model-check|Write a sample/);
      assert.equal(w.agentModelView(a).binding,snapshot.binding);
      assert.equal(w.replyBinding(),binding);
      assert.equal(w.ais.role("answers"),null);
      assert.deepEqual(w.ais.all().map(x=>x.id),[original]);
      assert.ok(w.agentBusy(a.id));assert.ok(w.agents.hasNew(a.id));
      assert.equal(discoveries,1);
    }finally{await first.close();assert.equal(first.starts(),0)}
    const second=await local(first.dataDir);
    try{
      const {w,request}=second;
      w.ais.models=async()=>{discoveries++;return ["meadow-3"]};
      const a=w.agents.byId(agentId)!;
      assert.ok(w.agentBusy(a.id));assert.ok(w.agents.hasNew(a.id));
      assert.equal(w.ais.all().length,1);
      assert.deepEqual(w.queueList().map(q=>[q.id,q.status]),[[jobId,"queued"]]);
      if(!legacy){
        const repeat=await request("ais",input);
        assert.equal(repeat.status,409);assert.equal(repeat.data.original,undefined);
        assert.equal(discoveries,1);
      }
      w.stopAgent(a);
      assert.equal(w.agentBusy(a.id),false);
      if(!legacy)assert.equal((await request("ais",input)).status,409);
      const again=await request("ais",{...input,addRef:"70feb2e2-4c04-4a69-86cc-bfe7b7cc6987"});
      assert.equal(again.status,200);
      assert.equal(w.ais.get(again.data.added)?.model,"meadow-3");
      assert.equal(w.ais.all().length,2);assert.equal(discoveries,2);
      assert.deepEqual(w.queueList().map(q=>[q.id,q.status,q.attempts]),[[jobId,"cancelled",0]]);
    }finally{await second.close();assert.equal(second.starts(),0)}
  }finally{
    if(previous===undefined)delete process.env.WINGMAN_PARALLEL;
    else process.env.WINGMAN_PARALLEL=previous;
  }
});

test("connection add cannot silently start a previously unserved request",async t=>{
  const f=await local(),{w,request}=f;
  const previous=process.env.WINGMAN_PARALLEL;
  process.env.WINGMAN_PARALLEL="0";
  t.after(async()=>{
    if(previous===undefined)delete process.env.WINGMAN_PARALLEL;
    else process.env.WINGMAN_PARALLEL=previous;
    await f.close();assert.equal(f.starts(),0);
  });
  const row=w.makeAgent({name:"Orchard",role:"Draft a model label"});
  w.tellAgent(row,"Draft a seed label");
  assert.ok(w.agentBusy(row.id));assert.equal(w.agentWorkerEligible(row),false);
  let discoveries=0;
  w.ais.models=async()=>{discoveries++;return ["meadow-3"]};
  const draft={preset:"openrouter",key:"synthetic-service-input",addRef:"5e39313e-c18f-4b65-b688-144d43b39d16"};
  const denied=await request("ais",draft);
  assert.equal(denied.status,423);assert.equal(w.ais.all().length,0);
  assert.ok(w.agentBusy(row.id));assert.ok(w.agents.hasNew(row.id));
  assert.equal((await request("ais",draft)).status,409);
  assert.equal(discoveries,1);
  w.stopAgent(row);
  const added=await request("ais",{...draft,addRef:"3ecf5dd7-e8d1-4ce4-8098-3bd3a532684b"});
  assert.equal(added.status,200);assert.equal(discoveries,2);
  assert.equal(w.agentWorkerEligible(row),true);
  assert.equal(w.agentBusy(row.id),false);assert.equal(w.agents.hasNew(row.id),false);
  assert.deepEqual(w.queueList().map(q=>q.status),["cancelled"]);
});
