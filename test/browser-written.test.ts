import {test} from "node:test";
import assert from "node:assert/strict";
import {randomUUID} from "node:crypto";
import {join} from "node:path";
import {chromium, webkit, type Page} from "playwright-core";
import {Browsers} from "../src/hands/browser.ts";
import {buildServers} from "../src/brain/agent.ts";
import {local} from "./audit-rig.ts";

const wk=process.env.WINGMAN_TEST_WEBKIT;
const content="Saturday, 9:00 AM\nMeet by the west gate. Bring gloves.\n\nAdmission is free. Do not collect fees.\nReply by Wednesday at noon.";
const heading="Trail cleanup · volunteer note";
const prompt="Write a volunteer day invitation for Saturday and include the deadline.";
const finalReply="Here’s the invitation.";
const panel=(p:Page)=>p.locator(".room .task-page");
const open=async(p:Page)=>{
  if(!await p.locator(".side").isVisible())await p.locator(".head .back").click();
  await p.getByRole("button",{name:"Tasks",exact:true}).click();
  await panel(p).getByRole("button").filter({hasText:prompt}).click();
};
const copies=(p:Page)=>p.evaluate(()=>(window as any).captured as string[]);
const signal=()=>{let release!:()=>void;const ready=new Promise<void>(r=>release=r);return {release,ready}};
const shot=async(p:Page,name:string)=>{
 if(process.env.PROOF_DIR)await p.screenshot({path:join(process.env.PROOF_DIR,process.env.PHASE+"-"+name+"-"+p.viewportSize()!.width+".png")});
};

