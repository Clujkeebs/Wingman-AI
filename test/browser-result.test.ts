import {test} from "node:test";
import assert from "node:assert/strict";
import {join} from "node:path";
import {chromium, webkit, type Page} from "playwright-core";
import {Browsers} from "../src/hands/browser.ts";
import {local} from "./audit-rig.ts";

const wk = process.env.WINGMAN_TEST_WEBKIT;
const engine = wk ? webkit : chromium;
const which = engine.name();
const pane=(p:Page)=>p.locator(".room .task-page");
const button=(p:Page,name:string)=>pane(p).getByRole("button",{name,exact:true});
function latch() {
  let release!:()=>void;
  const ready=new Promise<void>(r=>release=r);
  return {ready,release};
}
async function tasks(p:Page) {
  if(!await p.locator(".side").isVisible()) await p.locator(".head .back").click();
  await p.getByRole("button",{name:"Tasks",exact:true}).click();
  await pane(p).waitFor();
}
test("live task result survives absent chat, an older in-flight read and a lost socket without Refresh",
 {skip:!wk&&!Browsers.here?"no local browser":false,timeout:110000},async t=>{
  const b=await engine.launch({headless:true,executablePath:wk||process.env.WINGMAN_CHROMIUM});
  const f=await local(), w=f.w as any;
  const accept=latch(), go=latch(), stale=latch(), unlock=latch(), socketLost=latch();
  t.after(async()=>{go.release();unlock.release();await b.close();await f.close()});
  const writes:string[]=[], errors:string[]=[], screens:Page[]=[];
  const url="http://127.0.0.1:"+f.port+"/app";
  const reads=new Map<Page,number>();
  let newest:any, connections=0;
  f.server.on("upgrade",(req,socket)=>{if(req.url?.startsWith("/v1/dot")){newest=socket;connections++}});
  async function pair(width:number,height:number) {
    const c=await b.newContext({viewport:{width,height},hasTouch:width<1000,acceptDownloads:true,
      colorScheme:width===820?"dark":"light",reducedMotion:width<1000?"reduce":"no-preference"});
    const p=await c.newPage();p.setDefaultTimeout(10000);
    p.on("pageerror",e=>errors.push(e.name+" "+e.message));
    await p.goto(url);
    const connected=p.waitForEvent("websocket",s=>s.url().includes("/v1/dot"));
    await p.getByText("I set up this server myself").click();
    await p.getByPlaceholder("Key of your server").fill("test-local-audit");
    await p.getByRole("button",{name:"Come in"}).click();
    await p.waitForSelector(".desk");const ws=await connected;
    for(let i=0;i<300 && w.knowing<connections;i++)await new Promise(r=>setTimeout(r,10));
    assert.ok(connections>0 && w.knowing===connections);
    p.on("request",r=>{
      const u=new URL(r.url());
      if(r.method()!=="GET"&&/^\/v1\/(say|task-controls|work|confirm|answer|share|tasks)/.test(u.pathname))writes.push(u.pathname);
      if(u.pathname==="/v1/tasks" && u.searchParams.get("n")==="100")reads.set(p,(reads.get(p)??0)+1);
    });
    return {p,ws};
  }
  const sender=(await pair(390,844)).p, tablet=(await pair(820,1024)).p, desktop=(await pair(1280,840)).p;
  const {p:phone,ws}=await pair(390,844);
  screens.push(tablet,desktop,phone);
  const originalSocket=newest;
  const draft="  Compare two venues.\nKeep Friday free.  ";
  const entry=desktop.locator(".field textarea");
  await entry.fill(draft);
  await desktop.locator(".composer input[type=file]").first().setInputFiles({name:"draft.txt",mimeType:"text/plain",buffer:Buffer.from("Private draft")});
  await desktop.locator(".files .chip").waitFor();
  // Break only the unrelated short chat history. Owner reads and receipts remain real.
  await tablet.route(/\/v1\/tasks\?n=40$/,r=>r.fulfill({status:503,body:"{}"}));
  const text="Prepare a checklist file for launch day: confirm date, test link, review copy.";
  const reply="Your checklist is ready.", file="launch-day.md";
  let calls=0,id=0;
  const bytes=Buffer.from("- [ ] confirm date\n- [ ] test link\n- [ ] review copy\n");
  w.runLane=async()=>{
    const row=w.db.prepare("select id,text from tasks where client_ref is not null order by id desc limit 1").get();
    assert.equal(row.text,text);id=row.id;calls++;accept.release();await go.ready;
    const artifact=w.shelf.take(file,bytes,true);
    // Commit this card without a separate card event to require the actual done path.
    w.shelf.show({kind:"file",id:artifact.id},{task:id});
    return {ok:true,say:reply,tokens:0,model:"fixture"};
  };
  if(!await sender.locator(".field textarea").isVisible())await sender.locator(".side .wingman").click();
  await sender.locator(".field textarea").fill(text);
  await sender.locator(".composer").getByRole("button",{name:"Send",exact:true}).click();
  await accept.ready;
  for(const p of screens){
    await tasks(p);
    const row=pane(p).getByRole("button").filter({hasText:text});await row.waitFor();
    if(p===desktop) {
      // Keep interception stable while serving the stale response. Disabling
      // it in the same turn can strand the next fetch before it reaches HTTP.
      let first=true;
      await p.route(/\/v1\/tasks\?n=100$/,async r=>{
        if(!first)return r.continue();
        first=false;
        const snapshot=await r.fetch();
        assert.equal((await snapshot.json()).find((x:any)=>x.id===id).ok,null);
        stale.release();await unlock.ready;await r.fulfill({response:snapshot});
      });
    }
    await row.click();
    if(p===desktop)await stale.ready;
    else await pane(p).getByText("No final reply yet",{exact:true}).waitFor();
  }
  await sender.context().close();
  assert.ok(id>0);
  const prior=connections;
  ws.on("close",()=>socketLost.release());
  originalSocket.destroy();await socketLost.ready;
  const begin=Date.now();reads.clear();
  go.release();
  for(let i=0;i<300 && w.db.prepare("select done_ms from tasks where id=?").get(id)?.done_ms==null;i++)await new Promise(r=>setTimeout(r,10));
  assert.equal(w.db.prepare("select reply from tasks where id=?").get(id).reply,reply);
  unlock.release();
  const arrivals=await Promise.all(screens.map(async p=>{
    const width=p.viewportSize()!.width;
    const arrived=await button(p,"Save "+file).waitFor({timeout:5000}).then(()=>Date.now()-begin,()=>null);
    return {width,arrived,checks:reads.get(p)??0};
  }));
  console.log(JSON.stringify({which,arrivals,reconnected:connections>prior,writes,calls}));
  // Preserve a missed frame's state before teardown, even when the event is
  // intermittent. Only counts, booleans and route categories, no user content.
  for(const {width,arrived} of arrivals)if(arrived===null) {
    const p=screens.find(page=>page.viewportSize()?.width===width)!;
    const facts=await p.evaluate(()=>{
      const view=document.querySelector(".task-page"), message=view?.querySelector("[role=status]")?.textContent;
      const timing=performance.getEntriesByType("resource").map(r=>r as PerformanceResourceTiming)
        .map(r=>[new URL(r.name).pathname.split("/")[2],Math.round(r.startTime),Math.round(r.duration)])
        .filter(line=>["tasks","deliveries","doors","files","task-controls"].includes(String(line[0]))).slice(-20);
      return {hidden:document.hidden,open:!!view,disabled:!!view?.querySelector("button.pill:disabled"),
        pending:message?.includes("Checking"),denied:message?.includes("could not"),error:message?.includes("verify these"),
        detail:!!view?.querySelector(".task-meta"),confirm:!!view?.querySelector(".task-confirm"),
        downloads:view?.querySelectorAll(".task-download").length,timing};
    }).catch(()=>({closed:p.isClosed()}));
    console.log("RESULTMISS",JSON.stringify({which,width,facts}));
  }
  assert.ok(connections>prior);
  assert.deepEqual(arrivals.filter(x=>x.arrived===null),[],"missing automatic result");
  for(const p of screens) {
    assert.equal(await pane(p).getByText(reply,{exact:true}).count(),1);
    assert.ok((reads.get(p)??0)<=2,"bounded completion checks");
    assert.ok(await pane(p).evaluate(el=>el.scrollWidth<=el.clientWidth+1));
    const width=p.viewportSize()!.width;
    if(width<1000)assert.equal(await pane(p).evaluate(el=>el.getAnimations({subtree:true}).length),0);
    if(process.env.PROOF_DIR)await pane(p).screenshot({path:join(process.env.PROOF_DIR,which+"-ready-"+width+".png")});
    const [download]=await Promise.all([p.waitForEvent("download"),button(p,"Save "+file).click()]);
    const stream=await download.createReadStream(),parts:Buffer[]=[];
    for await(const x of stream)parts.push(x);
    assert.deepEqual(Buffer.concat(parts),bytes);
  }
  // An attachment published later must appear even without a second answer.
  reads.clear();
  const extra=w.shelf.take("notes.md",Buffer.from("Remember the link."),true);
  await button(desktop,"Save "+file).focus();
  w.show({kind:"file",id:extra.id},{task:id});
  const card=w.shelf.ofTask(id).find((item:any)=>item.card.id===extra.id);
  assert.ok(card);
  for(let i=0;i<24;i++)w.emit({...card,type:"card",task:id,agent:null});
  await Promise.all(screens.map(p=>button(p,"Save notes.md").waitFor({timeout:5000})));
  for(const p of screens) {
    assert.equal(await button(p,"Save notes.md").count(),1);
    assert.equal(await button(p,"Save "+file).count(),1);
  }
  const count=()=>screens.map(p=>reads.get(p)??0);
  await tablet.waitForTimeout(600);
  const settled=count();
  assert.ok(settled.every(n=>n>=1 && n<=2),"coalesce the burst into at most one trailing check");
  assert.ok(await button(desktop,"Save "+file).evaluate(el=>el===document.activeElement));
  for(let i=0;i<15;i++) w.emit({type:"card",task:id+999,id:9000+i,agent:null,card:{kind:"file",id:extra.id},state:{}});
  await tablet.waitForTimeout(800);
  assert.deepEqual(count(),settled,"irrelevant events should not cause a refresh");
  const unrelatedChecks=count().map((n,i)=>n-settled[i]!);
  // Invalid receipts must clear the result before any further asynchronous work.
  const releaseCheck=latch();
  let wrong=false, postDenialReads=0;
  await phone.route("**/v1/doors",async r=>{
    if(wrong) {postDenialReads++;await releaseCheck.ready}
    await r.continue().catch(()=>{});
  });
  await phone.route("**/v1/deliveries/*",async r=>{
    wrong=true;
    await r.fulfill({json:{received:true,task:id+1,ok:1}});
  },{times:1});
  try {
    await button(phone,"Refresh").click();
    await pane(phone).getByText("Task could not be verified.",{exact:false}).waitFor({timeout:5000});
    assert.ok(wrong);assert.equal(postDenialReads,0);
    assert.equal(await button(phone,"Save "+file).count(),0);
    assert.equal(await pane(phone).getByText(reply,{exact:true}).count(),0);
  } finally {wrong=false;releaseCheck.release()}
  await button(desktop,"Close").click();
  assert.equal(await entry.inputValue(),draft);
  assert.equal(await desktop.locator(".files .chip").count(),1);
  assert.equal(w.db.prepare("select count(*) n from tasks where client_ref is not null").get().n,1);
  assert.equal(calls,1);assert.equal(f.starts(),0);
  assert.deepEqual(writes,["/v1/say"]);assert.deepEqual(errors,[]);
  console.log(JSON.stringify({which,burst:25,checks:settled,unrelated:15,extraChecks:unrelatedChecks,postDenialReads,downloads:3,draftPreserved:true}));
});

