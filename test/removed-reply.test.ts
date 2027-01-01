import { test } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { local } from "./audit-rig.ts";
import { kvSet } from "../src/core/db.ts";

type Rig = Awaited<ReturnType<typeof local>>;
function seed(f:Rig) {
  const add=f.w.db.prepare("insert into ais(preset,name,url,model,key,ok) values('openai','Orchard','https://example.invalid/v1',?,'',1)");
  const first=Number(add.run("plum").lastInsertRowid), next=Number(add.run("pear").lastInsertRowid);
  f.w.chooseReply(first);
  return {first,next};
}
async function drop(f:Rig,id:number) {
  const r=await fetch("http://127.0.0.1:"+f.port+"/v1/ais/"+id,{method:"DELETE",headers:{authorization:"Bearer test-local-audit"}});
  await r.text(); assert.equal(r.status,200);
}
const observe=(f:Rig)=>{
  const calls:number[]=[];
  f.w.ais.chat=async a=>{calls.push(a.id);return {text:"It scatters blue light.",model:a.model,input:3,output:4} as any};
  f.w.ais.fetcher=async()=>{throw Error("No network")};
  return calls;
};
const question="Why is the sky blue?";
test("removing a selected model outlives restart and blocks old and current sends without reserving",async()=>{
  let f=await local();
  try {
    const {first,next}=seed(f);
    await drop(f,first);
    const before=(await f.request("ais")).data;
    const dir=f.dataDir;await f.close();f=await local(dir);
    const calls=observe(f), now=(await f.request("ais")).data;
    const count=()=>f.w.db.prepare("select count(*) n from tasks").get()!.n;
    const ref=randomUUID(), replyBinding=now.replyBinding;
    const attempts:[string,object][]=[
      ["say?json=1",{}],["say-bound?json=1",{replyBinding,source:"voice"}],
      ["work/say?json=1",{replyBinding}],["shortcut/say?json=1",{ack:true,source:"shortcut"}],
      ["say",{ack:true}]
    ];
    const results=[];
    for(const [url,extra] of attempts) {
      const r=await f.request(url,{text:question,ref:url==="say-bound?json=1"?ref:randomUUID(),...extra});
      results.push([r.status,r.data.beforeDispatch]);
    }
    console.log({results,calls,rows:count(),starts:f.starts(),state:now.replyChoice});
    assert.deepEqual(results,attempts.map(()=>[409,"model"]));
    assert.equal(now.replyChoice,"removed");assert.equal(now.replyReady,false);
    assert.equal(before.replyBinding,replyBinding);
    assert.equal(count(),0);assert.deepEqual(calls,[]);assert.equal(f.starts(),0);
    const previous={choice:now.replyChoice,binding:replyBinding};
    assert.equal((await f.request("ais/reply",{choice:"removed",previous})).status,400);
    const choose=await f.request("ais/reply",{choice:"server",previous});
    assert.equal(choose.status,200);assert.equal(choose.data.replyChoice,"server");
    assert.deepEqual(calls,[]);assert.notEqual(choose.data.replyBinding,replyBinding);
    const sent=await f.request("say-bound?json=1",{ref,text:question,replyBinding:choose.data.replyBinding});
    assert.equal(sent.status,200);assert.equal(sent.data.ok,true);assert.deepEqual(calls,[next]);assert.equal(count(),1);
  } finally {await f.close()}
});
test("repeated removals invalidate the prior chooser, including after all the original models are gone",async()=>{
  const f=await local();
  try {
    const {first,next}=seed(f);
    await drop(f,first);
    const stale=f.w.replyView();
    f.w.chooseReply(next);
    await drop(f,next);
    const after=f.w.replyView();
    assert.notEqual(after.replyBinding,stale.replyBinding);
    const r=await f.request("ais/reply",{choice:"auto",previous:{binding:stale.replyBinding,choice:stale.replyChoice}});
    assert.equal(r.status,409);assert.equal(f.w.replyView().replyChoice,"removed");
    assert.equal((await f.request("ais/reply",{choice:"auto",previous:{choice:"removed",binding:after.replyBinding}})).status,200);
    assert.equal(f.w.replyView().replyChoice,"auto");
  }finally{await f.close()}
});
test("status and Stop still work with a removed model, but status with a photo cannot bypass review",async()=>{
  const f=await local();
  try {
    const {first}=seed(f);await drop(f,first);
    const calls=observe(f),replyBinding=f.w.replyView().replyBinding;
    const status=await f.request("say-bound?json=1",{text:"status",ref:randomUUID(),replyBinding});
    assert.equal(status.status,200);assert.equal(status.data.ok,true);
    const stop=await f.request("work/stop-all?json=1",{text:"stop everything",ref:randomUUID()});
    assert.equal(stop.status,200);assert.equal(f.w.paused,true);
    const image=await f.request("say-bound?json=1",{text:"status",ref:randomUUID(),replyBinding,pictures:[Buffer.concat([Buffer.from([255,216]),Buffer.alloc(140),Buffer.from([255,217])]).toString("base64")]});
    assert.equal(image.status,409);assert.equal(image.data.beforeDispatch,"model");
    assert.deepEqual(calls,[]);
  }finally{await f.close()}
});
for(const keep of ["other","auto","chatgpt"] as const)
test("unrelated deletion leaves the active choice alone: "+keep,async()=>{
  const f=await local();
  try {
    const {first,next}=seed(f);
    if(keep==="auto")f.w.chooseReply("auto");
    if(keep==="chatgpt")kvSet(f.w.db,"gpt:use","1");
    const current=f.w.replyView();
    await drop(f,keep==="other"?next:first);
    assert.equal(f.w.replyView().replyChoice,current.replyChoice);
    assert.equal(f.w.replyBinding(),current.replyBinding);
  }finally{await f.close()}
});
test("removing a selection while legacy context loads cannot switch the running reply",async()=>{
  const f=await local();
  try {
    const {first}=seed(f),calls=observe(f);
    const recall=f.w.memory.recall.bind(f.w.memory);
    let removed=false;
    f.w.memory.recall=async (...args)=>{
      if (!removed && args[0]===question) { removed=true; await drop(f,first); }
      return recall(...args);
    };
    const sent=await f.request("say?json=1",{text:question,ref:randomUUID()});
    console.log({removed,calls,ok:sent.data.ok,lane:sent.data.lane});
    assert.equal(removed,true);assert.deepEqual(calls,[]);
    assert.equal(sent.data.ok,false);assert.match(sent.data.say,/connection was removed/i);
  } finally {await f.close()}
});

