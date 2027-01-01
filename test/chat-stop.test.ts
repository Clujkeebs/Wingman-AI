import assert from "node:assert/strict";
import {test,type TestContext} from "node:test";
import {randomUUID} from "node:crypto";
import {join} from "node:path";
import {chromium,webkit,type Page} from "playwright-core";
import {Browsers} from "../src/hands/browser.ts";
import {COOKIE} from "../src/brain/doors.ts";
import {local} from "./audit-rig.ts";

const garden="Draft a short welcome note for the garden club.";
const ball="How would you judge this basketball trade?";
const recipe="What makes a pizza crust chewy?";
const stopped="An answer from the provider after Stop.";
const wait=(n:number)=>new Promise<void>(resolve=>setTimeout(resolve,n));
async function until(check:()=>boolean){
  for(let n=0;n<300;n++){if(check())return;await wait(15)}
  assert.fail("The expected request state never arrived.");
}
async function service(t:TestContext){
 const f=await local(),{w,request}=f;
 const url="http://127.0.0.1:"+f.port;
 const calls:{text:string,release:()=>void,signal:AbortSignal}[]=[];
 let work:ReturnType<typeof request>|undefined;
 w.chatgpt.account=async()=>({connected:true});
 w.chatgpt.ask=async()=>{throw Error("unexpected advice route")};
 w.chatgpt.agent=async(job,signal)=>{
   assert.ok(signal);
   const text=job.prompt.split("Current owner goal:\n").at(-1)!;
   await new Promise<void>(resolve=>{
     calls.push({text,release:resolve,signal});
     if(signal.aborted)resolve();
     else signal.addEventListener("abort",()=>resolve(),{once:true});
   });
   // Intentionally return a successful-looking late result even on abort.
   return {text:signal.aborted?stopped:text===garden?"Welcome to our garden.":"A regular answer.",model:"fixture",input:8,output:7};
 };
 t.after(async()=>{for(const a of calls)a.release();await work;await f.close()});
 assert.equal((await request("ais/reply",{choice:"chatgpt"})).status,200);
 const route={replyBinding:w.replyBinding(),requireCodex:true,originDevice:"ipad"};
 const project=async()=>{
   const ref=randomUUID();
   work=request("work/say?json=1",{...route,text:garden,ref});
   await until(()=>calls.some(c=>c.text===garden));
   return {ref,end:async()=>{
     calls.find(x=>x.text===garden)!.release();
     const r=await work!;
     assert.equal(r.status,200);assert.equal(r.data.ok,true);
     assert.equal(r.data.say,"Welcome to our garden.");
     assert.equal(w.work.state(ref),"completed");
   }};
 };
 function state(ref:string){return w.db.prepare("SELECT id,ok,reply,done_ms,tokens_in FROM tasks WHERE client_ref=?").get(ref)}
 function aborted(text:string){return calls.find(x=>x.text===text)?.signal.aborted}
 const pair=w.doors.make("Synthetic test");
 const owner=async(path:string,body?:unknown,d=pair,headers={})=>{
   const res=await fetch(url+"/v1/"+path,{method:body?"POST":"GET",headers:{
    cookie:COOKIE+"="+d.key,origin:url,"x-wingman-task-view":"1","x-wingman-chat-view":"1",
    "sec-fetch-site":"same-origin","content-type":"application/json",...headers},
    body:body?JSON.stringify(body):undefined});
   return {status:res.status,data:await res.json() as any,cache:res.headers.get("cache-control")};
 };
 const say=async(text:string)=>{
   const ref=randomUUID();
   const reply=await owner("say",{text,ref,ack:true,replyBinding:w.replyBinding(),desk:true});
   assert.equal(reply.status,200);assert.ok(reply.data.id>0);
   await until(()=>aborted(text)===false);
   return {ref,task:reply.data.id};
 };
 return {...f,url,calls,project,state,aborted,owner,pair,say,route};
}

