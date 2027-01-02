import {test,type TestContext} from "node:test";
import assert from "node:assert/strict";
import {request} from "node:http";
import {once} from "node:events";
import {COOKIE} from "../src/brain/doors.ts";
import {local} from "./audit-rig.ts";

async function session(t:TestContext){
  const f=await local(),w=f.w;
  const a=w.makeAgent({name:"Orchard",role:"Draft planting notes"});
  const base="http://127.0.0.1:"+f.port,path="/v1/agents/orchard";
  const phone=w.doors.make("Phone"),tablet=w.doors.make("Tablet");
  const headers=(device=phone)=>({cookie:COOKIE+"="+device.key,origin:base,"sec-fetch-site":"same-origin","content-type":"application/json"});
  const call=async (url:string,method:string,body?:object,device=phone)=>{
    const response=await fetch(base+path+url,{method,headers:headers(device),body:body?JSON.stringify(body):undefined});
    return {status:response.status,data:await response.json() as any};
  };
  const patch=(id:string,fields:object,device=phone)=>call("/routines/"+id,"PATCH",fields,device);
  const routine={title:"Seeds",task:"Compare seed prices",schedule:"weekly mon 09:30",timezone:"Europe/Paris"};
  w.routines.add(a,routine);
  const proposal=async (id="m1",device=phone)=>{
    const view=(await call("","GET",undefined,device)).data;
    const item=view.routines.find((r:any)=>r.id===id);
    assert.equal(view.routineEdit,1);assert.match(item.edit,/^[0-9a-f]{64}$/);
    return {edit:{to:view.chat.to,revision:item.edit,fields:{title:"Tray notes",task:"Compare tray sizes"}}};
  };
  const state=()=>({routines:w.routines.list(a),timers:w.db.prepare("select id,active,schedule,spec,next_at from jobs where kind='agent' order by id").all(),
    queue:w.queueList(),messages:w.agents.messages(a.id),events:w.whens.list()});
  t.after(async()=>{assert.equal(w.queueList().length,0);assert.equal(w.agents.messages(a.id).length,0);assert.equal(f.starts(),0);await f.close()});
  return {f,w,a,patch,phone,tablet,headers,proposal,state,routine,base,path};
}

test("routine revision belongs to one pairing and one saved clock",async t=>{
  const {w,a,patch,proposal,state,tablet}=await session(t);
  const edit=await proposal(),old=state();
  assert.equal((await patch("m1",edit,tablet)).status,409);
  assert.deepEqual(state(),old);
  const first=await patch("m1",edit);
  assert.equal(first.status,200);assert.equal(first.data.routine.task,edit.edit.fields.task);
  assert.equal(first.data.routine.timezone,"Europe/Paris");assert.notEqual(first.data.routine.edit,edit.edit.revision);
  const changed=state();assert.deepEqual(changed.timers.map(x=>x.next_at),old.timers.map(x=>x.next_at));
  assert.equal((await patch("m1",edit)).status,409);
  assert.deepEqual(state(),changed);
  const current=await proposal("m1",tablet);
  assert.equal((await patch("m1",{title:"October"})).status,200);
  assert.equal((await patch("m1",current,tablet)).status,409);
  assert.equal(w.routines.get(a,"m1").title,"October");
});

test("routine revision rejects a replacement at the same alias, paused replacements and stop",async t=>{
  const {w,a,patch,proposal,state,routine}=await session(t);
  for(const mode of ["replace","pause","paused replacement","stop"]){
    const payload=await proposal();
    if(mode==="stop") w.stopAgent(a);
    else {
      if(mode!=="pause"){w.routines.remove(a,"m1");w.routines.add(a,routine);}
      if(mode!=="replace")w.routines.change(a,"m1",{on:false});
    }
    const before=state();
    assert.equal((await patch("m1",payload)).status,409,mode);
    assert.deepEqual(state(),before);
  }
  const result=await patch("m1",await proposal());
  assert.equal(result.status,200);assert.equal(result.data.routine.on,false);
});

test("routine revision reads the latest target after a partially delivered edit",async t=>{
  const {a,w,f,proposal,state,base,path,headers,phone}=await session(t);
  for(const reason of ["other edit","unpaired"]){
    const payload=await proposal();
    const bytes=Buffer.from(JSON.stringify(payload));
    const begun=new Promise<void>(resolve=>f.server.once("request",r=>r.once("readable",()=>resolve())));
    const req=request(base+path+"/routines/m1",{method:"PATCH",headers:{...headers(),"content-length":bytes.length}});
    const response=once(req,"response");req.write(bytes.subarray(0,-1));await begun;
    if(reason==="other edit")w.routines.change(a,"m1",{title:"Late change"});
    else w.doors.close(0,phone.door.id);
    const before=state();req.end(bytes.subarray(-1));
    const [r]=await response;r.resume();
    assert.equal(r.statusCode,reason==="other edit"?409:403);
    assert.deepEqual(state(),before);
  }
});