test("paired Tasks delivers the original written card across devices after the sender leaves",{
  skip:!wk&&!Browsers.here?"no browser":false,timeout:110000
},async t=>{
 const b=await(wk?webkit:chromium).launch({headless:true,executablePath:wk||process.env.WINGMAN_CHROMIUM});
 const f=await local(), other=await local(), w=f.w;
 const owner="http://127.0.0.1:"+f.port;
 const errors:string[]=[],writes:string[]=[],foreign:string[]=[],reads=new Map<Page,number>();
 const entered=signal(),write=signal(),written=signal(),finish=signal();
 t.after(async()=>{write.release();finish.release();await b.close();await f.close();await other.close()});
 async function pair(width:number){
  const p=await b.newPage({viewport:{width,height:width===390?844:906},hasTouch:width<1000,
      reducedMotion:"reduce",colorScheme:width===820?"dark":"light"});
  p.setDefaultTimeout(12000);
  p.on("pageerror",e=>errors.push(e.message));
  await p.addInitScript(()=>{
    // Never use the OS clipboard.
    const captured:string[]=(window as any).captured=[];
    Object.defineProperty(navigator,"clipboard",{value:{fixture:true, async writeText(text:string){
      if((window as any).denyCopy)throw Error("Unavailable");
      captured.push(text);
    }}});
  });
  await p.goto(owner+"/app");
  const connected=p.waitForEvent("websocket",s=>s.url().includes("/v1/dot"));
  await p.getByText("I set up this server myself").click();
  await p.getByPlaceholder("Key of your server").fill("test-local-audit");
  await p.getByRole("button",{name:"Come in"}).click();
  await p.waitForSelector(".desk");await connected;
  p.on("request",r=>{
    const u=new URL(r.url());
    if(/^https?:$/.test(u.protocol)&&u.origin!==owner)foreign.push(u.hostname);
    if(r.method()!=="GET"&&/^\/v1\/(say|task-controls|work|confirm|answer|share|tasks)/.test(u.pathname))writes.push(u.pathname);
    if(u.pathname==="/v1/tasks"&&u.searchParams.get("n")==="100")reads.set(p,(reads.get(p)??0)+1);
    if(u.pathname.startsWith("/v1/drafts"))foreign.push("private drafts");
  });
  return p;
 }
 const sender=await pair(390),phone=await pair(390),tablet=await pair(820),desktop=await pair(1280);
 const screens=[phone,tablet,desktop];
 const box=desktop.locator(".field textarea"),draft="  Keep this separate.\nAsk about the rain date.  ";
 await box.fill(draft);
 await desktop.locator(".composer input[type=file]").first().setInputFiles({name:"schedule.txt",mimeType:"text/plain",buffer:Buffer.from("Not part of the result")});
 await desktop.locator(".files .chip").waitFor();
 // Existing text-capable companion and real show handler. Only the model intent is simulated.
 const app={};w.canDo(app,"ipad",["texts"],()=>{});
 let id=0,calls=0,notice="";
 (w as any).runLane=async()=>{
   calls++;
   const row=w.db.prepare("SELECT id,text FROM tasks WHERE client_ref IS NOT NULL ORDER BY id DESC LIMIT 1").get()!;
   id=Number(row.id);assert.equal(row.text,prompt);
   entered.release();await write.ready;
   const tool=(buildServers(w,"me",{on:false}) as any).wingman.instance._registeredTools.show;
   const out=await tool.handler({card:{kind:"text",title:heading,text:content}},{});
   notice=out.content[0].text;written.release();await finish.ready;
   return {ok:true,say:finalReply,tokens:0,model:"fixture"};
 };
 const input=sender.locator(".field textarea");
 if(!await input.isVisible())await sender.locator(".side .wingman").click();
 await input.fill(prompt);
 const sent=sender.waitForResponse(r=>new URL(r.url()).pathname==="/v1/say");
 await sender.locator(".composer").getByRole("button",{name:"Send",exact:true}).click();
 await entered.ready;
 assert.equal((await sent).status(),200);
 await sender.context().close();
 for(const p of screens){
   await open(p);
   await panel(p).getByText("No final reply yet",{exact:true}).waitFor();
 }
 reads.clear();
 write.release();await written.ready;
 assert.match(notice,/button to copy/);
 const cards=w.shelf.ofTask(id);
 assert.equal(cards.length,1);assert.equal(cards[0]!.card.kind,"text");
 const original=await f.request("tasks?n=100");
 assert.equal(original.data[0].id,id);assert.equal(original.data[0].cards[0].card.text,content);
 const otherTasks=await other.request("tasks?n=100");
 assert.equal(otherTasks.data.length,0);
 const ref=original.data[0].client_ref;
 assert.equal((await other.request("deliveries/"+ref)).data.received,false);
 for(const p of screens)assert.equal(await panel(p).getByText(heading,{exact:true}).count(),0);
 finish.release();
 const snapshots=await Promise.all(screens.map(async p=>{
   await panel(p).getByText(finalReply,{exact:true}).waitFor();
   await shot(p,"written");
   const field=panel(p).locator(".task-writing");
   return {width:p.viewportSize()!.width,reads:reads.get(p),count:await field.count(),
     exact:await field.locator(".words").allTextContents().then(x=>x.length===1&&x[0]===content)};
 }));
 console.log("WRITTEN",JSON.stringify({calls,writes,persisted:cards.length,snapshots}));
 assert.ok(snapshots.every(x=>x.count===1&&x.exact&&x.reads&&x.reads<=2),JSON.stringify(snapshots));
 for(const p of screens){
   assert.deepEqual(await copies(p),[]);
   const field=panel(p).locator(".task-writing");
   await field.getByText(heading,{exact:true}).waitFor();
   const copy=field.getByRole("button",{name:"Copy",exact:true});
   const rect=await copy.boundingBox();assert.ok(rect&&rect.height>=44&&rect.width>=44);
   assert.ok(await field.evaluate(el=>el.scrollWidth<=el.clientWidth+1));
   assert.ok(await p.evaluate(()=>(navigator.clipboard as any).fixture));
   await copy.click();await field.getByText("Copied",{exact:true}).waitFor();
   assert.deepEqual(await copies(p),[content]);
 }
 // No card click can open remote content. A repeated socket hint cannot
 // duplicate the card, and two real versions must remain distinct.
 const before=new Map(reads),burst:number[]=[];
 const extra="Manual sample <em>plain</em> https://sample.invalid/ "+("Sample".repeat(51));
 w.show({kind:"text",title:heading,text:extra},{task:id});
 const second=w.shelf.ofTask(id)[1]!;
 for(let k=0;k<20;k++)w.emit({type:"card",id:second.id,task:id,card:second.card} as any);
 for(const p of screens){
   const field=panel(p).locator(".task-writing");
   await field.nth(1).waitFor({timeout:6000});
   assert.deepEqual(await field.locator(".words").allTextContents(),[content,extra]);
   assert.ok(await field.nth(1).evaluate(el=>el.scrollWidth<=el.clientWidth+1));
   assert.equal(await field.locator("em,a").count(),0);
   const extraReads=(reads.get(p)??0)-(before.get(p)??0);
   burst.push(extraReads);
   assert.ok(extraReads>=1&&extraReads<=2,"coalesced text card notifications");
 }
 await tablet.evaluate(()=>{(window as any).denyCopy=true});
 const last=panel(tablet).locator(".task-writing").last();
 await last.getByRole("button",{name:"Copy",exact:true}).click();
 await panel(tablet).getByText(/Select the text/).waitFor();
 assert.deepEqual(await copies(tablet),[content]);assert.equal(await last.getByText("Copied",{exact:true}).count(),0);
 await tablet.evaluate(()=>{(window as any).denyCopy=false});
 await last.getByRole("button",{name:"Copy",exact:true}).click();
 await last.getByText("Copied",{exact:true}).waitFor();
 assert.deepEqual(await copies(tablet),[content,extra]);
 assert.equal(await last.getByText(/Select the text/).count(),0);
 await phone.route("**/v1/deliveries/*",r=>r.fulfill({json:{received:true,task:id+1,ok:1}}),{times:1});
 await panel(phone).getByRole("button",{name:"Refresh",exact:true}).click();
 await panel(phone).getByText(/Task could not be verified/).waitFor();
 assert.equal(await panel(phone).locator(".task-writing").count(),0);
 await panel(desktop).getByRole("button",{name:"Close",exact:true}).click();
 assert.equal(await box.inputValue(),draft);assert.equal(await desktop.locator(".files .chip").count(),1);
 await desktop.reload();await desktop.waitForSelector(".desk");await open(desktop);
 await panel(desktop).locator(".task-writing").nth(1).waitFor();
 assert.deepEqual(await panel(desktop).locator(".task-writing .words").allTextContents(),[content,extra]);
 assert.equal(calls,1);assert.deepEqual(writes,["/v1/say"]);
 assert.deepEqual(errors,[]);assert.deepEqual(foreign,[]);assert.equal(f.starts(),0);
 console.log("WRITTENMORE",JSON.stringify({versions:2,burst,writes,calls,foreign,errors}));
});