// A single stale snapshot and a delayed notification must not strand a known
// terminal receipt. Route only the timing. The server writes both responses.
for (const [mode,width] of [["file",1280],["failed",820],["stale",390]] as const)
test("task detail reconciles terminal receipt before notification / "+mode,
 {skip:!wk&&!Browsers.here?"no local browser":false,timeout:60000},async t=>{
  const b=await engine.launch({headless:true,executablePath:wk||process.env.WINGMAN_CHROMIUM});
  const f=await local(),w=f.w;
  const started=latch(),release=latch(),final=latch();
  t.after(async()=>{release.release();await b.close();await f.close()});
  const p=await b.newPage({viewport:{width,height:width>1000?840:950},hasTouch:width<1000,
    reducedMotion:width===1280?"no-preference":"reduce",colorScheme:width===820?"dark":"light"});
  p.setDefaultTimeout(10000);
  let id=0,calls=0,held=0,reads=0,lookups=0;
  const writes:string[]=[],errors:string[]=[];
  p.on("pageerror",e=>errors.push(e.message));
  p.on("request",r=>{
    const u=new URL(r.url());
    if(r.method()==="POST"&&/^\/v1\/(say|task-controls|work|confirm|share)/.test(u.pathname))writes.push(u.pathname);
    if(u.pathname.startsWith("/v1/deliveries/"))lookups++;
  });
  await p.routeWebSocket(/\/v1\/dot/,peer=>{
    const live=peer.connectToServer();
    live.onMessage(data=>{
      const e=JSON.parse(data.toString());
      if(e.type==="done"&&e.task===id){held++;final.release();return}
      peer.send(data);
    });
  });
  const prompt="Prepare a venue checklist file covering arrival time and catering.";
  const reply=mode==="failed"?"The checklist could not be saved.":"The venue checklist is attached.";
  const file="venue.md";
  Object.defineProperty(w,"runLane",{value:async()=>{
    const task=w.db.prepare("select id,text from tasks where client_ref is not null order by id desc limit 1").get()!;
    assert.equal(task.text,prompt);id=Number(task.id);calls++;started.release();await release.ready;
    if(mode!=="failed"){
      const artifact=w.shelf.take(file,Buffer.from("Check catering."),true);
      w.shelf.show({kind:"file",id:artifact.id},{task:id});
    }
    return {ok:mode!=="failed",say:reply,tokens:0,model:"fixture"};
  }});
  await p.goto("http://127.0.0.1:"+f.port+"/app");
  await p.getByText("I set up this server myself").click();
  await p.getByPlaceholder("Key of your server").fill("test-local-audit");
  await p.getByRole("button",{name:"Come in"}).click();await p.waitForSelector(".desk");
  if(!await p.locator(".field textarea").isVisible())await p.locator(".side .wingman").click();
  await p.locator(".field textarea").fill(prompt);
  await p.locator(".field").getByRole("button",{name:"Send",exact:true}).click();
  await started.ready;
  await tasks(p);
  const row=pane(p).getByRole("button").filter({hasText:prompt});await row.waitFor();
  let stale:string|undefined;
  await p.route(/\/v1\/tasks\?n=100$/,async r=>{
    reads++;
    if(!stale){
      const response=await r.fetch();
      stale=await response.text();
      const snapshot=JSON.parse(stale).find((x:any)=>x.id===id);
      assert.equal(snapshot.ok,null);
      release.release();
      await final.ready;
    }else if(mode!=="stale")return r.continue();
    await r.fulfill({contentType:"application/json",body:stale});
  });
  const result=p.waitForResponse(r=>new URL(r.url()).pathname.startsWith("/v1/deliveries/"));
  await row.click();
  const receipt=await (await result).json();
  assert.equal(receipt.task,id);assert.equal(receipt.received,true);
  assert.equal(receipt.ok,mode==="failed"?0:1);
  const finalLine=mode==="stale"?"Check the original chat.":reply;
  const reached=await pane(p).getByText(finalLine,{exact:mode!=="stale"}).waitFor({timeout:5000}).then(()=>true,()=>false);
  // A permanent inconsistency must settle without polling or unverified output.
  await p.waitForTimeout(950);
  const files=await button(p,"Save "+file).count();
  console.log("BOUNDREAD",JSON.stringify({which,width,mode,held,reads,lookups,reached,files,calls,writes,ok:receipt.ok,
    pending:await pane(p).getByText("No final reply yet",{exact:true}).count()}));
  assert.equal(held,1);assert.equal(calls,1);assert.equal(f.starts(),0);
  assert.deepEqual(writes,["/v1/say"]);assert.deepEqual(errors,[]);
  assert.equal(reached,true);assert.equal(reads,2);assert.equal(lookups,2);
  assert.equal(files,mode==="file"?1:0);
  assert.equal(await pane(p).getByText(reply,{exact:true}).count(),mode==="stale"?0:1);
  assert.equal(await pane(p).getByText("No final reply yet",{exact:true}).count(),0);
  if(process.env.PROOF_DIR)await pane(p).screenshot({path:join(process.env.PROOF_DIR,which+"-receipt-"+width+".png")});
  if(mode==="file"){
    // The receipt can change while the detail is on screen. A contradictory
    // terminal state must not authorize a download or replace the conversation.
    let requested=0;
    p.on("request",r=>{if(/^\/v1\/files\/\d+$/.test(new URL(r.url()).pathname))requested++});
    await p.route("**/v1/deliveries/*",r=>r.fulfill({json:{received:true,task:id,ok:0}}));
    await button(p,"Save "+file).click();
    await pane(p).getByText("File unavailable. Refresh to check again.",{exact:true}).waitFor();
    assert.equal(requested,0);
    await button(p,"Refresh").click();
    await pane(p).getByText("Outcome unknown",{exact:true}).waitFor();
    assert.equal(await pane(p).getByText(reply,{exact:true}).count(),1);
    assert.equal(await button(p,"Save "+file).count(),0);
    assert.equal(reads,4);assert.equal(lookups,4);
    assert.equal(calls,1);assert.deepEqual(writes,["/v1/say"]);
    console.log("CONFLICTFILE",JSON.stringify({which,requested,reads,lookups,calls}));
  }
});

