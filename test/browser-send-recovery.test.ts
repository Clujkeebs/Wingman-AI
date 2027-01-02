import {test,type TestContext} from "node:test";
import assert from "node:assert/strict";
import {join} from "node:path";
import {chromium,webkit} from "playwright-core";
import {Browsers} from "../src/hands/browser.ts";
import {local} from "./audit-rig.ts";

const wk=process.env.WINGMAN_TEST_WEBKIT;
const engine=wk?webkit:chromium;
const proof=process.env.PROOF_DIR;
const text="Draft one line thanking the organizers of our neighborhood cleanup.";
function latch(){
  let release!:()=>void;
  const ready=new Promise<void>(r=>release=r);
  return {ready,release};
}

const history=/\/v1\/tasks\?n=40$/;
const skip=!wk&&!Browsers.here?"no local browser":false;
async function paired(t:TestContext,width:number,height:number,...gates:ReturnType<typeof latch>[]){
  const b=await engine.launch({headless:true,executablePath:wk||process.env.WINGMAN_CHROMIUM});
  const f=await local(),w=f.w as any;
  const errors:string[]=[];
  t.after(async()=>{
    gates.forEach(g=>g.release());
    await b.close();await f.close();
    assert.deepEqual(errors,[]);
  });
  const p=await b.newPage({viewport:{width,height},hasTouch:width<1000,reducedMotion:"reduce"});
  p.setDefaultTimeout(10000);
  p.on("pageerror",e=>errors.push(e.message));
  await p.goto("http://127.0.0.1:"+f.port+"/app");
  const connected=p.waitForEvent("websocket",ws=>ws.url().includes("/v1/dot"));
  const initial=p.waitForResponse(history);
  await p.getByText("I set up this server myself").click();
  await p.getByPlaceholder("Key of your server").fill("test-local-audit");
  await p.getByRole("button",{name:"Come in"}).click();
  await (await initial).finished();await p.waitForSelector(".desk");await connected;
  const entry=p.locator(".field textarea");
  if(!await entry.isVisible())await p.locator(".side .wingman").click();
  const refresh=()=>p.evaluate(()=>document.dispatchEvent(new Event("visibilitychange")));
  const paint=()=>p.evaluate(()=>new Promise<void>(ok=>requestAnimationFrame(()=>requestAnimationFrame(()=>ok()))));
  return {p,f,w,entry,refresh,paint};
}

test("an ACK lost after commit cannot create an extra user bubble or erase a newer draft",
 {skip,timeout:85000},async t=>{
  const first=latch(),lost=latch();
  const {p,f,w,entry}=await paired(t,390,844,first,lost);
  const dbRows=()=>w.db.prepare("select id,text,client_ref,ok,reply from tasks where client_ref is not null order by id").all();
  const sizes=[[390,844],[820,1024],[1280,840]] as const;
  const shown=p.locator(".turn .you").filter({hasText:text});
  const answers=p.locator(".turn .said").filter({hasText:"Thank you, neighbors"});
  const writes:string[]=[];
  p.on("request",r=>{if(new URL(r.url()).pathname==="/v1/say")writes.push(r.postDataJSON().ref)});
  let calls=0,wireId=0;
  w.runLane=async()=>{
    const n=++calls;
    if(n===1)await first.ready;
    return {ok:true,say:"Thank you, neighbors. Version "+n+".",model:"offline fixture",tokens:0};
  };
  const refresh=async()=>{
    const read=p.waitForResponse(r=>new URL(r.url()).pathname==="/v1/tasks" && new URL(r.url()).searchParams.get("n")==="40");
    await p.evaluate(()=>document.dispatchEvent(new Event("visibilitychange")));
    const r=await read;
    assert.equal(r.status(),200);
    await r.finished();
    await p.evaluate(()=>new Promise<void>(done=>requestAnimationFrame(()=>requestAnimationFrame(()=>done()))));
  };
  const accepted=latch();
  await p.route("**/v1/say",async route=>{
    const r=await route.fetch();
    assert.equal(r.status(),200);
    wireId=(await r.json()).id;accepted.release();
    await lost.ready;
    await route.abort("failed");
  },{times:1});
  await entry.fill(text);await entry.press("Enter");
  await accepted.ready;
  const draft="  Compare two bids.\nKeep all prices.  ";
  await entry.fill(draft);
  await p.locator(".composer input[type=file]").first().setInputFiles({name:"new.txt",mimeType:"text/plain",buffer:Buffer.from("New draft only")});
  await p.locator(".files .chip").waitFor();
  await refresh();
  const pending=await shown.count();
  const failed=p.waitForEvent("requestfailed",r=>new URL(r.url()).pathname==="/v1/say");
  lost.release();await failed;
  first.release();
  await answers.first().waitFor();
  await refresh();
  const counts=[];
  for(const [width,height] of sizes){
    await p.setViewportSize({width,height});
    await entry.waitFor();
    counts.push({width,owner:await shown.count(),answers:await answers.count(),errors:await p.locator(".turn .said.bad").count()});
    assert.equal(await entry.inputValue(),draft);
    assert.equal(await p.locator(".files .chip").count(),1);
    if(proof)await p.screenshot({path:join(proof,engine.name()+"-"+process.env.PHASE+"-"+width+".png")});
  }
  const rows=dbRows();
  assert.equal(rows.length,1);
  assert.deepEqual([rows[0].id,rows[0].client_ref,rows[0].ok],[wireId,writes[0],1]);
  assert.equal(writes.length,1);assert.equal(calls,1);
  console.log(JSON.stringify({engine:engine.name(),pending,counts,db:rows.length,writes:writes.length,calls,draftPreserved:true}));
  assert.equal(pending,1,"duplicate before acknowledgement");
  assert.deepEqual(counts,sizes.map(([width])=>({width,owner:1,answers:1,errors:0})));
  // Same words sent intentionally again must remain a separate request.
  await p.locator(".files .chip button").click();
  await entry.fill(text);
  await p.locator(".composer").getByRole("button",{name:"Send",exact:true}).click();
  await answers.nth(1).waitFor();
  await refresh();
  assert.equal(await shown.count(),2);assert.equal(await answers.count(),2);
  assert.equal(calls,2);assert.equal(writes.length,2);
  assert.equal(new Set(writes).size,2);
  assert.deepEqual(dbRows().map((r:any)=>r.client_ref),writes);
  assert.equal(f.starts(),0);
});