test("setup consent survives SQLite reopen before bound, legacy and voice sends",async()=>{
  let f=await local();
  try {
    f.w.ais.models=async()=>["sprout-1"];
    const added=await f.request("ais",{preset:"openrouter",key:"synthetic-only",addRef:randomUUID()});
    assert.equal(added.status,200);
    const before=f.w.replyBinding(),dir=f.dataDir;
    await f.close();f=await local(dir);
    const calls=observe(f),now=(await f.request("ais")).data;
    assert.equal(now.replyBinding,before);
    const ref=randomUUID(),replyBinding=now.replyBinding;
    const lines:[string,object][]=[
      ["say?json=1",{}],["say-bound?json=1",{replyBinding,source:"voice"}],
      ["work/say?json=1",{replyBinding}],["shortcut/say?json=1",{ack:true,source:"shortcut"}],
      ["say",{ack:true}]
    ];
    const states=[];
    for(const [path,extra] of lines){
      const r=await f.request(path,{text:question,ref:path==="say-bound?json=1"?ref:randomUUID(),...extra});
      states.push([r.status,r.data.beforeDispatch]);
    }
    const count=()=>f.w.db.prepare("select count(*) n from tasks").get()!.n;
    console.log("SETUPREOPEN",JSON.stringify({states,calls,rows:count(),starts:f.starts()}));
    assert.deepEqual(states,lines.map(()=>[409,"model"]));assert.equal(count(),0);
    assert.deepEqual(calls,[]);assert.equal(f.starts(),0);assert.equal(now.replyReady,false);
    const r=await f.request("say?json=1",{text:"status",ref:randomUUID()});
    assert.equal(r.status,200);assert.deepEqual(calls,[]);
    const pick=await f.request("ais/reply",{choice:added.data.added,previous:{binding:before,choice:now.replyChoice,
      target:{name:"OpenRouter",model:"sprout-1",preset:"openrouter"}}});
    assert.equal(pick.status,200);assert.deepEqual(calls,[]);
    const sent=await f.request("say-bound?json=1",{ref,text:question,source:"voice",replyBinding:pick.data.replyBinding});
    assert.equal(sent.status,200);assert.equal(sent.data.ok,true);assert.deepEqual(calls,[added.data.added]);
  } finally{await f.close()}
});
test("setup consent keeps a working default when discovery prefers a newly added provider",async()=>{
  const f=await local();
  try {
    const id=Number(f.w.db.prepare("insert into ais(preset,name,url,model,key,ok) values('kilo','Local test','https://example.invalid/v1','sprout/free','',1)").run().lastInsertRowid);
    const before=f.w.replyBinding();
    f.w.ais.models=async()=>["fern-2"];
    const calls=observe(f);
    const add=await f.request("ais",{preset:"openrouter",key:"synthetic-only",addRef:randomUUID()});
    assert.equal(add.status,200);assert.notEqual(add.data.added,id);
    const view=f.w.replyView();
    const sent=await f.request("say?json=1",{text:question,ref:randomUUID()});
    console.log("SETUPDEFAULT",JSON.stringify({id,added:add.data.added,unchanged:before===view.replyBinding,calls}));
    assert.equal(view.replyBinding,before);assert.equal(sent.status,200);
    assert.deepEqual(calls,[id]);
  } finally{await f.close()}
});
test("setup consent respects model selection during discovery and leaves voice, Auto and ChatGPT choices alone",async()=>{
  for(const selection of ["explicit","voice","auto","chatgpt","legacy","removed"]){
    const f=await local();
    try{
      const w=f.w;
      let chosen:number|undefined,before=w.replyBinding();
      w.ais.models=async()=>{
        if(selection==="explicit"||selection==="removed"){
          chosen=seed(f).first;
          if(selection==="removed")w.removeConnection(chosen);
        }
        if(selection==="auto")w.chooseReply("auto");
        if(selection==="chatgpt")kvSet(w.db,"gpt:use","1");
        before=w.replyBinding();
        return ["pine"];
      };
      const response=await f.request("ais",{preset:selection==="voice"?"elevenlabs":"openrouter",key:"synthetic-only",
        ...selection==="legacy"?{}:{addRef:randomUUID()}});
      assert.equal(response.status,200);
      const view=w.replyView();
      if(selection==="legacy"){assert.equal(view.replyReady,true);assert.equal(view.replyChoice,"server");continue}
      assert.equal(view.replyBinding,before,selection);
      if(selection==="explicit")assert.equal(view.replyChoice,chosen);
      if(selection==="removed")assert.equal(view.replyChoice,"removed");
      if(selection==="chatgpt")assert.equal(view.reply,"Reconnect ChatGPT");
      if(selection==="auto")assert.equal(view.replyChoice,"auto");
      if(selection==="voice")assert.equal(view.reply,"No server AI");
    }finally{await f.close()}
  }
});