for (const [mode,width] of [["stalled",1280],["unrelated",820],["left",390],["changed",820],["phone",390]] as const)
test("a stalled task snapshot cannot hold up a verified result / "+mode,
 {skip:!wk&&!Browsers.here?"no local browser":false,timeout:60000},async t=>{
  const b=await engine.launch({headless:true,executablePath:wk||process.env.WINGMAN_CHROMIUM});
  const f=await local(), w=f.w;
  const accepted=latch(),go=latch(),stale=latch(),release=latch(),done=latch(),finished=latch();
  t.after(async()=>{go.release();release.release();await b.close();await f.close()});
  const p=await b.newPage({viewport:{width,height:width===390?844:950},hasTouch:width<1000,reducedMotion:"reduce"});
  p.setDefaultTimeout(8000);
  const prompt="Plan the community plant sale and save a checklist.";
  const reply="Your plant sale checklist is ready.";
  let id=0,calls=0,doneEvents=0,controls=0,reads=0,lookups=0,pairing=0;
  const writes:string[]=[],errors:string[]=[];
  p.on("pageerror",e=>errors.push(e.message));
  p.on("request",r=>{
    const u=new URL(r.url());
    if(r.method()==="POST"&&/^\/v1\/(say|answer|task-controls|work|confirm|share)/.test(u.pathname))writes.push(u.pathname);
    if(u.pathname.startsWith("/v1/deliveries/"))lookups++;
    if(u.pathname==="/v1/task-controls")controls++;
  });
  await p.routeWebSocket(/\/v1\/dot/,peer=>{
    const live=peer.connectToServer();
    live.onMessage(data=>{
      const event=JSON.parse(data.toString());
      if(event.type==="done"&&event.task===id){
        doneEvents++;
        // Duplicate completion notifications must not start another job or poll.
        for(let i=0;i<12;i++)peer.send(data);
        done.release();return;
      }
      peer.send(data);
    });
  });
  Object.defineProperty(w,"runLane",{value:async()=>{
    const row=w.db.prepare("select id,text from tasks where client_ref is not null order by id desc limit 1").get()!;
    assert.equal(row.text,prompt);id=Number(row.id);calls++;accepted.release();await go.ready;
    const item=w.shelf.take("sale.md",Buffer.from("- Label seedlings\n- Set up stands\n"),true);
    w.shelf.show({kind:"file",id:item.id},{task:id});
    return {ok:true,say:reply,tokens:0,model:"fixture"};
  }});
  await p.goto("http://127.0.0.1:"+f.port+"/app");
  await p.getByText("I set up this server myself").click();
  await p.getByPlaceholder("Key of your server").fill("test-local-audit");
  await p.getByRole("button",{name:"Come in"}).click();await p.waitForSelector(".desk");
  if(!await p.locator(".field textarea").isVisible())await p.locator(".side .wingman").click();
  const editor=p.locator(".field textarea"),draft="  Are the home games sold out?  ";
  await editor.fill(prompt);
  await p.locator(".field").getByRole("button",{name:"Send",exact:true}).click();await accepted.ready;
  await editor.fill(draft);
  await tasks(p);
  const row=pane(p).getByRole("button").filter({hasText:prompt});await row.waitFor();
  if(mode==="changed")await p.route("**/v1/doors",async r=>{
    const response=await r.fetch();
    if(++pairing===1)return r.fulfill({response});
    const body=await response.json();
    for(const d of body.list)if(d.me)d.id+=1000;
    await r.fulfill({json:body});
  });
  await p.route(/\/v1\/tasks\?n=100$/,async r=>{
    if(++reads>1)return r.continue();
    const snapshot=await r.fetch();
    assert.equal((await snapshot.json()).find((x:any)=>x.id===id).ok,null);
    stale.release();await release.ready;
    try {await r.fulfill({response:snapshot})} catch { /* browser aborted the old read */ }
    finally {finished.release()}
  });
  controls=0;
  await row.click();await stale.ready;
  if(mode==="unrelated"){
    for(let i=0;i<12;i++)w.emit({type:"card",agent:null,task:id+300,id:7010+i,card:{kind:"file",id:75},state:{}});
    await p.waitForTimeout(1450);
    assert.equal(reads,1,"an unrelated change must not supersede this read");
  }
  if(mode==="left"){
    await button(p,"Back").click();await row.waitFor();
  }
  const begin=Date.now();
  go.release();await done.ready;
  const wanted=mode==="left"?row:mode==="changed"?pane(p).getByText("Can’t verify these tasks.",{exact:false}):button(p,"Save sale.md");
  const reached=await wanted.waitFor({timeout:5000}).then(()=>Date.now()-begin,()=>null);
  const before={reads,controls,lookups,pairing};
  release.release();await finished.ready;await p.waitForTimeout(900);
  const copies=await pane(p).getByText(reply,{exact:true}).count(),files=await button(p,"Save sale.md").count();
  const kept=await editor.inputValue()===draft;
  console.log("STALLED",JSON.stringify({mode,width,reached,before,reads,controls,lookups,pairing,copies,files,kept,calls,writes,doneEvents}));
  assert.equal(calls,1);assert.equal(f.starts(),0);assert.equal(doneEvents,1);assert.equal(kept,true);
  assert.deepEqual(writes,["/v1/say"]);assert.deepEqual(errors,[]);
  assert.notEqual(reached,null,"the old snapshot was still held when the 5s display deadline passed");
  if(mode==="left"||mode==="changed"){
    assert.equal(copies+files,0);assert.equal(lookups,0);
    if(mode==="changed"){assert.equal(reads,1);assert.equal(pairing,2)}
    else {assert.ok(await row.isVisible());assert.ok(reads<=3)}
  }else{
    assert.equal(before.reads,2);assert.equal(reads,2);assert.equal(controls,2);assert.equal(lookups,1);
    assert.equal(copies,1);assert.equal(files,1);
  }
});