test("an early live answer, a late successful ACK and a stale history read keep one reply and its photo",
 {skip,timeout:60000},async t=>{
  const allowReply=latch(),allowAck=latch(),allowHistory=latch();
  const {p,f,w,entry,refresh,paint}=await paired(t,820,1024,allowReply,allowAck,allowHistory);
  const writes:string[]=[];
  let calls=0,attachments=0;
  w.runLane=async()=>{
    calls++;await allowReply.ready;
    return {ok:true,say:"The picture arrived.",model:"offline fixture",tokens:0};
  };
  // Observe the real notification hook for duplicate speech or follow-up callbacks.
  await p.evaluate(async()=>{
    const modulePath="/desk/api.js", api=await import(modulePath);
    (window as any).answered=[];
    api.onAnswer((turn:any)=>(window as any).answered.push(turn.id));
  });
  const accepted=latch();
  let id=0;
  await p.route("**/v1/say",async route=>{
    const payload=route.request().postDataJSON();
    writes.push(payload.ref);attachments=payload.pictures?.length||0;
    const r=await route.fetch();
    id=(await r.json()).id;accepted.release();await allowAck.ready;
    await route.fulfill({response:r});
  });
  const pixel=await p.evaluate(()=>{
    const c=document.createElement("canvas");c.width=c.height=8;
    return c.toDataURL("image/png").split(",")[1]!;
  });
  await p.locator(".composer input[type=file]").first().setInputFiles({name:"pixel.png",mimeType:"image/png",buffer:Buffer.from(pixel,"base64")});
  await p.locator(".files .chip img").waitFor();
  await entry.fill("Describe this sample picture.");await entry.press("Enter");
  await accepted.ready;
  const stale=latch();
  await p.route(history,async route=>{
    const r=await route.fetch();
    const task=(await r.json()).find((row:any)=>row.id===id);
    assert.equal(task.ok,null);
    stale.release();await allowHistory.ready;
    await route.fulfill({response:r});
  },{times:1});
  await refresh();await stale.ready;
  const latest=p.waitForResponse(history);
  await refresh();await (await latest).finished();await paint();
  assert.equal(await p.locator(".turn .shots img").count(),1);
  allowReply.release();
  const answer=p.locator(".turn .said").filter({hasText:"The picture arrived."});
  await answer.first().waitFor();
  const released=p.waitForResponse("**/v1/say");
  allowAck.release();await (await released).finished();await paint();
  const late=p.waitForResponse(history);
  allowHistory.release();await (await late).finished();await paint();
  assert.equal(await p.locator(".turn .you").count(),1);
  assert.equal(await answer.count(),1);
  assert.equal(await p.locator(".turn .shots img").count(),1);
  assert.equal(await p.locator(".turn .said.bad").count(),0);
  assert.deepEqual(await p.evaluate(()=>(window as any).answered),[id]);
  assert.deepEqual([writes.length,attachments,calls,f.starts()],[1,1,1,0]);
  assert.equal(w.db.prepare("select count(*) n from tasks where client_ref=?").get(writes[0]).n,1);
  if(proof)await p.screenshot({path:join(proof,engine.name()+"-"+process.env.PHASE+"-photo.png")});
});