test("paired Tasks keeps delivered writing in the exact work thread and hides failed, unconfirmed and conflicting output",{
  skip:!wk&&!Browsers.here?"no browser":false,timeout:85000
},async t=>{
 const b=await(wk?webkit:chromium).launch({headless:true,executablePath:wk||process.env.WINGMAN_CHROMIUM});
 const f=await local(), w=f.w;
 t.after(async()=>{await b.close();await f.close()});
 const input=(text:string)=>({ref:randomUUID(),text,originDevice:"ipad",replyBinding:w.replyBinding()});
 const first=input(prompt), failed=input("Write a short welcome to the summer team.");
 const bad="Incomplete text should stay hidden.";
 let calls=0;
 (w as any).runLane=async()=>{
   calls++;
   const ok=w.work.current?.ref===first.ref;
   w.show({kind:"text",text:ok?content:bad},{});
   return {ok,say:ok?finalReply:"Stopped before finishing.",tokens:0,model:"fixture"};
 };
 const send=(msg:typeof first)=>f.request("work/say?json=1",msg);
 const a=await send(first), second=await send(failed);
 assert.equal(a.data.ok,true);assert.equal(second.data.ok,false);
 assert.equal(w.work.state(first.ref),"completed");
 assert.equal(w.work.state(failed.ref),"failed");
 assert.equal((await send(first)).data.task,a.data.task);
 assert.equal(w.shelf.ofTask(a.data.task).length,1);
 const p=await b.newPage({viewport:{width:820,height:1024},reducedMotion:"reduce",colorScheme:"dark"});
 p.setDefaultTimeout(8000);
 await p.goto("http://127.0.0.1:"+f.port+"/app");
 await p.getByText("I set up this server myself").click();
 await p.getByPlaceholder("Key of your server").fill("test-local-audit");
 await p.getByRole("button",{name:"Come in"}).click();
 await p.waitForSelector(".desk");
 assert.equal(await p.getByText(/Admission is free|Incomplete text/).count(),0);
 // Use one stable interceptor and count every synthetic response while
 // the owner's real task list and controls are requested concurrently.
 let duplicate=false, override:Record<string,unknown>|undefined;
 let injections=0;
 await p.route("**/v1/**",async r=>{
   const u=new URL(r.request().url());
   if(override && u.pathname==="/v1/deliveries/"+first.ref){
     injections++;
     return r.fulfill({json:{received:true,task:a.data.task,ok:1,...override}});
   }
   if(duplicate && u.pathname==="/v1/tasks" && u.search==="?n=100"){
     const res=await r.fetch(),list=await res.json();
     const row=list.find((x:any)=>x.id===a.data.task);
     row.cards.push(row.cards[0],{id:-1,card:{kind:"text",text:bad}});
     injections++;
     return r.fulfill({json:list});
   }
   return r.continue();
 });
 await open(p);
 await panel(p).getByText(finalReply,{exact:true}).waitFor();
 const shown=panel(p).locator(".task-writing .words");
 const ok=await shown.allTextContents();
 console.log("WRITTENJOB",JSON.stringify({task:a.data.task,other:second.data.task,calls,exact:ok.length===1&&ok[0]===content}));
 assert.deepEqual(ok,[content]);
 await panel(p).getByText("Written for you",{exact:true}).waitFor();
 const refresh=()=>panel(p).getByRole("button",{name:"Refresh",exact:true}).click();
 for(const diff of [{uncertain:true},{ok:0},{workState:"waiting"}]){
   override=diff;
   await refresh();
   await panel(p).getByText(finalReply,{exact:true}).waitFor();
   assert.equal(await shown.count(),0);
   assert.equal(await panel(p).locator(".task-meta b").innerText(),"workState" in diff?"Waiting":"Outcome unknown");
 }
 override=undefined;duplicate=true;await refresh();
 await shown.waitFor();assert.deepEqual(await shown.allTextContents(),[content]);
 duplicate=false;
 assert.equal(injections,4);
 await panel(p).getByRole("button",{name:"Back",exact:true}).click();
 await panel(p).getByRole("button").filter({hasText:failed.text}).click();
 await panel(p).getByText("Stopped or failed",{exact:true}).waitFor();
 assert.equal(await shown.count(),0);
 assert.equal(await panel(p).getByText(/Incomplete text|Admission is free/).count(),0);
 assert.equal(calls,2);assert.equal(f.starts(),0);
});


