import {test,type TestContext} from "node:test";
import assert from "node:assert/strict";
import {join} from "node:path";
import {chromium,webkit} from "playwright-core";
import {Browsers} from "../src/hands/browser.ts";
import {kvSet} from "../src/core/db.ts";
import {local} from "./audit-rig.ts";

const wk=process.env.WINGMAN_TEST_WEBKIT;
const engine=wk?webkit:chromium;
const proof=process.env.PROOF_DIR;
const opt={skip:!wk&&!Browsers.here?"no browser":false,timeout:54000};
const msg="  Explain why autumn leaves change color.  ";
async function start(t:TestContext,width=390,height=844,connected=false) {
  const f=await local(),w=f.w;
  const add=w.db.prepare("insert into ais(preset,name,url,model,key,ok) values('openai','Workshop','https://example.invalid/v1',?,'',?)");
  const one=Number(add.run("spruce-1",1).lastInsertRowid),two=Number(add.run("maple-2",1).lastInsertRowid);
  add.run("offline-3",0);
  w.ais.setRole("answers",one);
  // Simulate a saved ChatGPT choice with no current account. Never authenticate.
  if(connected)w.chooseReply(one);else kvSet(w.db,"gpt:use","1");
  const b=await engine.launch({headless:true,executablePath:wk||process.env.WINGMAN_CHROMIUM});
  const p=await b.newPage({viewport:{width,height},reducedMotion:"reduce",hasTouch:width<1000});
  const errors:string[]=[],posts:string[]=[],providers:number[]=[];
  p.on("pageerror",e=>errors.push(e.message));
  p.on("request",r=>{if(r.method()==="POST")posts.push(new URL(r.url()).pathname)});
  p.setDefaultTimeout(6000);
  await p.addInitScript('Object.defineProperty(navigator,"mediaDevices",{value:{getUserMedia:async()=>{throw Error("No microphone in the fixture")}},configurable:true})');
  t.after(async()=>{await b.close();await f.close();assert.equal(f.starts(),0);assert.deepEqual(errors,[])});
  w.ais.chat=async a=>{providers.push(a.id);return {text:"A shorter day reduces chlorophyll production.",model:a.model,input:5,output:7} as any};
  w.ais.fetcher=async()=>{throw Error("No provider network in this fixture")};
  await p.goto("http://127.0.0.1:"+f.port+"/app");
  await p.getByText("I set up this server myself").click();
  await p.getByPlaceholder("Key of your server").fill("test-local-audit");
  await p.getByRole("button",{name:"Come in"}).click();await p.waitForSelector(".desk");
  const box=p.locator(".field textarea");
  if(!await box.isVisible())await p.locator(".side .wingman").click();
  const menu=async()=>{
    if(!await p.locator(".cog").isVisible())await p.locator(".head .back").click();
    await p.locator(".cog").click();
    await p.getByText("AIs",{exact:true}).click();
    await p.locator(".page").getByText("Yours",{exact:true}).waitFor();
  };
  const shot=async(tag:string)=>{if(proof)await p.screenshot({path:join(proof,process.env.PHASE+"-"+width+"-"+tag+".png")})};
  return {p,w,server:f.server,box,one,two,menu,shot,posts,providers,ownerRequest:f.request};
}

test("a paired browser changes the effective reply route even with a disconnected saved choice",opt,async t=>{
  const {p,w,box,two,menu,shot,posts}=await start(t);
  await box.fill(msg);await menu();
  const page=p.locator(".page");
  const pick=page.getByRole("combobox",{name:/Answers you|Reply model/});
  await pick.waitFor();await shot("before-selection");
  const choices=await pick.locator("option").allTextContents();
  const before=w.replyView();
  const saved=p.waitForResponse(r=>r.request().method()==="POST"&&/\/v1\/ais\/(?:reply|roles)$/.test(new URL(r.url()).pathname));
  await pick.selectOption(String(two));
  const apply=page.getByRole("button",{name:"Use for replies",exact:true});
  if(await apply.count())await apply.click();
  await (await saved).finished();
  const after=w.replyView();
  console.log(JSON.stringify({before:before.reply,choices,after:after.reply,role:after.roles.answers,selectionWrites:posts.filter(x=>x.startsWith("/v1/ais/"))}));
  assert.equal(after.roles.answers,two);
  assert.equal(after.reply,"Workshop · maple-2");
  assert.ok(choices.some(x=>x.includes("spruce-1"))&&choices.some(x=>x.includes("maple-2")));
  await page.getByText("Workshop · maple-2",{exact:true}).first().waitFor({state:"visible"});
  await shot("selected");
  assert.deepEqual(posts.filter(x=>x.startsWith("/v1/ais/")),["/v1/ais/reply"]);
  assert.equal(await box.inputValue(),msg);
});

test("a disconnected ChatGPT preference stops before dispatch and retains the draft",opt,async t=>{
  const {p,w,box,providers,shot}=await start(t,820,1010);
  await box.fill(msg);
  const reply=p.waitForResponse(r=>new URL(r.url()).pathname==="/v1/say");
  await box.press("Enter");const ack=await reply;
  await ack.finished();
  const rows=()=>w.db.prepare("select id from tasks where client_ref is not null").all().length;
  if(ack.ok())await p.locator(".turn .said").first().waitFor();
  else await p.getByText(/Reconnect ChatGPT|Check the selected model/i).first().waitFor();
  console.log(JSON.stringify({response:ack.status(),rows:rows(),providers,retained:(await box.inputValue())===msg}));
  await shot("disconnected");
  assert.equal(ack.status(),409);assert.equal(rows(),0);assert.deepEqual(providers,[]);
  assert.equal(await box.inputValue(),msg);assert.equal(await p.locator(".turn .you").count(),0);
});

test("a blocked photo stays editable, selecting a model makes no request until a deliberate second Send",opt,async t=>{
  const {p,w,box,providers,posts,two,shot}=await start(t);
  const image=await p.evaluate(()=>{const c=document.createElement("canvas");c.width=c.height=10;return c.toDataURL().split(",")[1]!});
  await p.locator(".composer input[type=file]").first().setInputFiles({name:"example.png",mimeType:"image/png",buffer:Buffer.from(image,"base64")});
  await p.locator(".files .chip img").waitFor();await box.fill(msg);
  await box.press("Enter");
  const recovery=p.getByRole("button",{name:"Choose model",exact:true});
  await recovery.waitFor();
  assert.equal(await box.inputValue(),msg);
  assert.equal(await p.locator(".files .chip img").count(),1);
  assert.deepEqual(providers,[]);
  await shot("photo-held");await recovery.click();
  const model=p.getByRole("combobox",{name:"Reply model"});
  await model.waitFor();
  assert.equal(await model.locator("option").filter({hasText:"offline-3"}).isDisabled(),true);
  await model.selectOption(String(two));
  const save=p.getByRole("button",{name:"Use for replies"});
  await save.click();
  await p.locator(".reply-name").filter({hasText:"maple-2"}).waitFor();
  await p.locator(".page").getByRole("button",{name:"Close"}).click();
  await box.waitFor();await recovery.waitFor({state:"hidden"});
  assert.equal(await box.inputValue(),msg);assert.equal(await p.locator(".files .chip img").count(),1);
  assert.deepEqual(providers,[]);assert.equal(posts.filter(x=>x==="/v1/say").length,1);
  const submitted=p.waitForRequest(r=>new URL(r.url()).pathname==="/v1/say");
  await p.locator(".field").getByRole("button",{name:"Send",exact:true}).click();
  const body=(await submitted).postDataJSON();
  assert.equal(body.pictures.length,1);assert.equal(body.text,msg.trim());assert.equal(body.replyBinding,w.replyBinding());
  await p.locator(".turn .said").filter({hasText:"reduces chlorophyll"}).waitFor();
  assert.deepEqual(providers,[two]);assert.equal(await p.locator(".turn .shots img").count(),1);
  assert.equal(await p.locator(".turn .you").count(),1);
  assert.equal(w.db.prepare("select count(*) n from tasks where client_ref is not null").get()!.n,1);
  await shot("single-result");
});

test("two paired profiles cannot save or send a stale model choice, including after Auto changes",opt,async t=>{
  const {p,w,box,one,two,providers,menu,shot}=await start(t,1280,900);
  w.chooseReply(one);
  await box.fill(msg);await menu();
  const q=await p.context().browser()!.newPage({viewport:{width:820,height:1024},reducedMotion:"reduce"});
  q.setDefaultTimeout(6000);
  await q.goto(p.url().split("#")[0]!);
  await q.getByText("I set up this server myself").click();await q.getByPlaceholder("Key of your server").fill("test-local-audit");
  await q.getByRole("button",{name:"Come in"}).click();await q.waitForSelector(".desk");
  if(!await q.locator(".cog").isVisible())await q.locator(".head .back").click();
  await q.locator(".cog").click();await q.getByText("AIs",{exact:true}).click();
  const change=async (window:typeof p,choice:string)=>{
    await window.getByRole("combobox",{name:"Reply model"}).selectOption(choice);
    const result=window.waitForResponse(r=>new URL(r.url()).pathname==="/v1/ais/reply");
    await window.getByRole("button",{name:"Use for replies"}).click();
    return (await result).status();
  };
  assert.equal(await change(q,String(two)),200);
  await q.locator(".reply-name").filter({hasText:"maple-2"}).waitFor();
  assert.equal(await change(p,"auto"),409);
  assert.equal(w.replyView().replyChoice,two);
  await p.getByRole("button",{name:"Reload models"}).click();
  await p.locator(".reply-name").filter({hasText:"maple-2"}).waitFor();await shot("reloaded");
  await p.locator(".page").getByRole("button",{name:"Close"}).click();
  assert.equal(await change(q,"auto"),200);await q.locator(".reply-name").filter({hasText:"Auto"}).waitFor();
  const refused=p.waitForResponse(r=>new URL(r.url()).pathname==="/v1/say");
  await box.press("Enter");assert.equal((await refused).status(),409);
  await p.getByRole("button",{name:"Choose model"}).waitFor();
  assert.equal(await box.inputValue(),msg);assert.deepEqual(providers,[]);
  assert.equal(w.db.prepare("select count(*) n from tasks where client_ref is not null").get()!.n,0);
  assert.equal(w.auto.on,true);
});

test("space belongs to the reply selector and cannot arm hold-to-talk",opt,async t=>{
  const {p,menu}=await start(t,1280,840);await menu();
  const key=await p.getByRole("combobox",{name:/Reply model|Answers you/}).evaluate(el=>{
    const event=new KeyboardEvent("keydown",{key:" ",code:"Space",bubbles:true,cancelable:true});
    el.dispatchEvent(event);return event.defaultPrevented;
  });
  assert.equal(key,false);
});