test("a disconnected submission stays uncertain and never matches a later request by text",
 {skip,timeout:50000},async t=>{
  const {p,w,entry}=await paired(t,1280,840);
  const refs:string[]=[];let calls=0;
  p.on("request",r=>{if(new URL(r.url()).pathname==="/v1/say")refs.push(r.postDataJSON().ref)});
  w.runLane=async()=>{calls++;return {ok:true,say:"Our park looks great.",model:"offline fixture",tokens:0}};
  await p.route("**/v1/say",r=>r.abort("failed"),{times:1});
  await entry.fill(text);await entry.press("Enter");
  await p.locator(".turn .said.bad").waitFor();
  assert.match(await p.locator(".turn .said.bad").innerText(),/unconfirmed.*Check Tasks/i);
  assert.equal(calls,0);
  assert.equal(w.db.prepare("select count(*) n from tasks where client_ref is not null").get().n,0);
  await entry.fill(text);await entry.press("Enter");
  await p.locator(".turn .said").filter({hasText:"Our park looks great."}).waitFor();
  assert.equal(await p.locator(".turn .you").filter({hasText:text}).count(),2);
  assert.equal(await p.locator(".turn .said.bad").count(),1);
  assert.equal(calls,1);assert.equal(refs.length,2);assert.notEqual(refs[0],refs[1]);
  assert.equal(w.db.prepare("select client_ref from tasks where client_ref is not null").get().client_ref,refs[1]);
});

test("an empty pre-send snapshot cannot hide a completed task, and a signed-out tab discards late history",
 {skip,timeout:55000},async t=>{
  const commit=latch(),before=latch(),late=latch();
  const {p,w,entry:input,refresh,paint}=await paired(t,1280,840,commit,before,late);
  const snapshot=latch(),signedOutRead=latch();
  let phase="empty",calls=0;
  await p.route(history,async r=>{
    if(phase==="offline")return r.abort("failed");
    const empty=phase==="empty";phase="offline";
    const response=await r.fetch();
    const rows=(await response.json()).filter((x:any)=>x.client_ref);
    assert.equal(rows.length,empty?0:1);
    if(empty){snapshot.release();await before.ready}
    else {signedOutRead.release();await late.ready}
    await r.fulfill({response});
  });
  w.runLane=async()=>{calls++;await commit.ready;return {ok:true,say:"We appreciate your help.",model:"offline fixture",tokens:0}};
  await refresh();await snapshot.ready;
  const ack=p.waitForResponse("**/v1/say");
  await input.fill(text);await input.press("Enter");await (await ack).finished();await paint();
  commit.release();
  const answer=p.locator(".turn .said").filter({hasText:"We appreciate your help."});
  await answer.waitFor();
  const old=p.waitForResponse(history);before.release();await (await old).finished();await paint();
  const visible=await answer.count();
  phase="signed-out";
  await refresh();await signedOutRead.ready;
  await p.locator(".cog").click();
  await p.getByText("Sign this computer out",{exact:true}).click();
  await p.locator(".door").waitFor();
  const prior=p.waitForResponse(history);late.release();await (await prior).finished();await paint();
  const kept=await p.evaluate(async()=>{
    const path="/desk/api.js";
    const {S}=await import(path);
    return [S.turns.length,S.done?.size||0,S.live.size,S.steps.size];
  });
  console.log(JSON.stringify({visible,kept,calls}));
  assert.equal(visible,1,"stale empty history erased live completion");
  assert.deepEqual(kept,[0,0,0,0],"retained a signed-out turn or live event cache");
  assert.equal(calls,1);
});

