import { test } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { WarmSession } from "../src/brain/agent.ts";
import { local } from "./audit-rig.ts";

type Rig = Awaited<ReturnType<typeof local>>;
const question = "Why is the sky blue?";
function seed({w}:Rig) {
  const insert=w.db.prepare("insert into ais(preset,name,url,model,key,ok) values('openai','Orchard','https://example.invalid/v1',?,'',1)");
  const first=Number(insert.run("plum").lastInsertRowid),second=Number(insert.run("pear").lastInsertRowid);
  w.chooseReply(first);
  return {first,second};
}
function trap({w}:Rig) {
  const calls:string[]=[];
  w.ais.fetcher=async()=>{throw Error("Offline test")};
  w.ais.chat=async a=>{calls.push(a.model);return {text:"Blue light scatters.",model:a.model,input:3,output:5} as any};
  w.chatgpt.ask=async()=>{calls.push("codex");return "Synthetic answer."};
  w.chatgpt.account=async(action="status")=>({connected:action!=="logout"});
  return calls;
}
async function signIn(f:Rig,auto=false) {
  const {request,w}=f;
  if(auto) w.chooseReply("auto");
  const chosen=auto ? await request("assistant",{use:true}):await request("ais/reply",{choice:"chatgpt"});
  assert.equal(chosen.status,200);assert.equal(w.settings().active,true);
}
const rows=({w}:Rig)=>w.db.prepare("select count(*) n from tasks").get()!.n;
for (const auto of [false,true]) test("only an explicit reply choice after ChatGPT logout can use another service, dormant Auto "+auto,async()=>{
  let f=await local();
  try{
    const {first,second}=seed(f);
    const before=trap(f);
    await signIn(f,auto);
    const stale=f.w.replySummary();
    assert.equal((await f.request("codex/logout",{})).status,200);
    const observed=f.w.replySummary(),dir=f.dataDir;
    await f.close();f=await local(dir);
    const {w,request}=f, calls=trap(f);
    const view=(await request("ais")).data, replyBinding=view.replyBinding;
    assert.equal(observed.replyBinding,replyBinding);
    assert.equal(w.ais.role("answers")?.id,first);assert.equal(w.auto.on,auto);
    assert.equal(w.ais.view().list.length,2);
    assert.equal((await request("ais/reply",{choice:"server",previous:{choice:stale.replyChoice,binding:stale.replyBinding}})).status,409);
    const attempts:[string,object][]=[
      ["say?json=1",{}],["say-bound?json=1",{replyBinding,source:"voice"}],
      ["work/say?json=1",{replyBinding}],["shortcut/say?json=1",{source:"shortcut",ack:true}],
      ["say",{ack:true}]
    ];
    const result=[];
    for(const [path,rest] of attempts) {
      const r=await request(path,{ref:randomUUID(),text:question,...rest});
      result.push([r.status,r.data.beforeDispatch]);
    }
    console.log("SIGNEDOUT",JSON.stringify({auto,choice:view.replyChoice,result,before,calls,starts:f.starts(),rows:rows(f)}));
    assert.equal(view.replyChoice,"removed");assert.equal(view.pendingReplyChoice,true);
    assert.equal(view.replyReady,false);
    assert.deepEqual(result,attempts.map(()=>[409,"model"]));
    assert.deepEqual(before,[]);assert.deepEqual(calls,[]);assert.equal(f.starts(),0);assert.equal(rows(f),0);
    assert.equal((await request("say?json=1",{text:"status",ref:randomUUID()})).status,200);
    assert.equal((await request("assistant",{use:false})).status,200);
    assert.equal((await request("codex/status")).data.connected,true);
    assert.equal(w.settings().active,false);assert.equal(w.settings().use,false);
    assert.equal(w.replyBinding(),replyBinding);
    const pick=await request("ais/reply",{choice:second,previous:{choice:view.replyChoice,binding:replyBinding,
      target:{name:"Orchard",model:"pear",preset:"openai"}}});
    assert.equal(pick.status,200);assert.deepEqual(calls,[]);
    const ref=randomUUID(),body={ref,text:question,source:"voice",replyBinding:pick.data.replyBinding};
    for(let i=0;i<2;i++)assert.equal((await request("say-bound?json=1",body)).data.ok,true);
    assert.deepEqual(calls,["pear"]);
  }finally{await f.close()}
});
for (const phase of ["logout","missing","removed","setup","ready"] as const)
test("an in-app voice turn with a saved second provider respects "+phase,async()=>{
  const f=await local();
  try{
    const {w,request}=f,{first,second}=seed(f),calls=trap(f);
    if(phase==="removed")w.removeConnection(first);
    else if(phase==="setup"){
      w.ais.setRole("answers",null);
      w.ais.models=async()=>["lime"];
      w.ais.remove(first);w.ais.remove(second);
      assert.equal((await request("ais",{preset:"openrouter",key:"synthetic-only",addRef:randomUUID()})).status,200);
    } else {
      await signIn(f);
      if(phase==="logout")await request("codex/logout",{});
      if(phase==="missing"){
        w.chatgpt.account=async()=>({connected:false});
        await request("codex/status");
      }
    }
    const available=(await request("calls/status")).data.voice;
    const r=await request("calls/answer",{text:question,prior:"Earlier voice turn"});
    console.log("CALLROUTE",JSON.stringify({phase,available,status:r.status,calls}));
    const active=phase==="ready";
    assert.equal(available,active);
    assert.equal(r.status,active?200:409);
    assert.deepEqual(calls,active?["codex"]:[]);
    if(!active)assert.match(r.data.error,/choose|reconnect/i);
  }finally{await f.close()}
});
for(const event of ["another choice","logout failed","no selection"] as const)
test("sign-out in progress and "+event,async()=>{
  const f=await local();
  let release!:()=>void;
  const gate=new Promise<void>(resolve=>release=resolve);
  try{
    const {w,request}=f,{first,second}=seed(f),calls=trap(f);
    if(event!=="no selection")await signIn(f);
    let begin!:()=>void;const began=new Promise<void>(resolve=>begin=resolve);
    w.chatgpt.account=async action=>{
      assert.equal(action,"logout");begin();await gate;
      if(event==="logout failed")throw Error("Offline");
      return {connected:false};
    };
    const result=w.gptAccount("logout").then(()=>true,()=>false);
    await began;
    const interim=w.replySummary();
    const during=await request("calls/answer",{text:question,prior:""});
    if(event==="another choice")assert.equal((await request("ais/reply",{choice:second})).status,200);
    release();
    assert.equal(await result,event!=="logout failed");
    const final=w.replySummary();
    console.log("LOGOUTRACE",JSON.stringify({event,interim:interim.replyChoice,final:final.replyChoice,calls,status:during.status}));
    const unrelated=event==="no selection";
    assert.equal(interim.replyChoice,unrelated?first:"removed");
    assert.equal(during.status,unrelated?200:409);
    assert.equal(final.replyChoice,event==="another choice"?second:unrelated?first:"removed");
    assert.deepEqual(calls,unrelated?["plum"]:[]);
  }finally{release();await f.close()}
});

