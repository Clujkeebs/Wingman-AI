import {chromium,webkit} from "playwright-core";
import {Browsers} from "../src/hands/browser.ts";
import {join} from "node:path";
import {test,type TestContext} from "node:test";
import assert from "node:assert/strict";
import {randomUUID} from "node:crypto";
import {local} from "./audit-rig.ts";
import {WarmSession} from "../src/brain/agent.ts";

const start="Please draft a two-line welcome for the Cassoway garden club.";
const other="Please draft a two-line greeting for the Winterlight choir.";
const later="Make it shorter.";
const compact="Use that as the basis for two headlines.";
const visible=(s:string)=>["Cassoway","Alabaster","Winterlight","Saffron","Newstone"].filter(n=>s.includes(n));

async function setup(t:TestContext){
 const inputs:{thread?:string,prompt:string}[]=[];
 let app=await local();
 function install(){
   const {w}=app;
   t.mock.method(w.meter,"choose",()=>["claude-plan"]);
   t.mock.method(w.meter,"available",()=>({"claude-plan":true}));
 }
 install();
 // Only replace the vendor process. Read the actual final SDK user payload.
 t.mock.method(WarmSession.prototype as any,"open",function(this:WarmSession){
   const stream=(this as any).input();
   (this as any).q={close(){},interrupt:async()=>{}};
   void (async()=>{
     const next=await stream.next();
     if(next.done)return;
     const prompt=next.value.message.content;
     inputs.push({thread:app.w.work.current?.thread,prompt});
     const result=prompt.endsWith(start)?"Alabaster blooms welcome visitors.":prompt.endsWith(other)?"Saffron songs greet guests.":"Newstone welcomes you.";
     (this as any).onMessage({type:"result",result,is_error:false,session_id:"fixture"});
   })();
 });
 t.after(async()=>{await app.close()});
 async function deliver(text:string,thread?:string,main=false){
   const n=inputs.length;
   const {w,request}=app;
   const msg={ref:randomUUID(),text,originDevice:"ipad",replyBinding:w.replyBinding(),...(thread?{thread}:{})};
   const r=await request(main?"say-bound?json=1":"work/say?json=1",msg);
   assert.equal(r.status,200);assert.equal(r.data.ok,true,JSON.stringify(r.data));
   assert.equal(r.data.lane,"quick");
   assert.equal(n+1,inputs.length);
   const capture=inputs[n]!;
   assert.equal(capture.thread,r.data.thread);
   assert.ok(capture.prompt.includes("Owner: "+text));
   assert.equal(app.starts(),0);
   return {received:visible(capture.prompt),task:r.data.task as number,thread:r.data.thread as string,ref:msg.ref};
 }
 const reopen=async()=>{
   const dir=app.dataDir;await app.close();app=await local(dir);install();
 };
 return {inputs,deliver,reopen,get f(){return app}};
}

for(const scenario of ["keep","reset","reset and restart","expired","unfinished","test row","sensitive","mismatched reference"] as const){
 test("request prompt from managed work observes the owner context boundary, "+scenario,{timeout:20000},async t=>{
   const r=await setup(t),a=await r.deliver(start);
   const b=await r.deliver(other);
   assert.notEqual(a.thread,b.thread);
   const {db}=r.f.w;
   const change=(set:string)=>db.prepare("UPDATE tasks SET "+set+" WHERE id=?").run(a.task);
   if(scenario.startsWith("reset"))assert.equal((await r.f.request("context/reset",{})).status,200);
   if(scenario==="reset and restart")await r.reopen();
   if(scenario==="expired")db.prepare("UPDATE tasks SET ts=? WHERE id=?").run(Date.now()-9*3600000,a.task);
   if(scenario==="unfinished")change("done_ms=null");
   if(scenario==="test row")change("origin='test'");
   if(scenario==="sensitive")change("reply='Alabaster is reading a password.'");
   if(scenario==="mismatched reference")change("client_ref=null");
   const follow=await r.deliver(later,a.thread);
   const again=await r.deliver(compact,a.thread);
   const kept=scenario==="keep";
   const first=kept?["Cassoway","Alabaster"]:[];
   console.log("SCOPE",JSON.stringify({scenario,first:follow.received,next:again.received}));
   assert.deepEqual(follow.received,first);
   assert.deepEqual(again.received,[...first,"Newstone"]);
   assert.equal(r.f.w.work.state(a.ref),"completed");
   if(scenario.startsWith("reset")){
     const saved=r.f.w.work.history(a.thread)!;
     assert.equal(saved.turns.length,3);
     assert.ok(JSON.stringify(saved).includes("Cassoway"));
     assert.equal(r.f.w.work.state(b.ref),"completed");
   }
 });
}

