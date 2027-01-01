import {test,type TestContext} from "node:test";
import assert from "node:assert/strict";
import {request as http} from "node:http";
import {once} from "node:events";
import {randomUUID} from "node:crypto";
import {local} from "./audit-rig.ts";
import {asData} from "../src/core/firewall.ts";
import {kvGet,kvSet} from "../src/core/db.ts";

const ask="Summarize this reading list.";
async function open(t:TestContext){
  const f=await local(),{w,request}=f;
  // Measure durable admission. No real worker, provider, connection or account.
  Object.defineProperty(w,"runQueue",{value:async()=>{}});
  w.chatgpt.account=async action=>({connected:action!=="logout"});
  w.ais.fetcher=async()=>{throw Error("No network")};
  const provider=Number(w.db.prepare("insert into ais(preset,name,url,model,key,ok) values('openai','Orchard','https://example.invalid/v1','pear','',1)").run().lastInsertRowid);
  w.chooseReply(provider);
  const jobs=()=>w.db.prepare("select count(*) n from queue where lane='agent'").get()!.n;
  const upload=async()=>{
    const response=await fetch("http://127.0.0.1:"+f.port+"/v1/share/file",{method:"POST",headers:{authorization:"Bearer test-local-audit","x-name":"synthetic.txt"},body:"Two fictional gardening books."});
    assert.equal(response.status,200);
    return (await response.json() as {id:number}).id;
  };
  const signOut=async()=>{
    assert.equal((await request("ais/reply",{choice:"chatgpt"})).status,200);
    assert.equal((await request("codex/logout",{})).status,200);
  };
  t.after(async()=>{assert.equal(f.starts(),0);await f.close()});
  return {...f,jobs,upload,signOut,provider};
}
for(const reason of ["logout","offline","removed"] as const)
for(const input of ["browser","shelf","pasted"] as const)
test("an unaddressed share respects the main choice / "+reason+" / "+input,async t=>{
  const {w,request,upload,jobs,signOut,provider}=await open(t),ref=randomUUID();
  const payload=input==="pasted"?{ref,text:"Two gardening books",to:"wingman"}:
    {files:[await upload()],...(input==="shelf"?{ref}:{})};
  if(reason==="logout")await signOut();
  if(reason==="offline"){
    assert.equal((await request("ais/reply",{choice:"chatgpt"})).status,200);
    w.chatgpt.account=async()=>({connected:false});
    await request("codex/status");
  }
  if(reason==="removed")w.removeConnection(provider);
  const result=await request("share",{say:ask,...payload});
  const reserved=!!kvGet(w.db,"delivery:"+ref);
  console.log("SHAREHOLD",JSON.stringify({reason,input,status:result.status,reserved,shared:!!w.agents.get("shared"),jobs:jobs()}));
  assert.equal(result.status,409);
  assert.equal(result.data.beforeDispatch,"model");
  assert.match(result.data.error,/choose|reconnect/i);
  assert.equal(w.agents.get("shared"),null);
  assert.equal(jobs(),0);assert.equal(reserved,false);
  if('files' in payload && payload.files)assert.ok(w.shelf.file(payload.files[0]!));
});
for(const agent of [false,true])
test("withdrawal is evaluated on the owner instruction before appending the untrusted filename / "+agent,async t=>{
  const {w,request,upload,jobs}=await open(t),ref=randomUUID();
  if(agent)w.agents.create({name:"Rill",role:"Review the reading list."});
  const file=await upload();
  const r=await request("share",{say:"Summarize my reading list. Actually cancel that.",files:[file],ref,...(agent?{to:"rill"}:{})});
  console.log("SHARERETRACT",JSON.stringify({agent,status:r.status,jobs:jobs(),reserved:!!kvGet(w.db,"delivery:"+ref)}));
  assert.equal(r.status,409);assert.match(r.data.error,/held|restate/);
  assert.equal(jobs(),0);assert.equal(!!kvGet(w.db,"delivery:"+ref),false);
  assert.equal(w.agents.get("shared"),null);
});
test("an existing exact receipt remains readable through a disconnect and a changed reference payload conflicts",async t=>{
  const {w,request,jobs,signOut}=await open(t);
  const payload={ref:randomUUID(),say:ask,text:"The book is titled Never Mind."};
  const a=await request("share",payload);
  assert.equal(a.status,200);assert.equal(a.data.agent,"shared");
  await signOut();
  const b=await request("share",payload);assert.deepEqual(b,a);
  const c=await request("share",{...payload,say:"Something else."});
  assert.equal(c.status,409);assert.equal(c.data.beforeDispatch,undefined);
  assert.match(c.data.error,/different message/);
  assert.equal(w.agents.messages(w.agents.get("shared")!.id).filter(m=>m.who==="owner").length,1);
  assert.equal(jobs(),1);
});
test("a deliberately addressed agent keeps its own access during main sign-out",async t=>{
  const {w,request,jobs,signOut,upload}=await open(t);
  const a=w.agents.create({name:"Rill",role:"Review the reading list."});
  await signOut();
  const req={to:a.slug,say:ask,files:[await upload()],ref:randomUUID()};
  const r=await request("share",req);
  assert.equal(r.status,200);assert.equal(r.data.agent,a.slug);
  assert.deepEqual(await request("share",req),r);
  assert.equal(jobs(),1);assert.equal(w.agents.get("shared"),null);
  assert.equal(w.agents.messages(a.id).filter(m=>m.who==="owner").length,1);
});

