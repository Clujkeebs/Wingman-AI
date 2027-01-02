import {test, type TestContext} from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {join} from "node:path";
import {chromium,webkit} from "playwright-core";
import {Browsers} from "../src/hands/browser.ts";
import {randomUUID} from "node:crypto";
import {AsyncLocalStorage} from "node:async_hooks";
import {WarmSession,baseOptions} from "../src/brain/agent.ts";
import {local} from "./audit-rig.ts";

const pause=(ms:number)=>new Promise<void>(resolve=>setTimeout(resolve,ms));
const names=["Rain garden invitation","Story club introduction","Lakeside notice"];
const lines=["Meet at the gate at nine.","Our readers meet on Friday.","Bring your own lunch."];
const questions=["Write a note inviting people to the rain garden.","Draft an introduction for a story club.","Write a short announcement for Lakeside park."];
type Session={session:WarmSession,scope:string,show:(n:number,detached?:boolean)=>Promise<string>,inScope:<T>(f:()=>T)=>T,end:()=>void};

async function start(t:TestContext){
 const f=await local(),w=f.w;
 const calls:Session[]=[],pending:Promise<any>[]=[];
 // No model process. Preserve the real session lifecycle, open context,
 // dispatch, registered tool server and SQLite task and receipt writes.
 t.mock.method(w.meter,"choose",()=>["claude-plan"]);
 t.mock.method(w.meter,"available",()=>({"claude-plan":true}));
 t.mock.method(WarmSession.prototype as any,"open",function(this:WarmSession){
   (this as any).q={close(){},interrupt:async()=>{}};
   const scope=w.work.current?.ref??"main";
   const run=AsyncLocalStorage.snapshot();
   const servers=baseOptions(w,"me").mcpServers as any;
   const handler=servers.wingman.instance._registeredTools.show.handler;
   const show=async(n:number,detached=false)=>{
     const doShow=async()=>{
       (this as any).onMessage({type:"assistant",message:{content:[{type:"tool_use",name:"mcp__wingman__show",input:{}}]}});
       const output=await handler({card:{kind:"text",text:lines[n],title:names[n]}},{});
       return String(output.content[0].text);
     };
     return detached?doShow():run(doShow);
   };
   calls.push({session:this,scope,show,inScope:f=>run(f),end:()=>run(()=>(this as any).onMessage({type:"result",result:"The note is ready.",is_error:false,session_id:"offline"}))});
 });
 t.after(async()=>{
   for(const x of calls)if(x.session.busy)x.end();
   await Promise.allSettled(pending);await f.close();
 });
 async function submit(n:number,device=n===0?"phone":"ipad"){
   const msg={ref:randomUUID(),text:questions[n],originDevice:device,replyBinding:w.replyBinding()};
   const path=n===0?"say-bound?json=1":"work/say?json=1";
   const result=f.request(path,msg);pending.push(result);
   const scope=n===0?"main":msg.ref;
   for(let k=0;k<300;k++){
     const job=calls.find(x=>x.scope===scope&&x.session.busy);
     if(job){
       const id=job.session.currentTask;
       assert.ok(id);
       assert.equal(w.db.prepare("select client_ref from tasks where id=?").get(id)?.client_ref,msg.ref);
       return {...job,id,result,msg,path};
     }
     await pause(10);
   }
   assert.fail("Expected a distinct active session, got "+calls.length+" for "+n);
 }
 return {...f,calls,submit};
}