test("an interrupted bound text reply cannot commit a successful late completion",async t=>{
 const f=await service(t),ref=randomUUID();
 const work=await f.project();
 const send=f.request("say-bound?json=1",{...f.route,text:ball,ref});
 await until(()=>f.aborted(ball)===false);
 const cancel=await f.request("tasks/interrupt",{refs:[ref]});
 assert.deepEqual(cancel.data.stopped,[ref]);
 const reply=await send;
 const row=f.state(ref)!;
 console.log("CHATLATE",JSON.stringify({ok:reply.data.ok,saved:row.ok,late:row.reply===stopped,project:f.aborted(garden)}));
 assert.equal(f.aborted(garden),false);await work.end();
 assert.equal(reply.status,200);assert.equal(reply.data.ok,false);assert.equal(row.ok,0);
 assert.notEqual(row.reply,stopped);
 assert.match(String(row.reply),/Check any actions/i);
 assert.equal(row.tokens_in,15);
 assert.doesNotMatch(JSON.stringify(reply.data),/after Stop/);
 assert.equal(f.calls.length,2);assert.equal(f.starts(),0);
});

test("a paired owner can request one chat stop with a separate project and a sibling chat active",async t=>{
 const f=await service(t),a=await f.project();
 const b=await f.say(ball),c=await f.say(recipe);
 const board=await f.owner("task-controls");
 assert.equal(board.status,200);assert.match(board.cache??"",/no-store/);
 const rows=board.data.chats??[];
 console.log("CHATBOARD",JSON.stringify({available:rows.length,projects:board.data.jobs.length}));
 assert.equal(rows.length,2);
 assert.equal(JSON.stringify(rows).includes(ball),false);
 assert.deepEqual(rows.map((r:any)=>r.task).sort(),[b.task,c.task].sort());
 const target=rows.find((x:any)=>x.task===b.task);
 assert.equal(target.ref,b.ref);assert.ok(target.stop);
 const cmd={...b,action:"stopReply",confirmed:true,proof:target.stop};
 const write=(payload:unknown,door=f.pair,headers={})=>f.owner("task-controls",payload,door,headers);
 assert.equal((await write({...cmd,confirmed:false})).status,400);
 assert.equal((await write({...cmd,task:c.task})).status,409);
 assert.equal((await write({...cmd,ref:a.ref})).status,409);
 assert.equal((await write({...cmd,text:"do not send"})).status,400);
 assert.equal((await write({...cmd,action:"cancel"})).status,400);
 const second=f.w.doors.make("Other paired browser");
 assert.equal((await write(cmd,second)).status,409);
 for(const d of [f.w.doors.make("Demo guest",19),f.w.doors.make("Assistant",0,"helper")]){
   assert.equal((await write(cmd,d)).status,403);
 }
 assert.equal((await write(cmd,f.pair,{"x-wingman-task-view":""})).status,403);
 assert.equal((await write(cmd,f.pair,{origin:"https://other.invalid"})).status,403);
 assert.equal(f.aborted(ball),false);
 const pair=await Promise.all([write(cmd),write(cmd)]);
 assert.deepEqual(pair.map(x=>x.status),[202,202]);assert.deepEqual(pair[0]!.data,pair[1]!.data);
 assert.equal(pair[0]!.data.ref,b.ref);assert.equal(pair[0]!.data.action,"stopReply");
 await until(()=>f.state(b.ref)?.done_ms!=null);
 assert.equal(f.state(b.ref)?.ok,0);assert.equal(f.aborted(ball),true);
 assert.equal(f.aborted(garden),false);assert.equal(f.aborted(recipe),false);
 const live=(await f.owner("task-controls")).data.chats;
 assert.deepEqual(live.map((x:any)=>x.task),[c.task]);
 const outdated={...c,action:"stopReply",confirmed:true,proof:live[0].stop};
 f.calls.find(x=>x.text===recipe)!.release();
 await until(()=>f.state(c.ref)?.done_ms!=null);
 assert.equal((await write(outdated)).status,409);assert.equal(f.state(c.ref)?.ok,1);
 await a.end();assert.equal(f.calls.length,3);assert.equal(f.starts(),0);
});

