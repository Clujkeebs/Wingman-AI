import { test, type TestContext } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { COOKIE } from "../src/brain/doors.ts";
import { local } from "./audit-rig.ts";
import { kvGet } from "../src/core/db.ts";

const audio=Buffer.from("This is a synthetic fixture. There is no audio.");
const words="The first three raised beds get the red basil. She said to wait before moving the tray.";
const refId=()=>randomUUID() as string;
async function until(f:()=>boolean){
  for(let i=0;i<300;i++){ if(f())return; await new Promise(r=>setTimeout(r,10)); }
  assert.fail("transcription did not settle");
}
async function rig(t:TestContext){
  const f=await local(),{w}=f,origin="http://127.0.0.1:"+f.port;
  const d=w.doors.make("Tablet"),other=w.doors.make("Phone");
  const headers=(device=d)=>({origin,cookie:COOKIE+"="+device.key,"sec-fetch-site":"same-origin"});
  const home=async(device=d)=>await (await fetch(origin+"/v1/home",{headers:{...headers(device),"x-wingman-reply-view":"1"}})).json() as any;
  const reviewed=(await home()).transcriptTarget;
  if(w.notes.transcripts)w.notes.transcripts.check=async()=>{};
  const paths:string[]=[],offsets:number[]=[];
  let summaries=0;
  w.notes.think=async()=>{summaries++;throw Error("no remote summary")};
  w.notes.hear=async function*(path,from=0,offline?:boolean){
    paths.push(path);offsets.push(from??0);
    assert.equal(offline,true);
    assert.deepEqual(readFileSync(path),audio);
    yield {until:24,lines:[{t:1,text:words}]};
  };
  const transcript=async(ref:string,payload?:Buffer,device=d,extra={})=>{
    const r=await fetch(origin+"/v1/recording-note",{method:payload?"POST":"GET",body:payload?Uint8Array.from(payload):undefined,headers:{
      ...headers(device),"content-type":"application/octet-stream","x-wingman-transcript":"1",
      "x-wingman-recording-ref":ref,"x-wingman-recording-target":reviewed??"",...extra}});
    return {status:r.status,data:await r.json().catch(()=>null) as any};
  };
  t.after(async()=>{
    const status={workers:f.starts(),summaries,shared:!!w.agents.get("shared")};
    await f.close();
    assert.deepEqual(status,{workers:0,summaries:0,shared:false});
  });
  return {...f,paths,offsets,d,other,reviewed,home,transcript};
}
test("explicit transcript admission is bound to the reviewed pairing and never takes the generic share path",async t=>{
  const {w,transcript,other,reviewed,home,paths}=await rig(t);
  assert.match(reviewed??"",/^[a-f0-9]{64}$/);
  const otherTarget=(await home(other)).transcriptTarget;
  assert.notEqual(reviewed,otherTarget);
  for(const h of [{"x-wingman-transcript":""},{origin:"https://other.invalid"},{authorization:"Bearer test-local-audit"},
    {"x-wingman-recording-target":otherTarget},{"x-wingman-recording-target":""}]){
    const ref=refId(),reply=await transcript(ref,audio,undefined,h);
    assert.ok([403,409].includes(reply.status));assert.ok(!kvGet(w.db,"delivery:"+ref));
  }
  const ref=refId();
  assert.notEqual((await transcript(ref,audio,other)).status,200);
  assert.notEqual((await transcript(ref,Buffer.alloc(0))).status,200);
  assert.equal((await transcript("wrong",audio)).status,400);
  assert.deepEqual(paths,[]);assert.equal(w.notes.transcripts.list().length,0);
});
test("transcript receipt is scoped, stable in a race, and never starts a summarizer",async t=>{
  const {w,transcript,other,paths}=await rig(t);
  const ref=refId(),r=await Promise.all([transcript(ref,audio),transcript(ref,audio)]);
  assert.equal(r[0]!.status,200);assert.deepEqual(r[0],r[1]);
  const {id}=r[0]!.data;
  assert.match(id,/^tr-[a-f0-9-]{36}$/);
  assert.deepEqual(r[0]!.data,{kind:"transcript",ref,id});
  await until(()=>w.notes.transcripts.get(id)?.state==="ready");
  assert.equal(w.notes.transcripts.list().length,1);assert.deepEqual(w.notes.transcripts.get(id)!.lines,[{t:1,text:words}]);
  assert.equal("sum" in w.notes.transcripts.get(id)!,false);
  assert.equal(paths.length,1);assert.equal(existsSync(paths[0]!),false);
  assert.deepEqual(await transcript(ref),r[0]);
  assert.equal((await transcript(ref,undefined,other)).status,404);
  assert.equal((await transcript(ref,Buffer.from("not the same"))).status,409);
  assert.equal(w.notes.find("basil"),null);assert.equal(w.notes.recent(),"");
  w.notes.tick();await w.notes.write(id);
  assert.equal(w.notes.transcripts.get(id)?.state,"ready");
  w.notes.transcripts.drop(id);
  assert.equal((await transcript(ref)).status,410);
  assert.notEqual((await transcript(ref,audio)).status,200);
  assert.equal(paths.length,1);assert.equal(w.notes.transcripts.list().length,0);
  console.log("RECORDING",JSON.stringify({posts:2,starts:paths.length,lines:1,storedAudio:existsSync(paths[0]!)}));
});