test("routine revision cannot smuggle a toggle or apply a title to the wrong trigger",async t=>{
  const {w,a,proposal,patch,state}=await session(t);
  const before=await proposal(),frozen=state();
  for(const bad of [{edit:before.edit,on:true},{edit:{...before.edit,fields:{...before.edit.fields,on:false}}},
      {edit:{...before.edit,fields:{title:"x",task:" "}}},{edit:{...before.edit,fields:{...before.edit.fields,task:"Draft a note, actually never mind"}}}]){
    assert.equal((await patch("m1",bad)).status,400);assert.deepEqual(state(),frozen);
  }
  const second=w.routines.add(a,{task:"Make a list",schedule:"daily 11:00"});
  assert.equal((await patch(second.id,before)).status,409);
  assert.equal((await patch(second.id,await proposal(second.id))).status,200);
  w.makeAgent({name:"Garden",role:"Draft orders"});
  const id="w"+w.whens.add({title:"Garden",on:{kind:"agent",agent:"Garden"},agent:a.slug,then:"Review orders",once:false}).id;
  const next=await proposal(id);
  const stored=state();
  assert.equal((await patch(id,{edit:{...next.edit,fields:{...next.edit.fields,schedule:"daily 10:00"}}})).status,400);
  assert.deepEqual(state(),stored);
  assert.equal((await patch(id,next)).status,200);
  assert.equal(w.routines.get(a,id).task,next.edit.fields.task);
});

test("routine revision sees the acceptance of a missed time without issuing a run",async t=>{
  const {w,a,patch,proposal,state}=await session(t);
  const when=Date.now();
  const save=(accepted:number)=>w.db.prepare("update jobs set spec=json_set(spec,'$.missed',json(?)) where kind='agent' and active=1")
    .run(JSON.stringify({at:when,reason:"paused",accepted}));
  save(0);const old=await proposal();
  save(1);const before=state();
  assert.equal(w.routines.get(a,"m1").recovery?.accepted,true);
  assert.equal((await patch("m1",old)).status,409);
  assert.deepEqual(state(),before);
  const titleOnly=await proposal();titleOnly.edit.fields.task="Compare seed prices";
  const saved=await patch("m1",titleOnly);
  assert.equal(saved.status,200);assert.equal(saved.data.routine.recovery.accepted,true);
});

test("routine revision envelope is unambiguous even for a previously loaded page",async t=>{
  const {patch,state}=await session(t);
  const before=state();
  const result=await patch("m1",{edit:{revision:"a".repeat(64),to:"b".repeat(64),fields:{title:"Changed",task:"A different request"}}});
  assert.ok([400,409].includes(result.status));assert.deepEqual(state(),before);
  console.log("UNKNOWN",result.status);
});

test("routine revision leaves no partial change when saving the title fails after rescheduling",async t=>{
  const {w,a,proposal,patch,state}=await session(t);
  const draft=await proposal();
  const candidate={edit:{...draft.edit,fields:{...draft.edit.fields,schedule:"daily 16:00"}}};
  const before=state();
  // Throw on the last field write, after the clock and task have changed.
  // TEMP isolates the fault to this fixture's fresh SQLite connection.
  w.db.exec("create temp trigger reject_title before insert on kv when new.k='agent:title:"+a.id+"' begin select raise(abort,'synthetic failure'); end");
  const response=await patch("m1",candidate);
  assert.equal(response.status,400);assert.match(response.data.error,/synthetic failure/);
  const current=w.routines.get(a,"m1");
  console.log("STORAGE",response.status,current.task,current.schedule,current.title);
  assert.deepEqual(state(),before);
  w.db.exec("drop trigger reject_title");
  const saved=await patch("m1",candidate);
  assert.equal(saved.status,200);assert.equal(saved.data.routine.schedule,"daily 16:00");
  assert.equal(saved.data.routine.title,draft.edit.fields.title);
  assert.equal(saved.data.routine.task,draft.edit.fields.task);
  assert.equal(w.routines.list(a).length,1);
});