test("a disconnected selected account blocks unbound chat without disabling explicit stop",async()=>{
  const f=await local();
  try{
    seed(f);
    const {w,request}=f,calls=trap(f);
    await signIn(f);
    w.chatgpt.account=async()=>({connected:false});
    await request("codex/status");
    const states=[];
    for(const [path,body] of [["say?json=1",{}],["say",{ack:true}]] as const){
      const r=await request(path,{ref:randomUUID(),text:question,...body});
      states.push([r.status,r.data.beforeDispatch]);
    }
    console.log("OFFLINEUNBOUND",JSON.stringify({states,calls,rows:rows(f)}));
    assert.deepEqual(states,[[409,"model"],[409,"model"]]);assert.deepEqual(calls,[]);
    assert.equal(rows(f),0);
    assert.equal((await request("work/stop-all?json=1",{ref:randomUUID(),text:"stop everything"})).status,200);
    assert.equal(w.paused,true);
  }finally{await f.close()}
});
test("after explicit sign-out a new sign-in alone cannot restore the old route",async()=>{
  const f=await local();
  try{
    const {w,request}=f;seed(f);const calls=trap(f);
    await signIn(f);
    await request("codex/logout",{});
    const first=w.replySummary();
    assert.equal((await request("codex/verify",{})).data.connected,true);
    assert.equal(w.settings().active,false);
    assert.equal(w.replySummary().replyChoice,"removed");
    await signIn(f);
    assert.equal((await request("calls/answer",{text:question,prior:""})).data.answer,"Synthetic answer.");
    assert.deepEqual(calls,["codex"]);
    await request("codex/logout",{});
    const next=w.replySummary();
    assert.notEqual(next.replyBinding,first.replyBinding);
    assert.equal((await request("ais/reply",{choice:"auto",previous:{choice:first.replyChoice,binding:first.replyBinding}})).status,409);
    assert.equal((await request("ais/reply",{choice:"auto",previous:{choice:next.replyChoice,binding:next.replyBinding}})).status,200);
    assert.equal(w.replySummary().replyChoice,"auto");
  }finally{await f.close()}
});

for(const state of ["logout","disconnected","adapter","ready"] as const)
test("a partial voice transcript does not start another provider while reply selection is blocked / "+state,async t=>{
  const f=await local();
  try{
    const {w,request}=f;
    seed(f);trap(f);
    if(state==="ready")w.chooseReply("server");
    else if(state!=="adapter"){
      await signIn(f);
      if(state==="logout")await request("codex/logout",{});
      else{w.chatgpt.account=async()=>({connected:false});await request("codex/status")}
    }
    // Do not create an SDK client. Count attempts at its process boundary.
    let starts=0,recalls=0;
    t.mock.method(w.meter,"available",()=>({"claude-plan":true}));
    t.mock.method(WarmSession.prototype,"start",()=>{starts++});
    t.mock.method(w.memory,"recall",async()=>{recalls++;return []});
    const result=await request("prefetch",{partial:question});
    const partial=[starts,recalls];
    w.ensureWarm();
    console.log("ONPARTIAL",JSON.stringify({state,status:result.status,partial,starts}));
    assert.equal(result.status,202);
    assert.deepEqual(partial,state==="ready"?[1,1]:state==="adapter"?[0,1]:[0,0]);
    assert.equal(starts,state==="ready"?2:0);
  }finally{await f.close()}
});