// A real completion overtakes a real list response. Delay any receipt read
// against that obsolete snapshot. A receipt already requested before done,
// however, must be honored, including denial.
for(const [mode,width] of [["overtaken",1280],["pair changed",820],["wrong receipt",390],["already checking",1280]] as const)
test("a completion during task selection verifies the current snapshot / "+mode,
 {skip:!wk&&!Browsers.here?"no local browser":false,timeout:60000},async t=>{
  const b=await engine.launch({headless:true,executablePath:wk||process.env.WINGMAN_CHROMIUM});
  const f=await local(),w=f.w;
  const accepted=latch(),go=latch(),held=latch(),release=latch(),allowObsolete=latch();
  t.after(async()=>{go.release();release.release();allowObsolete.release();await b.close();await f.close()});
  const p=await b.newPage({viewport:{width,height:width===390?844:950},hasTouch:width<1000,reducedMotion:"reduce"});
  p.setDefaultTimeout(8000);
  const prompt="Save a packing list for the field trip.",reply="The list is attached.";
  const already=mode==="already checking";
  let id=0,calls=0,lists=0,controls=0,pairings=0,receipts=0,obsolete=0,downloads=0;
  const writes:string[]=[],errors:string[]=[];
  p.on("pageerror",e=>errors.push(e.name));
  p.on("request",r=>{
    const u=new URL(r.url());
    if(r.method()!=="GET"&&/^\/v1\/(say|answer|work|task-controls|confirm|share)/.test(u.pathname))writes.push(u.pathname);
    if(/^\/v1\/files\/\d+$/.test(u.pathname))downloads++;
  });
  Object.defineProperty(w,"runLane",{value:async()=>{
    const row=w.db.prepare("select id,text from tasks where client_ref is not null order by id desc limit 1").get()!;
    assert.equal(row.text,prompt);id=Number(row.id);calls++;accepted.release();await go.ready;
    const item=w.shelf.take("packing.md",Buffer.from("Water and notebook."),true);
    w.shelf.show({kind:"file",id:item.id},{task:id});
    return {ok:true,say:reply,tokens:0,model:"fixture"};
  }});
  await p.goto("http://127.0.0.1:"+f.port+"/app");
  await p.getByText("I set up this server myself").click();
  await p.getByPlaceholder("Key of your server").fill("test-local-audit");
  await p.getByRole("button",{name:"Come in"}).click();await p.waitForSelector(".desk");
  if(!await p.locator(".field textarea").isVisible())await p.locator(".side .wingman").click();
  const editor=p.locator(".field textarea"),draft="  Remind me to bring lunch.\n  ";
  await editor.fill(prompt);
  await p.locator(".field").getByRole("button",{name:"Send",exact:true}).click();await accepted.ready;
  await editor.fill(draft);await tasks(p);
  const row=pane(p).getByRole("button").filter({hasText:prompt});await row.waitFor();
  await p.evaluate("import('/desk/api.js').then(api=>{api.onTaskChange(id=>{if(id)globalThis.seenTask=id})})");
  await p.route("**/v1/doors",async r=>{
    if(++pairings===1||mode!=="pair changed")return r.continue();
    const response=await r.fetch(),body=await response.json();
    for(const d of body.list)if(d.me)d.id+=1000;
    await r.fulfill({json:body});
  });
  await p.route("**/v1/task-controls",async r=>{controls++;await r.continue()});
  await p.route(/\/v1\/tasks\?n=100$/,async r=>{
    if(++lists>1||already)return r.continue();
    const response=await r.fetch();
    assert.equal((await response.json()).find((x:any)=>x.id===id).ok,null);
    held.release();await release.ready;
    await r.fulfill({response}).catch(()=>{ /* a slow load can be superseded */ });
  });
  await p.route("**/v1/deliveries/*",async r=>{
    receipts++;
    if(already){held.release();await release.ready}
    else if(lists===1){
      obsolete++;
      if(mode==="overtaken")await allowObsolete.ready;
    }
    if(already||mode==="wrong receipt")return r.fulfill({json:{received:true,task:id+1,ok:1}});
    await r.continue().catch(()=>{});
  });
  await row.click();await held.ready;
  const begin=Date.now();
  go.release();
  await p.waitForFunction("globalThis.seenTask==="+id);
  assert.equal(w.db.prepare("select reply from tasks where id=?").get(id)?.reply,reply);
  release.release();
  const good=mode==="overtaken";
  const marker=good?button(p,"Save packing.md"):pane(p).getByText(mode==="pair changed"?"Can’t verify these tasks.":"Task could not be verified.",{exact:false});
  const reached=await marker.waitFor({timeout:5000}).then(()=>Date.now()-begin,()=>null);
  const before={lists,controls,pairings,receipts,obsolete};
  allowObsolete.release();
  await p.waitForTimeout(650);
  const copies=await pane(p).getByText(reply,{exact:true}).count(),files=await button(p,"Save packing.md").count();
  const kept=await editor.inputValue()===draft;
  console.log("CURRENT",JSON.stringify({which,mode,width,reached,before,lists,controls,pairings,receipts,obsolete,files,copies,kept,calls,downloads,writes}));
  assert.equal(calls,1);assert.equal(f.starts(),0);assert.deepEqual(writes,["/v1/say"]);assert.deepEqual(errors,[]);
  assert.equal(downloads,0);assert.equal(kept,true);
  assert.notEqual(reached,null,"the current result is still waiting behind an obsolete receipt");
  assert.equal(obsolete,0);assert.equal(receipts,mode==="pair changed"?0:1);
  assert.equal(lists,already||mode==="pair changed"?1:2);assert.equal(controls,lists);
  assert.equal(pairings,already?1:good?3:2);
  assert.deepEqual(before,{lists,controls,pairings,receipts,obsolete});
  assert.equal(copies,good?1:0);assert.equal(files,good?1:0);
});