async function loopFixture(t:TestContext,once=false){
  const f=await session(t),{a,w}=f;
  const b=w.makeAgent({name:"Seed",role:"Count."});
  const c=w.makeAgent({name:"Check",role:"Report."});
  const d=w.makeAgent({name:"Spare",role:"Review."});
  const add=(from:string,to:string,then:string,once=false)=>w.whens.add({title:to+" review",agent:to,on:{kind:"agent",agent:from},then,once});
  const first=add(a.slug,b.slug,"Count"),second=add(b.slug,c.slug,"Report");
  const blank=add(c.slug,a.slug,"",once);
  const recipients:string[]=[];
  w.tellAgent=next=>{recipients.push(next.slug)};
  const finish=(slug:string)=>w.whens.agent(slug,"The count was two.");
  return {...f,b,c,d,add,first,second,blank,recipients,finish,id:"w"+blank.id};
}

test("routine handoff edit rejects a recurring cycle through the earlier client too",async t=>{
  const {patch,state,id}=await loopFixture(t);
  const before=state(),result=await patch(id,{title:"Start again",task:"Update the list"});
  assert.equal(result.status,400);assert.match(result.data.error,/loop/);
  assert.deepEqual(state(),before);
});

test("routine handoff edit can pause and revise together but cannot wake the paused loop",async t=>{
  const {w,blank,patch,id,state}=await loopFixture(t);
  assert.equal((await patch(id,{task:"Check the new count",on:false})).status,200);
  const rule=w.whens.get(blank.id)!;
  assert.equal(rule.on,false);assert.equal(rule.spec.then,"Check the new count");
  const before=state();
  assert.equal((await patch(id,{task:"Different version",on:true})).status,400);
  assert.deepEqual(state(),before);
  assert.throws(()=>w.whens.set(blank.id,true),/loop/);
});

test("routine handoff edit permits a single-use return while preserving the recurring steps",async t=>{
  const {a,b,c,blank,patch,proposal,recipients,finish,w,id}=await loopFixture(t,true);
  assert.equal((await patch(id,await proposal(id))).status,200);
  finish(a.slug);finish(b.slug);finish(c.slug);finish(c.slug);
  assert.deepEqual(recipients,[b.slug,c.slug,a.slug]);
  assert.equal(w.whens.get(blank.id)?.on,false);assert.equal(w.whens.get(blank.id)?.fired,1);
});

test("routine handoff edit holds saved legacy loops before handoff and keeps unrelated work available",async t=>{
  const {a,b,c,d,add,w,blank,patch,id,finish,recipients,first}=await loopFixture(t);
  // Prior clients could store a task on an active notification, bypassing
  // the checks used on creation. Seed only this fixture's throwaway row.
  w.db.prepare("update whens set spec=json_set(spec,'$.then','Review again') where id=?").run(blank.id);
  add(c.slug,d.slug,"Check a separate item");
  const before=w.whens.get(blank.id)!;
  finish(c.slug);finish(c.slug);
  console.log("EXISTING",JSON.stringify({recipients,fired:w.whens.get(blank.id)?.fired}));
  assert.deepEqual(recipients,[d.slug,d.slug]);
  assert.deepEqual(w.whens.get(blank.id),before);
  assert.equal(w.notices.list().filter(row=>/loop/i.test(row.body)).length,1);
  assert.equal((await patch(id,{on:false})).status,200);
  finish(a.slug);assert.equal(recipients.at(-1),b.slug);
  assert.equal(w.whens.get(first.id)?.fired,1);
});

function removal(p:{edit:{revision:string,to:string}}){
  return {remove:{revision:p.edit.revision,to:p.edit.to,confirmed:true}};
}
test("routine removal cannot affect a different phone, target or refreshed copy",async t=>{
  const {w,a,tablet,state,patch,proposal,routine}=await session(t);
  const old=removal(await proposal());
  const second=w.routines.add(a,{task:"Check planting area",schedule:"daily 15:00"});
  const before=state();
  assert.equal((await patch("m1",old,tablet)).status,409);
  assert.equal((await patch(second.id,old)).status,409);
  for(const bad of [{...old,on:false},{remove:{...old.remove,confirmed:false}},{remove:{to:old.remove.to}},
                   {remove:{...old.remove,title:"leave this alone"}},{...old,edit:(await proposal()).edit}]){
    assert.equal((await patch("m1",bad)).status,400);
  }
  assert.deepEqual(state(),before);
  const first=await patch("m1",old);
  assert.equal(first.status,200);
  assert.deepEqual(first.data,{removed:"m1",revision:old.remove.revision});
  assert.deepEqual(w.routines.list(a).map(r=>r.id),[second.id]);
  assert.equal((await patch("m1",old)).status,409);
  assert.equal(w.routines.add(a,routine).id,"m1"); // same visible words and alias
  const newState=state();assert.notEqual((await proposal()).edit.revision,old.remove.revision);
  assert.equal((await patch("m1",old)).status,409);assert.deepEqual(state(),newState);
  assert.equal((await patch(second.id,removal(await proposal(second.id)))).status,200);
  assert.deepEqual(w.routines.list(a).map(r=>r.id),["m1"]);
});