// Cookie paired over loopback, with a separate owner API client. Only
// account state and provider output are simulated.
async function pairedGPT(f:Rig) {
  const origin="http://127.0.0.1:"+f.port;
  const joined=await fetch(origin+"/door/key",{method:"POST",headers:{origin},
    body:JSON.stringify({key:"test-local-audit"})});
  assert.equal(joined.status,200);await joined.json();
  const cookie=joined.headers.get("set-cookie")!.split(";")[0]!;
  const {w}=f;
  const seen={reads:0,attempts:0,other:0};
  w.chatgpt.account=async()=>({connected:true});
  await w.gptAccount("verify");
  w.chooseReply("chatgpt");
  const replyBinding=w.replyBinding();
  w.chatgpt.account=async()=>{seen.reads++;return {connected:true}};
  w.chatgpt.ask=async()=>{seen.attempts++;return "Green pigment breaks down."};
  w.chatgpt.agent=async()=>{seen.attempts++;return {text:"Green pigment breaks down.",model:"fixture",input:5,output:4}};
  w.ais.chat=async()=>{seen.other++;throw Error("Wrong route")};
  const send=async(text:string,ref=randomUUID())=>{
    const res=await fetch(origin+"/v1/say",{method:"POST",headers:{origin,cookie,"content-type":"application/json"},
      body:JSON.stringify({text,ref,ack:true,desk:true,replyBinding})});
    return {status:res.status,data:await res.json() as any};
  };
  return {seen,send};
}