// Use the real picker and codec. Hold only the bitmap resolution so that a
// fast Return, a room switch or removal deterministically wins the race.
async function pausedPhoto(p:Awaited<ReturnType<typeof paired>>["p"]) {
  const pixel=await p.evaluate(()=>{
    const state=window as any;
    const original=window.createImageBitmap.bind(window);
    state.decoding=0;state.releases=[];
    state.createImageBitmap=async (file:Blob)=>{
      const bitmap=await original(file);
      await new Promise<void>(yes=>{state.releases.push(yes);state.decoding++});
      return bitmap;
    };
    const canvas=document.createElement("canvas");canvas.width=canvas.height=8;
    return canvas.toDataURL("image/png").split(",")[1]!;
  });
  const add=async(name:string)=>{
    const before=await p.evaluate(()=>(window as any).decoding);
    await p.locator(".composer input[type=file]").first().setInputFiles({name,mimeType:"image/png",buffer:Buffer.from(pixel,"base64")});
    await p.waitForFunction(n=>(window as any).decoding>n,before);
  };
  const finish=(i=0)=>p.evaluate(n=>(window as any).releases[n](),i);
  return {add,finish};
}
for(const [width,height] of [[390,844],[820,1024],[1280,840]] as const)
test("photo preparation keeps Return with the complete message at "+width,{skip,timeout:60000},async t=>{
  const {p,f,w,entry,paint}=await paired(t,width,height);
  const {add,finish}=await pausedPhoto(p);
  const writes:number[]=[],other:string[]=[];
  let runs=0;
  w.runLane=async()=>{runs++;return {ok:true,say:"Two test pictures.",model:"fixture",tokens:0}};
  p.on("request",r=>{
    const path=new URL(r.url()).pathname;
    if(path==="/v1/say")writes.push(r.postDataJSON().pictures?.length||0);
    else if(path.startsWith("/v1/share")&&r.method()==="POST")other.push(path);
  });
  const draft="  Describe these two sample pictures.  ";
  await entry.fill(draft);
  await add("first.png");await add("second.png");
  await entry.press("Enter");await paint();
  const before={width,kept:await entry.inputValue()===draft,count:await p.locator(".files .chip").count(),
    disabled:await p.locator(".field .talkkey").isDisabled(),writes:[...writes],other:[...other]};
  console.log("PHOTOPREP",JSON.stringify(before));
  if(proof)await p.screenshot({path:join(proof,process.env.PHASE+"-"+width+"-photo-prep.png")});
  assert.deepEqual(before,{width,kept:true,count:2,disabled:true,writes:[],other:[]});
  await finish(1);await p.locator(".files .chip img").first().waitFor();
  await entry.press("Enter");await paint();assert.deepEqual(writes,[]);
  await finish(0);await p.locator(".files .chip img").nth(1).waitFor();await paint();
  const chips=await p.locator(".files .chip button").evaluateAll(xs=>xs.map(x=>x.getAttribute("aria-label")));
  assert.deepEqual(chips,["Leave out first.png","Leave out second.png"]);
  assert.equal(await entry.inputValue(),draft);assert.deepEqual(writes,[]);
  await entry.press("Enter");
  await p.locator(".turn .said").filter({hasText:"Two test pictures."}).waitFor();
  await paint();
  const after={width,writes,other,runs,left:await p.locator(".files .chip").count(),rows:await p.locator(".turn .you").filter({hasText:draft.trim()}).count()};
  console.log("PHOTOSENT",JSON.stringify(after));
  assert.deepEqual(after,{width,writes:[2],other:[],runs:1,left:0,rows:1});
  assert.equal(f.starts(),0);
});
test("photo preparation cannot put a removed file in the next draft",{skip,timeout:60000},async t=>{
  const {p,entry,paint,f}=await paired(t,390,844);
  const {add,finish}=await pausedPhoto(p);
  const writes:string[]=[];
  p.on("request",r=>{if(r.method()==="POST")writes.push(new URL(r.url()).pathname)});
  await entry.fill(" A local draft ");await add("earlier.png");
  const removal=p.getByRole("button",{name:"Leave out earlier.png",exact:true});
  const removable=await removal.isVisible();
  if(removable)await removal.click();
  await entry.fill(" Later draft ");await finish();await paint();
  const state={removable,left:await p.locator(".files .chip").count(),kept:await entry.inputValue()===" Later draft ",writes};
  console.log("PHOTOREMOVE",JSON.stringify(state));
  assert.deepEqual(state,{removable:true,left:0,kept:true,writes:[]});assert.equal(f.starts(),0);
});
test("photo preparation is scoped to the room and cannot stall another draft",{skip,timeout:60000},async t=>{
  const {p,entry,paint,f,w,refresh}=await paired(t,1280,840);
  const agent=w.makeAgent({name:"Orchard",role:"Review fruit labels"});
  await refresh();
  const who=p.locator('.who:has-text("Orchard")').first();await who.waitFor();
  const {add,finish}=await pausedPhoto(p);
  const writes:string[]=[];
  p.on("request",r=>{if(r.method()==="POST")writes.push(new URL(r.url()).pathname)});
  await entry.fill("  Describe this photo.  ");await add("held.png");
  const before=await p.locator(".files .chip").count();
  await who.click();
  await p.waitForFunction(()=>document.querySelector(".field textarea")?.getAttribute("placeholder")?.includes("Orchard"));
  await entry.fill("  Unrelated working draft  ");await paint();
  assert.equal(await p.getByRole("button",{name:"Send",exact:true}).first().isEnabled(),true);
  await finish();await paint();
  assert.equal(await p.locator(".files .chip").count(),0);
  assert.equal(await entry.inputValue(),"  Unrelated working draft  ");
  await p.locator(".side .wingman").click();await p.locator(".files .chip img").waitFor();
  assert.equal(await entry.inputValue(),"  Describe this photo.  ");
  await who.click();await paint();assert.equal(await entry.inputValue(),"  Unrelated working draft  ");
  console.log("PHOTOROOM",JSON.stringify({before,writes,rows:w.agents.messages(agent.id).length}));
  assert.equal(before,1);assert.deepEqual(writes,[]);assert.equal(w.agents.messages(agent.id).length,0);
  assert.equal(f.starts(),0);
});