for(const link of ["intact","only the reference"] as const){
 test("after restarting, ordinary chat does not inherit managed work by "+link,{timeout:20000},async t=>{
   const r=await setup(t);
   const a=await r.deliver(start);
   if(link!=="intact")r.f.w.db.prepare("UPDATE owner_work SET task=null WHERE ref=?").run(a.ref);
   await r.reopen();
   const chat=await r.deliver(later,undefined,true);
   console.log("RESTORED",JSON.stringify({link,prior:chat.received}));
   assert.deepEqual(chat.received,[]);
 });
}

for(const restore of ["ordinary","reset","unfinished","failed","only task link","sensitive reply","sensitive request"] as const){
 test("ordinary model input after reopening storage, "+restore,{timeout:20000},async t=>{
   const r=await setup(t);
   const a=await r.deliver(start,undefined,restore!=="only task link");
   const {db}=r.f.w;
   if(restore==="reset")assert.equal((await r.f.request("context/reset",{})).status,200);
   if(restore==="unfinished")db.prepare("UPDATE tasks SET done_ms=null WHERE id=?").run(a.task);
   if(restore==="failed")db.prepare("UPDATE tasks SET ok=0 WHERE id=?").run(a.task);
   if(restore==="only task link")db.prepare("UPDATE tasks SET client_ref=null WHERE id=?").run(a.task);
   // Synthetic classification markers only.
   if(restore==="sensitive reply")db.prepare("UPDATE tasks SET reply='Alabaster is reading a password.' WHERE id=?").run(a.task);
   if(restore==="sensitive request")db.prepare("UPDATE tasks SET text='Cassoway is reading a password.' WHERE id=?").run(a.task);
   await r.reopen();
   const chat=await r.deliver(later,undefined,true);
   console.log("AFTERBOOT",JSON.stringify({restore,prior:chat.received}));
   assert.deepEqual(chat.received,restore==="ordinary"?["Cassoway","Alabaster"]:restore==="sensitive reply"?["Cassoway"]:[]);
 });
}

const wk=process.env.WINGMAN_TEST_WEBKIT;
test("paired chat after a restart does not send another task's answer with a short follow-up",
 {timeout:40000,skip:!wk&&!Browsers.here?"no browser":false}, async t=>{
  const r=await setup(t);
  const a=await r.deliver(start);
  r.f.w.db.prepare("UPDATE owner_work SET task=null WHERE ref=?").run(a.ref);
  await r.reopen();
  const browser=await (wk?webkit:chromium).launch({headless:true,executablePath:wk||process.env.WINGMAN_CHROMIUM});
  try{
    const p=await browser.newPage({viewport:{width:820,height:940},hasTouch:true,reducedMotion:"reduce",colorScheme:"dark"});
    p.setDefaultTimeout(12000);
    const errors:string[]=[],posts:string[]=[];
    p.on("pageerror",e=>errors.push(e.message));
    await p.goto("http://127.0.0.1:"+r.f.port+"/app");
    await p.getByText("I set up this server myself").click();
    await p.getByPlaceholder("Key of your server").fill("test-local-audit");
    await p.getByRole("button",{name:"Come in"}).click();
    await p.waitForSelector(".desk");
    p.on("request",req=>{if(req.method()==="POST"&&new URL(req.url()).pathname==="/v1/say")posts.push(req.postDataJSON().text)});
    const box=p.locator(".field textarea");
    if(!await box.isVisible())await p.locator(".side .wingman").click();
    await box.fill(later);
    const ack=p.waitForResponse(q=>new URL(q.url()).pathname==="/v1/say");
    await p.locator(".field").getByRole("button",{name:"Send",exact:true}).click();
    const send=await ack;
    assert.equal(send.status(),200);
    assert.equal(send.request().postDataJSON().replyBinding,r.f.w.replyBinding());
    await p.locator(".turn .said").filter({hasText:"Newstone welcomes you."}).waitFor();
    const displayed=await p.locator(".turn .you").allTextContents();
    const actual=visible(r.inputs.at(-1)!.prompt);
    console.log("PAIREDBOOT",JSON.stringify({posts,displayed,prior:actual,calls:r.inputs.length,errors}));
    if(process.env.PROOF_DIR)await p.screenshot({path:join(process.env.PROOF_DIR,process.env.PHASE+"-return.png")});
    assert.deepEqual(errors,[]);assert.deepEqual(posts,[later]);assert.deepEqual(displayed,[later]);
    assert.equal(r.inputs.length,2);assert.equal(r.inputs[1]!.thread,undefined);
    assert.deepEqual(actual,[]);assert.equal(r.f.starts(),0);
  }finally{await browser.close()}
});
