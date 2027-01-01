import {test} from "node:test";
import assert from "node:assert/strict";
import {local} from "./audit-rig.ts";
import {COOKIE} from "../src/brain/doors.ts";

for(const when of ["same session","database reopened","identical instruction","two taps"] as const)
test("a delayed take-back never removes a later instruction / "+when,async()=>{
  let f=await local();
  const first="Draft a note about the garden.",next=when==="identical instruction"?first:"Compare the two pot sizes.";
  try{
    const a=f.w.agents.create({name:"Orchard",role:"Draft labels."});
    const door=f.w.doors.make("Phone");
    const take=async(id:number)=>{
      const origin="http://127.0.0.1:"+f.port;
      const res=await fetch(origin+"/v1/agents/"+a.slug+"/waiting/"+id,{method:"DELETE",
        headers:{origin,cookie:COOKIE+"="+door.key,"sec-fetch-site":"same-origin"}});
      const body=await res.json() as {text?:string};
      return {status:res.status,text:body.text};
    };
    const id=f.w.agents.say(a.id,"owner",first);
    const sent=await take(id);assert.deepEqual(sent,{status:200,text:first});
    if(when==="database reopened"){
      const path=f.dataDir;assert.equal(f.starts(),0);await f.close();f=await local(path);
    }
    const fresh=f.w.agents.say(a.id,"owner",next);
    const repeat=await Promise.all(Array.from({length:when==="two taps"?2:1},()=>take(id)));
    const saved=f.w.agents.messages(a.id);
    console.log("RECALL",JSON.stringify({when,reused:fresh===id,status:repeat.map(r=>r.status),owner:saved.length,visible:saved[0]?.text===next}));
    assert.ok(fresh>id);
    assert.ok(repeat.every(r=>r.status===409&&r.text===undefined));assert.equal(saved.length,1);
    assert.equal(saved[0]?.text,next);
    assert.deepEqual(await take(fresh),{status:200,text:next});
    assert.equal(f.starts(),0);
  }finally{await f.close()}
});
test("taking back an older row does not lower the watermark or touch a consumed row",async t=>{
  const f=await local();t.after(f.close);
  const {w}=f;
  const a=w.agents.create({name:"Orchard",role:"Draft labels."});
  const seen=w.agents.say(a.id,"owner","Already delivered.");w.agents.read(seen);
  const earlier=w.agents.say(a.id,"owner","Earlier.");
  const later=w.agents.say(a.id,"owner","Later.");
  assert.equal(w.agents.unsay(later,a.id),"Later.");
  assert.equal(w.agents.unsay(earlier,a.id),"Earlier.");
  const fresh=w.agents.say(a.id,"owner","New.");
  assert.equal(w.agents.unsay(seen,a.id),null);
  assert.equal(w.agents.unsay(earlier,a.id),null);
  assert.equal(w.agents.unsay(later,a.id),null);
  assert.ok(fresh>later);
  assert.deepEqual(w.agents.messages(a.id).map(m=>m.text),["Already delivered.","New."]);
  assert.equal(f.starts(),0);
});

test("an existing high message number survives upgrade and removal without storing the text",async t=>{
  const f=await local();t.after(f.close);
  const {w}=f;
  const a=w.agents.create({name:"Orchard",role:"Draft labels."});
  const b=w.agents.create({name:"Stream",role:"Draft project notes."});
  const text="Synthetic note A24.";
  w.db.prepare("insert into agent_msgs(id,agent,ts,who,text,taken,seen) values(709,?,?,'owner',?,0,1)").run(a.id,Date.now(),text);
  assert.equal(w.agents.unsay(709,b.id),null);
  assert.equal(w.agents.unsay(709,a.id),text);
  assert.equal(w.agents.messages(a.id).length,0);
  assert.equal(w.db.prepare("select count(*) n from kv where instr(v,?)>0").get(text)?.n,0);
  const fresh=w.agents.say(b.id,"owner","Check the garden.");
  assert.ok(fresh>709);assert.equal(w.agents.unsay(709,b.id),null);
  assert.equal(w.agents.take(b.id),"Check the garden.");
  assert.equal(f.starts(),0);
});

test("forgetting a synthetic agent keeps a reused name separate from old device controls",async t=>{
  const f=await local();t.after(f.close);
  const {w}=f;
  const a=w.agents.create({name:"Orchard",role:"Draft labels."});
  const old=w.agents.say(a.id,"owner","Remove this example.");
  w.agents.remove(a.id);w.forgetAgent(a.id,a.slug);
  const next=w.agents.create({name:"Orchard",role:"Draft fresh notes."});
  assert.equal(next.slug,a.slug);assert.notEqual(next.id,a.id);
  const fresh=w.agents.say(next.id,"owner","Check the garden.");
  assert.equal(w.agents.unsay(old,next.id),null);
  assert.ok(fresh>old);assert.equal(w.agents.take(next.id),"Check the garden.");
  assert.equal(f.starts(),0);
});