test("routine removal must see the latest paused and event rows",async t=>{
  const {w,a,state,patch,proposal,routine}=await session(t);
  w.routines.change(a,"m1",{on:false});
  const stale=removal(await proposal());
  w.routines.remove(a,"m1");w.routines.add(a,routine);w.routines.change(a,"m1",{on:false});
  const before=state();assert.equal((await patch("m1",stale)).status,409);assert.deepEqual(state(),before);
  assert.equal((await patch("m1",removal(await proposal()))).status,200);
  w.makeAgent({name:"Scout",role:"Review plants"});
  const id="w"+w.whens.add({title:"Scout",on:{kind:"agent",agent:"Scout"},agent:a.slug,then:"Copy the count",once:false}).id;
  const earlier=removal(await proposal(id));
  w.routines.change(a,id,{task:"Review quantities"});
  const saved=state();assert.equal((await patch(id,earlier)).status,409);assert.deepEqual(state(),saved);
  assert.equal((await patch(id,removal(await proposal(id)))).status,200);
  assert.deepEqual(w.routines.list(a),[]);
});

test("routine removal rolls back on storage failure even for an older client",async t=>{
  const {w,a,path,base,headers,state,patch,proposal}=await session(t);
  const target=removal(await proposal());
  const before=state();
  w.db.exec("create trigger freeze_title before delete on kv when old.k='agent:title:"+a.id+"' begin select raise(abort,'synthetic write fault'); end;");
  const status=(await fetch(base+path+"/routines/m1",{method:"DELETE",headers:headers()})).status;
  console.log("LEGACY REMOVE",status,JSON.stringify({count:w.routines.list(a).length,kept:before.routines.length}));
  assert.equal(status,400);assert.deepEqual(state(),before);
  assert.equal((await patch("m1",target)).status,400);assert.deepEqual(state(),before);
  w.db.exec("drop trigger freeze_title");
  assert.equal((await patch("m1",target)).status,200);assert.deepEqual(w.routines.list(a),[]);
});

test("routine removal checks pairing and competing changes at the final byte",async t=>{
  const {a,w,f,proposal,state,base,path,headers,phone}=await session(t);
  for(const cause of ["changed","unpaired"]){
    const bytes=Buffer.from(JSON.stringify(removal(await proposal())));
    const begun=new Promise<void>(resolve=>f.server.once("request",r=>r.once("readable",()=>resolve())));
    const req=request(base+path+"/routines/m1",{method:"PATCH",headers:{...headers(),"content-length":bytes.length}});
    const response=once(req,"response");req.write(bytes.subarray(0,-1));await begun;
    if(cause==="changed")w.routines.change(a,"m1",{title:"Revised"});
    else w.doors.close(0,phone.door.id);
    const frozen=state();req.end(bytes.subarray(-1));
    const [r]=await response;r.resume();
    assert.equal(r.statusCode,cause==="changed"?409:403);assert.deepEqual(state(),frozen);
  }
});

async function switches(t: TestContext) {
  const s=await session(t);
  const {a,w}=s;
  const timer=w.routines.add(a,{title:"Citrus",task:"Count oranges",schedule:"weekly tue 11:00",timezone:"Europe/Paris"});
  w.makeAgent({name:"Scout",role:"List trees"});
  const event="w"+w.whens.add({title:"Scout report",on:{kind:"agent",agent:"Scout"},agent:a.slug,then:"Draft a tree inventory",once:false}).id;
  const binding=async (id:string,on:boolean)=>{
    const {edit}=await s.proposal(id);
    return {toggle:{to:edit.to,revision:edit.revision,on}};
  };
  return {...s,timer:timer.id,event,binding};
}

for(const type of ["timer","event"] as const){
  test("the displayed "+type+" revision expires even when a second device switches off then on",async t=>{
    const s=await switches(t),id=s[type];
    const old=await s.binding(id,false);
    // Legacy device cannot send the version. Its changes must still
    // invalidate the newer browser's stale copy of the original state.
    for(const on of [false,true]){
      const response=type==="timer"?await s.patch(id,{on},s.tablet):
        await fetch(s.base+"/v1/whens/"+id.slice(1),{headers:s.headers(s.tablet),method:"POST",body:JSON.stringify({on})});
      assert.equal(response.status,200);
      assert.equal(s.w.routines.get(s.a,id).on,on);
    }
    const next=await s.binding(id,false);
    console.log("REUSEDVERSION",JSON.stringify({type,same:old.toggle.revision===next.toggle.revision}));
    assert.notEqual(old.toggle.revision,next.toggle.revision);
    const intact=s.state();
    assert.equal((await s.patch(id,old)).status,409);
    assert.deepEqual(s.state(),intact);
  });
}