const wk=process.env.WINGMAN_TEST_WEBKIT;
async function pair(p:Page,url:string){
 await p.goto(url+"/app");await p.getByText("I set up this server myself").click();
 await p.getByPlaceholder("Key of your server").fill("test-local-audit");
 await p.getByRole("button",{name:"Come in"}).click();await p.waitForSelector(".desk");
 const box=p.locator(".field textarea");
 if(!await box.isVisible())await p.locator(".side .wingman").click();
 return box;
}
for(const width of [390,820,1280])test("chat Stop during a project acts only on the confirmed reply at "+width,
 {skip:!wk&&!Browsers.here?"no browser":false,timeout:42000},async t=>{
 const f=await service(t);
 const b=await(wk?webkit:chromium).launch({headless:true,executablePath:wk||process.env.WINGMAN_CHROMIUM});
 try{
   const p=await b.newPage({viewport:{width,height:width===390?844:940},hasTouch:width<1000,reducedMotion:"reduce",colorScheme:width===820?"dark":"light"});
   p.setDefaultTimeout(11000);
   const box=await pair(p,f.url);
   const errors:string[]=[],dialogs:string[]=[],writes:string[]=[];
   p.on("pageerror",e=>errors.push(e.message));
   p.on("request",q=>{const path=new URL(q.url()).pathname;if(q.method()==="POST"&&path.startsWith("/v1/"))writes.push(path)});
   const a=await f.project();
   await p.locator(".composer .halt").filter({hasText:"View tasks"}).waitFor();
   await box.fill(ball);
   const ack=p.waitForResponse(q=>new URL(q.url()).pathname==="/v1/say");
   await p.locator(".field").getByRole("button",{name:"Send",exact:true}).click();
   const received=await ack;assert.equal(received.status(),200);
   const ref=received.request().postDataJSON().ref;
   await until(()=>f.aborted(ball)===false);
   const stop=p.locator(".composer .halt").filter({hasText:/^Stop$/});
   await stop.waitFor();
   const draft="  What about the draft pick?  ";
   await box.fill(draft);
   p.on("dialog",async d=>{dialogs.push(d.message());if(dialogs.length===1)await d.dismiss();else await d.accept()});
   const read=p.waitForResponse(q=>q.request().method()==="GET"&&new URL(q.url()).pathname==="/v1/task-controls");
   await stop.click();await read;
   for(let k=0;k<200&&!dialogs.length&&!(await p.locator(".room .task-page").isVisible());k++)await wait(15);
   const redirected=await p.locator(".room .task-page").isVisible();
   console.log("STOPCHOICE",JSON.stringify({width,dialogs:dialogs.length,redirected,writes}));
   if(process.env.PROOF_DIR)await p.screenshot({path:join(process.env.PROOF_DIR,process.env.PHASE+"-confirm-"+width+".png")});
   assert.equal(dialogs.length,1);assert.equal(redirected,false);assert.match(dialogs[0]!,/this reply/i);
   assert.equal(f.aborted(garden),false);assert.equal(f.aborted(ball),false);assert.equal(await box.inputValue(),draft);
   const stoppedReply=p.waitForResponse(r=>r.request().method()==="POST"&&new URL(r.url()).pathname==="/v1/task-controls");
   await stop.click();
   assert.equal((await stoppedReply).status(),202);
   await until(()=>f.state(ref)?.done_ms!=null);
   await p.locator(".composer .halt").filter({hasText:"View tasks"}).waitFor();
   assert.equal(f.state(ref)?.ok,0);assert.equal(f.aborted(ball),true);
   assert.equal(f.aborted(garden),false);assert.equal(f.w.work.state(a.ref),"running");
   assert.equal(await box.inputValue(),draft);
   assert.equal(await p.locator(".turn .you").count(),1);
   assert.equal(await p.getByText(stopped,{exact:true}).count(),0);
   if(process.env.PROOF_DIR)await p.screenshot({path:join(process.env.PROOF_DIR,process.env.PHASE+"-after-"+width+".png")});
   await a.end();
   await p.locator(".composer .halt").waitFor({state:"hidden"});
   assert.equal(f.calls.length,2);assert.equal(f.starts(),0);
   console.log("CHATSTOP",JSON.stringify({width,dialogs:dialogs.length,writes,chat:f.state(ref)?.ok,work:f.w.work.state(a.ref),draft:await box.inputValue()===draft,errors}));
   assert.equal(dialogs.length,2);assert.deepEqual(writes,["/v1/say","/v1/task-controls"]);
   assert.deepEqual(errors,[]);assert.equal(await box.inputValue(),draft);
 }finally{await b.close()}
});