for(const mode of ["text","file"] as const){
 test("independent project writing stays attached to its own task while main chat answers, "+mode,{timeout:30000},async t=>{
    const {w,calls,submit,request,starts}=await start(t);
    w.canDo({},"ipad",mode==="text"?["texts"]:[],()=>{});
    const main=await submit(0),a=await submit(1),b=await submit(2);
    const all=[main,a,b];
    assert.equal(calls.length,3);
    assert.equal(new Set(all.map(x=>x.id)).size,3);
    for(const n of [2,1,0]){
      const job=all[n]!;
      const note=await job.show(n);
      assert.match(note,mode==="text"?/button to copy/:/handed over as a file/);
    }
    for(const n of [1,0,2]){
      const job=all[n]!;
      job.end();
      const r=await job.result;
      assert.equal(r.status,200);assert.equal(r.data.task,job.id);assert.equal(r.data.ok,true);
    }
    const duplicate=await request(a.path,a.msg);
    assert.equal(duplicate.data.task,a.id);assert.equal(calls.length,3);
    assert.equal(starts(),0);
    const board=(await request("tasks?n=100")).data;
    const inspect=(cards:any[])=>cards.map(({card})=>{
      assert.equal(card.kind,mode);
      if(mode==="text")return lines.indexOf(card.text);
      const file=w.shelf.open(card.id);
      assert.ok(file);
      const index=names.findIndex(name=>file.name===name+".txt");
      assert.equal(readFileSync(file.path,"utf8"),lines[index]);
      return index;
    });
    const saved=all.map(x=>inspect(w.shelf.ofTask(x.id)));
    const list=all.map(x=>inspect(board.find((r:any)=>r.id===x.id).cards));
    const receipts=[];
    for(const x of all){
      const data=(await request("deliveries/"+x.msg.ref)).data;
      assert.equal(data.task,x.id);assert.equal(data.ok,1);
      receipts.push(inspect(data.row.cards));
    }
    console.log("CARDSCOPE",JSON.stringify({mode,saved,list,receipts,sessions:calls.length}));
    for(const actual of [saved,list,receipts])assert.deepEqual(actual,[[0],[1],[2]]);
 });
}

test("a managed callback crossing the SDK boundary still uses its request, never the main session",async t=>{
  const {w,submit,starts}=await start(t);
  w.canDo({},"ipad",["texts"],()=>{});
  const a=await submit(1),main=await submit(0);
  const device=a.inScope(()=>w.warmDevice);
  await a.show(1,true);
  const actual=[main,a].map(x=>w.shelf.ofTask(x.id).map(c=>c.card.kind));
  console.log("DETACHED",JSON.stringify({device,expected:a.session.currentDevice,actual}));
  assert.deepEqual(actual,[[],["text"]]);
  assert.equal(device,"ipad");assert.equal(main.inScope(()=>w.warmDevice),"phone");
  a.end();main.end();await Promise.all([a.result,main.result]);
  assert.equal(starts(),0);
});

test("a stopped job cannot attach a late file to the main answer or interrupt a second job",async t=>{
  const {w,submit,request,starts}=await start(t);
  const main=await submit(0),a=await submit(1),b=await submit(2);
  const stop=await request("work/interrupt",{refs:[a.msg.ref]});
  assert.deepEqual(stop.data.stopped,[a.msg.ref]);
  await a.result;
  assert.equal(w.work.state(a.msg.ref),"cancelled");
  assert.equal(w.work.state(b.msg.ref),"running");
  const before=(await request("files")).data.length;
  const late=await a.show(1);
  const made=(await request("files")).data.length-before;
  const counts=[main,a,b].map(x=>w.shelf.ofTask(x.id).length);
  console.log("CANCELLED",JSON.stringify({made,counts}));
  assert.equal(made,0);assert.deepEqual(counts,[0,0,0]);
  assert.match(late,/not done|no longer active|stopped/i);
  assert.match(await b.show(2),/handed over as a file/);
  assert.match(await main.show(0),/handed over as a file/);
  b.end();main.end();
  await Promise.all([b.result,main.result]);
  assert.equal(w.work.state(b.msg.ref),"completed");
  assert.deepEqual([main,a,b].map(x=>w.shelf.ofTask(x.id).length),[1,0,1]);
  assert.equal(starts(),0);
});