test("photo preparation failure cannot route a raw upload into a different chat",{skip,timeout:60000},async t=>{
  const {p,entry,w,f,paint}=await paired(t,390,844);
  Object.defineProperty(w,"runQueue",{value:async()=>{}});
  const writes:string[]=[];
  let parts=0;
  f.server.on("request",r=>{if(r.method==="POST"&&r.url==="/v1/share/file")parts++});
  p.on("request",r=>{if(r.method()==="POST")writes.push(new URL(r.url()).pathname)});
  const text="  Describe these vegetables.  ";
  await entry.fill(text);
  await p.locator(".composer input[type=file]").first().setInputFiles({name:"unreadable.png",mimeType:"image/png",buffer:Buffer.from("not a picture")});
  const remove=p.getByRole("button",{name:"Leave out unreadable.png",exact:true});
  await remove.waitFor();
  await p.waitForFunction(()=>!document.querySelector(".files")?.textContent?.includes("Preparing"));
  await entry.press("Enter");await paint();
  const state={kept:await entry.inputValue()===text,attached:await remove.isVisible(),writes,parts};
  console.log("PHOTOERROR",JSON.stringify(state));
  assert.deepEqual(state,{kept:true,attached:true,writes:[],parts:0});
  await p.getByText(/couldn’t prepare/i).first().waitFor();
  if(proof)await p.screenshot({path:join(proof,process.env.PHASE+"-390-photo-error.png")});
  await remove.click();assert.equal(await entry.inputValue(),text);
  assert.equal(await p.locator(".field .talkkey").isEnabled(),true);
  assert.equal(w.agents.get("shared"),null);assert.equal(f.starts(),0);
});

test("photo preparation keeps five pictures out of raw share and allows any four",{skip,timeout:60000},async t=>{
  const {p,entry,w,f,paint}=await paired(t,390,844);
  const writes:number[]=[],other:string[]=[];
  let runs=0;
  w.runLane=async()=>{runs++;return {ok:true,say:"I have four photos.",model:"fixture",tokens:0}};
  const oldQueue=w.runQueue;
  Object.defineProperty(w,"runQueue",{configurable:true,value:async()=>{}});
  p.on("request",r=>{
    const path=new URL(r.url()).pathname;
    if(path==="/v1/say")writes.push(r.postDataJSON().pictures?.length||0);
    else if(path.startsWith("/v1/share")&&r.method()==="POST")other.push(path);
  });
  const pixel=await p.evaluate(()=>document.createElement("canvas").toDataURL("image/png").split(",")[1]!);
  const files=Array.from({length:5},(_,i)=>({name:"frame-"+i+".png",mimeType:"image/png",buffer:Buffer.from(pixel,"base64")}));
  const text="  Describe the four remaining pictures.  ";
  await entry.fill(text);await p.locator(".composer input[type=file]").first().setInputFiles(files);
  await p.locator(".files .chip").nth(4).waitFor();
  await p.waitForFunction(()=>!document.querySelector(".files")?.textContent?.includes("Preparing"));
  const button=p.getByRole("button",{name:"Leave out frame-1.png",exact:true});
  const box=await button.boundingBox();
  await entry.press("Enter");await paint();
  const state={kept:await entry.inputValue()===text,disabled:await p.locator(".field .talkkey").isDisabled(),
    target:!!box&&box.width>=44&&box.height>=44,writes:[...writes],other:[...other],chips:await p.locator(".files .chip").count()};
  console.log("PHOTOLIMIT",JSON.stringify(state));
  assert.deepEqual(state,{kept:true,disabled:true,target:true,writes:[],other:[],chips:5});
  await p.getByText(/up to four photos/i).first().waitFor();
  if(proof)await p.screenshot({path:join(proof,process.env.PHASE+"-390-photo-limit.png")});
  await button.click();
  Object.defineProperty(w,"runQueue",{configurable:true,value:oldQueue});
  await p.locator(".files .chip img").nth(3).waitFor();
  await p.locator(".field .talkkey").click();
  await p.locator(".turn .said").filter({hasText:"I have four photos."}).waitFor();
  assert.equal(await p.locator(".turn .shots img").count(),4);
  assert.deepEqual(writes,[4]);assert.deepEqual(other,[]);assert.equal(runs,1);assert.equal(f.starts(),0);
});
test("photo preparation never silently discards part of a file selection",{skip,timeout:60000},async t=>{
  const {p,entry,f,paint}=await paired(t,820,1024);
  const writes:string[]=[];
  p.on("request",r=>{if(r.method()==="POST")writes.push(new URL(r.url()).pathname)});
  const files=Array.from({length:7},(_,i)=>({name:"note-"+i+".txt",mimeType:"text/plain",buffer:Buffer.from("Test "+i)}));
  const text="  Keep all seven labels  ";
  await entry.fill(text);await p.locator(".composer input[type=file]").first().setInputFiles(files);await paint();
  const names=await p.locator(".files .chip button").evaluateAll(xs=>xs.map(x=>x.getAttribute("aria-label")));
  console.log("SELECTION",JSON.stringify({count:names.length,kept:await entry.inputValue()===text,writes}));
  assert.deepEqual(names,files.map(f=>"Leave out "+f.name));
  assert.equal(await entry.inputValue(),text);assert.deepEqual(writes,[]);assert.equal(f.starts(),0);
});