test("a second browser and a signed-out browser cannot use a chat stop after sign-out",async t=>{
 const f=await service(t);
 const b=await f.say(ball), second=f.w.doors.make("Tablet");
 const board=(await f.owner("task-controls")).data;
 assert.equal(board.chats.length,1);
 const write={...b,action:"stopReply",proof:board.chats[0].stop,confirmed:true};
 assert.equal((await f.owner("task-controls",undefined,second)).data.chats.length,0);
 assert.equal((await f.owner("task-controls",undefined,f.pair,{"x-wingman-chat-view":""})).data.chats,undefined);
 f.w.doors.close(0,f.pair.door.id);
 assert.equal((await f.owner("task-controls",write)).status,403);
 assert.equal((await f.owner("task-controls",write,second)).status,409);
 assert.equal(f.aborted(ball),false);
 f.calls[0]!.release();await until(()=>f.state(b.ref)?.done_ms!=null);
 assert.equal(f.state(b.ref)?.ok,1);
});

for(const fault of ["old service","read superseded","lost stop acknowledgement","after reload"] as const){
 test("chat Stop on a phone, "+fault,{skip:!wk&&!Browsers.here?"no browser":false,timeout:36000},async t=>{
  const f=await service(t);
  const browser=await(wk?webkit:chromium).launch({headless:true,executablePath:wk||process.env.WINGMAN_CHROMIUM});
  try{
    const p=await browser.newPage({viewport:{width:390,height:844},hasTouch:true});
    p.setDefaultTimeout(9000);
    const box=await pair(p,f.url),writes:string[]=[],errors:string[]=[];
    p.on("request",q=>{const path=new URL(q.url()).pathname;if(q.method()==="POST"&&path.startsWith("/v1/"))writes.push(path)});
    p.on("pageerror",e=>errors.push(e.message));
    const dialogs:string[]=[];
    p.on("dialog",async d=>{dialogs.push(d.message());await d.accept()});
    await box.fill(ball);
    const ack=p.waitForResponse(q=>new URL(q.url()).pathname==="/v1/say");
    await p.locator(".field").getByRole("button",{name:"Send",exact:true}).click();
    const response=await ack;
    assert.equal(response.status(),200);
    const ref=response.request().postDataJSON().ref;
    await until(()=>f.aborted(ball)===false);
    if(fault==="after reload"){
      await p.reload();await p.waitForSelector(".desk");
      if(!await box.isVisible())await p.locator(".side .wingman").click();
      await p.locator(".turn .you").filter({hasText:ball}).waitFor();
    }
    const draft="  The next question.  ";
    await box.fill(draft);
    const stop=p.locator(".composer .halt").filter({hasText:/^Stop$/});await stop.waitFor();
    let reads=0,writeStatus=0;
    await p.route("**/v1/task-controls",async route=>{
      const q=route.request();
      if(q.method()==="POST"){
        const r=await route.fetch();
        writeStatus=r.status();
        if(fault==="lost stop acknowledgement")return route.abort("failed");
        return route.fulfill({response:r});
      }
      reads++;
      if(fault==="old service")return route.fulfill({json:{active:false,jobs:[]}});
      if(fault==="read superseded"){
        const stale=await route.fetch();
        f.calls[0]!.release();
        await until(()=>f.state(ref)?.done_ms!=null);
        await p.locator(".turn .said").filter({hasText:"A regular answer."}).waitFor();
        return route.fulfill({response:stale});
      }
      return route.continue();
    });
    const read=p.waitForResponse(q=>q.request().method()==="GET"&&new URL(q.url()).pathname==="/v1/task-controls");
    await stop.click();await read;
    const stopExpected=fault==="lost stop acknowledgement"||fault==="after reload";
    if(fault==="old service"){
      await p.getByText("Update the server to stop one reply safely.",{exact:true}).first().waitFor();
      f.calls[0]!.release();
    }
    await until(()=>f.state(ref)?.done_ms!=null && (!stopExpected || writeStatus===202));
    await stop.waitFor({state:"hidden"});
    // Let the board response settle before checking the absence of a confirmation.
    await p.evaluate(()=>new Promise<void>(r=>requestAnimationFrame(()=>requestAnimationFrame(()=>r()))));
    const state=f.state(ref)!;
    console.log("CHATRECOVERY",JSON.stringify({fault,dialogs:dialogs.length,writes,reads,writeStatus,ok:state.ok,draft:await box.inputValue()===draft,errors}));
    assert.equal(f.aborted(ball),stopExpected);
    assert.equal(state.ok,stopExpected?0:1);
    assert.equal(reads,1);assert.equal(dialogs.length,Number(stopExpected));
    assert.deepEqual(writes,stopExpected?["/v1/say","/v1/task-controls"]:["/v1/say"]);
    assert.equal(await box.inputValue(),draft);
    assert.deepEqual(errors,[]);assert.equal(f.calls.length,1);
  }finally{await browser.close()}
 });
}