test("a disconnected model leaves status and explicit control commands available", opt,async t=>{
  const {p,w,box,providers}=await start(t,1280,900);
  for (const command of ["status","cancel"]) {
    await box.fill(command);
    const reply=p.waitForResponse(r=>new URL(r.url()).pathname==="/v1/say");
    await box.press("Enter");
    const r=await reply;assert.equal(r.status(),200,command);
    const {id}=await r.json();
    const row=w.db.prepare("select lane,text from tasks where id=?").get(id)!;
    assert.equal(row.lane,"control");assert.equal(row.text,command);
  }
  assert.deepEqual(providers,[]);
});

test("a lost model change acknowledgment requires readback, never an automatic second change",opt,async t=>{
  const {p,menu,w,posts,providers,two}=await start(t,820,1010);
  await menu();
  await p.route("**/v1/ais/reply",async route=>{
    const applied=await route.fetch();
    assert.equal(applied.status(),200);
    await route.abort("failed");
  },{times:1});
  await p.getByRole("combobox",{name:"Reply model"}).selectOption(String(two));
  await p.getByRole("button",{name:"Use for replies"}).click();
  await p.getByText("Check the current model",{exact:true}).waitFor();
  assert.equal(w.replyView().replyChoice,two);
  await p.getByRole("button",{name:"Reload models"}).first().click();
  await p.locator(".reply-name").filter({hasText:"maple-2"}).waitFor();
  assert.equal(posts.filter(x=>x==="/v1/ais/reply").length,1);
  assert.deepEqual(providers,[]);
});

test("a late model refusal keeps a newer message intact",opt,async t=>{
  const {p,box,providers}=await start(t);
  let proceed!:()=>void, held!:()=>void;
  const ready=new Promise<void>(r=>held=r),gate=new Promise<void>(r=>proceed=r);
  t.after(()=>proceed());
  await p.route("**/v1/say",async route=>{
    const blocked=await route.fetch();held();await gate;await route.fulfill({response:blocked});
  },{times:1});
  await box.fill(msg);await box.press("Enter");await ready;
  await box.fill("A second message. Keep it.");proceed();
  await p.locator(".turn .said.bad").waitFor();
  assert.equal(await box.inputValue(),"A second message. Keep it.");
  assert.equal(await p.locator(".turn .you").innerText(),msg.trim());
  assert.deepEqual(providers,[]);
});

test("changing the model on an unselected connection invalidates the visible option",opt,async t=>{
  const {p,menu,w,two,providers}=await start(t,1280,880);
  await menu();
  const pick=p.getByRole("combobox",{name:"Reply model"});
  await pick.selectOption(String(two));
  // A second device reconfigured that row. The active route did not change.
  const expected=w.replyBinding();
  w.ais.set(two,{model:"birch-4"});
  assert.equal(w.replyBinding(),expected);
  const result=p.waitForResponse(r=>new URL(r.url()).pathname==="/v1/ais/reply");
  await p.getByRole("button",{name:"Use for replies"}).click();
  assert.equal((await result).status(),409);
  assert.equal(w.replyBinding(),expected);assert.deepEqual(providers,[]);
  const reload=p.getByRole("button",{name:"Reload models",exact:true});
  await p.getByText("Check the current model",{exact:true}).waitFor();
  assert.equal(await reload.count(),1);await reload.click();
  await p.getByRole("option",{name:"Workshop · birch-4"}).first().waitFor({state:"attached"});
});

async function checkModelControl(control: import("playwright-core").Locator){
  // Check the rendered target after regular scrolling. A hidden/covered control
  // can exist in the accessibility tree but cannot be activated.
  await control.scrollIntoViewIfNeeded();
  await control.click({trial:true});
  const box=await control.evaluate(el=>{
    const {x,y,width,height}=el.getBoundingClientRect();
    const center=document.elementFromPoint(x+width/2,y+height/2);
    return {x,y,width,height,hit:!!center&&el.contains(center),
      fits:x>=-1&&y>=-1&&x+width<=innerWidth+1&&y+height<=innerHeight+1};
  });
  console.log("MODELRECT",JSON.stringify(box));
  assert.ok(box.fits && box.hit && box.width>=40 && box.height>=40);
}