const welcomes = [
  [390,844,"Split a bill","Split 86 dollars by 4 with a 20 percent tip","$25.80 each, from $103.20 with the tip."],
  [820,1024,"Check a discount","30 percent off 80 dollars","$56. You save $24."],
  [1280,844,"Convert temperatures","What's 72 degrees Fahrenheit in Celsius?","72 degrees Fahrenheit is 22 degrees Celsius."],
  [380,480,"Split a bill","Split 86 dollars by 4 with a 20 percent tip","$25.80 each, from $103.20 with the tip."],
] as const;
for(const [width,height,name,question,reply] of welcomes)
test("first steps with no model actually calculate / "+width,{skip,timeout:65000},async t=>{
  const {p,w,entry,f,paint}=await paired(t,width,height);
  let calls=0;
  w.ais.fetcher=w.ais.chat=async()=>{calls++;throw Error("No provider")};
  const posts:string[]=[];
  p.on("request",r=>{if(r.method()==="POST")posts.push(new URL(r.url()).pathname)});
  await p.locator(".head .reply-route").waitFor();
  const area=p.locator(".hello .tries"), tool=area.getByRole("button",{name,exact:true});
  await area.locator("button").first().waitFor();
  const shown=await area.locator("button").allTextContents();
  // Inspect the paired state after the socket has opened. The separate
  // handshake test holds and checks the states before open and after loss.
  await p.waitForFunction(()=>{
    const label=document.querySelector(".head .whois p")?.textContent;
    return !!label && label!=="Not connected" && label!=="Connecting…";
  });
  const status=await p.locator(".head .whois p").textContent();
  const first={width,status,labels:shown,selected:w.replySummary().reply};
  console.log("FIRSTTOOLS",JSON.stringify(first));
  if(proof)await p.screenshot({path:join(proof,process.env.PHASE+"-"+width+"-start.png")});
  const fit=await area.locator("button").evaluateAll(items=>items.map(el=>{
    const rect=el.getBoundingClientRect(),foot=document.querySelector(".composer")!.getBoundingClientRect();
    return rect.bottom<=foot.top && rect.height>=44 && rect.width>=44 &&
      !!el.contains(document.elementFromPoint(rect.x+rect.width/2,rect.bottom-2));
  }));
  console.log("FIRSTFIT",JSON.stringify({width,fit}));
  assert.deepEqual(fit,[true,true,true]);
  assert.equal(first.selected,"No server AI");
  assert.equal(status,"Built-in tools");
  assert.deepEqual(shown,["Split a bill","Check a discount","Convert temperatures"]);
  const rect=await tool.boundingBox();assert.ok(rect&&rect.height>=44&&rect.width>=44);
  await tool.click();await paint();
  assert.equal(await entry.inputValue(),question);
  assert.equal(await entry.evaluate(el=>document.activeElement===el),true);
  assert.deepEqual(posts,[]);
  const sent=p.waitForResponse(r=>new URL(r.url()).pathname==="/v1/say");
  if(width===820)await entry.press("Enter");else await p.locator(".field .talkkey").click();
  const response=await sent;assert.equal(response.status(),200);
  const body=response.request().postDataJSON();
  assert.equal(body.replyBinding,w.replyBinding());assert.equal(body.text,question);
  const answer=p.locator(".turn .said").filter({hasText:reply});await answer.waitFor();await paint();
  const rows=w.db.prepare("select lane,ok,reply from tasks where client_ref=?").all(body.ref);
  assert.equal(rows.length,1);assert.equal(rows[0].ok,1);
  assert.equal(rows[0].lane,"local");assert.equal(rows[0].reply,reply);
  const state={width,answers:await answer.count(),calls,agents:f.starts(),posts,
    rows:rows.length,lane:rows[0].lane,reply:rows[0].reply,overflow:await p.evaluate(()=>document.documentElement.scrollWidth>innerWidth+1)};
  console.log("FIRSTCALC",JSON.stringify(state));
  assert.deepEqual(state,{width,answers:1,calls:0,agents:0,posts:["/v1/say"],rows:1,lane:"local",reply,overflow:false});
  if(proof)await p.screenshot({path:join(proof,process.env.PHASE+"-"+width+"-answer.png")});
});
for(const part of ["text","file","composition"] as const)
test("first steps never replace existing input / "+part,{skip,timeout:45000},async t=>{
  const {p,entry,paint,f}=await paired(t,390,844);
  const posts:string[]=[];
  p.on("request",r=>{if(r.method()==="POST")posts.push(new URL(r.url()).pathname)});
  const text=part==="text"?"  My own question.  ":"";
  if(text)await entry.fill(text);
  if(part==="file"){
    await p.locator(".composer input[type=file]").first().setInputFiles({
      name:"sale.txt",mimeType:"text/plain",buffer:Buffer.from("Review the discount.")});
    await p.locator(".files .chip").waitFor();
  }
  if(part==="composition")await entry.dispatchEvent("compositionstart");
  await p.locator(".hello .tries button").first().click();await paint();
  const kept=await entry.inputValue()===text,files=await p.locator(".files .chip").count();
  console.log("FIRSTKEEP",JSON.stringify({part,kept,files,posts}));
  assert.ok(kept);assert.equal(files,part==="file"?1:0);assert.deepEqual(posts,[]);assert.equal(f.starts(),0);
});