test("paired Tasks recovers a completed card even when the model followed the instruction to add no prose",{
  skip:!wk&&!Browsers.here?"no browser":false,timeout:55000
},async t=>{
 const b=await(wk?webkit:chromium).launch({headless:true,executablePath:wk||process.env.WINGMAN_CHROMIUM});
 const f=await local(), w=f.w;
 t.after(async()=>{await b.close();await f.close()});
 const msg={ref:randomUUID(),text:prompt,originDevice:"ipad",replyBinding:w.replyBinding()};
 (w as any).runLane=async()=>{
   w.show({kind:"text",text:content},{});
   return {ok:true,say:"",tokens:0,model:"fixture"};
 };
 const first=await f.request("say-bound?json=1",msg);
 assert.equal(first.data.ok,true);
 const row=(await f.request("tasks?n=100")).data[0];
 const receipt=(await f.request("deliveries/"+msg.ref)).data;
 assert.equal(receipt.task,row.id);assert.equal(receipt.ok,1);
 assert.equal(row.reply,"");assert.equal(row.cards[0].card.text,content);
 const p=await b.newPage({viewport:{width:390,height:844},reducedMotion:"reduce"});
 p.setDefaultTimeout(8000);
 await p.goto("http://127.0.0.1:"+f.port+"/app");
 await p.getByText("I set up this server myself").click();
 await p.getByPlaceholder("Key of your server").fill("test-local-audit");
 await p.getByRole("button",{name:"Come in"}).click();
 await p.waitForSelector(".desk");
 await open(p);
 await panel(p).locator(".task-meta b").waitFor();
 const state=await panel(p).locator(".task-meta b").innerText();
 const received=await panel(p).locator(".task-writing .words").allTextContents();
 console.log("WRITTENONLY",JSON.stringify({state,persisted:row.cards.length,count:received.length}));
 assert.deepEqual(received,[content]);assert.equal(state,"Reply saved");
 assert.equal(await panel(p).getByText("Reply",{exact:true}).count(),0);
 assert.equal(f.starts(),0);
});