test("a switch in Automations matches the exact paired agent row and receives an exact receipt",async t=>{
  const {base,path,headers,patch,binding,timer,event,a,w,state,tablet}=await switches(t);
  const flows=await fetch(base+"/v1/flows",{headers:headers()});
  const agent=await fetch(base+path,{headers:headers()}).then(r=>r.json() as Promise<any>);
  const view=await flows.json() as any;
  assert.equal(agent.routineSwitch,1);
  assert.equal(flows.headers.get("cache-control"),"no-store");
  for(const id of ["m1",timer,event]){
    const row=view.others.find((o:any)=>o.key===(id===event?id:a.slug+":"+id));
    const initial=await binding(id,false);
    const {revision,to}=initial.toggle;
    assert.deepEqual(row.switch,{id,revision,to});
    assert.equal(row.agent,a.slug);
    const before=state();
    assert.equal((await patch(id,initial,tablet)).status,409);
    assert.equal((await patch(id,{toggle:{...initial.toggle,on:true}})).status,409);
    for(const bad of [{...initial,on:false},{toggle:{...initial.toggle,on:0}},{toggle:{revision,on:false}},{toggle:{...initial.toggle,task:"Another job"}}]){
      assert.equal((await patch(id,bad)).status,400);
    }
    assert.deepEqual(state(),before);
    const item=w.routines.get(a,id);
    for(const on of [false,true]){
      const body=await binding(id,on);
      const result=await patch(id,body);
      assert.equal(result.status,200);
      assert.deepEqual(result.data.changed,{id,...body.toggle});
      assert.equal(result.data.routine.on,on);
      assert.equal(w.routines.get(a,id).on,on);
      assert.equal(w.routines.get(a,id).task,item.task);
      const intact=state();
      assert.equal((await patch(id,body)).status,409);
      assert.deepEqual(state(),intact);
    }
    const settled=state();
    assert.equal((await patch(id,initial)).status,409);
    assert.deepEqual(state(),settled);
  }
});

test("a replaced or removed primary clock never inherits a delayed pause",async t=>{
  const {patch,state,w,a,routine,binding,timer}=await switches(t);
  const stale=await binding("m1",false);
  w.routines.remove(a,"m1");
  w.routines.add(a,routine);
  const intact=state();
  for(const id of ["m1",timer,"t987654"]){
    assert.equal((await patch(id,stale)).status,409);
    assert.deepEqual(state(),intact);
  }
});

test("an in-flight resume cannot outlive Stop, an instruction change, or unpairing",async t=>{
  const {w,a,f,base,path,headers,phone,state,timer,binding}=await switches(t);
  w.routines.change(a,timer,{on:false});
  for(const reason of ["stop","change","disconnect"]){
    const body=Buffer.from(JSON.stringify(await binding(timer,true)));
    const held=new Promise<void>(resolve=>f.server.once("request",req=>req.once("readable",()=>resolve())));
    const req=request(base+path+"/routines/"+timer,{method:"PATCH",headers:{...headers(),"content-length":body.length}});
    const response=once(req,"response");
    req.write(body.subarray(0,-1));await held;
    if(reason==="stop")w.stopAgent(a);
    if(reason==="change")w.routines.change(a,timer,{task:"Draft citrus labels"});
    if(reason==="disconnect")w.doors.close(0,phone.door.id);
    const before=state();
    req.end(body.subarray(-1));
    const [r]=await response;r.resume();
    assert.equal(r.statusCode,reason==="disconnect"?403:409,reason);
    assert.deepEqual(state(),before);
    assert.equal(w.routines.get(a,timer).on,false);
  }
});

test("failure to record the new version leaves a switch unapplied",async t=>{
  const {w,a,patch,state,timer,event,binding}=await switches(t);
  w.db.exec("create trigger reject_version before insert on kv when new.k like 'routine-version:%' begin select raise(abort,'unavailable'); end");
  for(const id of [timer,event]){
    const proposed=await binding(id,false),before=state();
    assert.equal((await patch(id,proposed)).status,400);
    assert.deepEqual(state(),before);
    assert.deepEqual(await binding(id,false),proposed);
    assert.equal(w.routines.get(a,id).on,true);
  }
});