test("a lost file response can be checked after reopening without completing, resending or reading any contents",async()=>{
  const a=await local();
  const payload={ref:randomUUID(),say:ask,text:"Two books, one about poppies."};
  try{
    Object.defineProperty(a.w,"runQueue",{value:async()=>{}});
    a.w.chooseReply(Number(a.w.db.prepare("insert into ais(preset,name,url,model,key,ok) values('openai','Orchard','https://example.invalid/v1','pear','',1)").run().lastInsertRowid));
    // Intentionally discard the normal response. Only the receipt may settle this send.
    await a.request("share",payload);
    assert.equal(a.starts(),0);
  }finally{await a.close()}
  const b=await local(a.dataDir);
  try{
    Object.defineProperty(b.w,"runQueue",{value:async()=>{}});
    assert.equal(b.w.db.prepare("select count(*) n from queue where lane='agent'").get()!.n,1);
    const lookup=await b.request("deliveries/"+payload.ref);
    console.log("SHAREREOPEN",JSON.stringify(lookup));
    assert.deepEqual(lookup,{status:200,data:{received:true}});
    assert.equal((await b.request("share",payload)).data.agent,"shared");
    assert.equal(b.w.db.prepare("select count(*) n from agent_msgs where who='owner'").get()!.n,1);
    assert.equal(b.starts(),0);
  }finally{await b.close()}
});
test("a legacy share with no saved-message proof is uncertain, not safe to send again",async t=>{
  const {w,request,jobs}=await open(t),payload={ref:randomUUID(),say:ask,text:"Orchard reading"};
  assert.equal((await request("share",payload)).status,200);
  const key="delivery:"+payload.ref,record=JSON.parse(kvGet(w.db,key)!);
  record.result={agent:"shared",name:"Shared"};
  kvSet(w.db,key,JSON.stringify(record));
  const reply=await request("deliveries/"+payload.ref);
  console.log("SHARELEGACY",JSON.stringify(reply));
  assert.deepEqual(reply.data,{received:false,uncertain:true});
  assert.equal((await request("share",payload)).status,409);
  assert.equal(jobs(),1);
  assert.deepEqual((await request("deliveries/"+randomUUID())).data,{received:false});
});
test("a share with no durable owner row never becomes an acknowledgement",async t=>{
  const {w,request,jobs}=await open(t),payload={ref:randomUUID(),say:ask,text:"Orchard reading"};
  w.tellAgent=()=>{};
  const sent=await request("share",payload);
  console.log("SHARENOSAVE",JSON.stringify(sent));
  assert.equal(sent.status,409);
  assert.match(sent.data.error,/unconfirmed/i);
  assert.deepEqual((await request("deliveries/"+payload.ref)).data,{received:false,uncertain:true});
  assert.equal((await request("share",payload)).status,409);
  assert.equal(jobs(),0);
});
test("a recording receipt confirms only the durable note, not a completed transcription",async t=>{
  const {w,request,jobs}=await open(t);
  // Leave it in the incoming state. Never run transcription or an actual model.
  Object.defineProperty(w.notes,"listen",{value:async()=>{}});
  const recording=w.shelf.take("reading.m4a",Buffer.from("synthetic sound"));
  const ref=randomUUID(),payload={ref,say:"Take notes",files:[recording.id]};
  const normal=await request("share",payload);
  assert.equal(normal.status,200);assert.equal(normal.data.agent,"");
  assert.equal(w.notes.get(normal.data.notes)?.state,"hearing");
  assert.deepEqual((await request("deliveries/"+ref)).data,{received:true});
  assert.deepEqual(await request("share",payload),normal);
  assert.equal(w.db.prepare("select count(*) n from notes").get()!.n,1);assert.equal(jobs(),0);
});
for(const say of ["Stop.","Cancel this.","Never mind."])
test("a standalone withdrawal with an attachment does not create a new task or stop unrelated work / "+say,async t=>{
  const {w,request,jobs,upload}=await open(t),ref=randomUUID(),epoch=w.work.stopEpoch;
  const result=await request("share",{ref,say,files:[await upload()]});
  assert.equal(result.status,409);assert.equal(result.data.beforeDispatch,"withdrawn");
  assert.equal(jobs(),0);assert.equal(w.work.stopEpoch,epoch);
  assert.equal(!!kvGet(w.db,"delivery:"+ref),false);
});
test("an owner stop while the file instruction is arriving prevents admission",async t=>{
  const {w,server,port,jobs,upload}=await open(t),ref=randomUUID();
  const data=JSON.stringify({ref,say:ask,files:[await upload()]});
  const entered=once(server,"request");
  const send=http({hostname:"127.0.0.1",port,path:"/v1/share",method:"POST",headers:{
    authorization:"Bearer test-local-audit","content-type":"application/json","content-length":Buffer.byteLength(data)
  }});
  const waiting=once(send,"response");
  send.write(data.slice(0,8));
  await entered;
  w.work.cancelAll();
  send.end(data.slice(8));
  const [result]=await waiting;
  let raw="";
  for await(const part of result)raw+=part;
  console.log("SHARESTOP",JSON.stringify({status:result.statusCode,jobs:jobs()}));
  assert.equal(result.statusCode,409);
  assert.match(JSON.parse(raw).error,/stopped/i);
  assert.equal(jobs(),0);assert.equal(w.agents.get("shared"),null);
  assert.equal(!!kvGet(w.db,"delivery:"+ref),false);
});
test("a missing recording in a batch prevents partial delivery",async t=>{
  const {w,request,jobs}=await open(t),ref=randomUUID();
  Object.defineProperty(w.notes,"listen",{value:async()=>{}});
  const f=w.shelf.take("reading.m4a",Buffer.from("synthetic sound"));
  const result=await request("share",{ref,say:"Take notes",files:[f.id,f.id+1]});
  assert.equal(result.status,409);
  assert.equal(w.db.prepare("select count(*) n from notes").get()!.n,0);
  assert.equal(jobs(),0);
});