for (const width of [390,820,1280]) test("paired Tasks keeps one Copy press through a verified repeat at "+width,{
  skip:!wk&&!Browsers.here?"no browser":false,timeout:55000
},async t=>{
 const b=await(wk?webkit:chromium).launch({headless:true,executablePath:wk||process.env.WINGMAN_CHROMIUM});
 const f=await local(), w=f.w;
 t.after(async()=>{await b.close();await f.close()});
 const msg={ref:randomUUID(),text:prompt,originDevice:"ipad",replyBinding:w.replyBinding()};
 let calls=0;
 (w as any).runLane=async()=>{
   calls++;
   w.show({kind:"text",title:heading,text:content},{});
   return {ok:true,say:finalReply,tokens:0,model:"fixture"};
 };
 const path=width===820?"work/say?json=1":"say-bound?json=1";
 const first=await f.request(path,msg);
 assert.equal(first.data.ok,true);
 const row=(await f.request("tasks?n=100")).data[0];
 assert.equal(row.cards.length,1);
 const p=await b.newPage({viewport:{width,height:width===390?844:906},hasTouch:width<1000,
   reducedMotion:"reduce",colorScheme:width===820?"dark":"light"});
 p.setDefaultTimeout(8000);
 await p.addInitScript(()=>{
   const captured:string[]=(window as any).captured=[];
   Object.defineProperty(navigator,"clipboard",{value:{fixture:true,async writeText(text:string){captured.push(text)}}});
 });
 await p.goto("http://127.0.0.1:"+f.port+"/app");
 const connected=p.waitForEvent("websocket",s=>s.url().includes("/v1/dot"));
 await p.getByText("I set up this server myself").click();
 await p.getByPlaceholder("Key of your server").fill("test-local-audit");
 await p.getByRole("button",{name:"Come in"}).click();
 await connected;
 const errors:string[]=[];
 p.on("pageerror",e=>errors.push(e.message));
 const writes:string[]=[];
 p.on("request",r=>{if(r.method()==="POST")writes.push(new URL(r.url()).pathname)});
 await open(p);
 const field=panel(p).locator(".task-writing");
 const copy=field.getByRole("button",{name:"Copy",exact:true});
 await copy.waitFor();
 const button=await copy.elementHandle();
 assert.ok(await p.evaluate(()=>(navigator.clipboard as any).fixture));
 const refresh=await panel(p).getByRole("button",{name:"Refresh",exact:true}).elementHandle();
 const hint=async()=>{
    const receipt=p.waitForResponse(r=>new URL(r.url()).pathname==="/v1/deliveries/"+msg.ref);
    w.emit({type:"card",task:row.id,id:row.cards[0].id,card:row.cards[0].card} as any);
    assert.equal((await receipt).status(),200);
    await p.waitForFunction(el=>!(el as HTMLButtonElement).disabled,refresh);
 };
 await copy.scrollIntoViewIfNeeded();
 const rect=await copy.boundingBox();
 assert.ok(rect&&rect.height>=44&&rect.width>=44);
 await p.mouse.move(rect.x+rect.width/2,rect.y+rect.height/2);
 await p.mouse.down();
 await hint();
 const retained=await button.evaluate(el=>el.isConnected);
 await p.mouse.up();
 const captured=await copies(p);
 console.log("PRESSED",JSON.stringify({width,retained,copies:captured.length,matched:captured[0]===content,calls,writes}));
 assert.deepEqual(captured,[content],"the revalidated result must still receive the press");
 assert.ok(retained);
 await field.getByText("Copied",{exact:true}).waitFor();
 await hint();
 assert.equal(await field.getByText("Copied",{exact:true}).count(),1);
 await shot(p,"press");
 // A different body on the same selected row is a different result.
 // Do not carry over the status or complete the press against the new text.
 const revision="Saturday at ten. The location is still to be decided.";
 // Keep interception enabled between the revised list and its receipt.
 // Only the first list is substituted. Later reads go to the real test server.
 let revisions=0,conflicts=0;
 await p.route("**/v1/tasks?n=100",r=>{
   if(revisions++)return r.continue();
   return r.fulfill({json:[{
     ...row,cards:[{...row.cards[0],card:{...row.cards[0].card,text:revision}}]
   }]});
 });
 const updated=await button.boundingBox();
 assert.ok(updated);
 await p.mouse.move(updated.x+updated.width/2,updated.y+updated.height/2);
 await p.mouse.down();
 await hint();
 await p.mouse.up();
 assert.equal(await button.evaluate(el=>el.isConnected),false);
 assert.equal(await field.locator(".words").textContent(),revision);
 assert.equal(await copy.count(),1);
 assert.deepEqual(await copies(p),[content]);
 // A conflicting receipt still clears the old contents before the next gesture.
 assert.equal(revisions,1);
 await p.route("**/v1/deliveries/*",r=>{
   if(conflicts++)return r.continue();
   return r.fulfill({json:{received:true,task:row.id+1,ok:1}});
 });
 await hint();
 await panel(p).getByText(/Task could not be verified/).waitFor();
 assert.equal(conflicts,1);
 assert.equal(revisions,2);
 assert.equal(await field.count(),0);
 assert.equal(await button.evaluate(el=>el.isConnected),false);
 assert.deepEqual(await copies(p),[content]);
 assert.deepEqual(writes,[]);assert.deepEqual(errors,[]);
 assert.equal(calls,1);assert.equal(f.starts(),0);
});