for(const failure of ["missing","empty","removed","paused","partial"] as const)
test("local-only recording never changes route when "+failure,async t=>{
  const {w,transcript}=await rig(t);
  let file="",finish!:()=>void;
  const wait=new Promise<void>(r=>finish=r);
  w.notes.hear=async function*(path,_from,offline?:boolean){
    file=path;await wait;assert.ok(offline);
    if(failure==="missing")throw Error("synthetic internal path");
    if(failure!=="empty")yield {until:6,lines:[{t:1,text:"Six seconds."}]};
    if(failure==="partial")throw Error("synthetic internal path");
  };
  const ref=refId(),a=await transcript(ref,audio);assert.equal(a.status,200);
  const {id}=a.data,n=w.notes.transcripts;
  await until(()=>!!file);
  assert.equal(n.get(id)?.state,"hearing");
  const busy=await transcript(refId(),audio);
  assert.equal(busy.status,409);assert.equal(n.list().length,1);
  if(failure==="removed")n.drop(id);
  if(failure==="paused")w.work.cancelAll();
  finish();await until(()=>!existsSync(file));
  if(failure==="removed"){assert.equal(n.get(id),null);return}
  const row=n.get(id)!;
  assert.equal(row.state,"held");assert.ok(row.why);
  assert.ok(!row.why.includes("synthetic"));
  assert.equal(row.lines.length,failure==="partial"?1:0);
  console.log("TRANSCRIPTHELD",JSON.stringify({failure,lines:row.lines.length,removed:!existsSync(file),why:row.why}));
});
test("an accepted local recording reads back after server reopen, never becomes a model job",async t=>{
  const f=await local(),w=f.w,device=w.doors.make("Tablet"),ref=refId();
  if(w.notes.transcripts)w.notes.transcripts.check=async()=>{};
  const headers={origin:"http://127.0.0.1:"+f.port,cookie:COOKIE+"="+device.key,"sec-fetch-site":"same-origin","x-wingman-reply-view":"1"};
  const target=(await (await fetch(headers.origin+"/v1/home",{headers})).json() as any).transcriptTarget;
  let id:string;
  try{
    w.notes.hear=async function*(){yield {lines:[{t:1,text:words}],until:5}};
    const r=await fetch(headers.origin+"/v1/recording-note",{method:"POST",headers:{...headers,"x-wingman-transcript":"1","content-type":"application/octet-stream","x-wingman-recording-ref":ref,"x-wingman-recording-target":target},body:audio});
    assert.equal(r.status,200);
    id=(await r.json() as any).id;
    await until(()=>w.notes.transcripts.get(id)?.state==="ready");
  }finally{await f.close()}
  const next=await local(f.dataDir);
  t.after(()=>next.close());
  const origin="http://127.0.0.1:"+next.port;
  const r=await fetch(origin+"/v1/recording-note",{headers:{...headers,origin,"x-wingman-transcript":"1","x-wingman-recording-ref":ref}});
  assert.equal(r.status,200);assert.deepEqual(await r.json(),{kind:"transcript",id,ref});
  const view=await fetch(origin+"/v1/notes/"+id,{headers:{...headers,origin}});
  assert.equal(view.status,200);assert.deepEqual((await view.json() as any).lines,[{t:1,text:words}]);
  assert.equal((await next.request("notes/"+id)).status,404);
  const other=next.w.doors.make("Second paired screen");
  const list=async(suffix:string)=>await (await fetch(origin+"/v1/notes"+suffix,
    {headers:{...headers,origin,cookie:COOKIE+"="+other.key}})).json() as any[];
  assert.deepEqual(await list(""),[]);
  const visible=await list("?transcripts=1");
  assert.deepEqual(visible.map(entry=>entry.id),[id]);
  assert.equal("lines" in visible[0],false);
  assert.deepEqual((await next.request("notes?transcripts=1")).data,[]);
  assert.equal(next.w.notes.find("basil"),null);
  assert.equal(next.w.notes.transcripts.list().length,1);
  assert.equal(next.starts(),0);
});
test("a recording cancelled during speech readiness cannot enter the receipt store",async t=>{
  const {w,paths,transcript}=await rig(t);
  let release!:()=>void,got!:()=>void;
  const begun=new Promise<void>(r=>got=r), wait=new Promise<void>(r=>release=r);
  w.notes.transcripts.check=async()=>{got();await wait};
  const ref=refId(),reply=transcript(ref,audio);
  await begun; w.work.cancelAll();release();
  assert.equal((await reply).status,409);
  assert.equal(w.notes.transcripts.list().length,0);assert.equal(paths.length,0);
  assert.ok(!kvGet(w.db,"delivery:"+ref));
});
test("an interrupted recording reopens as partial without rerunning speech or summary",async t=>{
  const f=await local();
  const device=f.w.doors.make("Phone");
  const id="tr-"+randomUUID();
  const wordsSoFar=[{t:2,text:"The first tray only."}];
  try{
    // Durable state at the end of one decoded chunk, before a process exit.
    const {writeFileSync,mkdirSync}=await import("node:fs");
    const {join}=await import("node:path");
    mkdirSync(join(f.dataDir,"recording-input"),{recursive:true});
    writeFileSync(join(f.dataDir,"recording-input",id),audio);
    f.w.db.prepare("insert into transcript_notes(id,at,state,lines) values(?,?,'hearing',?)").run(id,Date.now(),JSON.stringify(wordsSoFar));
  } finally {await f.close()}
  const {join}=await import("node:path");
  const next=await local(f.dataDir);
  let speech=0;next.w.notes.hear=async function*(){speech++};
  t.after(()=>next.close());
  const host="http://127.0.0.1:"+next.port;
  const view=await fetch(host+"/v1/notes/"+id,{headers:{origin:host,cookie:COOKIE+"="+device.key}});
  const data=await view.json() as any;
  assert.equal(data.state,"held");assert.match(data.why,/restart/);
  assert.deepEqual(data.lines,wordsSoFar);assert.equal(existsSync(join(next.dataDir,"recording-input",id)),false);
  next.w.notes.tick();
  assert.equal(next.w.notes.find(),null);
  assert.equal(speech,0);assert.equal(next.starts(),0);
});
