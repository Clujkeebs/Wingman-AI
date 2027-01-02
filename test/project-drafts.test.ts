import {test} from "node:test";
import assert from "node:assert/strict";
import {randomUUID} from "node:crypto";
import {join} from "node:path";
import {chromium,webkit} from "playwright-core";
import {Browsers} from "../src/hands/browser.ts";
import {local} from "./audit-rig.ts";
import type {CodexTurn} from "../src/core/codex-turn.ts";

const main="Write a draft about the Amberkite basketball team.";
const here="Write a draft for the Brightfern volunteer day.";
const there="Write a draft for the Redwing art fair.";
const look="Review the current draft and suggest one edit.";
type Title={id:number;title:string;scope?:string};
type Action=(turn:CodexTurn)=>Promise<void>;
const okSignal=()=>new AbortController().signal;

async function rig(dir?:string){
  const f=await local(dir),{w,request}=f;
  w.chatgpt.account=async()=>({connected:true});
  w.chatgpt.ask=async()=>{throw Error("unexpected advice route")};
  const actions=new Map<string,Action>(),snapshots:{prompt:string;goal:string;drafts:Title[]}[]=[];
  w.chatgpt.agent=async turn=>{
    const data=JSON.parse(turn.prompt.split("\n<<<\n")[1]!.split("\n>>>")[0]!);
    const goal=turn.prompt.split("Current owner goal:\n").at(-1)!.split("\n\n")[0]!;
    snapshots.push({goal,prompt:turn.prompt,drafts:data.drafts});
    await actions.get(goal)?.(turn);
    return {text:"Sample copy for your review.",model:"fixture",input:1,output:1};
  };
  assert.equal((await request("ais/reply",{choice:"chatgpt"})).status,200);
  function input(text:string,thread?:string){
    return {text,ref:randomUUID(),replyBinding:w.replyBinding(),requireCodex:true,originDevice:"ipad",...(thread?{thread}:{})};
  }
  async function submit(text:string,thread?:string,root=false){
    const msg=input(text,thread),n=snapshots.length;
    const r=await request((root?"say-bound":"work/say")+"?json=1",msg);
    assert.equal(r.status,200);assert.equal(r.data.ok,true,JSON.stringify(r.data));
    assert.equal(r.data.lane,"quick");assert.equal(snapshots.length,n+1);
    assert.equal(f.starts(),0);if(!root)assert(r.data.thread);
    return {msg,thread:r.data.thread,task:r.data.task,seen:snapshots.at(-1)!};
  }
  function save(text:string,title:string,body:string){
    actions.set(text,async turn=>{
      const result=await turn.invoke("save_draft",{title,body},okSignal());
      assert(!result.failed);assert.match(result.text,/Draft #\d+/);
    });
  }
  const row=(name:string)=>Number(w.db.prepare("select id from drafts where title=? order by id desc").get(name)?.id);
  return {...f,actions,input,save,submit,row,snapshots};
}

test("only the selected conversation supplies draft titles, even after reopen and ten unrelated saves",async()=>{
  let f=await rig();
  try{
    f.save(here,"Spring roster","Saffron hall");
    const a=await f.submit(here),id=f.row("Spring roster");assert(id>0);
    f.save(there,"Art stalls","Terrace blue");
    const b=await f.submit(there);
    f.save(main,"Team lineup","Blue shirts");
    const c=await f.submit(main,undefined,true);
    for(let i=0;i<11;i++)await f.submit(there,b.thread);
    const d=f.dataDir;
    await f.close();f=await rig(d);
    const follow=await f.submit(look,a.thread);
    const view=[a,b,c,follow].map(e=>e.seen.drafts.map(v=>v.id));
    console.log("DRAFTROOMS",JSON.stringify(view));
    assert.deepEqual(view,[[],[],[],[id]]);
    assert.equal(follow.seen.drafts[0]!.title,"Spring roster");
    assert(!follow.seen.prompt.includes(a.thread));
    assert(!follow.seen.prompt.includes("Art stalls"));
    assert.equal((await f.request("drafts")).data.length,14);
    const again=await f.request("work/say?json=1",a.msg);
    assert.equal(again.data.task,a.task);
    assert.equal(f.snapshots.length,1);
    assert.equal((await f.request("drafts")).data.length,14);
  }finally{await f.close()}
});

test("a model lookup by draft number cannot cross tasks, ordinary chat or routine storage",async()=>{
  const f=await rig();
  try{
    f.save(here,"Volunteer note","Wintergreen tent");
    f.save(there,"Market note","Mulberry basket");
    f.save(main,"Tournament note","Basketball jersey");
    const a=await f.submit(here),b=await f.submit(there);
    await f.submit(main,undefined,true);
    f.w.db.prepare("insert into drafts(ts,scope,title,body) values(?,?,?,?)").run(Date.now(),"routine-34","Routine note","Freesia vase");
    const ids=["Volunteer","Market","Tournament","Routine"].map(n=>f.row(n+" note"));
    const expected=["Wintergreen tent","Mulberry basket","Basketball jersey","Freesia vase"];
    const checks:boolean[][]=[],leaks:string[]=[];
    f.actions.set(look,async turn=>{
      const results=[];
      for(let i=0;i<ids.length;i++){
        const result=await turn.invoke("read_draft",{id:ids[i]},okSignal());
        const contains=result.text.includes(expected[i]!);
        if(contains && i!==checks.length)leaks.push(checks.length+" read "+i);
        results.push(!result.failed&&contains);
      }
      checks.push(results);
    });
    await f.submit(look,a.thread);await f.submit(look,b.thread);await f.submit(look,undefined,true);
    console.log("DRAFTREAD",JSON.stringify({checks,leaks}));
    assert.equal(checks.length,3);
    const all=await f.request("drafts");
    assert.equal(all.data.length,4);assert.ok(all.data.every((r:any)=>!("body" in r)));
    for(let i=0;i<ids.length;i++){
      const path="drafts/"+ids[i];
      assert.equal((await f.request(path)).data.body,expected[i]);
      assert.equal((await f.request(path,undefined,"fixture-invalid")).status,401);
    }
    assert.deepEqual(leaks,[]);
    assert.deepEqual(checks,[[true,false,false,false],[false,true,false,false],[false,false,true,false]]);
  }finally{await f.close()}
});

test("two overlapping draft tools keep their original conversation across delayed delivery and duplicate sends",async()=>{
  const f=await rig();
  let begin!:()=>void,resume!:()=>void;
  const waiting=new Promise<void>(r=>begin=r),hold=new Promise<void>(r=>resume=r);
  const calls:Promise<unknown>[]=[];
  try{
    f.actions.set(here,async turn=>{
      begin();await hold;
      assert.equal((await turn.invoke("save_draft",{title:"Early",body:"First group"},okSignal())).failed,false);
    });
    f.save(there,"Late","Second group");
    const msg=f.input(here);
    const first=f.request("work/say?json=1",msg);calls.push(first);
    await waiting;
    const duplicate=f.request("work/say?json=1",msg);calls.push(duplicate);
    const other=await f.request("work/say?json=1",f.input(there));
    assert.equal(other.data.ok,true);
    resume();
    const r=await first;assert.equal(r.data.ok,true);assert.equal((await duplicate).data.task,r.data.task);
    assert.equal(f.snapshots.length,2);
    const views=[];
    for(const thread of [r.data.thread,other.data.thread])views.push((await f.submit(look,thread)).seen.drafts.map(d=>d.title));
    console.log("DRAFTOVERLAP",JSON.stringify(views));
    assert.deepEqual(views,[["Early"],["Late"]]);
    assert.equal((await f.request("drafts")).data.length,2);
  }finally{resume();await Promise.allSettled(calls);await f.close()}
});

test("a late or aborted draft call cannot create another version once the turn has returned",async()=>{
  const f=await rig();
  try{
    let saved:CodexTurn|undefined;
    f.actions.set(here,async turn=>{
      saved=turn;
      const ac=new AbortController();ac.abort();
      assert.equal((await turn.invoke("save_draft",{title:"Unsent",body:"Aborted"},ac.signal)).failed,true);
    });
    // An invoked tool may have failed, so inspect storage, not simulated success.
    await f.request("work/say?json=1",f.input(here));
    assert(saved);assert.equal((await f.request("drafts")).data.length,0);
    f.actions.set(there,async turn=>{saved=turn});
    await f.submit(there);
    const late=await saved.invoke("save_draft",{title:"Too late",body:"After the response"},okSignal());
    assert.equal((await f.request("drafts")).data.length,0);assert.equal(late.failed,true);
  }finally{await f.close()}
});

const wk=process.env.WINGMAN_TEST_WEBKIT;
for (const width of [390,820,1280])
test("paired main chat sees its own saved draft only while a different project has the same title at "+width,
  {skip:!wk&&!Browsers.here?"no browser":false,timeout:55000},async t=>{
  const f=await rig(),b=await(wk?webkit:chromium).launch({headless:true,executablePath:wk||process.env.WINGMAN_CHROMIUM});
  t.after(async()=>{await b.close();await f.close()});
  const p=await b.newPage({viewport:{width,height:830},hasTouch:width<1000,colorScheme:width===820?"dark":"light",reducedMotion:"reduce"});
  p.setDefaultTimeout(10000);
  const errors:string[]=[];p.on("pageerror",e=>errors.push(e.message));
  const title="Weekly update";
  f.save(here,title,"Volunteer schedule");
  await f.submit(here);
  const foreign=f.row(title);
  f.save(main,title,"Home team schedule");
  const site="http://127.0.0.1:"+f.port;
  await p.goto(site+"/app");
  await p.getByText("I set up this server myself").click();
  await p.getByPlaceholder("Key of your server").fill("test-local-audit");
  await p.getByRole("button",{name:"Come in"}).click();
  await p.waitForSelector(".desk");
  async function send(text:string){
    const box=p.locator(".field textarea");
    if(!await box.isVisible())await p.locator(".side .wingman").click();
    await box.fill(text);
    const ack=p.waitForResponse(r=>new URL(r.url()).pathname==="/v1/say");
    await p.locator(".field").getByRole("button",{name:"Send",exact:true}).click();
    const response=await ack;
    assert.equal(response.status(),200);assert.equal(response.request().postDataJSON().replyBinding,f.w.replyBinding());
    await p.locator(".turn").filter({has:p.locator(".you").filter({hasText:text})})
      .locator(".said").filter({hasText:"Sample copy for your review."}).waitFor();
    return f.snapshots.at(-1)!;
  }
  const initial=await send(main);
  const own=f.row(title);assert(own>foreign);
  await p.reload();await p.waitForSelector(".desk");
  const after=await send(look);
  const ids=[initial,after].map(row=>row.drafts.map(d=>d.id));
  console.log("DRAFTWEB",JSON.stringify({width,ids,calls:f.snapshots.length}));
  if(process.env.PROOF_DIR)await p.screenshot({path:join(process.env.PROOF_DIR,process.env.PHASE+"-"+width+"-draft.png")});
  assert.deepEqual(ids,[[],[own]]);
  assert.equal(f.snapshots.length,3);assert.deepEqual(errors,[]);
  assert.equal((await f.request("drafts")).data.length,2);
  assert.equal(f.starts(),0);
});

test("losing the managed request link mid-turn blocks both draft retrieval and storage",async()=>{
  const f=await rig();
  try{
    f.save(here,"Teams","Cedar assembly");
    const a=await f.submit(here),id=f.row("Teams");
    const seen:unknown[]=[];
    f.actions.set(look,async turn=>{
      const ref=f.w.work.current!.ref;
      const n=f.w.db.prepare("UPDATE owner_work SET task=NULL WHERE ref=?").run(ref);
      assert.equal(n.changes,1);
      const read=await turn.invoke("read_draft",{id},okSignal());
      const save=await turn.invoke("save_draft",{title:"Wrong place",body:"Never saved"},okSignal());
      seen.push(read.failed,read.text.includes("Cedar assembly"),save.failed);
    });
    await f.request("work/say?json=1",f.input(look,a.thread));
    console.log("DRAFTUNBOUND",JSON.stringify(seen));
    assert.deepEqual(seen,[true,false,true]);
    assert.equal((await f.request("drafts")).data.length,1);
  }finally{await f.close()}
});

test("legacy owner drafts remain available in main and Activity while a managed conversation stays empty",async()=>{
  const f=await rig();
  try{
    f.w.db.prepare("insert into drafts(ts,scope,title,body) values(?,?,?,?)").run(1,"me","Old outline","Tamarind notes");
    const read:string[]=[];
    f.actions.set(look,async turn=>{
      const r=await turn.invoke("read_draft",{id:1},okSignal());
      read.push(r.failed?"unavailable":r.text.includes("Tamarind notes")?"owner":"unexpected");
    });
    const a=await f.submit(look,undefined,true),b=await f.submit(look);
    assert.equal((await f.request("drafts/1")).data.body,"Tamarind notes");
    assert.deepEqual(read,["owner","unavailable"]);
    assert.deepEqual(a.seen.drafts.map(d=>d.title),["Old outline"]);
    assert.deepEqual(b.seen.drafts,[]);
  }finally{await f.close()}
});