for(const event of ["stop","model","unpair"])
test("paired ChatGPT admission rechecks "+event+" after the account read",async()=>{
  const f=await local();
  let release!:()=>void,start!:()=>void;
  const wait=new Promise<void>(r=>{release=r}), started=new Promise<void>(r=>{start=r});
  try {
    const {w}=f,{seen,send}=await pairedGPT(f);
    w.chatgpt.account=async()=>{seen.reads++;start();await wait;return {connected:true}};
    const ref=randomUUID();
    const request=send("Explain why leaves change color.",ref);
    const outcome=await Promise.race([started.then(()=>"checking"),request.then(()=>"ack")]);
    assert.equal(outcome,"checking");
    if(event==="stop"){
      assert.equal((await send("status")).status,200);
      assert.equal((await f.request("work/stop-all?json=1",{text:"stop everything",ref:randomUUID()})).status,200);
    } else if(event==="model") {
      assert.equal((await f.request("ais/reply",{choice:"server"})).status,200);
    } else assert.equal(w.doors.close(0),1);
    release();
    const reply=await request;
    assert.equal(reply.status,event==="unpair"?403:409);
    if(event!=="unpair")assert.equal(reply.data.beforeDispatch,"model");
    assert.equal(w.db.prepare("select 1 from tasks where client_ref=?").get(ref),undefined);
    assert.equal(w.db.prepare("select 1 from kv where k=?").get("turn:v1:"+ref),undefined);
    assert.deepEqual(seen,{reads:1,attempts:0,other:0});
    assert.equal(f.starts(),0);
  }finally{release();await f.close()}
});

test("paired ChatGPT replays preserve the original receipt or uncertainty after account loss",async()=>{
  const f=await local();
  try {
    const {w}=f,{seen,send}=await pairedGPT(f),ref=randomUUID();
    const text="Explain why leaves change color.";
    const first=await send(text,ref);
    assert.equal(first.status,200);
    const duplicate=await send(text,ref);
    assert.equal(duplicate.status,200);assert.equal(duplicate.data.id,first.data.id);
    const conflict=await send("A different request",ref);
    assert.equal(conflict.status,409);assert.equal(conflict.data.beforeDispatch,undefined);
    w.chatgpt.account=async()=>({connected:false});
    await w.gptAccount("status");
    const late=await send(text,ref);
    assert.equal(late.status,409);assert.equal(late.data.beforeDispatch,undefined);
    assert.match(late.data.error,/unconfirmed/i);
    const pending=randomUUID();
    kvSet(w.db,"turn:v1:"+pending,"reserved");
    assert.equal((await send(text,pending)).data.beforeDispatch,undefined);
    const fresh=await send(text);
    assert.equal(fresh.data.beforeDispatch,"model");
    assert.equal((await send("stop")).status,200);
    assert.equal(w.db.prepare("select count(*) as n from tasks where client_ref=?").get(ref)?.n,1);
    assert.deepEqual(seen,{reads:1,attempts:1,other:0});
    assert.equal(f.starts(),0);
  }finally{await f.close()}
});

// Emulate the requests used by native clients that do not send a previous
// snapshot, as well as a caller using the current guarded choice shape.
for(const target of ["ais/reply","assistant","guarded"])
for(const event of ["other","back","stay","reconfigure","vision"]) {
  test("ChatGPT switch via "+target+" while a second owner screen chooses "+event,async()=>{
    const f=await local();
    let start!:()=>void,release!:()=>void;
    const checking=new Promise<void>(r=>start=r),hold=new Promise<void>(r=>release=r);
    try{
      const {w,request}=f,{first,next}=seed(f),calls=observe(f);
      const before=w.replySummary();
      const actions:string[]=[];
      w.chatgpt.account=async(action="status")=>{
        actions.push(action);
        if(action==="verify"){start();await hold}
        return {connected:true};
      };
      const pending=target==="assistant"?request("assistant",{use:true})
        :request("ais/reply",{choice:"chatgpt",...(target==="guarded"?{previous:{
          binding:before.replyBinding,choice:before.replyChoice}}:{})});
      assert.equal(await Promise.race([checking.then(()=>"reading"),pending.then(()=>"answered")]),"reading");
      if(event==="vision")assert.equal((await request("assistant",{vision:true})).status,200);
      else if(event==="reconfigure")w.ais.set(first,{model:"reed"});
      else {
        assert.equal((await request("ais/reply",{choice:event==="stay"?first:next})).status,200);
        if(event==="back")assert.equal((await request("ais/reply",{choice:first})).status,200);
      }
      const chosen=w.replySummary();
      release();
      const answer=await pending,actual=w.replySummary();
      console.log("OVERLAP",JSON.stringify({target,event,status:answer.status,expected:event==="vision"?"chatgpt":chosen.replyChoice,actual:actual.replyChoice}));
      if(event==="vision"){
        assert.equal(answer.status,200);
        assert.equal(w.settings().vision,true);
        assert.equal(actual.replyChoice,"chatgpt");
      } else {
        assert.equal(answer.status,409);assert.deepEqual(actual,chosen);
        assert.equal(w.settings().use,false);
        assert.equal(w.settings().active,false);
      }
      assert.deepEqual(actions,["verify"]);
      assert.equal(f.starts(),0);assert.deepEqual(calls,[]);
      assert.equal(w.db.prepare("select count(*) as n from tasks").get()?.n,0);
    }finally{release();await f.close()}
  });
}