for(const [mode,width] of [["reply delayed",390],["approval delayed",820],["keep going",1280]] as const)
test("Stop in the composer protects the saved answer from a late model card / "+mode,{
 skip:!wk&&!Browsers.here?"no browser":false,timeout:40000
},async t=>{
 const f=await local(),w=f.w;
 const browser=await(wk?webkit:chromium).launch({headless:true,executablePath:wk||process.env.WINGMAN_CHROMIUM});
 let resume!:()=>void,paused=false,settled=false,gates=0,asked=0;
 const ready=new Promise<void>(r=>resume=r);
 t.after(async()=>{resume();await browser.close();await f.close()});
 const id=Number(w.db.prepare("insert into ais(preset,name,url,model,key,ok) values('openai','Fixture','https://example.invalid/v1','orchard','',1)").run().lastInsertRowid);
 w.chooseReply(id);
 w.canDo({},"ipad",["texts"],()=>{});
 const fixture="Garden club meets on Saturday.";
 const gate=w.gateTool.bind(w);
 w.gateTool=async(name,args,...rest)=>{
   if(name==="mcp__wingman__show"){
     gates++;
     if(mode==="approval delayed"){paused=true;await ready;settled=true}
   }
   return gate(name,args,...rest);
 };
 w.ais.chat=async(ai,messages,opts)=>{
   assert.equal(ai.id,id);
   const out={model:ai.model,input:4,output:5,ms:1,firstTokenMs:1};
   if(messages.at(-1)?.role==="tool")return {...out,text:"Your note is ready."};
   assert.ok(opts?.tools?.some(tool=>tool.name==="show"));
   asked++;
   if(mode!=="approval delayed"){paused=true;await ready;settled=true}
   const args=JSON.stringify({card:{kind:"text",text:fixture}});
   return {...out,text:"",calls:[{name:"show",id:"garden",args}]};
 };
 w.ais.fetcher=async()=>{throw Error("No provider calls")};
 const p=await browser.newPage({viewport:{width,height:width===390?844:940},hasTouch:width<1000,
    reducedMotion:"reduce",colorScheme:width===820?"dark":"light"});
 p.setDefaultTimeout(8500);
 const box=await pair(p,"http://127.0.0.1:"+f.port);
 const writes:string[]=[],dialogs:string[]=[],errors:string[]=[];
 p.on("request",q=>{const path=new URL(q.url()).pathname;if(q.method()==="POST"&&path.startsWith("/v1/"))writes.push(path)});
 p.on("pageerror",e=>errors.push(e.name));
 const keep=mode==="keep going";
 p.on("dialog",async d=>{dialogs.push(d.message()); if(keep)await d.dismiss();else await d.accept()});
 const ack=p.waitForResponse(q=>new URL(q.url()).pathname==="/v1/say");
 await box.fill(garden);await p.locator(".field").getByRole("button",{name:"Send",exact:true}).click();
 const sent=await ack;assert.equal(sent.status(),200);
 const ref=sent.request().postDataJSON().ref;
 await until(()=>paused);
 const draft="  Invite the neighbors too.  ";
 await box.fill(draft);
 const stop=p.locator(".composer .halt").filter({hasText:/^Stop$/});
 const action=keep?null:p.waitForResponse(r=>r.request().method()==="POST"&&new URL(r.url()).pathname==="/v1/task-controls");
 await stop.click();await until(()=>dialogs.length===1);
 const state=()=>w.db.prepare("select id,ok from tasks where client_ref=?").get(ref);
 if(action){
   const reply=await action;assert.equal((await reply.json()).accepted,true);
   assert.equal(reply.request().postDataJSON().ref,ref);
   await until(()=>state()?.ok===0);
 }
 resume();await until(()=>settled&&state()?.ok!=null);
 await stop.waitFor({state:"hidden"});
 await p.waitForTimeout(350);
 const cards=()=>w.shelf.ofTask(Number(state()?.id)).length;
 const held=await box.inputValue()===draft;
 const total=Number(w.db.prepare("select count(*) n from cards").get()?.n);
 console.log("COMPOSERSTOP",JSON.stringify({mode,width,gates,asked,held,writes,cards:cards(),total,ok:state()?.ok}));
 assert.deepEqual(errors,[]);assert.equal(dialogs.length,1);assert.match(dialogs[0]!,/this reply/i);
 assert.deepEqual(writes,keep?["/v1/say"]:["/v1/say","/v1/task-controls"]);
 assert.equal(held,true);assert.equal(asked,1);assert.equal(f.starts(),0);
 assert.equal(state()?.ok,keep?1:0);
 assert.equal(total,keep?1:0);assert.equal(cards(),total);
 assert.equal(gates,mode==="reply delayed"?0:1);
 await p.reload();await p.waitForSelector(".desk");
 if(!await box.isVisible())await p.locator(".side .wingman").click();
 await p.getByText(garden,{exact:true}).first().waitFor();
 if(keep)await p.getByText(fixture,{exact:true}).first().waitFor();
 assert.equal(await p.getByText(fixture,{exact:true}).count(),keep?1:0);
 if(process.env.PROOF_DIR)await p.screenshot({path:join(process.env.PROOF_DIR,process.env.PHASE+"-reopened-"+width+".png")});
});