for (const [width,mode] of [[390,"open"],[820,"visible"],[1280,"changed"]] as const)
test("a stalled receipt offers a read-only retry and fences its late body at "+width,{
 skip:!wk&&!Browsers.here?"no browser":false,timeout:65000
},async t=>{
 const b=await(wk?webkit:chromium).launch({headless:true,executablePath:wk||process.env.WINGMAN_CHROMIUM});
 const f=await local(),w=f.w,arrived=signal(),release=signal(),settled=signal();
 let calls=0,held=0,reads=0;
 const errors:string[]=[],writes:string[]=[];
 t.after(async()=>{release.release();await b.close();await f.close();assert.equal(f.starts(),0)});
 const msg={ref:randomUUID(),text:prompt,originDevice:"ipad",replyBinding:w.replyBinding()};
 (w as any).runLane=async()=>{
   calls++;
   w.show({kind:"text",title:heading,text:content},{});
   return {ok:true,say:finalReply,tokens:0,model:"fixture"};
 };
 const sent=await f.request("work/say?json=1",msg);
 assert.equal(sent.data.ok,true);
 const row=(await f.request("tasks?n=100")).data[0];
 assert.equal(row.id,sent.data.task);assert.equal(row.cards.length,1);
 const p=await b.newPage({viewport:{width,height:width===390?844:906},hasTouch:width<1000,
   reducedMotion:"reduce",colorScheme:width===820?"dark":"light"});
 p.setDefaultTimeout(6500);
 p.on("pageerror",e=>errors.push(e.message));
 await p.goto("http://127.0.0.1:"+f.port+"/app");
 const socket=p.waitForEvent("websocket",s=>s.url().includes("/v1/dot"));
 await p.getByText("I set up this server myself").click();
 await p.getByPlaceholder("Key of your server").fill("test-local-audit");
 await p.getByRole("button",{name:"Come in"}).click();await socket;
 const input=p.locator(".field textarea");
 if(!await input.isVisible())await p.locator(".side .wingman").click();
 const draft="  Later, ask when to bring the tools.  ";
 await input.fill(draft);
 p.on("request",r=>{if(r.method()!=="GET")writes.push(new URL(r.url()).pathname)});
 const route="/v1/deliveries/"+msg.ref;
 const stalled=mode==="visible"?2:1;
 // Hold one real response. Keep routing active. The server and its SQLite
 // result are never changed to trigger the recovery or the late response.
 await p.route("**"+route,async r=>{
   assert.equal(r.request().method(),"GET");
   if(++reads===stalled){
     const response=await r.fetch();
     assert.equal(response.status(),200);
     assert.equal((await response.json()).task,row.id);
     held=Date.now();arrived.release();await release.ready;
     try{await r.fulfill({response})}catch{}finally{settled.release()}
     return;
   }
   if(reads>stalled&&mode==="changed")return r.fulfill({json:{received:true,task:row.id+1,ok:1}});
   return r.continue();
 });
 await open(p);
 const field=panel(p).locator(".task-writing .words");
 const refresh=panel(p).getByRole("button",{name:"Refresh",exact:true});
 if(mode==="visible"){
   await field.waitFor();
   assert.equal(await field.textContent(),content);
   const card=row.cards[0];
   w.emit({type:"card",task:row.id,id:card.id,card:card.card} as any);
 }
 await arrived.ready;
 assert.equal(await refresh.isEnabled(),false);
 const ready=await p.waitForFunction(()=>{
   const el=Array.from(document.querySelectorAll<HTMLButtonElement>(".task-page button")).find(b=>b.textContent==="Refresh");
   return el&&!el.disabled;
 },undefined,{timeout:13500}).then(()=>true,()=>false);
 const ms=Date.now()-held;
 const text=await panel(p).getByRole("status").allInnerTexts();
 console.log("HELDREAD",JSON.stringify({width,mode,ready,ms,reads,shown:await field.count(),text,calls,writes}));
 await shot(p,"late");
 assert.equal(ready,true);
 assert.match(text.join(" "),/check.*result|confirm.*result/i);
 assert.match(text.join(" "),/Refresh/);
 assert.equal(await field.count(),0);
 assert.equal(reads,stalled);
 await refresh.click();
 if(mode==="changed"){
   await panel(p).getByText(/Task could not be verified/).waitFor();
 }else{
   await field.waitFor();
   assert.equal(await field.textContent(),content);
 }
 release.release();await settled.ready;
 await p.waitForTimeout(500);
 assert.equal(await field.count(),mode==="changed"?0:1);
 if(mode!=="changed")assert.equal(await field.textContent(),content);
 assert.equal(reads,stalled+1);
 assert.equal(await refresh.isEnabled(),true);
 assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
 await shot(p,"checked");
 const close=panel(p).getByRole("button",{name:"Close",exact:true});
 await close.click();
 assert.equal(await input.inputValue(),draft);
 assert.deepEqual(errors,[]);assert.deepEqual(writes,[]);
 assert.equal(calls,1);assert.equal(w.shelf.ofTask(sent.data.task).length,1);
 console.log("AFTERREAD",JSON.stringify({width,mode,calls,writes,reads,draft:true,confirmed:mode!=="changed"}));
});