for(const [action,width] of [["remove",390],["edit",820],["role",1280],["reply",820]] as const)
test("a stale model screen cannot change a replacement connection via "+action+" at "+width,opt,async t=>{
  const {p,w,box,one,menu,shot,providers}=await start(t,width,width===390?844:960);
  // Only the remote catalogue is simulated. Use the normal connections store,
  // browser session, settings, confirm, add and stale save paths on both devices.
  w.ais.models=async()=>["sprout-1","fern-2"];
  const original=(await w.ais.add({preset:"openrouter",key:"synthetic-original-seed"})).id;
  const originalRow=w.ais.get(original)!;
  w.chooseReply(one);
  await box.fill(msg);await menu();
  const row=(page:typeof p)=>page.getByRole("button",{name:/OpenRouter.*seed/i});
  const take=(page:typeof p)=>page.getByRole("button",{name:"Take it out",exact:true});
  const edit=p.getByRole("combobox",{name:"Which model",exact:true});
  const replies=p.getByRole("combobox",{name:"Reply model",exact:true});
  const agents=p.getByRole("combobox",{name:/Runs your agents/});
  const changeTo=originalRow.model==="sprout-1"?"fern-2":"sprout-1";
  if(action==="remove"||action==="edit"){
    await row(p).click();await edit.locator("option[value="+changeTo+"]").waitFor({state:"attached"});
    if(action==="remove")await take(p).click();
  }
  if(action==="reply")await replies.selectOption(String(original));
  if(action==="role")await agents.locator("option[value='"+original+"']").waitFor({state:"attached"});
  await shot("review-"+action);
  const q=await p.context().browser()!.newPage({viewport:{width:1280,height:900},reducedMotion:"reduce"});
  q.setDefaultTimeout(6000);assert.notEqual(q.context(),p.context());
  const errors:string[]=[];q.on("pageerror",e=>errors.push(e.message));
  await q.goto(p.url().split("#")[0]!);
  await q.getByText("I set up this server myself").click();
  await q.getByPlaceholder("Key of your server").fill("test-local-audit");
  await q.getByRole("button",{name:"Come in"}).click();await q.waitForSelector(".desk");
  await q.locator(".cog").click();await q.getByText("AIs",{exact:true}).click();
  await row(q).click();await take(q).click();
  const applied=q.waitForResponse(r=>r.request().method()==="DELETE"&&r.url().endsWith("/ais/"+original));
  await take(q).click();assert.equal((await applied).status(),200);
  await row(q).waitFor({state:"detached"});assert.equal(w.ais.get(original),null);
  await q.locator(".others summary").click();
  await q.locator(".others").getByRole("button",{name:"OpenRouter",exact:true}).click();
  const entry=q.locator('[data-ai="openrouter"]');
  await entry.getByPlaceholder("Key",{exact:true}).fill("synthetic-replacement-seed");
  const next=q.waitForResponse(r=>r.request().method()==="POST"&&r.url().endsWith("/v1/ais"));
  await entry.getByRole("button",{name:"Add",exact:true}).click();
  const inserted=await next;assert.equal(inserted.status(),200);
  const id=Number((await inserted.json()).added);
  await row(q).waitFor();
  const replacement=w.ais.get(id)!;
  assert.equal(replacement.name,originalRow.name);assert.equal(replacement.model,originalRow.model);
  assert.notEqual(replacement.key,originalRow.key);
  assert.deepEqual(errors,[]);
  const writes:number[]=[];
  const stale=p.waitForResponse(r=>/^\/v1\/ais\//.test(new URL(r.url()).pathname)&&r.request().method()!=="GET");
  p.on("response",r=>{if(/^\/v1\/ais\//.test(new URL(r.url()).pathname)&&r.request().method()!=="GET")writes.push(r.status())});
  if(action==="remove")await take(p).click();
  if(action==="edit")await edit.selectOption(changeTo);
  if(action==="role")await agents.selectOption(String(original));
  if(action==="reply")await p.getByRole("button",{name:"Use for replies",exact:true}).click();
  const status=(await stale).status();
  const present=w.ais.get(id);
  const result={width,action,status,original,replacement:id,kept:!!present,unchanged:present?.model===replacement.model,
    assigned:w.ais.role("agents")?.id===id,chosen:w.replyView().replyChoice===id};
  console.log("STALESCREEN",JSON.stringify(result));
  assert.equal(status,action==="reply"?409:action==="role"?400:404);
  assert.notEqual(id,original);
  const reload=p.getByRole("button",{name:"Reload models",exact:true});
  await reload.waitFor({state:"visible"});
  await p.getByText(/already gone|model is unavailable|model changed/i).first().waitFor();
  await checkModelControl(reload);
  await shot("result-"+action);
  await reload.click();
  await replies.locator("option[value='"+id+"']").waitFor({state:"attached"});
  assert.equal(await replies.locator("option[value='"+original+"']").count(),0);
  assert.equal(await replies.inputValue(),String(one));
  assert.deepEqual(w.ais.get(id),replacement);assert.equal(w.ais.role("agents"),null);
  assert.equal(w.replyView().replyChoice,one);assert.deepEqual(providers,[]);
  assert.deepEqual(writes,[status]);assert.equal(await box.inputValue(),msg);
});

for(const gone of [false,true])
test("an unavailable model list offers one explicit recovery, removed "+gone,opt,async t=>{
  const {p,w,two,one,menu,box,providers,shot}=await start(t,390);
  w.chooseReply(one);await box.fill(msg);await menu();
  const row=p.getByRole("button",{name:/Workshop.*maple-2/i});
  let calls=0,requests=0;
  w.ais.models=async()=>{if(++calls===1)throw Error("synthetic-offline-detail");return ["maple-2","fern-2"]};
  if(gone)w.ais.remove(two);
  const path="/v1/ais/"+two+"/models";
  p.on("request",r=>{if(r.url().endsWith(path))requests++});
  const first=p.waitForResponse(r=>r.url().endsWith(path));
  await row.click();
  assert.equal((await first).status(),gone?404:400);
  const button=p.getByRole("button",{name:gone?"Reload models":"Load models again",exact:true});
  await p.getByRole("alert").filter({hasText:gone?/already gone/i:/couldn’t load/i}).waitFor();
  await checkModelControl(button);
  await shot(gone?"gone":"offline");
  assert.equal(await p.getByText(/synthetic-offline-detail/).count(),0);
  assert.equal(await button.count(),1);assert.equal(requests,1);
  await button.click();
  if(gone){
    await row.waitFor({state:"detached"});
    await p.getByRole("button",{name:/Workshop.*spruce-1/i}).waitFor();
    assert.equal(requests,1);assert.equal(calls,0);
  }else{
    const pick=p.getByRole("combobox",{name:"Which model",exact:true});
    await pick.locator("option[value=fern-2]").waitFor({state:"attached"});
    assert.equal(await pick.inputValue(),"maple-2");assert.equal(await pick.isEnabled(),true);
    assert.equal(await button.count(),0);
    assert.equal(requests,2);assert.equal(calls,2);
  }
  assert.deepEqual(providers,[]);assert.equal(w.replyView().replyChoice,one);assert.equal(await box.inputValue(),msg);
});

test("a lost removal response allows a readback without a duplicate delete",opt,async t=>{
  const {p,w,two,one,box,providers,menu,shot}=await start(t,390);
  w.chooseReply(one);await box.fill(msg);await menu();
  let catalogue=0,writes=0,reads=0;
  w.ais.models=async()=>{catalogue++;return ["maple-2"]};
  const row=p.getByRole("button",{name:/Workshop.*maple-2/i});
  await row.click();
  await p.getByRole("combobox",{name:"Which model"}).locator("option[value=maple-2]").waitFor({state:"attached"});
  const take=p.getByRole("button",{name:"Take it out",exact:true});
  await take.click();
  await p.route("**/v1/ais/"+two,async route=>{
    if(route.request().method()!=="DELETE")return route.continue();
    writes++;
    const sent=await route.fetch();assert.equal(sent.status(),200);
    await route.abort("failed");
  });
  await p.route("**/v1/ais",async route=>{if(route.request().method()==="GET")reads++;await route.continue()});
  await take.click();
  await p.getByRole("alert").filter({hasText:/confirm removal/i}).waitFor();
  await checkModelControl(p.getByRole("button",{name:"Reload models",exact:true}));
  await shot("uncertain-delete");
  assert.equal(w.ais.get(two),null);assert.equal(await take.count(),0);assert.equal(writes,1);
  assert.equal(reads,0);
  await p.getByRole("button",{name:"Reload models",exact:true}).click();
  await p.getByRole("button",{name:/Workshop.*spruce-1/i}).waitFor();
  assert.equal(await row.count(),0);assert.equal(catalogue,1);assert.equal(reads,1);assert.equal(writes,1);
  assert.deepEqual(providers,[]);assert.equal(w.replyView().replyChoice,one);assert.equal(await box.inputValue(),msg);
});
test("loading choices for an empty connection never selects the provider’s first model",opt,async t=>{
  const {p,w,two,one,box,providers,menu,shot}=await start(t,390);
  w.chooseReply(one);w.ais.set(two,{model:""});await box.fill(msg);await menu();
  w.ais.models=async()=>["fern-2"];
  await p.getByRole("button",{name:"Workshop",exact:true}).click();
  const pick=p.getByRole("combobox",{name:"Which model",exact:true});
  await pick.locator("option[value=fern-2]").waitFor({state:"attached"});
  await checkModelControl(pick);
  await shot("empty");
  assert.equal(await pick.inputValue(),"");assert.equal(w.ais.get(two)?.model,"");
  const saved=p.waitForResponse(r=>r.request().method()==="POST"&&r.url().endsWith("/ais/"+two));
  await pick.selectOption("fern-2");assert.equal((await saved).status(),200);
  await p.getByRole("button",{name:/Workshop.*fern-2/i}).waitFor();
  assert.equal(w.ais.get(two)?.model,"fern-2");assert.equal(w.replyView().replyChoice,one);
  assert.deepEqual(providers,[]);assert.equal(await box.inputValue(),msg);
});

for(const width of [390,820,1280])
test("first chat before visiting settings keeps its intended provider at "+width,opt,async t=>{
  const {p,w,box,providers,posts,one,two,shot}=await start(t,width,width===390?844:920,true);
  const expected=w.replyBinding();
  assert.equal(w.replyView().replyChoice,one);
  if(width===820){
    const image=await p.evaluate(()=>{const c=document.createElement("canvas");c.width=c.height=10;return c.toDataURL().split(",")[1]!});
    await p.locator(".composer input[type=file]").first().setInputFiles({name:"sample.png",mimeType:"image/png",buffer:Buffer.from(image,"base64")});
    await p.locator(".files .chip img").waitFor();
  }
  await box.fill(msg);await shot("first-draft");
  const q=await p.context().browser()!.newPage({viewport:{width:1280,height:880},reducedMotion:"reduce"});
  q.setDefaultTimeout(6200);assert.notEqual(q.context(),p.context());
  await q.goto(p.url().split("#")[0]!);
  await q.getByText("I set up this server myself").click();
  await q.getByPlaceholder("Key of your server").fill("test-local-audit");
  await q.getByRole("button",{name:"Come in"}).click();await q.waitForSelector(".desk");
  await q.locator(".cog").click();await q.getByText("AIs",{exact:true}).click();
  await q.getByRole("combobox",{name:"Reply model"}).selectOption(String(two));
  const change=q.waitForResponse(r=>new URL(r.url()).pathname==="/v1/ais/reply");
  await q.getByRole("button",{name:"Use for replies"}).click();assert.equal((await change).status(),200);
  await q.locator(".reply-name").filter({hasText:"maple-2"}).waitFor();
  assert.equal(w.replyView().replyChoice,two);
  const response=p.waitForResponse(r=>new URL(r.url()).pathname==="/v1/say");
  await box.press("Enter");
  const ack=await response;
  if(ack.status()===200){
    for(let i=0;i<120&&providers.length===0;i++)await new Promise(r=>setTimeout(r,15));
  }else await p.getByRole("button",{name:"Choose model",exact:true}).waitFor();
  const count=()=>w.db.prepare("select count(*) n from tasks where client_ref is not null").get()!.n;
  const intended=ack.request().postDataJSON()?.replyBinding===expected;
  const held=(await box.inputValue())===msg;
  console.log("FIRSTSEND",JSON.stringify({width,status:ack.status(),providers,rows:count(),intended,held}));
  await shot("first-outcome");
  assert.equal(ack.status(),409);assert.equal(intended,true);
  assert.equal(count(),0);assert.deepEqual(providers,[]);assert.equal(held,true);
  assert.equal(await p.locator(".files .chip img").count(),width===820?1:0);
  assert.equal(posts.filter(x=>x==="/v1/say").length,1);

  const review=p.getByRole("button",{name:"Choose model",exact:true});
  await review.click();
  const picker=p.getByRole("combobox",{name:"Reply model"});
  await picker.waitFor();assert.equal(await picker.inputValue(),String(two));
  await p.locator(".reply-name").filter({hasText:"maple-2"}).waitFor();
  assert.equal(await p.locator(".using-reply").count(),1);
  assert.match(await p.locator(".line:has(> .using-reply) > button[aria-current=true]").innerText(),/maple-2/);
  await p.locator(".page").getByRole("button",{name:"Close",exact:true}).click();
  await p.locator(".reply-route").filter({hasText:"maple-2"}).waitFor();
  await review.waitFor({state:"hidden"});
  assert.equal(await box.inputValue(),msg);
  assert.deepEqual(providers,[]);assert.equal(count(),0);
  const retry=p.waitForResponse(r=>new URL(r.url()).pathname==="/v1/say");
  await p.locator(".field").getByRole("button",{name:"Send",exact:true}).click();
  const delivered=await retry;
  assert.equal(delivered.status(),200);
  const body=delivered.request().postDataJSON();
  assert.equal(body.replyBinding,w.replyBinding());
  assert.equal(body.text,msg.trim());assert.equal(body.pictures?.length??0,width===820?1:0);
  await p.locator(".turn .said").filter({hasText:"reduces chlorophyll"}).waitFor();
  assert.deepEqual(providers,[two]);assert.equal(count(),1);
  assert.equal(await p.locator(".turn .you").count(),1);
  assert.equal(posts.filter(x=>x==="/v1/say").length,2);
  await shot("first-recovered");
});

for (const width of [320,820,1280])
test("the chat header opens model settings before sending, "+width,opt,async t=>{
  const {p,w,box,one,two,posts,providers,shot}=await start(t,width,width===320?560:890,true);
  await box.fill(msg);
  const selector=p.locator(".head .reply-route");
  await selector.waitFor();
  assert.equal(await selector.count(),1);assert.equal(await selector.innerText(),"spruce-1");
  assert.match((await selector.getAttribute("aria-label"))!,/Workshop.*spruce-1/);
  await checkModelControl(selector);
  await shot("initial-header");
  await selector.click();
  await p.getByRole("combobox",{name:"Reply model"}).waitFor();
  assert.equal(await p.getByRole("button",{name:/^Reply model,/}).count(),0);
  assert.equal(await p.locator(".using-reply").count(),1);
  assert.match(await p.locator(".line:has(> .using-reply) > button[aria-current=true]").innerText(),/spruce-1/);
  await p.getByRole("combobox",{name:"Reply model"}).selectOption(String(two));
  assert.equal(w.replyView().replyChoice,one);assert.deepEqual(posts.filter(x=>x==="/v1/say"||x.startsWith("/v1/ais/")),[]);
  await p.getByRole("button",{name:"Use for replies",exact:true}).click();
  await p.locator(".reply-name").filter({hasText:"maple-2"}).waitFor();
  assert.equal(await p.locator(".using-reply").count(),1);
  assert.match(await p.locator(".line:has(> .using-reply) > button[aria-current=true]").innerText(),/maple-2/);
  await p.locator(".using-reply").scrollIntoViewIfNeeded();
  await shot("single-choice");
  await p.locator(".page").getByRole("button",{name:"Close",exact:true}).click();
  await selector.filter({hasText:"maple-2"}).waitFor();
  assert.equal(await box.inputValue(),msg);assert.deepEqual(providers,[]);
  assert.equal(w.replyView().replyChoice,two);
  const sent=p.waitForRequest(r=>new URL(r.url()).pathname==="/v1/say");
  await box.press("Enter");
  const body=(await sent).postDataJSON();
  assert.equal(body.replyBinding,w.replyBinding());
  await p.locator(".turn .said").filter({hasText:"reduces chlorophyll"}).waitFor();
  assert.deepEqual(providers,[two]);assert.equal(posts.filter(x=>x==="/v1/say").length,1);
  await shot("selected-send");
});
test("visiting agent connections cannot redirect a parked main draft",opt,async t=>{
  const {p,w,box,one,two,shot,providers}=await start(t,1280,930,true);
  const expected=w.replyBinding();
  w.makeAgent({name:"Orchard",role:"Draft planting notes"});
  await box.fill(msg);
  const agent=p.locator('.who:has-text("Orchard")').first();
  await agent.click();
  if(!await p.locator(".page.person").isVisible())await p.locator('.head [aria-label^="Details"]').first().click();
  await p.locator(".page.person").getByRole("tab",{name:"More",exact:true}).click();
  assert.equal(await p.locator(".head .reply-route").count(),0);
  await box.fill("  A separate agent draft  ");
  assert.equal(w.replyView().replyChoice,one);
  w.chooseReply(two);
  await p.getByRole("button",{name:"Manage models",exact:true}).click();
  await p.locator(".reply-name").filter({hasText:"maple-2"}).waitFor();
  await p.locator(".page").getByRole("button",{name:"Close",exact:true}).click();
  assert.equal(await box.inputValue(),"  A separate agent draft  ");
  await p.locator(".side .wingman").click();
  assert.equal(await box.inputValue(),msg);await shot("returned");
  const delivered=p.waitForResponse(r=>new URL(r.url()).pathname==="/v1/say");
  await box.press("Enter");
  const ack=await delivered;
  if(ack.status()===200){for(let i=0;i<120&&!providers.length;i++)await new Promise(r=>setTimeout(r,15))}
  else await p.getByRole("button",{name:"Choose model",exact:true}).waitFor();
  const bound=ack.request().postDataJSON()?.replyBinding===expected;
  console.log("PARKED",JSON.stringify({status:ack.status(),bound,providers,held:(await box.inputValue())===msg}));
  assert.equal(ack.status(),409);assert.ok(bound);assert.deepEqual(providers,[]);
  assert.equal(await box.inputValue(),msg);
  await agent.click();
  assert.equal(await box.inputValue(),"  A separate agent draft  ");
});
test("header status changes keep the model control in place",opt,async t=>{
  const {p,w,box}=await start(t,390,844,true);
  await p.locator(".head .whois p").filter({hasText:"Ready when you are"}).waitFor();
  await box.fill(msg);
  const chooser=p.locator(".head .reply-route");
  await chooser.focus();
  const focus=await chooser.elementHandle();
  kvSet(w.db,"paused","1");
  w.emit({type:"agents"});
  await p.locator(".head .whois p").filter({hasText:"Paused"}).waitFor();
  assert.equal(await focus!.evaluate(el=>el.isConnected&&document.activeElement===el),true);
  assert.equal(await box.inputValue(),msg);
  await p.keyboard.press("Enter");
  await p.getByRole("combobox",{name:"Reply model"}).waitFor();
  assert.equal(w.db.prepare("select count(*) n from tasks where client_ref is not null").get()!.n,0);
});
test("the first model label comes only from the paired browser view, with no other connection details",opt,async t=>{
  const {p,w,box,providers,one,two,shot}=await start(t,390,844,true);
  const origin=new URL(p.url()).origin;
  const headers={"x-wingman-reply-view":"1"};
  const get=async(requested:boolean)=>{
    const result=await p.request.get(origin+"/v1/home",{headers:requested?headers:{}});
    assert.equal(result.status(),200);
    return (await result.json()).replyRoute;
  };
  assert.equal(await get(false),undefined);
  const route=await get(true);
  assert.deepEqual(route,{reply:"Workshop · spruce-1",replyChoice:one,replyBinding:w.replyBinding(),replyModel:"spruce-1",replyReady:true});
  const legacy=await fetch(origin+"/v1/home",{headers:{...headers,authorization:"Bearer test-local-audit"}});
  assert.equal(legacy.status,200);assert.equal((await legacy.json() as any).replyRoute,undefined);
  const anonymous=await fetch(origin+"/v1/home",{headers});
  assert.equal(anonymous.status,401);
  const title=p.locator(".head .reply-route");
  await p.locator(".head .whois p").filter({hasText:"Ready when you are"}).waitFor();
  await box.fill(msg);
  let catalogue=0;
  p.on("request",r=>{if(new URL(r.url()).pathname.startsWith("/v1/ais"))catalogue++});
  w.chooseReply(two);
  await title.filter({hasText:"Review model"}).waitFor();
  assert.equal(catalogue,0);
  assert.equal(await box.inputValue(),msg);
  assert.deepEqual(providers,[]);
  await shot("changed-in-background");
  await title.click();
  await p.locator(".reply-name").filter({hasText:"maple-2"}).waitFor();
  assert.equal(catalogue,1);
  await p.locator(".page").getByRole("button",{name:"Close",exact:true}).click();
  await title.filter({hasText:"maple-2"}).waitFor();
  assert.equal(await box.inputValue(),msg);assert.deepEqual(providers,[]);
  assert.equal(w.db.prepare("select count(*) n from tasks where client_ref is not null").get()!.n,0);
});

test("an older home snapshot supplies no invented label and the settings picker stays usable",opt,async t=>{
  const {p,w,providers,menu,one}=await start(t,390,844,true);
  let reads=0;
  await p.route("**/v1/home",async r=>{
    const response=await r.fetch(),json=await response.json();
    delete json.replyRoute;reads++;
    await r.fulfill({response,json});
  });
  await p.reload();
  await p.locator(".desk").waitFor();
  assert.ok(reads>0);
  assert.equal(await p.locator(".head .reply-route").count(),0);
  await menu();
  await p.locator(".reply-name").filter({hasText:"spruce-1"}).waitFor();
  assert.equal(w.replyView().replyChoice,one);assert.deepEqual(providers,[]);
});

// Sample in the same event, before the next paint. A timeout or an eventual
// hidden assertion would miss the stale control on slower displays.
for(const motion of ["reduce","no-preference"] as const)
for(const width of [390,820,1280])
test("opening the model picker immediately retires the header for "+motion+" at "+width,opt,async t=>{
  const {p,box,posts,providers}=await start(t,width,width===390?844:900,true);
  await p.emulateMedia({reducedMotion:motion});
  await box.fill(msg);
  const header=p.locator(".head .reply-route");
  await header.waitFor();
  await header.focus();
  await p.evaluate(()=>{
    document.addEventListener("click",event=>{
      const prior=(event.target as Element).closest(".reply-route") as HTMLElement|null;
      if(!prior)return;
      const style=getComputedStyle(prior),rect=prior.getBoundingClientRect();
      const hit=prior.contains(document.elementFromPoint(rect.left+rect.width/2,rect.top+rect.height/2));
      prior.blur();prior.focus();
      const exposed=[prior,...prior.querySelectorAll("*")].filter(x=>getComputedStyle(x).visibility==="visible").length;
      (window as any).atOpen={picker:!!document.querySelector(".head.choosing-reply"),
        focus:document.activeElement===prior,hit,exposed,transition:style.transitionProperty,
        duration:style.transitionDuration,visibility:style.visibility};
    },{once:true});
  });
  await header.press("Enter");
  await p.getByRole("combobox",{name:"Reply model"}).waitFor();
  const sampled=await p.evaluate(()=>(window as any).atOpen);
  console.log("HANDOFF",JSON.stringify({motion,width,...sampled}));
  assert.equal(sampled.picker,true);
  assert.equal(sampled.focus,false);
  assert.equal(sampled.hit,false);
  assert.equal(sampled.exposed,0);
  assert.equal(await p.getByRole("button",{name:/^Reply model,/}).count(),0);
  await p.locator(".page").getByRole("button",{name:"Close",exact:true}).click();
  await header.waitFor();
  await header.focus();
  assert.equal(await header.evaluate(x=>x===document.activeElement),true);
  assert.equal(await box.inputValue(),msg);
  assert.equal(posts.filter(p=>p==="/v1/say"||p==="/v1/ais/reply").length,0);
  assert.deepEqual(providers,[]);
});

// Remove the connection used by this draft in the same tab. A fresh /ais
// response is not consent to start using another model.
for(const width of [390,820,1280])
test("removing the chosen reply connection needs an explicit new choice at "+width,opt,async t=>{
  const {w,p,box,menu,one,two,shot,providers,posts}=await start(t,width,width===390?844:920,true);
  w.ais.models=async()=>["spruce-1"];
  if(width===820){
    const image=await p.evaluate(()=>{const c=document.createElement("canvas");c.width=c.height=20;return c.toDataURL().split(",")[1]!});
    await p.locator(".composer input[type=file]").first().setInputFiles({name:"example.png",mimeType:"image/png",buffer:Buffer.from(image,"base64")});
    await p.locator(".files .chip img").waitFor();
  }
  await box.fill(msg);
  await menu();
  const page=p.locator(".page");
  await page.getByRole("button",{name:/Workshop.*spruce-1/i}).click();
  await page.getByRole("combobox",{name:"Which model"}).locator("option[value=spruce-1]").waitFor({state:"attached"});
  const take=page.getByRole("button",{name:"Take it out",exact:true});
  await take.click();
  const reload=p.waitForResponse(r=>new URL(r.url()).pathname==="/v1/ais"&&r.request().method()==="GET");
  await take.click();
  await (await reload).finished();
  await page.getByRole("button",{name:/Workshop.*spruce-1/i}).waitFor({state:"detached"});
  const selected=(await page.getByRole("combobox",{name:"Reply model"}).inputValue());
  const label=await page.locator(".reply-name").innerText();
  const visible=await page.getByRole("combobox",{name:"Reply model"}).evaluate(el=>{
    const r=el.getBoundingClientRect();
    return {top:r.top,bottom:r.bottom,inView:[r.top+1,r.bottom-1].every(y=>document.elementFromPoint(r.left+r.width/2,y)===el)};
  });
  await shot("after-remove");
  assert.equal(w.ais.get(one),null);
  await page.getByRole("button",{name:"Close",exact:true}).click();
  if(width===390)await p.locator(".side .wingman").click();
  await box.waitFor();
  const response=p.waitForResponse(r=>new URL(r.url()).pathname==="/v1/say");
  await box.press("Enter");
  const ack=await response;
  if(ack.status()===200)await p.locator(".turn .said").waitFor();
  else await p.getByRole("button",{name:"Choose model",exact:true}).waitFor();
  const rows=()=>w.db.prepare("select count(*) n from tasks where client_ref is not null").get()!.n;
  console.log("REMOVED",JSON.stringify({width,selected,label,visible,providers,rows:rows(),status:ack.status(),kept:(await box.inputValue())===msg}));
  await shot("blocked");
  assert.equal(ack.status(),409);assert.equal(rows(),0);assert.deepEqual(providers,[]);
  assert.equal(selected,"removed");assert.match(label,/choose a model/i);assert.equal(visible.inView,true);
  assert.equal(await box.inputValue(),msg);
  assert.equal(await p.locator(".files .chip img").count(),width===820?1:0);
  await p.getByRole("button",{name:"Choose model",exact:true}).click();
  const pick=page.getByRole("combobox",{name:"Reply model"});
  await pick.waitFor();assert.equal(await pick.inputValue(),"removed");
  assert.equal(await page.getByRole("button",{name:"Use for replies"}).isDisabled(),true);
  await pick.selectOption(String(two));
  assert.deepEqual(providers,[]);assert.equal(w.replyView().replyChoice,"removed");
  await page.getByRole("button",{name:"Use for replies"}).click();
  await page.locator(".reply-name").filter({hasText:"maple-2"}).waitFor();
  await page.getByRole("button",{name:"Close",exact:true}).click();
  await p.locator(".reply-route").filter({hasText:"maple-2"}).waitFor();
  assert.equal(await box.inputValue(),msg);assert.deepEqual(providers,[]);
  await p.locator(".field").getByRole("button",{name:"Send",exact:true}).click();
  await p.locator(".turn .said").filter({hasText:"reduces chlorophyll"}).waitFor();
  assert.equal(rows(),1);assert.deepEqual(providers,[two]);
  assert.equal(posts.filter(x=>x==="/v1/say").length,2);
  assert.equal(await p.locator(".turn .you").count(),1);
  await shot("confirmed");
});

for (const width of [390,820,1280])
test("model setup cannot invite a second add after a lost reply at "+width,opt,async t=>{
  const {p,w,box,shot,one,providers,posts}=await start(t,width,width===390?844:956,true);
  w.ais.models=async()=>["sprout-1","fern-2"];
  await box.fill(msg);await p.locator(".reply-route").click();
  const page=p.locator(".page"),summary=page.locator(".others summary");
  await summary.waitFor();
  const reachable=await summary.evaluate(el=>{const r=el.getBoundingClientRect();return document.elementFromPoint(r.left+18,r.top+18)?.closest("summary")===el});
  await shot("catalogue");
  await summary.click();
  await page.locator(".others").getByRole("button",{name:"OpenRouter",exact:true}).click();
  const entry=page.locator('[data-ai="openrouter"]'),key=entry.getByPlaceholder("Key",{exact:true});
  await key.fill("simulated-setup-example");
  const add=entry.getByRole("button",{name:"Add",exact:true});
  // Keep interception installed during the readback. Let every GET reach the server.
  let dropped=false;
  await p.route("**/v1/ais",async route=>{
    if(route.request().method()!=="POST" || dropped)return route.continue();
    dropped=true;
    const result=await route.fetch();assert.equal(result.status(),200);
    await route.abort("failed");
  });
  const failed=p.waitForEvent("requestfailed",r=>r.url().endsWith("/v1/ais")&&r.method()==="POST");
  await add.click();await failed;
  await page.getByRole("alert").first().waitFor();
  const retained=await key.isVisible() && (await key.inputValue()).length>0;
  const invited=await add.isVisible() && await add.isEnabled();
  if(invited && retained){
    const saved=p.waitForResponse(r=>r.request().method()==="POST"&&r.url().endsWith("/v1/ais"));
    await add.click();await saved;
  }
  const count=w.ais.all().filter(a=>a.preset==="openrouter").length;
  const state={width,reachable,retained,invited,count,writes:posts.filter(x=>x==="/v1/ais").length,
    draft:(await box.inputValue())===msg,same:w.replyView().replyChoice===one,answers:providers.length};
  console.log("ADDLOST",JSON.stringify(state));await shot("after-loss");
  assert.deepEqual(state,{width,reachable:true,retained:false,invited:false,count:1,writes:1,draft:true,same:true,answers:0});
  await page.getByRole("button",{name:/OpenRouter.*(sprout-1|fern-2)/i}).waitFor();
  assert.match(await page.getByRole("alert").first().innerText(),/check.*models/i);
  assert.doesNotMatch(await page.innerText(),/simulated-setup/);
  const target=w.ais.all().find(a=>a.preset==="openrouter")!;
  const pick=page.getByRole("combobox",{name:"Reply model"});
  await pick.selectOption(String(target.id));
  assert.equal(w.replyView().replyChoice,one);
  await page.getByRole("button",{name:"Use for replies"}).click();
  await page.locator(".reply-name").filter({hasText:target.model}).waitFor();
  await page.getByRole("button",{name:"Close",exact:true}).click();
  await p.locator(".reply-route").filter({hasText:target.model}).waitFor();
  assert.equal(await box.inputValue(),msg);assert.deepEqual(providers,[]);
  await box.press("Enter");await p.locator(".turn .said").filter({hasText:"reduces chlorophyll"}).waitFor();
  assert.deepEqual(providers,[target.id]);
  assert.equal(posts.filter(x=>x==="/v1/ais").length,1);
  await shot("connected");
});

test("model setup verifies that the saved model still exists before announcing it",opt,async t=>{
  const {p,w,box,one,providers,posts,shot}=await start(t,820,940,true);
  w.ais.models=async()=>["fern-2"];
  await box.fill(msg);await p.locator(".reply-route").click();
  const page=p.locator(".page");
  await page.locator(".others summary").click();
  await page.locator(".others").getByRole("button",{name:"OpenRouter",exact:true}).click();
  const entry=page.locator('[data-ai="openrouter"]');
  await entry.getByPlaceholder("Key",{exact:true}).fill("synthetic-session-only");
  await p.route("**/v1/ais",async route=>{
    if(route.request().method()!=="POST")return route.continue();
    const r=await route.fetch();assert.equal(r.status(),200);
    w.removeConnection((await r.json()).added);
    await route.fulfill({response:r});
  });
  const ready=p.waitForResponse(r=>r.request().method()==="GET"&&r.url().endsWith("/v1/ais"));
  await entry.getByRole("button",{name:"Add",exact:true}).click();
  await (await ready).finished();
  await page.locator('[data-ai="openrouter"]').waitFor({state:"detached"});
  const falseSuccess=await p.getByText(/OpenRouter is there/i).isVisible();
  const warning=await page.getByRole("alert").first().isVisible();
  await shot("removed-during-add");
  console.log("ADDSTALE",JSON.stringify({falseSuccess,warning,count:w.ais.all().filter(a=>a.preset==="openrouter").length}));
  assert.equal(falseSuccess,false);assert.equal(warning,true);
  assert.equal(w.replyView().replyChoice,one);assert.deepEqual(providers,[]);
  assert.equal(await box.inputValue(),msg);
  assert.equal(posts.filter(x=>x==="/v1/ais").length,1);
});
test("model setup never redirects an existing draft to a first keyless provider",opt,async t=>{
  const {p,w,box,providers,posts,shot}=await start(t,390,844,true);
  w.chooseReply("server");
  for(const a of w.ais.all())w.removeConnection(a.id);
  w.ais.models=async()=>["kilo-auto/free"];
  const original=w.replyBinding();
  await p.reload();await p.waitForSelector(".desk");
  if(!await box.isVisible())await p.locator(".side .wingman").click();
  await box.fill(msg);
  await p.locator(".reply-route").click();
  const page=p.locator(".page");
  await page.locator(".others summary").click();
  const free=page.getByRole("button",{name:"Add Free AI",exact:true});
  const read=p.waitForResponse(r=>r.request().method()==="GET"&&r.url().endsWith("/v1/ais"));
  await free.click();await (await read).finished();
  await page.getByText("Yours",{exact:true}).waitFor();
  const id=w.ais.all().find(a=>a.preset==="kilo")!.id;
  assert.notEqual(w.replyBinding(),original);
  await shot("saved-first");
  await page.getByRole("button",{name:"Close",exact:true}).click();
  const response=p.waitForResponse(r=>r.url().endsWith("/v1/say"));
  await box.press("Enter");const ack=await response;
  if(ack.status()===200)await p.locator(".turn .said").waitFor();
  else await p.getByRole("button",{name:"Choose model",exact:true}).waitFor();
  const state={status:ack.status(),bound:ack.request().postDataJSON().replyBinding===original,providers:[...providers],
    kept:await box.inputValue()===msg,adds:posts.filter(x=>x==="/v1/ais").length};
  console.log("ADDFIRST",JSON.stringify(state));await shot("first-gated");
  assert.deepEqual(state,{status:409,bound:true,providers:[],kept:true,adds:1});
  await p.getByRole("button",{name:"Choose model",exact:true}).click();
  await page.getByRole("combobox",{name:"Reply model"}).selectOption(String(id));
  await page.getByRole("button",{name:"Use for replies"}).click();
  await page.locator(".using-reply").waitFor();
  await page.getByRole("button",{name:"Close",exact:true}).click();
  await p.locator(".reply-route").filter({hasText:"kilo-auto/free"}).waitFor();
  assert.equal(providers.length,0);assert.equal(await box.inputValue(),msg);
  await box.press("Enter");await p.locator(".turn .said").filter({hasText:"reduces chlorophyll"}).waitFor();
  assert.deepEqual(providers,[id]);
});

test("model setup with an unavailable list cannot present stale success or retain the entry",opt,async t=>{
  const {p,w,box,providers,posts,one,shot}=await start(t,390,844,true);
  await box.fill(msg);await p.locator(".reply-route").click();
  const page=p.locator(".page");
  await page.locator(".others summary").click();
  await page.locator(".others").getByRole("button",{name:"OpenAI",exact:true}).click();
  const entry=page.locator('[data-ai="openai"]');
  const placeholder="example-session-value";
  w.ais.models=async()=>{throw Error("Remote refused "+placeholder)};
  await entry.getByPlaceholder("Key",{exact:true}).fill(placeholder);
  await entry.getByRole("button",{name:"Add",exact:true}).click();
  await page.getByRole("alert").first().waitFor();
  const state={echo:(await page.innerText()).includes(placeholder),entry:await entry.isVisible(),draft:(await box.inputValue())===msg,
    kept:w.replyView().replyChoice===one,adds:posts.filter(x=>x==="/v1/ais").length};
  console.log("ADDERROR",JSON.stringify(state));
  assert.deepEqual(state,{echo:false,entry:false,draft:true,kept:true,adds:1});
  assert.deepEqual(providers,[]);await shot("unavailable");
});

// Destroy the real HTTP response before the first byte. A browser can retry a
// reused connection below the level observed by Playwright's request events.
for (const width of [390,820,1280])
test("model setup survives a committed add with no response bytes at "+width,opt,async t=>{
  const {p,w,server,box,providers,posts,shot,one}=await start(t,width,width===390?844:956,true);
  let reads=0, deliveries=0, dropped=0, checks=0;
  const states:number[]=[];
  w.ais.models=async()=>{checks++;return ["sprout-1"]};
  await box.fill(msg);await p.locator(".reply-route").click();
  const page=p.locator(".page");
  await page.locator(".others summary").click();
  await page.locator(".others").getByRole("button",{name:"OpenRouter",exact:true}).click();
  const entry=page.locator('[data-ai="openrouter"]');
  await entry.getByPlaceholder("Key",{exact:true}).fill("only-a-synthetic-entry");
  server.prependListener("request",(req,res)=>{
    if(req.url!=="/v1/ais")return;
    if(req.method==="GET"){reads++;return}
    if(req.method!=="POST")return;
    if(++deliveries!==1){res.on("finish",()=>states.push(res.statusCode));return}
    res.end=(()=>{
      assert.equal(res.statusCode,200);
      assert.equal(w.ais.all().filter(a=>a.preset==="openrouter").length,1);
      dropped++;res.destroy();return res;
    }) as typeof res.end;
  });
  const sent=p.waitForRequest(r=>r.method()==="POST" && r.url().endsWith("/v1/ais"));
  await entry.getByRole("button",{name:"Add",exact:true}).click();
  const ref=(await sent).postDataJSON().addRef;
  await page.locator(".reply-picker").waitFor();
  await page.getByRole("button",{name:/OpenRouter.*sprout-1/}).first().waitFor();
  const rows=w.ais.all().filter(a=>a.preset==="openrouter");
  const record={width,dropped,deliveries,states,observed:posts.filter(x=>x==="/v1/ais").length,
    reads,checks,rows:rows.length,identified:typeof ref==="string",kept:(await box.inputValue())===msg,
    held:w.replyView().replyChoice===one,calls:providers.length};
  await shot("response-cut");console.log("REALCUT",JSON.stringify(record));
  assert.equal(rows.length,1);assert.equal(checks,1);assert.equal(reads,1);assert.equal(dropped,1);
  assert.match(ref,/^[0-9a-f-]{36}$/);assert.equal(record.observed,1);
  assert.deepEqual(states,Array(deliveries-1).fill(409));assert.ok(record.kept && record.held);
  assert.equal(providers.length,0);assert.equal(await entry.count(),0);
  assert.doesNotMatch(await page.innerText(),/only-a-synthetic-entry/);
  if(deliveries>1)await page.getByRole("alert").filter({hasText:/already.*saved/i}).waitFor();
  else await page.getByRole("alert").filter({hasText:/check.*models/i}).waitFor();
  const pick=page.getByRole("combobox",{name:"Reply model"});
  await pick.selectOption(String(rows[0]!.id));
  await page.getByRole("button",{name:"Use for replies"}).click();
  await page.locator(".using-reply").waitFor();
  await page.getByRole("button",{name:"Close",exact:true}).click();
  assert.deepEqual(providers,[]);assert.equal(await box.inputValue(),msg);
  await box.press("Enter");await p.locator(".turn .said").filter({hasText:"reduces chlorophyll"}).waitFor();
  assert.deepEqual(providers,[rows[0]!.id]);assert.equal(posts.filter(x=>x==="/v1/say").length,1);
});

for(const width of [390,820,1280])
test("setup consent requires a separate choice after reviewing, reloading or pairing at "+width,opt,async t=>{
  const {p,w,box,providers,shot}=await start(t,width,width===390?844:956,true);
  w.chooseReply("server");for(const a of w.ais.all())w.removeConnection(a.id);
  w.ais.models=async()=>["kilo-auto/free"];
  await p.reload();await p.waitForSelector(".desk");
  if(!await box.isVisible())await p.locator(".side .wingman").click();
  await box.fill(msg);
  await p.locator(".reply-route").click();
  const panel=p.locator(".page");
  await panel.locator(".others summary").click();
  await panel.getByRole("button",{name:"Add Free AI",exact:true}).click();
  await panel.getByText("Yours",{exact:true}).waitFor();
  const id=w.ais.all().find(a=>a.preset==="kilo")!.id;
  await shot("added");
  await panel.getByRole("button",{name:"Close",exact:true}).click();
  let q=p;
  if(width===390){
    await p.locator(".reply-route").click();
    await panel.getByRole("combobox",{name:"Reply model"}).waitFor();
    await panel.getByRole("button",{name:"Close",exact:true}).click();
    assert.equal(await box.inputValue(),msg);
  }else if(width===820){
    await p.reload();await p.waitForSelector(".desk");
  }else{
    q=await p.context().browser()!.newPage({viewport:{width,height:956},reducedMotion:"reduce"});
    q.setDefaultTimeout(6000);assert.notEqual(q.context(),p.context());
    await q.goto(p.url().split("#")[0]!);await q.getByText("I set up this server myself").click();
    await q.getByPlaceholder("Key of your server").fill("test-local-audit");
    await q.getByRole("button",{name:"Come in"}).click();await q.waitForSelector(".desk");
  }
  const draft=q.locator(".field textarea");
  if(!await draft.isVisible())await q.locator(".side .wingman").click();
  if(width!==390)await draft.fill(msg);
  const response=q.waitForResponse(r=>new URL(r.url()).pathname==="/v1/say");
  await draft.press("Enter");
  const sent=await response;
  if(sent.status()===200)await q.locator(".turn .said").waitFor();
  else await q.getByRole("button",{name:"Choose model",exact:true}).waitFor();
  const snapshot={width,status:sent.status(),kept:await draft.inputValue()===msg,
    ready:w.replyView().replyReady,providers:[...providers],tasks:w.db.prepare("select count(*) n from tasks").get()!.n};
  console.log("SETUPCHOICE",JSON.stringify(snapshot));
  if(q===p)await shot("still-held");
  assert.deepEqual(snapshot,{width,status:409,kept:true,ready:false,providers:[],tasks:0});
  assert.doesNotMatch(await q.locator("body").innerText(),/connection was removed/i);
  await q.getByRole("button",{name:"Choose model",exact:true}).click();
  const page=q.locator(".page"),pick=page.getByRole("combobox",{name:"Reply model"});
  await pick.waitFor();assert.equal(await pick.inputValue(),"removed");
  assert.equal(await page.getByRole("button",{name:"Use for replies"}).isDisabled(),true);
  assert.doesNotMatch(await page.innerText(),/connection removed/i);
  await pick.selectOption(String(id));assert.deepEqual(providers,[]);
  await page.getByRole("button",{name:"Use for replies"}).click();
  await page.locator(".using-reply").waitFor();
  await page.getByRole("button",{name:"Close",exact:true}).click();
  await q.locator(".reply-route").filter({hasText:"kilo-auto/free"}).waitFor();
  assert.equal(await draft.inputValue(),msg);assert.equal(w.replyView().replyChoice,id);
  if(q!==p)assert.equal(await box.inputValue(),msg);
  await draft.press("Enter");
  await q.locator(".turn .said").filter({hasText:"reduces chlorophyll"}).waitFor();
  assert.deepEqual(providers,[id]);assert.equal(await q.locator(".turn .you").count(),1);
  assert.equal(w.db.prepare("select count(*) n from tasks").get()!.n,1);
});


test("setup consent offers the newly saved model in one tap without routing the draft on its own",opt,async t=>{
  const {p,w,box,shot,providers,posts}=await start(t,390,844,true);
  w.chooseReply("server");for (const c of w.ais.all())w.removeConnection(c.id);
  w.ais.models=async()=>["kilo-auto/free"];
  await p.reload();await p.waitForSelector(".desk");
  if(!await box.isVisible())await p.locator(".side .wingman").click();
  await box.fill(msg);await p.locator(".reply-route").click();
  const page=p.locator(".page");
  await page.locator(".others summary").click();
  await page.getByRole("button",{name:"Add Free AI",exact:true}).click();
  await page.getByText("Yours",{exact:true}).waitFor();
  const id=w.ais.all().find(a=>a.preset==="kilo")!.id;
  const button=page.getByRole("button",{name:"Use for replies"});
  const bounds=await button.evaluate(el=>{
    const r=el.getBoundingClientRect();
    return r.y>=0 && r.bottom<=innerHeight && r.height>=44 && document.elementFromPoint(r.x+8,r.y+16)===el;
  });
  const preview={named:await page.getByRole("combobox",{name:"Reply model"}).inputValue()===String(id),
    enabled:await button.isEnabled(),bounds,active:w.replyView().replyReady,
    warned:/may keep public prompts/.test(await page.locator(".reply-picker").innerText()),
    changes:posts.filter(x=>x==="/v1/ais/reply").length,calls:providers.length};
  await shot("offer");console.log("SETUPOFFER",JSON.stringify(preview));
  assert.deepEqual(preview,{named:true,enabled:true,bounds:true,active:false,warned:true,changes:0,calls:0});
  await button.click();
  await page.locator(".using-reply").waitFor();
  assert.equal(posts.filter(x=>x==="/v1/ais/reply").length,1);
  assert.equal(w.replyView().replyChoice,id);assert.deepEqual(providers,[]);
  await page.getByRole("button",{name:"Close",exact:true}).click();
  await p.locator(".reply-route").filter({hasText:"kilo-auto/free"}).waitFor();
  assert.equal(await box.inputValue(),msg);
  await p.locator(".field").getByRole("button",{name:"Send",exact:true}).click();
  await p.locator(".turn .said").filter({hasText:"reduces chlorophyll"}).waitFor();
  assert.deepEqual(providers,[id]);assert.equal(posts.filter(x=>x==="/v1/say").length,1);
});

test("a browser answers the current chat prompt and the saved question separately",opt,async t=>{
  const {p,w,box,posts,providers,shot}=await start(t,820,1024,true);
  const draft="  Keep this for the next message.  ";
  await box.fill(draft);
  const saved=w.agents.ask(null,"fixture","Keep the agenda?",[]);
  const abort=new AbortController();
  const result=w.under(abort.signal,()=>w.askConfirm("Use the short version?",[],false));
  try{
    const chat=w.pendingApprovals().find(c=>c.text.includes("short version"))!;
    const sent:{id:string,ok:boolean}[]=[];
    p.on("request",r=>{if(r.method()==="POST"&&new URL(r.url()).pathname==="/v1/confirm")sent.push(r.postDataJSON())});
    const approve=p.locator(".ask").filter({hasText:"short version"}).locator("button.main");
    await approve.waitFor();
    await shot("both");
    const answered=()=>p.waitForResponse(r=>new URL(r.url()).pathname==="/v1/confirm"&&r.request().method()==="POST");
    const [yes]=await Promise.all([answered(),approve.click()]);
    assert.deepEqual(await yes.json(),{ok:true});
    assert.equal(await result,"approved");
    assert.equal(w.agents.asked(saved.id)?.status,"open");
    const decline=p.locator(".ask").filter({hasText:"agenda"}).getByRole("button",{name:"No",exact:true});
    await decline.waitFor();
    await shot("remains");
    const [no]=await Promise.all([answered(),decline.click()]);
    assert.deepEqual(await no.json(),{ok:true});
    assert.equal(w.agents.asked(saved.id)?.status,"no");
    assert.deepEqual(w.pendingApprovals(),[]);
    assert.deepEqual(sent,[{id:chat.id,ok:true},{id:"a"+saved.id,ok:false}]);
    assert.equal(posts.filter(s=>s==="/v1/confirm").length,2);
    assert.equal(await box.inputValue(),draft);
    assert.deepEqual(providers,[]);
  }finally{abort.abort()}
});

// Real app and server. Only Codex and model transport are synthetic.
// The owner uses the same authenticated verify/choose routes as the native app.
// Browser permissions are deliberately separate.
async function activeAccount(t:TestContext,width:number){
  const env=await start(t,width,width===390?844:965,true);
  const {p,w,box,ownerRequest}=env;
  const state={live:true,unavailable:false,reads:[] as string[],sent:[] as string[]};
  const response="In autumn the green pigment breaks down.";
  w.chatgpt.account=async(action="status")=>{
    state.reads.push(action);
    if(state.unavailable)throw Error("synthetic diagnostic must not surface");
    return {connected:state.live};
  };
  function output(text:string){
    state.sent.push(text);
    if(!state.live)throw Error("Connect ChatGPT in Settings first.");
    return response;
  }
  w.chatgpt.agent=async job=>({text:output(job.prompt),model:"fixture",input:5,output:5});
  w.chatgpt.ask=async text=>output(text);
  const choose=async()=>{
    assert.equal((await ownerRequest("codex/verify",{})).data.connected,true);
    const shown=w.replyView();
    const result=await ownerRequest("ais/reply",{choice:"chatgpt",previous:{choice:shown.replyChoice,binding:shown.replyBinding}});
    assert.equal(result.status,200);assert.equal(result.data.replyChoice,"chatgpt");
  };
  await choose();
  await p.reload();await p.waitForSelector(".desk");
  if(!await box.isVisible())await p.locator(".side .wingman").click();
  await p.locator(".head .reply-route").filter({hasText:"ChatGPT"}).waitFor();
  state.reads.length=0;
  const rows=()=>w.db.prepare("select id,client_ref,ok,reply from tasks where client_ref is not null").all();
  const send=async()=>{
    const sent=p.waitForResponse(r=>new URL(r.url()).pathname==="/v1/say");
    await p.locator(".field").getByRole("button",{name:"Send",exact:true}).click();
    return await sent;
  };
  return {...env,state,choose,rows,send,response};
}

for(const width of [390,820,1280])
test("ChatGPT last seen connected keeps a blocked draft until verified owner recovery at "+width,opt,async t=>{
  const {p,w,box,providers,posts,shot,state,choose,rows,send,response}=await activeAccount(t,width);
  const picture=width===820;
  if(picture){
    const data=await p.evaluate(()=>{const c=document.createElement("canvas");c.width=c.height=8;return c.toDataURL().split(",")[1]!});
    await p.locator(".composer input[type=file]").first().setInputFiles({name:"sample.png",mimeType:"image/png",buffer:Buffer.from(data,"base64")});
    await p.locator(".files .chip img").waitFor();
  }
  await box.fill(msg);
  state.live=false;
  state.unavailable=width===1280;
  // Check the first observable recovery, before any animation-frame cleanup.
  await p.evaluate(()=>{
    const probe=new MutationObserver(()=>{
      if(!document.querySelector(".model-recovery:not([hidden])"))return;
      document.body.dataset.blockedView=document.querySelector(".turn .you,.field .halt:not([hidden])")?"pending":"editable";
      probe.disconnect();
    });
    probe.observe(document.body,{childList:true,subtree:true,attributes:true,attributeFilter:["hidden"]});
  });
  const r=await send();
  const first=await r.json();
  if(r.status()===409)await p.getByRole("button",{name:"Choose model",exact:true}).waitFor();
  console.log("RECHECK",JSON.stringify({width,status:r.status(),held:(await box.inputValue())===msg,rows:rows().length,
    reads:state.reads.length,attempts:state.sent.length,pictures:await p.locator(".files .chip img").count()}));
  await shot("held");
  assert.equal(r.status(),409);
  assert.equal(first.beforeDispatch,"model");
  assert.equal(await p.locator("body").getAttribute("data-blocked-view"),"editable");
  assert.doesNotMatch(JSON.stringify(first),/synthetic diagnostic/);
  assert.equal(await box.inputValue(),msg);assert.equal(rows().length,0);
  assert.equal(await p.locator(".files .chip img").count(),Number(picture));
  assert.equal(await p.locator(".turn .you").count(),0);
  assert.deepEqual(state.sent,[]);assert.deepEqual(state.reads,["status"]);
  assert.equal(w.settings().use,true);
  await p.getByRole("button",{name:"Choose model",exact:true}).click();
  const reload=p.getByRole("button",{name:"Check reply model",exact:true});
  await reload.waitFor();
  await shot("owner");
  const before=await p.request.post(new URL("/v1/ais/reply",p.url()).href,{headers:{Origin:new URL(p.url()).origin},data:{choice:"chatgpt"}});
  assert.equal(before.status(),403);
  assert.equal((await p.request.get(new URL("/v1/codex/status",p.url()).href)).status(),403);
  assert.deepEqual(state.reads,["status"]);
  state.live=true;state.unavailable=false;
  await choose();
  await reload.click();
  await p.locator(".reply-name").filter({hasText:/^ChatGPT$/}).waitFor();
  await p.locator(".page").getByRole("button",{name:"Close"}).click();
  await box.waitFor();
  assert.equal(await box.inputValue(),msg);assert.equal(rows().length,0);
  assert.equal(await p.locator(".files .chip img").count(),Number(picture));
  assert.equal(posts.filter(v=>v==="/v1/say").length,1);
  assert.equal(posts.filter(v=>v.startsWith("/v1/codex/")).length,0);
  assert.deepEqual(state.sent,[]);assert.deepEqual(providers,[]);
  const delivered=await send();
  assert.equal(delivered.status(),200);
  const data=delivered.request().postDataJSON();
  assert.notEqual(data.ref,r.request().postDataJSON().ref);
  assert.equal(data.replyBinding,w.replyBinding());
  assert.equal(data.pictures?.length??0,Number(picture));
  await p.locator(".turn .said").filter({hasText:response}).waitFor();
  assert.equal(state.sent.length,1);assert.deepEqual(providers,[]);
  assert.equal(rows().length,1);
  assert.equal(rows()[0]?.client_ref,data.ref);assert.equal(rows()[0]?.ok,1);
  assert.equal(await p.locator(".turn .you").count(),1);
  assert.equal(posts.filter(v=>v==="/v1/say").length,2);
  await shot("result");
});

for(const width of [390,820,1280])
test("a late native ChatGPT selection cannot displace a newer paired browser choice at "+width,opt,async t=>{
  const {p,w,box,two,menu,shot,posts,providers,ownerRequest}=await start(t,width,width===390?844:965,true);
  let checking!:()=>void,release!:()=>void;
  const started=new Promise<void>(resolve=>checking=resolve),hold=new Promise<void>(resolve=>release=resolve);
  const reads:string[]=[];
  w.chatgpt.account=async(action="status")=>{
    reads.push(action);
    if(action==="verify"){checking();await hold}
    return {connected:true};
  };
  let modelCalls=0;
  w.chatgpt.agent=async()=>{modelCalls++;throw Error("No provider")};
  w.chatgpt.ask=async()=>{modelCalls++;throw Error("No provider")};
  await box.fill(msg);
  // Same status and capability reads and unversioned choice as Connections.select.
  assert.equal((await ownerRequest("codex/status")).data.connected,true);
  assert.equal((await ownerRequest("ais")).data.boundWrites,1);
  assert.equal((await ownerRequest("assistant")).data.codexGuard,true);
  const older=ownerRequest("ais/reply",{choice:"chatgpt"});
  try {
    assert.equal(await Promise.race([started.then(()=>"waiting"),older.then(()=>"answered")]),"waiting");
    await menu();
    const page=p.locator(".page");
    await page.getByRole("combobox",{name:"Reply model"}).selectOption(String(two));
    const saved=p.waitForResponse(r=>new URL(r.url()).pathname==="/v1/ais/reply");
    await page.getByRole("button",{name:"Use for replies",exact:true}).click();
    assert.equal((await saved).status(),200);
    await page.locator(".reply-name").filter({hasText:"maple-2"}).waitFor();
    await shot("chosen");
  }finally{release()}
  const late=await older;
  const current=(await ownerRequest("ais")).data;
  console.log("LATECHOICE",JSON.stringify({width,status:late.status,actual:current.reply,retained:(await box.inputValue())===msg}));
  assert.equal(current.replyChoice,two);
  assert.equal(late.status,409);assert.match(late.data.error,/model changed/i);
  assert.deepEqual(reads,["status","verify"]);
  assert.equal((await ownerRequest("assistant")).data.use,false);
  await p.locator(".page").getByRole("button",{name:"Close"}).click();
  if(!await box.isVisible())await p.locator(".side .wingman").click();
  await box.waitFor();
  assert.equal(await box.inputValue(),msg);assert.deepEqual(providers,[]);
  const out=p.waitForResponse(r=>new URL(r.url()).pathname==="/v1/say");
  await p.locator(".field").getByRole("button",{name:"Send",exact:true}).click();
  const delivered=await out;
  assert.equal(delivered.status(),200);
  assert.equal(delivered.request().postDataJSON().replyBinding,current.replyBinding);
  await p.locator(".turn .said").filter({hasText:"chlorophyll"}).waitFor();
  await shot("result");
  assert.deepEqual(providers,[two]);assert.equal(modelCalls,0);
  assert.equal(posts.filter(x=>x==="/v1/say").length,1);
  assert.equal(await p.locator(".turn .you").count(),1);
});

for(const width of [390,820,1280])
test("a paired chat opened after the owner disconnected ChatGPT holds the draft at "+width,opt,async t=>{
  const {p,w,box,two,posts,providers,ownerRequest,state,rows,send,shot}=await activeAccount(t,width);
  state.live=false;
  assert.equal((await ownerRequest("codex/logout",{})).status,200);
  // A fresh page has no earlier route snapshot to protect it.
  await p.reload();await p.waitForSelector(".desk");
  if(!await box.isVisible())await p.locator(".side .wingman").click();
  const header=p.locator(".head .reply-route");
  await header.waitFor();
  const name=await header.getAttribute("aria-label");
  await box.fill(msg);await shot("post-logout");
  const first=await send();
  const recovery=p.getByRole("button",{name:"Choose model",exact:true});
  if(first.ok())await p.locator(".turn .said").filter({hasText:"chlorophyll"}).waitFor();
  else await recovery.waitFor();
  const held=await box.inputValue()===msg;
  await shot("post-logout-check");
  console.log("BROWSERLOGOUT",JSON.stringify({width,name,code:first.status(),held,providers,rows:rows().length}));
  assert.equal(first.status(),409);
  assert.equal(held,true);assert.equal(rows().length,0);
  assert.deepEqual(providers,[]);assert.deepEqual(state.sent,[]);
  assert.equal(name,"Reply model, Choose model");
  assert.equal(await p.locator(".turn .you").count(),0);
  await recovery.click();
  const page=p.locator(".page");
  await page.locator(".reply-name").filter({hasText:"No model selected"}).waitFor();
  const pick=page.getByRole("combobox",{name:"Reply model"});
  assert.equal(await pick.inputValue(),"removed");
  await pick.selectOption(String(two));
  await page.getByRole("button",{name:"Use for replies",exact:true}).click();
  await page.locator(".reply-name").filter({hasText:"maple-2"}).waitFor();
  await page.getByRole("button",{name:"Close",exact:true}).click();
  await recovery.waitFor({state:"hidden"});
  assert.equal(await box.inputValue(),msg);assert.equal(rows().length,0);
  assert.deepEqual(providers,[]);assert.deepEqual(state.sent,[]);
  assert.equal(posts.filter(x=>x==="/v1/say").length,1);
  const delivered=await send();
  assert.equal(delivered.status(),200);
  assert.equal(delivered.request().postDataJSON().replyBinding,w.replyBinding());
  await p.locator(".turn .said").filter({hasText:"chlorophyll"}).waitFor();
  await shot("deliberate-reply");
  assert.deepEqual(providers,[two]);assert.deepEqual(state.sent,[]);
  assert.equal(posts.filter(x=>x==="/v1/say").length,2);
  assert.equal(rows().length,1);
  assert.equal(await p.locator(".turn .you").count(),1);
});

for(const width of [390,820,1280])
test("first steps follow a deliberate model choice after disconnect / "+width,opt,async t=>{
  const {p,box,w,shot,posts,providers,two}=await start(t,width,width===820?1024:844);
  const welcome=p.locator(".hello");
  await p.locator(".head .reply-route").filter({hasText:"Reconnect ChatGPT"}).waitFor();
  await welcome.waitFor();
  // Inspect the paired state after the socket has opened. The separate
  // handshake test holds and checks the states before open and after loss.
  await p.waitForFunction(()=>{
    const label=document.querySelector(".head .whois p")?.textContent;
    return !!label && label!=="Not connected" && label!=="Connecting…";
  });
  const before={width,labels:await welcome.locator(".tries button").count(),
    explains:(await welcome.innerText()).includes("Reconnect ChatGPT"),
    status:await p.locator(".head .whois p").textContent()};
  console.log("FIRSTBLOCK",JSON.stringify(before));await shot("start-disconnected");
  const fit=await p.locator(".head .reply-route span,.head .whois p").evaluateAll(nodes=>nodes.every(el=>
    el.scrollWidth<=el.clientWidth+1 && el.scrollHeight<=el.clientHeight+1));
  console.log("FIRSTHEAD",JSON.stringify({width,fit}));
  assert.ok(fit);
  assert.ok((await welcome.innerText()).includes("paired iPhone or iPad"));
  assert.deepEqual(before,{width,labels:0,explains:true,status:"Check reply model"});
  await box.fill(msg);await p.locator(".head .reply-route").click();
  await p.locator(".reply-help[open]").getByText(/server owner can connect ChatGPT/i).waitFor();
  await p.getByRole("combobox",{name:"Reply model"}).selectOption(String(two));
  const save=p.waitForResponse(r=>r.request().method()==="POST"&&r.url().endsWith("/v1/ais/reply"));
  await p.getByRole("button",{name:"Use for replies",exact:true}).click();
  assert.equal((await save).status(),200);
  await p.locator(".reply-name").filter({hasText:"maple-2"}).waitFor();
  await p.locator(".page").getByRole("button",{name:"Close",exact:true}).click();
  const example=welcome.getByRole("button",{name:"Explain an idea",exact:true});
  await example.waitFor();
  await p.locator(".head .reply-route").filter({hasText:"maple-2"}).waitFor();
  await shot("start-chosen");
  assert.equal(await box.inputValue(),msg);
  await example.click();assert.equal(await box.inputValue(),msg);
  await box.fill("");await example.click();
  assert.equal(await box.inputValue(),msg.trim());
  assert.deepEqual(providers,[]);assert.equal(posts.filter(x=>x==="/v1/say").length,0);
  const sent=p.waitForResponse(r=>r.url().endsWith("/v1/say"));
  await box.press("Enter");const response=await sent;
  assert.equal(response.status(),200);
  await p.locator(".turn .said").filter({hasText:"A shorter day reduces chlorophyll production."}).waitFor();
  const ack=response.request().postDataJSON(),result={width,used:providers,bound:ack.replyBinding===w.replyBinding(),
      posted:posts.filter(x=>x==="/v1/say").length};
  console.log("FIRSTMODEL",JSON.stringify(result));
  assert.deepEqual(result,{width,used:[two],bound:true,posted:1});
});

// Two editors for the same saved connection. Neither catalogue discovery
// nor changing the underlying model counts as a request to send the draft.
for(const [width,mode] of [[390,"changed"],[820,"round trip"],[1280,"other connection"]] as const)
test("an open model editor respects changes on another device / "+mode,opt,async t=>{
 const {p,w,one,two,menu,providers,box,shot}=await start(t,width,width===390?844:951,true);
 const q=await p.context().browser()!.newPage({viewport:{width:1280,height:900},reducedMotion:"reduce"});
 assert.notEqual(p.context(),q.context());q.setDefaultTimeout(6500);
 const sender=mode==="other connection"?two:one;
 const entry=mode==="other connection"?"maple-2":"spruce-1";
 const errors:string[]=[],attempts:string[]=[],remote:string[]=[],lists:number[]=[];
 q.on("pageerror",e=>errors.push(e.message));
 w.ais.models=async a=>{lists.push(a.id);return ["spruce-1","maple-2","basil-3","clover-4"]};
 const image=await p.evaluate(()=>{const c=document.createElement("canvas");c.width=c.height=12;return c.toDataURL().split(",")[1]!});
 await p.locator(".composer input[type=file]").first().setInputFiles({name:"todo.png",mimeType:"image/png",buffer:Buffer.from(image,"base64")});
 await p.locator(".files .chip img").waitFor();await box.fill(msg);
 await menu();
 await q.goto(p.url().split("#")[0]!);
 await q.getByText("I set up this server myself").click();
 await q.getByPlaceholder("Key of your server").fill("test-local-audit");
 await q.getByRole("button",{name:"Come in"}).click();await q.waitForSelector(".desk");
 await q.locator(".cog").click();await q.getByText("AIs",{exact:true}).click();
 const editor=async (window:typeof p,name:string)=>{
   await window.getByRole("button",{name:new RegExp("Workshop.*"+name,"i")}).click();
   const pick=window.getByRole("combobox",{name:"Which model",exact:true});
   await pick.locator("option[value=clover-4]").waitFor({state:"attached"});
   assert.equal(await pick.inputValue(),name);
   return pick;
 };
 const edit=async(window:typeof p,pick:Awaited<ReturnType<typeof editor>>,key:number,to:string)=>{
   const ack=window.waitForResponse(r=>r.request().method()==="POST"&&new URL(r.url()).pathname==="/v1/ais/"+key);
   await pick.selectOption(to);
   return (await ack).status();
 };
 for(const [window,hits] of [[p,attempts],[q,remote]] as const)
   window.on("request",r=>{if(r.method()!=="GET"&&/^\/v1\/(ais|say|work|codex)/.test(new URL(r.url()).pathname))hits.push(new URL(r.url()).pathname)});
 const original=await editor(p,"spruce-1");
 assert.equal(await edit(q,await editor(q,entry),sender,"basil-3"),200);
 await q.getByRole("button",{name:/Workshop.*basil-3/i}).waitFor();
 if(mode==="round trip"){
   assert.equal(await edit(q,await editor(q,"basil-3"),sender,entry),200);
   await q.getByRole("button",{name:/Workshop.*spruce-1/i}).waitFor();
 }
 const previous=w.ais.get(one)!.model;
 const first=await edit(p,original,one,"clover-4");
 const live=w.ais.get(one)!.model;
 const changed=mode!=="other connection";
 console.log("EDITRACE",JSON.stringify({width,mode,previous,live,first,attempts,remote,lists,
    draft:(await box.inputValue())===msg,files:await p.locator(".files .chip img").count(),calls:providers.length}));
 assert.equal(first,changed?409:200);
 assert.equal(live,changed?previous:"clover-4");
 if(changed){
   const reload=p.getByRole("button",{name:"Reload models",exact:true});
   await p.getByRole("alert").filter({hasText:/model changed|connection changed/i}).waitFor();
   await checkModelControl(reload);
   assert.equal(await p.getByRole("combobox",{name:"Which model"}).count(),0);
   assert.equal(await reload.evaluate(el=>el===document.activeElement),true);
   await shot("changed-"+mode.replace(" ","-"));
   await reload.click();
   const current=p.getByRole("combobox",{name:"Reply model"});
   await current.locator("option[value='"+one+"']").waitFor({state:"attached"});
   assert.equal(await current.inputValue(),String(one));
   assert.equal(w.ais.get(one)!.model,previous);
   assert.equal(attempts.length,1);
   const reviewed=await editor(p,previous);
   assert.equal(await edit(p,reviewed,one,"clover-4"),200);
 }
 await p.getByRole("button",{name:/Workshop.*clover-4/i}).waitFor();
 await p.locator(".reply-name").filter({hasText:"clover-4"}).waitFor();
 await shot("reviewed-"+mode.replace(" ","-"));
 assert.deepEqual(attempts,Array(changed?2:1).fill("/v1/ais/"+one));
 assert.deepEqual(remote,Array(mode==="round trip"?2:1).fill("/v1/ais/"+sender));
 assert.equal(lists.length,attempts.length+remote.length);
 assert.equal(w.ais.get(one)!.model,"clover-4");assert.equal(w.ais.get(two)!.model,changed?"maple-2":"basil-3");
 assert.equal(w.replyView().replyChoice,one);assert.deepEqual(providers,[]);
 assert.deepEqual(errors,[]);assert.equal(await box.inputValue(),msg);
 assert.equal(await p.locator(".files .chip img").count(),1);
 console.log("EDITDONE",JSON.stringify({width,mode,attempts,remote,lists,draft:true,files:1,calls:providers.length}));
});

test("an older server without edit revisions keeps replies usable without a blind model write",opt,async t=>{
 const {p,w,one,box,providers,menu,posts,shot}=await start(t,390,844,true);
 await box.fill(msg);let lookups=0;
 w.ais.models=async()=>{lookups++;return ["spruce-1","acorn-2"]};
 await p.route("**/v1/ais",async route=>{
   if(route.request().method()!=="GET")return route.continue();
   const response=await route.fetch(), state=await response.json();
   for(const row of state.list)delete row.editRevision;
   await route.fulfill({response,json:state});
 });
 await menu();await p.getByRole("button",{name:/Workshop.*spruce-1/}).click();
 const pick=p.getByRole("combobox",{name:"Which model",exact:true});
 const warning=p.getByRole("status").filter({hasText:/update.*server|server.*update/i});
 await Promise.race([warning.waitFor(), pick.locator("option[value=acorn-2]").waitFor({state:"attached"})]);
 await shot("old-server");
 console.log("EDITOLD",JSON.stringify({warning:await warning.count(),disabled:await pick.isDisabled(),lookups}));
 assert.equal(await warning.count(),1);assert.equal(await pick.isDisabled(),true);
 assert.equal(await p.getByRole("combobox",{name:"Reply model"}).isEnabled(),true);
 assert.equal(lookups,0);assert.equal(w.replyView().replyChoice,one);
 assert.deepEqual(posts.filter(x=>x.startsWith("/v1/ais/")),[]);
 assert.deepEqual(providers,[]);assert.equal(await box.inputValue(),msg);
});