for(const [issue,width] of [["interrupted",390],["finished",820],["after done",1280]] as const)
test("the saved reply requires a complete model stream / "+issue,{
  skip:!wk&&!Browsers.here?"no browser":false,timeout:45000
},async t=>{
 const f=await local(),w=f.w;
 const browser=await(wk?webkit:chromium).launch({headless:true,executablePath:wk||process.env.WINGMAN_CHROMIUM});
 let release!:()=>void,started=false,gates=0;
 const ready=new Promise<void>(r=>release=r);
 t.after(async()=>{release();await browser.close();await f.close()});
 const id=Number(w.db.prepare("insert into ais(preset,name,url,model,key,ok) values('openai','Example','https://example.invalid/v1','sprout','',1)").run().lastInsertRowid);
 w.chooseReply(id);
 w.canDo({},"ipad",["texts"],()=>{});
 const gate=w.gateTool.bind(w),models:string[]=[];
 w.gateTool=async(name,...rest)=>{if(name==="mcp__wingman__show")gates++;return gate(name,...rest)};
 const event=(delta:object)=>"data: "+JSON.stringify({choices:[{index:0,delta}]})+"\n\n";
 const text="The seedlings are ready on Friday.";
 const card=event({tool_calls:[{index:0,id:"club",function:{name:"show",arguments:JSON.stringify({card:{kind:"text",text}})}}]});
 const end="data: [DONE]\n\n";
 const answer="Welcome to the garden club.";
 w.ais.fetcher=async(_url,init)=>{
   const sent=JSON.parse(String(init?.body));
   models.push(sent.model);
   started=true;
   await ready;
   if(sent.messages.at(-1)?.role==="tool")return new Response(event({content:"I saved a note."})+end);
   return new Response(issue==="interrupted"?card:issue==="finished"?card+end:event({content:answer})+end+card+end);
 };
 const p=await browser.newPage({viewport:{width,height:width===390?844:940},hasTouch:width<1000,
   reducedMotion:"reduce",colorScheme:width===820?"dark":"light"});
 p.setDefaultTimeout(9500);
 const box=await pair(p,"http://127.0.0.1:"+f.port);
 const writes:string[]=[],errors:string[]=[];
 p.on("request",q=>{const path=new URL(q.url()).pathname;if(q.method()==="POST"&&path.startsWith("/v1/"))writes.push(path)});
 p.on("pageerror",e=>errors.push(e.name));
 const ack=p.waitForResponse(q=>new URL(q.url()).pathname==="/v1/say");
 await box.fill(garden);
 await p.locator(".field").getByRole("button",{name:"Send",exact:true}).click();
 const sent=await ack;assert.equal(sent.status(),200);
 const ref=sent.request().postDataJSON().ref;
 await until(()=>started);
 const draft="  Save the other draft for me.  ";
 await box.fill(draft);release();
 const rows=()=>w.db.prepare("select id,ok,reply,done_ms from tasks where client_ref=?").all(ref);
 await until(()=>rows()[0]?.done_ms!=null);
 const row=rows()[0]!;
 await p.getByText(String(row.reply),{exact:true}).first().waitFor();
 const held=await box.inputValue()===draft;
 const cards=w.shelf.ofTask(Number(row.id)).length;
 const show=issue==="finished";
 const data={issue,width,gates,cards,held,models,writes,ok:row.ok,reply:row.reply,rows:rows().length,errors,starts:f.starts()};
 console.log("WIREUI",JSON.stringify(data));
 if(process.env.PROOF_DIR)await p.screenshot({path:join(process.env.PROOF_DIR,process.env.PHASE+"-reply-"+width+".png")});
 assert.equal(row.ok,issue==="interrupted"?0:1);
 if(issue==="interrupted")assert.match(String(row.reply),/incomplete|ended early|cut short/i);
 else assert.equal(row.reply,show?"I saved a note.":answer);
 assert.deepEqual(models,show?["sprout","sprout"]:["sprout"]);
 assert.equal(cards,Number(show));assert.equal(gates,Number(show));
 assert.deepEqual(writes,["/v1/say"]);assert.equal(held,true);
 await p.reload();await p.waitForSelector(".desk");
 if(!await box.isVisible())await p.locator(".side .wingman").click();
 await p.getByText(String(row.reply),{exact:true}).first().waitFor();
 assert.equal(await p.getByText(text,{exact:true}).count(),Number(show));
 assert.deepEqual(writes,["/v1/say"]);
 assert.equal(rows().length,1);assert.equal(f.starts(),0);assert.deepEqual(errors,[]);
});