test("a closed tool cannot post after completion, and another active work context cannot borrow it",async t=>{
  const {w,submit,starts}=await start(t);
  w.canDo({},"ipad",["texts"],()=>{});
  const a=await submit(1),b=await submit(2);
  const wrong=await b.inScope(()=>a.show(1,true));
  const first=w.shelf.ofTask(b.id).length;
  assert.match(await a.show(1),/button to copy/);
  a.end();await a.result;
  assert.equal(w.work.state(a.msg.ref),"completed");
  const late=await a.show(0,true);
  const counts=[a,b].map(x=>w.shelf.ofTask(x.id).length);
  const total=Number(w.db.prepare("select count(*) n from cards").get()?.n);
  console.log("SCOPEEND",JSON.stringify({first,counts,total}));
  assert.equal(first,0);assert.deepEqual(counts,[1,0]);assert.equal(total,1);
  for(const item of [wrong,late])assert.match(item,/not done|no longer active|stopped/i);
  b.end();await b.result;
  assert.equal(starts(),0);
});

test("a selected adapter can submit an allowed local writing tool result on each independent turn",async t=>{
  const f=await local(),w=f.w;
  t.after(f.close);
  const id=Number(w.db.prepare("insert into ais(preset,name,url,model,key,ok) values('openai','Fixture','https://example.invalid/v1','orchard','',1)").run().lastInsertRowid);
  w.chooseReply(id);
  w.canDo({},"ipad",["texts"],()=>{});
  const inputs=[1,2].map(n=>({text:questions[n],ref:randomUUID(),originDevice:"ipad",replyBinding:w.replyBinding()}));
  const seen:string[]=[],answers:string[]=[];
  w.ais.chat=async(ai,messages,opts)=>{
    assert.equal(ai.id,id);
    const current=inputs.findIndex(x=>x.ref===w.work.current?.ref);
    assert.ok(current>=0);
    const n=current+1,last=messages.at(-1)!;
    const o={model:ai.model,input:4,output:5,ms:1,firstTokenMs:1};
    if(last.role==="tool"){
      answers.push(String(last.content));
      return {...o,text:"Your note is ready."};
    }
    assert.ok(opts?.tools?.some(tool=>tool.name==="show"));
    seen.push(inputs[current]!.ref);
    const args=JSON.stringify({card:{kind:"text",text:lines[n]}});
    return {...o,text:"",calls:[{name:"show",id:"example",args}]};
  };
  const result=await Promise.all(inputs.map(x=>f.request("work/say?json=1",x)));
  assert.equal(result.every(x=>x.status===200&&x.data.ok),true);
  assert.equal(seen.length,2);assert.equal(new Set(seen).size,2);
  assert.equal(answers.length,2);assert.ok(answers.every(x=>x.includes("button to copy")));
  assert.deepEqual(result.map(x=>w.shelf.ofTask(x.data.task).map(c=>(c.card as any).text)),[[lines[1]],[lines[2]]]);
  assert.equal(f.starts(),0);
});