test("ChatGPT switch validates a guarded choice before verification and accepts its own readiness change",async()=>{
  const f=await local();
  try {
    const {w,request}=f,{next}=seed(f),checks:string[]=[];
    w.chatgpt.account=async(action="status")=>{checks.push(action);return {connected:true}};
    const old=w.replySummary();
    w.chooseReply(next);
    const select=(x:ReturnType<typeof w.replySummary>)=>request("ais/reply",{choice:"chatgpt",previous:{choice:x.replyChoice,binding:x.replyBinding}});
    assert.equal((await select(old)).status,409);
    assert.deepEqual(checks,[]);
    kvSet(w.db,"gpt:use","1");
    const retry=w.replySummary();
    assert.equal(retry.reply,"Reconnect ChatGPT");
    assert.equal((await select(retry)).status,200);
    assert.equal(w.replySummary().reply,"ChatGPT");
    assert.deepEqual(checks,["verify"]);
    assert.equal(f.starts(),0);
  } finally {await f.close()}
});

test("paired ChatGPT message checks for a round trip through another reply choice before admission",async()=>{
  const f=await local();
  let start!:()=>void,release!:()=>void;
  const checking=new Promise<void>(r=>start=r),hold=new Promise<void>(r=>release=r);
  try{
    const {w,request}=f,{next}=seed(f),{send,seen}=await pairedGPT(f);
    const binding=w.replyBinding();
    w.chatgpt.account=async(action="status")=>{
      if(action==="status"){start();await hold}
      return {connected:true};
    };
    const pending=send(question);
    assert.equal(await Promise.race([checking.then(()=>"reading"),pending.then(()=>"answered")]),"reading");
    assert.equal((await request("ais/reply",{choice:next})).status,200);
    // The owner restores the original choice on another screen.
    w.chooseReply("chatgpt");
    assert.equal(binding,w.replyBinding());
    release();
    const resp=await pending;
    assert.equal(resp.status,409);
    assert.equal(resp.data.beforeDispatch,"model");
    assert.equal(w.db.prepare("select count(*) as n from tasks").get()?.n,0);
    assert.equal(f.starts(),0);assert.equal(seen.attempts+seen.other,0);
  }finally{release();await f.close()}
});

for(const intent of ["cancel","logout"])
test("pending ChatGPT selection respects a queued owner "+intent+" before the account callback",async()=>{
  const f=await local();
  let check!:()=>void,stop!:()=>void,release!:()=>void,settle!:()=>void;
  const checking=new Promise<void>(r=>check=r),ending=new Promise<void>(r=>stop=r);
  const account=new Promise<void>(r=>release=r),queued=new Promise<void>(r=>settle=r);
  try{
    const {w,request}=f,{first}=seed(f);
    const reads:string[]=[];
    w.chatgpt.account=async(action="status")=>{
      reads.push(action);
      if(action==="verify"){check();await account;return {connected:true}}
      if(action===intent){stop();await queued;return {connected:false}}
      throw Error("Unexpected operation");
    };
    const earlier=request("ais/reply",{choice:"chatgpt"});
    await checking;
    // Account operations are serialized. The owner's cancellation has already
    // arrived but cannot be processed by Codex until verification returns.
    const later=request("codex/"+intent,{});
    await ending;
    release();
    const result=await earlier;
    const whileEnding=w.replySummary();
    settle();
    assert.equal((await later).status,200);
    assert.deepEqual(reads,["verify",intent]);
    assert.equal(result.status,409);
    assert.equal(whileEnding.replyChoice,first);
    assert.equal(w.replyView().replyChoice,first);
    assert.equal(w.settings().use,false);
    assert.equal(f.starts(),0);
  } finally {release();settle();await f.close()}
});