test("first steps distinguish opening, connected and dropped streams",{skip,timeout:60000},async t=>{
  const f=await local(),server=f.server,opened=latch(),first=latch(),second=latch();
  const original=server.listeners("upgrade");
  assert.ok(original.length>0);
  const b=await engine.launch({headless:true,executablePath:wk||process.env.WINGMAN_CHROMIUM});
  const p=await b.newPage({viewport:{width:390,height:844},hasTouch:true,reducedMotion:"reduce"});
  p.setDefaultTimeout(6000);
  // Hold only the WebSocket handshake on this test's loopback server. Keep
  // pairing, the HTTP API, socket traffic and reconnect in the application.
  for(const cb of original)server.removeListener("upgrade",cb);
  let cut:()=>void=()=>{},attempts=0;
  server.on("upgrade",(req,socket,head)=>{
    const n=++attempts;
    if(n===1){cut=()=>socket.destroy();opened.release()}
    void (n===1?first:second).ready.then(()=>{
      if(!socket.destroyed)for(const cb of original)cb.call(server,req,socket,head);
    });
  });
  t.after(async()=>{first.release();second.release();await b.close();await f.close()});
  const sent:string[]=[];
  p.on("request",r=>{if(r.method()==="POST"&&r.url().endsWith("/v1/say"))sent.push("say")});
  await p.goto("http://127.0.0.1:"+f.port+"/app");
  await p.getByText("I set up this server myself").click();
  await p.getByPlaceholder("Key of your server").fill("test-local-audit");
  await p.getByRole("button",{name:"Come in"}).click();
  await p.waitForSelector(".desk");await opened.ready;
  const editor=p.locator(".field textarea"),draft="  Still deciding what to ask  ";
  if(!await editor.isVisible())await p.locator(".side .wingman").click();
  await editor.fill(draft);
  const header=p.locator(".head .whois p");
  const initial=await header.textContent();
  console.log("FIRSTOPEN",JSON.stringify({initial}));
  assert.equal(initial,"Connecting…");
  first.release();
  await header.filter({hasText:"Built-in tools"}).waitFor();
  cut();await header.filter({hasText:"Not connected"}).waitFor();
  second.release();await header.filter({hasText:"Built-in tools"}).waitFor();
  const state={kept:await editor.inputValue()===draft,attempts,sent,starts:f.starts()};
  console.log("FIRSTREOPEN",JSON.stringify(state));
  assert.deepEqual(state,{kept:true,attempts:2,sent:[],starts:0});
});