const wk=process.env.WINGMAN_TEST_WEBKIT;
test("browser main chat and Tasks read only their own writing during overlap and after reload",{
 skip:!wk&&!Browsers.here?"no browser":false,timeout:88000
},async t=>{
 const b=await(wk?webkit:chromium).launch({headless:true,executablePath:wk||process.env.WINGMAN_CHROMIUM});
 t.after(async()=>{await b.close()});
 const {w,calls,submit,starts,port}=await start(t);
 w.canDo({},"ipad",["texts"],()=>{});
 const p=await b.newPage({viewport:{width:390,height:844},reducedMotion:"reduce",hasTouch:true});
 p.setDefaultTimeout(10000);
 const posted:string[]=[],errors:string[]=[];
 p.on("pageerror",e=>errors.push(e.message));
 await p.goto("http://127.0.0.1:"+port+"/app");
 await p.getByText("I set up this server myself").click();
 await p.getByPlaceholder("Key of your server").fill("test-local-audit");
 await p.getByRole("button",{name:"Come in"}).click();await p.waitForSelector(".desk");
 p.on("request",r=>{
   if(r.method()==="POST" && /\/v1\/(say|work|task-controls|confirm)/.test(r.url()))posted.push(new URL(r.url()).pathname);
 });
 const input=p.locator(".field textarea");
 if(!await input.isVisible())await p.locator(".side .wingman").click();
 await input.fill(questions[0]!);
 await p.locator(".composer").getByRole("button",{name:"Send",exact:true}).click();
 for(let k=0;k<300&&!calls[0]?.session.busy;k++)await pause(10);
 const main=calls[0]!;
 assert.ok(main.session.busy);assert.equal(main.scope,"main");
 const project=await submit(1);
 assert.equal(calls.length,2);
 await project.show(1);project.end();assert.equal((await project.result).data.ok,true);
 await main.show(0);main.end();
 await p.getByText(lines[0]!,{exact:true}).first().waitFor();
 const live=await p.locator(".written .words").allTextContents();
 await p.reload();await p.waitForSelector(".desk");
 if(!await input.isVisible())await p.locator(".side .wingman").click();
 await p.getByText(lines[0]!,{exact:true}).first().waitFor();
 const loaded=await p.locator(".written .words").allTextContents();
 if(!await p.locator(".side").isVisible())await p.locator(".head .back").click();
 await p.getByRole("button",{name:"Tasks",exact:true}).click();
 const panel=p.locator(".room .task-page");
 await panel.getByRole("button").filter({hasText:questions[1]}).click();
 await panel.getByText("Reply saved",{exact:true}).first().waitFor();
 const detail=await panel.locator(".task-writing .words").allTextContents();
 const labels=(values:string[])=>values.map(v=>lines.indexOf(v));
 console.log("PROJECTCARD",JSON.stringify({live:labels(live),loaded:labels(loaded),detail:labels(detail),posted,errors}));
 if(process.env.PROOF_DIR)await p.screenshot({path:join(process.env.PROOF_DIR,process.env.PHASE+"-overlap.png")});
 await p.context().close();
 assert.deepEqual([live,loaded,detail],[[lines[0]],[lines[0]],[lines[1]]]);
 assert.deepEqual(posted,["/v1/say"]);assert.deepEqual(errors,[]);
 assert.equal(starts(),0);assert.equal(calls.length,2);
});
test("a waiting approval holds only that job's tools until the owner answers its own question",async t=>{
  const {w,submit,request,starts}=await start(t);
  w.canDo({},"ipad",["texts"],()=>{});
  const a=await submit(1),b=await submit(2);
  const pending=a.inScope(()=>w.askConfirm("Show the club copy?",["Synthetic permission."],false));
  const prompt=w.pendingApprovals().find(x=>x.text==="Show the club copy?");
  assert.ok(prompt);assert.equal(w.work.state(a.msg.ref),"waiting");
  const whileHeld=await a.show(1);
  const blockedCount=w.shelf.ofTask(a.id).length;
  const other=await b.show(2,true);
  const approved=await request("confirm",{id:prompt.id,ok:true});
  assert.equal(approved.data.ok,true);assert.equal(await pending,"approved");
  assert.equal(w.work.state(a.msg.ref),"running");
  assert.match(await a.show(1),/button to copy/);
  assert.match(other,/button to copy/);
  a.end();b.end();await Promise.all([a.result,b.result]);
  const counts=[a,b].map(x=>w.shelf.ofTask(x.id).length);
  const total=Number(w.db.prepare("select count(*) n from cards").get()?.n);
  console.log("HOLD",JSON.stringify({blockedCount,counts,total}));
  assert.equal(blockedCount,0);assert.deepEqual(counts,[1,1]);assert.equal(total,2);
  assert.match(whileHeld,/not done|no longer active|stopped/i);
  assert.equal(starts(),0);
});