for(const variant of ["fits","one over","long paste","long plus file","private plus file","private link"] as const)
test("incoming share keeps every data boundary / "+variant,async t=>{
  const {w,request,jobs,upload}=await open(t),ref=randomUUID();
  const files=variant.endsWith("file")?[await upload()]:[];
  const link=variant==="private link"?"https://example.invalid/books?token=fictional":undefined;
  const wrap=asData("shared from another app","a").text.length-1;
  const room=16_000-ask.length-2-wrap;
  const n=variant==="fits"||variant==="long plus file"?room:variant==="one over"?room+1:variant==="long paste"?36_000:24;
  const text="Poppy ".repeat(6800).slice(0,n-4)+"END.";
  const say=variant==="private plus file"?"Draft an email to Jules: compare the books.":ask;
  const payload={ref,say,text,files,link};
  const res=await request("share",payload);
  const shared=w.agents.get("shared");
  const owner=shared&&w.agents.messages(shared.id).find(m=>m.who==="owner");
  const proof=(await request("deliveries/"+ref)).data;
  const report={variant,status:res.status,shared:!!shared,jobs:jobs(),reserved:!!kvGet(w.db,"delivery:"+ref),
    received:proof.received,stored:owner?.text.length||0,closed:!!owner?.text.includes("END.\n>>>"),
    hasFile:!!owner?.text.includes("from-owner/")};
  console.log("SHAREBUDGET",JSON.stringify(report));
  if(variant==="fits"){
    assert.equal(res.status,200);assert.equal(report.stored,16_000);
    assert.equal(owner?.text,say+"\n\n"+asData("shared from another app",text).text);
    assert.equal(jobs(),1);assert.equal(proof.received,true);
    assert.deepEqual(await request("share",payload),res);assert.equal(jobs(),1);
    return;
  }
  assert.equal(res.status,409);
  assert.equal(res.data.beforeDispatch,"content");
  assert.match(res.data.error,variant.startsWith("private")?/private/i:/shorten/i);
  assert.deepEqual(proof,{received:false});assert.equal(report.reserved,false);
  assert.equal(shared,null);assert.equal(jobs(),0);
  if(files.length)assert.ok(w.shelf.open(files[0]!));
  const corrected={ref,say:ask,files,text:"Poppies."};
  assert.equal((await request("share",corrected)).status,200);
  assert.equal((await request("share",corrected)).status,200);
  assert.equal(jobs(),1);
  const stored=w.agents.messages(w.agents.get("shared")!.id).filter(m=>m.who==="owner");
  assert.equal(stored.length,1);assert.ok(stored[0]!.text.includes("Poppies.\n>>>"));
  if(files.length)assert.ok(stored[0]!.text.includes("from-owner/synthetic.txt"));
});