for(const [width,height] of [[390,844],[820,1024],[1280,840]] as const)
test("leaving chat revokes the outstanding history read / "+width,{skip,timeout:55000},async t=>{
  const {p,entry,paint,refresh}=await paired(t,width,height);
  const draft="  Please keep this idea.\nReview before sending.  ";
  await entry.fill(draft);
  await p.locator(".composer input[type=file]").first().setInputFiles({name:"next.txt",mimeType:"text/plain",buffer:Buffer.from("An unsent file")});
  await p.locator(".files .chip").waitFor();
  const writes:string[]=[];
  p.on("request",r=>{if(r.method()==="POST")writes.push(new URL(r.url()).pathname)});
  await p.evaluate(async()=>{
    const path="/desk/api.js";
    const {S}=await import(path);
    const original=window.fetch.bind(window);
    const x=(window as any).__late={reads:0,aborts:0,ready:false,release:null as null | (()=>void),settled:false,before:S.turns};
    const latch=new Promise<void>(ok=>x.release=ok);
    window.fetch=async(input,opts)=>{
      if(!String(input).startsWith("/v1/tasks?n=40"))return original(input,opts);
      if(++x.reads!==1)return original(input,opts);
      opts?.signal?.addEventListener("abort",()=>x.aborts++);
      // This transport can finish despite cancellation. Hold the genuine
      // response and check that the hidden page also rejects a late result.
      const response=await original(input,{...opts,signal:undefined});
      await response.clone().arrayBuffer();
      x.ready=true;await latch;x.settled=true;
      return response;
    };
  });
  await refresh();await p.waitForFunction(()=>(window as any).__late.ready);
  await p.evaluate(()=>{
    window.dispatchEvent(new Event("pagehide"));
    (window as any).__late.release();
  });
  await p.waitForFunction(()=>(window as any).__late.settled);await paint();
  const hidden=await p.evaluate(async()=>{
    const path="/desk/api.js";
    const {S}=await import(path),x=(window as any).__late;
    return {reads:x.reads,aborts:x.aborts,replaced:S.turns!==x.before};
  });
  // Resume through the same foreground refresh used by a paired page.
  const fresh=p.waitForResponse(history);
  await p.evaluate(()=>window.dispatchEvent(new Event("pageshow")));
  await refresh();assert.equal((await fresh).status(),200);
  await p.waitForFunction(async()=>{
    const path="/desk/api.js";
    return (await import(path)).S.turns!==(window as any).__late.before;
  });
  await paint();
  const reads=await p.evaluate(()=>(window as any).__late.reads);
  console.log("LATEHISTORY",JSON.stringify({width,hidden,reads,writes:writes.length}));
  assert.equal(await entry.inputValue(),draft);
  assert.equal(await p.locator(".files .chip").count(),1);
  assert.deepEqual(writes,[]);
  assert.deepEqual(hidden,{reads:1,aborts:1,replaced:false});
  assert.equal(reads,2);
});

for(const phase of ["stay","leave","immediate return"] as const)
test("answer refresh stays with the visible session / "+phase,{skip,timeout:55000},async t=>{
  const exit=phase!=="stay";
  const work=latch();
  const {p,entry,paint,refresh,w}=await paired(t,820,1024,work);
  const writes:string[]=[];
  let calls=0;
  w.runLane=async()=>{calls++;await work.ready;return {ok:true,say:"Thank you for clearing the paths.",model:"offline fixture",tokens:0}};
  p.on("request",r=>{if(new URL(r.url()).pathname==="/v1/say")writes.push(r.postDataJSON().ref)});
  await p.evaluate(async action=>{
    const path="/desk/api.js";
    const {onAnswer}=await import(path);
    const x=(window as any).__calls={done:false,reads:0};
    const original=window.fetch.bind(window);
    window.fetch=(input,opts)=>{
      if(x.done&&String(input).startsWith("/v1/tasks?n=40"))x.reads++;
      return original(input,opts);
    };
    onAnswer(()=>{
      x.done=true;
      if(action==="leave")window.dispatchEvent(new Event("pagehide"));
      if(action==="immediate return")queueMicrotask(()=>{
        // The timer already exists. A quick return cannot revive it.
        window.dispatchEvent(new Event("pagehide"));
        window.dispatchEvent(new Event("pageshow"));
      });
    });
  },phase);
  const ack=p.waitForResponse("**/v1/say");
  await entry.fill(text);await entry.press("Enter");assert.equal((await ack).status(),200);
  const draft=" Keep the next paragraph. ";
  await entry.fill(draft);
  work.release();await p.waitForFunction(()=>(window as any).__calls.done);
  // Allow the unmodified 300ms delayed reconciliation to run in the stay control.
  await p.evaluate(()=>new Promise<void>(r=>setTimeout(r,680)));
  const reads=await p.evaluate(()=>(window as any).__calls.reads);
  const fresh=p.waitForResponse(history);
  if(phase==='leave')await p.evaluate(()=>window.dispatchEvent(new Event("pageshow")));
  await refresh();assert.equal((await fresh).status(),200);await paint();
  const after=await p.evaluate(()=>(window as any).__calls.reads);
  const rows=w.db.prepare("select client_ref,reply from tasks where client_ref is not null").all();
  console.log("HISTORYCLOSE",JSON.stringify({phase,exit,reads,after,calls,writes:writes.length,rows:rows.length}));
  assert.equal(rows.length,1);assert.equal(writes.length,1);assert.equal(calls,1);
  assert.equal(rows[0].client_ref,writes[0]);
  assert.equal(rows[0].reply,"Thank you for clearing the paths.");
  assert.equal(await p.locator(".turn .said").filter({hasText:rows[0].reply}).count(),1);
  assert.equal(await entry.inputValue(),draft);
  assert.equal(reads,exit?0:1);assert.equal(after,reads+1);
});
