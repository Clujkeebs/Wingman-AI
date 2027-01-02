import {test, type TestContext} from "node:test";
import assert from "node:assert/strict";
import {join} from "node:path";
import {chromium,webkit} from "playwright-core";
import {Browsers} from "../src/hands/browser.ts";
import {local} from "./audit-rig.ts";

const wk=process.env.WINGMAN_TEST_WEBKIT,engine=wk?webkit:chromium;
const opt={skip:!wk&&!Browsers.here?"No local browser":false,timeout:65_000};
const draft="  Sort seeds by planting date  ";
async function setup(t:TestContext,width=820,agents=true,inherit=false,
  start?:"pinned"|"stable"|"auto"|"shared"){
  const f=await local(),w=f.w;
  const a=w.makeAgent({name:"Orchard",role:"Draft planting notes"});
  const add=w.db.prepare("insert into ais(preset,name,url,model,key,ok) values(?,'Workshop','https://example.invalid/v1',?,'',1)");
  const first=start?(start==="stable"?"openrouter":"kilo"):(agents?"openrouter":"openai");
  const one=Number(add.run(first,"spruce-1").lastInsertRowid);
  const two=Number(add.run(agents?"openrouter":"openai","maple-2").lastInsertRowid);
  const chat=Number(add.run("openai","birch-3").lastInsertRowid);
  if(inherit)w.ais.setRole("agents",two);else if(agents)w.agentAi(a,two);
  if(start==="pinned")w.agentAi(a,one);
  if(start==="auto")w.auto.set(true);
  w.ais.setRole("answers",chat);
  const before=w.replyView().replyBinding;
  let providers=0;
  w.ais.fetcher=async()=>{providers++;throw Error("no provider calls")};
  const b=await engine.launch({headless:true,executablePath:wk||process.env.WINGMAN_CHROMIUM});
  const p=await b.newPage({viewport:{width,height:width<500?844:900},reducedMotion:"reduce",hasTouch:width<1000});
  p.setDefaultTimeout(6200);
  const errors:string[]=[],writes:string[]=[];
  p.on("pageerror",e=>errors.push(e.message));
  p.on("request",r=>{const x=new URL(r.url()).pathname;if(x.startsWith("/v1/agents/") && r.method()!=="GET" && !x.endsWith("/seen"))writes.push(x)});
  t.after(async()=>{
    await b.close();const after=w.replyView().replyBinding;await f.close();
    assert.deepEqual(errors,[]);assert.equal(providers,0);assert.equal(f.starts(),0);assert.equal(after,before);
  });
  await p.goto("http://127.0.0.1:"+f.port+"/app");
  await p.getByText("I set up this server myself").click();
  await p.getByPlaceholder("Key of your server").fill("test-local-audit");
  await p.getByRole("button",{name:"Come in"}).click();await p.waitForSelector(".desk");
  const who=p.locator('.who:has-text("Orchard")').first();
  if(!await who.isVisible()&&await p.locator(".head .back").isVisible())await p.locator(".head .back").click();
  await who.click();
  const field=p.locator(".field textarea");
  await field.fill(draft);
  if(!await p.locator(".page.person").isVisible())await p.locator('.head [aria-label^="Details"]').first().click();
  const more=p.locator('.page.person').getByRole("tab",{name:"More",exact:true});
  const panel=p.locator(".person"),pick=panel.locator("select").first();
  const shot=async(tag:string)=>{if(process.env.PROOF_DIR)await p.screenshot({path:join(process.env.PROOF_DIR,process.env.PHASE+"-"+width+"-"+tag+".png")})};
  const apply=panel.getByRole("button",{name:"Use for Orchard",exact:true});
  return {p,w,a,one,two,chat,more,panel,pick,apply,field,writes,shot};
}
for(const width of [390,820,1280])test("two matching provider names still show the real pinned agent model at "+width,opt,async t=>{
  const {p,w,a,one,two,more,panel,pick,apply,field,writes,shot}=await setup(t,width);
  await more.click();await pick.waitFor({state:"visible"});
  await pick.scrollIntoViewIfNeeded();
  const pinned=await pick.inputValue(),options=await pick.locator("option").allTextContents();
  console.log({browser:engine.name(),width,pinned,stored:w.agents.byId(a.id)?.ai,options});
  await shot("selection");
  assert.equal(pinned,String(two));
  assert.ok(options.some(x=>x.includes("maple-2")));assert.ok(options.some(x=>x.includes("spruce-1")));
  assert.ok(!options.some(x=>x.includes("birch-3")));
  assert.equal(await pick.getAttribute("aria-label"),"Model for Orchard");
  await pick.selectOption(String(one));
  assert.equal(writes.length,0);assert.equal(w.agents.byId(a.id)?.ai,two);
  await apply.click();
  await panel.getByText(/Saved.*spruce-1/i).waitFor({state:"visible"});
  assert.equal(w.agents.byId(a.id)?.ai,one);
  assert.deepEqual(writes,["/v1/agents/orchard/model"]);
  assert.equal(await field.inputValue(),draft);
  assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
  await shot("saved");
  await p.reload();await p.waitForSelector(".desk");
  const tab=p.locator(".person").getByRole("tab",{name:"More",exact:true});
  if(!await tab.isVisible())await p.locator('.head [aria-label^="Details"]').first().click();
  await tab.click();assert.equal(await pick.inputValue(),String(one));
  assert.equal(writes.length,1);
});
test("no agent-capable AI gives an actionable way to connect one",opt,async t=>{
  const {p,more,panel,shot,writes}=await setup(t,390,false);
  await more.click();await panel.getByText(/The usual one|No agent model/i).first().waitFor({state:"visible"});
  await shot("no-agent");
  assert.match(await panel.innerText(),/No agent model/i);
  await panel.getByRole("button",{name:"Manage models",exact:true}).click();
  await p.locator(".page").getByText("AIs",{exact:true}).first().waitFor({state:"visible"});
  assert.equal(writes.length,0);
});
for(const situation of ["stale selection","lost acknowledgment","another device changed the choice"] as const)
test("agent model recovery without an implicit second write after "+situation,opt,async t=>{
  const {p,w,a,one,two,more,panel,pick,apply,field,writes}=await setup(t,390);
  await more.click();await pick.waitFor({state:"visible"});
  await pick.selectOption(String(one));
  let recorded=0;
  if(situation==="stale selection")w.ais.set(one,{model:"different"});
  else await p.route("**/v1/agents/orchard/model",async route=>{
    if(route.request().method()!=="POST")return route.continue();
    const r=await route.fetch();
    recorded=r.status();
    if(situation==="lost acknowledgment")return route.abort("failed");
    w.agentAi(w.agents.get(a.slug)!,two);
    await route.fulfill({response:r});
  });
  await apply.click();
  const warning=panel.getByRole("alert");
  await warning.waitFor({state:"visible"});
  assert.match(await warning.innerText(),situation==="lost acknowledgment"?/Save not confirmed/:situation==="stale selection"?/models changed/i:/selection changed/i);
  if(situation!=="stale selection")assert.equal(recorded,200);
  assert.equal(await panel.getByText(/Saved ·/).count(),0);
  await panel.getByRole("button",{name:"Reload models",exact:true}).click();
  const expected=situation==="lost acknowledgment"?one:two;
  assert.equal(await pick.inputValue(),String(expected));
  assert.equal(w.agents.byId(a.id)?.ai,expected);
  assert.deepEqual(writes,["/v1/agents/orchard/model"]);
  assert.equal(await field.inputValue(),draft);
});

// Occupy the only worker with another agent, so a successful Send is
// genuinely queued when the owner tries a different model in the panel.
for(const [action,width] of [["message",390],["routine",820],["message",1280]] as const)
test("queued "+action+" keeps the chosen connection at "+width,opt,async t=>{
  const {p,w,a,one,two,pick,apply,more,panel,field,shot}=await setup(t,width);
  const previous=process.env.WINGMAN_PARALLEL;
  process.env.WINGMAN_PARALLEL="1";
  const library=w.makeAgent({name:"Library",role:"Catalog seed packets"});
  w.agentAi(library,one);
  const received:string[]=[],others:string[]=[];
  let release!:()=>void;
  const barrier=new Promise<void>(resolve=>release=resolve);
  const until=async(condition:()=>boolean)=>{
    for(let i=0;i<240&&!condition();i++)await new Promise(r=>setTimeout(r,15));
    assert.ok(condition());
  };
  w.runAgent=async(_w:any,row:any,o:any)=>{
    if(row.id===library.id){others.push(o.ai?.model);await barrier}
    else received.push(o.ai?.model);
    o.onAnswer("Fictional label drafted.");
    return {text:"",sessionId:"fixture",tokensIn:1,tokensOut:1,costUsd:0,ms:1,ok:true,rateLimited:false,model:"fixture",acted:false};
  };
  try {
    w.tellAgent(w.agents.byId(library.id)!,"Draft an example card");
    await until(()=>others.length===1);
    if(action==="message"){
      if(width<1000)await panel.getByRole("button",{name:"Close the details"}).click();
      const answer=p.waitForResponse(r=>r.request().method()==="POST"&&r.url().endsWith("/orchard/chat"));
      await field.press("Enter");
      const result=await (await answer).json();
      assert.equal(result.kind,"received");
      await field.fill(draft);
      if(!await more.isVisible())await p.locator('.head [aria-label^="Details"]').first().click();
    }else{
      const add=p.getByLabel("Add a routine",{exact:true});
      await add.fill("Draft planting notes every Monday at 9");await add.press("Enter");
      await panel.locator("button.w").filter({hasText:"Draft planting notes"}).click();
      const response=p.waitForResponse(r=>r.request().method()==="POST"&&r.url().includes("/routines/m1/requests/"));
      await panel.getByRole("button",{name:"Run now",exact:true}).click();
      assert.equal((await (await response).json()).accepted,true);
    }
    const pending=()=>w.db.prepare("select count(*) n from queue where lane='agent' and status='queued' and json_extract(task,'$.agent')=?").get(a.id)!.n;
    assert.equal(pending(),1);
    assert.deepEqual(received,[]);
    await more.click();await pick.waitFor();
    assert.equal(await pick.inputValue(),String(two));
    await pick.selectOption(String(one));
    const changing=p.waitForResponse(r=>r.request().method()==="POST"&&r.url().endsWith("/orchard/model"));
    await apply.click();const changed=await changing;
    await panel.locator(".reply-picker").getByText(/Saved|queued|waiting to start|reload/i).first().waitFor();
    await shot("queued-"+action);
    const selected=w.agents.byId(a.id)?.ai;
    assert.equal(pending(),1);
    release();await until(()=>!w.agentBusy(library.id)&&!w.agentBusy(a.id));
    console.log("MODELQUEUE",JSON.stringify({action,width,status:changed.status(),changed:selected!==two,received,others}));
    assert.deepEqual(others,["spruce-1"]);
    assert.equal(await field.inputValue(),draft);
    assert.deepEqual(received,["maple-2"]);
    assert.equal(changed.status(),423);
    assert.equal(selected,two);
    await panel.getByRole("alert").filter({hasText:/Model unchanged/i}).waitFor();
    await panel.getByRole("button",{name:"Reload models",exact:true}).click();
    await pick.waitFor();assert.equal(await pick.inputValue(),String(two));
    await pick.selectOption(String(one));await apply.click();
    await panel.getByText(/Saved.*spruce-1/i).waitFor();
    assert.equal(w.agents.byId(a.id)?.ai,one);
    assert.deepEqual(received,["maple-2"]);assert.equal(await field.inputValue(),draft);
  }finally{
    release();
    if(previous===undefined)delete process.env.WINGMAN_PARALLEL;
    else process.env.WINGMAN_PARALLEL=previous;
  }
});

// Use the general settings panel opened from an agent with work in the queue.
for(const [action,width] of [["connection",390],["connection",820],["role",1280]] as const)
test("account change "+action+" from Manage models while queued at "+width,opt,async t=>{
  const {p,w,a,one,two,pick,more,panel,field,shot}=await setup(t,width,true,action==="role");
  const previous=process.env.WINGMAN_PARALLEL;
  process.env.WINGMAN_PARALLEL="1";
  const library=w.makeAgent({name:"Library",role:"Catalog seed packets"});
  w.agentAi(library,one);
  const received:string[]=[],others:string[]=[];
  let release!:()=>void;
  const barrier=new Promise<void>(resolve=>release=resolve);
  const until=async(condition:()=>boolean)=>{
    for(let i=0;i<240&&!condition();i++)await new Promise(r=>setTimeout(r,15));
    assert.ok(condition());
  };
  w.ais.models=async()=>["maple-2","willow-4"];
  w.runAgent=async(_w:any,row:any,o:any)=>{
    if(row.id===library.id){others.push(o.ai?.model);await barrier}
    else received.push(o.ai?.model);
    o.onAnswer("Fictional label drafted.");
    return {text:"",sessionId:"fixture",tokensIn:1,tokensOut:1,costUsd:0,ms:1,ok:true,rateLimited:false,model:"fixture",acted:false};
  };
  try{
    w.tellAgent(w.agents.byId(library.id)!,"Draft an example card");
    await until(()=>others.length===1);
    if(width<1000)await panel.getByRole("button",{name:"Close the details"}).click();
    const answer=p.waitForResponse(r=>r.request().method()==="POST"&&r.url().endsWith("/orchard/chat"));
    await field.fill("Draft a sample seed label");
    await field.press("Enter");
    assert.equal((await (await answer).json()).kind,"received");
    await field.fill(draft);
    if(!await more.isVisible())await p.locator('.head [aria-label^="Details"]').first().click();
    await more.click();await pick.waitFor();
    assert.equal(w.agentBusy(a.id),true);assert.deepEqual(received,[]);
    assert.equal(await pick.inputValue(),action==="role"?"":String(two));
    await panel.getByRole("button",{name:"Manage models",exact:true}).click();
    await p.locator(".page").getByText("Yours",{exact:true}).first().waitFor();
    const role=p.getByRole("combobox",{name:/Runs your agents/});
    const model=p.getByRole("combobox",{name:"Which model",exact:true});
    const path="/v1/ais/"+(action==="role"?"roles":two);
    const method="POST";
    const writes:string[]=[];
    p.on("request",r=>{if(r.method()===method&&r.url().endsWith(path))writes.push(path)});
    if(action!=="role"){
      await p.getByRole("button",{name:/Workshop.*maple-2/i}).click();
      await model.locator("option[value=willow-4]").waitFor({state:"attached"});
    }
    const applying=p.waitForResponse(r=>r.request().method()===method&&r.url().endsWith(path));
    if(action==="role")await role.selectOption(String(one));
    else await model.selectOption("willow-4");
    const status=(await applying).status();
    release();await until(()=>!w.agentBusy(library.id)&&!w.agentBusy(a.id));
    const row=w.agents.byId(a.id)!;
    console.log("ACCOUNTQUEUE",JSON.stringify({action,width,status,received,others,agent:row.status,unread:w.agents.hasNew(a.id),writes}));

    assert.deepEqual(others,["spruce-1"]);
    assert.deepEqual(received,["maple-2"]);
    assert.deepEqual(writes,[path]);
    assert.equal(status,423);
    assert.equal(w.ais.get(two)?.model,"maple-2");
    if(action==="role")assert.equal(w.ais.role("agents")?.id,two);
    await p.getByRole("alert").filter({hasText:/Model unchanged/}).waitFor();
    const control=action==="role"?role:model;
    assert.equal(await control.inputValue(),action==="role"?String(two):"maple-2");
    assert.equal(await control.isEnabled(),true);
    await shot("account-"+action);
    const changed=p.waitForResponse(r=>r.request().method()===method&&r.url().endsWith(path));
    await control.selectOption(action==="role"?String(one):"willow-4");
    assert.equal((await changed).status(),200);
    assert.equal(action==="role"?w.ais.role("agents")?.id:w.ais.get(two)?.model,action==="role"?one:"willow-4");
    assert.deepEqual(writes,[path,path]);
    assert.deepEqual(received,["maple-2"]);
  }finally{
    release();
    if(previous===undefined)delete process.env.WINGMAN_PARALLEL;
    else process.env.WINGMAN_PARALLEL=previous;
  }
});
for(const readLost of [false,true])
test("account change lost reply requires one fresh read without another edit, read loss "+readLost,opt,async t=>{
  const {p,w,two,more,panel,field,shot}=await setup(t,390);
  let catalogue=0;
  w.ais.models=async()=>{catalogue++;return ["maple-2","willow-4"]};
  await more.click();
  await panel.getByRole("button",{name:"Manage models",exact:true}).click();
  await p.getByRole("button",{name:/Workshop.*maple-2/i}).click();
  const model=p.getByRole("combobox",{name:"Which model",exact:true});
  await model.locator("option[value=willow-4]").waitFor({state:"attached"});
  let writes=0,reads=0;
  await p.route("**/v1/ais/"+two,async route=>{
    if(route.request().method()!=="POST")return route.continue();
    writes++;
    await route.fetch();
    await route.abort("failed");
  });
  await p.route("**/v1/ais",async route=>{
    if(route.request().method()==="GET"&&++reads===1&&readLost)return route.abort("failed");
    await route.continue();
  });
  await model.selectOption("willow-4");
  if(readLost){
    await p.getByRole("alert").filter({hasText:/confirm the saved model/i}).waitFor();
    assert.equal(await p.getByRole("button",{name:/Workshop.*maple-2/i}).count(),0);
    await shot("account-uncertain");
    assert.equal(reads,1);
    await p.getByRole("button",{name:"Reload models",exact:true}).click();
  }
  await p.getByRole("button",{name:/Workshop.*willow-4/i}).waitFor();
  assert.equal(w.ais.get(two)?.model,"willow-4");
  assert.equal(writes,1);
  assert.equal(reads,readLost?2:1);
  assert.equal(catalogue,1);
  await p.getByRole("button",{name:/Workshop.*willow-4/i}).scrollIntoViewIfNeeded();
  await shot("account-confirmed-"+readLost);
  await p.locator(".page").getByRole("button",{name:"Close",exact:true}).first().click();
  assert.equal(await field.inputValue(),draft);
});

// Use the general settings panel opened from an agent with work in the queue.
// Even an explicit removal of the account mustn't hand off pending messages.
for(const width of [390,820,1280])
test("removing an in-use connection keeps queued work on hold at "+width,opt,async t=>{
  const {p,w,a,one,two,pick,more,panel,field,shot}=await setup(t,width,true,width===820);
  const previous=process.env.WINGMAN_PARALLEL;
  process.env.WINGMAN_PARALLEL="1";
  const library=w.makeAgent({name:"Library",role:"Catalog seed packets"});
  w.agentAi(library,one);
  const received:string[]=[],others:string[]=[],tasks:string[]=[];
  let release!:()=>void;
  const barrier=new Promise<void>(resolve=>release=resolve);
  const until=async(condition:()=>boolean)=>{
    for(let i=0;i<240&&!condition();i++)await new Promise(r=>setTimeout(r,15));
    assert.ok(condition());
  };
  w.ais.models=async()=>["maple-2","willow-4"];
  w.runAgent=async(_w:any,row:any,o:any)=>{
    if(row.id===library.id){others.push(o.ai?.model);await barrier}
    else {received.push(o.ai?.model);tasks.push(o.first)}
    o.onAnswer("Fictional label drafted.");
    return {text:"",sessionId:"fixture",tokensIn:1,tokensOut:1,costUsd:0,ms:1,ok:true,rateLimited:false,model:"fixture",acted:false};
  };
  try{
    w.tellAgent(w.agents.byId(library.id)!,"Draft an example card");
    await until(()=>others.length===1);
    if(width<1000)await panel.getByRole("button",{name:"Close the details"}).click();
    const answer=p.waitForResponse(r=>r.request().method()==="POST"&&r.url().endsWith("/orchard/chat"));
    await field.fill("Draft a sample seed label");
    await field.press("Enter");
    assert.equal((await (await answer).json()).kind,"received");
    await field.fill(draft);
    if(!await more.isVisible())await p.locator('.head [aria-label^="Details"]').first().click();
    await more.click();await pick.waitFor();
    assert.equal(w.agentBusy(a.id),true);assert.deepEqual(received,[]);
    assert.equal(await pick.inputValue(),width===820?"":String(two));
    await panel.getByRole("button",{name:"Manage models",exact:true}).click();
    await p.locator(".page").getByText("Yours",{exact:true}).first().waitFor();
    const model=p.getByRole("combobox",{name:"Which model",exact:true});
    const path="/v1/ais/"+two;
    const writes:string[]=[];
    p.on("request",r=>{if(r.method()==="DELETE"&&r.url().endsWith(path))writes.push(path)});
    await p.getByRole("button",{name:/Workshop.*maple-2/i}).click();
    await model.locator("option[value=willow-4]").waitFor({state:"attached"});
    await p.getByRole("button",{name:"Take it out",exact:true}).click();
    await shot("confirm");
    assert.ok(w.ais.get(two));assert.deepEqual(writes,[]);
    const applying=p.waitForResponse(r=>r.request().method()==="DELETE"&&r.url().endsWith(path));
    await p.getByRole("button",{name:"Take it out",exact:true}).click();
    const status=(await applying).status();
    release();await until(()=>!w.agentBusy(library.id)&&!w.agentBusy(a.id));
    const row=w.agents.byId(a.id)!;
    console.log("REMOVEQUEUE",JSON.stringify({width,status,received,others,agent:row.status,unread:w.agents.hasNew(a.id),writes}));
    await shot("removed");
    assert.deepEqual(others,["spruce-1"]);
    assert.deepEqual(received,[]);
    assert.deepEqual(writes,[path]);
    assert.equal(status,200);assert.equal(w.ais.get(two),null);
    assert.equal(row.status,"paused");assert.equal(w.agents.hasNew(a.id),true);
    await p.getByRole("button",{name:/Workshop.*maple-2/i}).waitFor({state:"detached"});
    await p.locator(".page").getByRole("button",{name:"Close",exact:true}).first().click();
    if(!await more.isVisible())await p.locator('.head [aria-label^="Details"]').first().click();
    await more.click();
    await panel.getByText(/This agent is paused/i).waitFor();
    assert.equal(await pick.inputValue(),"review");
    assert.equal(await field.inputValue(),draft);
    const select=panel.getByRole("button",{name:"Use for Orchard",exact:true});
    assert.equal(await select.isVisible(),false);
    assert.equal(await panel.getByRole("button",{name:"Carry on",exact:true}).count(),0);
    await shot("disconnected");
    await pick.selectOption(String(one));
    await select.click();
    await panel.getByText(/Saved.*spruce-1.*Still paused/i).waitFor();
    assert.equal(w.agents.byId(a.id)?.ai,one);
    assert.deepEqual(received,[]);
    assert.equal(w.agents.hasNew(a.id),true);
    assert.equal(await panel.getByRole("button",{name:"Carry on",exact:true}).count(),1);
    await shot("rebound");
    if(width===820){
      // A second device edits the chosen connection while the first panel is still open.
      w.ais.set(one,{model:"willow-4"});
      const stale=p.waitForResponse(r=>r.request().method()==="POST"&&r.url().endsWith("/orchard/model"));
      await panel.getByRole("button",{name:"Carry on",exact:true}).click();
      assert.equal((await stale).status(),409);
      await panel.getByText(/Not resumed/).waitFor();
      assert.equal(w.agents.byId(a.id)?.status,"paused");
      assert.deepEqual(received,[]);assert.equal(w.agents.hasNew(a.id),true);
      await shot("changed");
      await panel.getByRole("button",{name:"Reload models",exact:true}).click();
      await panel.getByText(/Current.*willow-4.*Still paused/i).waitFor();
      assert.deepEqual(received,[]);assert.equal(await field.inputValue(),draft);
      await shot("reload");
    }
    await panel.getByRole("button",{name:"Carry on",exact:true}).click();
    await until(()=>received.length===1&&!w.agentBusy(a.id));
    assert.deepEqual(received,[width===820?"willow-4":"spruce-1"]);assert.match(tasks[0]!,/Draft a sample seed label/);
    assert.equal(await field.inputValue(),draft);assert.deepEqual(writes,[path]);
    assert.equal(w.agents.hasNew(a.id),false);
  }finally{
    release();
    if(previous===undefined)delete process.env.WINGMAN_PARALLEL;
    else process.env.WINGMAN_PARALLEL=previous;
  }
});

for(const [mode,width] of [["implicit",390],["during discovery",820],["auto",1280],
    ["explicit",390],["same default",820],["reply only",1280]] as const)
test("connection add respects queued agent work / "+mode,opt,async t=>{
 const late=mode==="during discovery";
 const pinned=mode==="explicit", steady=mode==="same default", reply=mode==="reply only";
 const {p,w,a,one,more,panel,field,shot}=await setup(t,width,false,false,
   pinned?"pinned":steady?"stable":mode==="auto"?"auto":"shared");
 const previous=process.env.WINGMAN_PARALLEL;
 process.env.WINGMAN_PARALLEL="1";
 const helper=w.makeAgent({name:"Library",role:"Organize public seed types"});
 w.agentAi(helper,one);
 const received:string[]=[],others:string[]=[],adds:string[]=[];
 let release!:()=>void,discovered!:()=>void,finish!:()=>void;
 const slot=new Promise<void>(r=>release=r);
 const asked=new Promise<void>(r=>discovered=r),check=new Promise<void>(r=>finish=r);
 const until=async(test:()=>boolean)=>{
   for(let i=0;i<330&&!test();i++)await new Promise(r=>setTimeout(r,15));
   assert.ok(test());
 };
 let catalogues=0;
 w.ais.models=async()=>{
   catalogues++;discovered();if(late)await check;
   return ["meadow-3"];
 };
 p.on("request",r=>{if(r.method()==="POST"&&new URL(r.url()).pathname==="/v1/ais")adds.push("/v1/ais")});
 w.runAgent=async(_w:any,row:any,o:any)=>{
   if(row.id===helper.id){others.push(o.ai?.model);await slot}
   else received.push(o.ai?.model);
   o.onAnswer("Fictional label drafted.");
   return {text:"",sessionId:"fixture",tokensIn:1,tokensOut:1,costUsd:0,ms:1,ok:true,rateLimited:false,model:"fixture",acted:false};
 };
 const initial=w.ais.all().length;
 const service=reply?"OpenAI":"OpenRouter";
 try{
   w.tellAgent(w.agents.byId(helper.id)!,"Draft an example card");
   await until(()=>others.length===1);
   const begin=async()=>{
     if(width<1000 && !late)await panel.getByRole("button",{name:"Close the details"}).click();
     const answer=p.waitForResponse(r=>r.request().method()==="POST"&&r.url().endsWith("/orchard/chat"));
     await field.fill("Draft a sample seed label");await field.press("Enter");
     assert.equal((await (await answer).json()).kind,"received");
     await field.fill(draft);
     assert.equal(w.agentBusy(a.id),true);assert.deepEqual(received,[]);
   };
   if(!late)await begin();
   if(!await more.isVisible())await p.locator('.head [aria-label^="Details"]').first().click();
   await more.click();
   await panel.getByRole("button",{name:"Manage models",exact:true}).click();
   const page=p.locator('.page[aria-label="AIs"]');
   await page.locator(".others summary").click();
   await page.locator(".others").getByRole("button",{name:service,exact:true}).click();
   const entry=page.locator('[data-ai="'+service.toLowerCase()+'"]');
   await entry.getByPlaceholder("Key",{exact:true}).fill("fixture-example-service");
   const saved=p.waitForResponse(r=>r.url().endsWith("/v1/ais") && r.request().method()==="POST");
   await entry.getByRole("button",{name:"Add",exact:true}).click();
   await Promise.race([asked,saved]);
   if(late){
     // Exercise the existing server intake while discovery is in flight.
     w.tellAgent(w.agents.byId(a.id)!,"Draft a sample seed label");
     assert.ok(w.agentBusy(a.id));
   }
   finish();
   const response=await saved;
   await response.finished();
   await page.locator('.model-result,[role=alert]').first().waitFor();
   const status=response.status(),added=w.ais.all().length-initial;
   assert.deepEqual(received,[]);
   release();await until(()=>!w.agentBusy(helper.id)&&!w.agentBusy(a.id));
   console.log("ADDITION",JSON.stringify({mode,width,status,added,received,others,catalogues,posts:adds.length}));
   assert.deepEqual(others,["spruce-1"]);
   assert.deepEqual(received,["spruce-1"],"Keep the previously eligible worker for the accepted message");
   assert.equal(adds.length,1);
   assert.equal(await field.inputValue(),draft);
   const safe=pinned||steady||reply;
   assert.equal(added,safe?1:0);
   assert.equal(status,safe?200:423);
   assert.equal(catalogues,1);
   if(!safe){
     await page.getByRole("alert").filter({hasText:/agent.*finish|finish.*agent/i}).waitFor();
     assert.equal(await entry.count(),0);
     await shot("hold-"+mode.replaceAll(" ","-"));
   }
 }finally{
   release();finish();
   if(previous===undefined)delete process.env.WINGMAN_PARALLEL;
   else process.env.WINGMAN_PARALLEL=previous;
 }
});

test("connection add explains a waiting request and permits a fresh choice after explicit Stop",opt,async t=>{
 const {p,w,a,more,panel,field,shot}=await setup(t,390,false);
 let calls=0;
 w.ais.models=async()=>{calls++;return ["meadow-3"]};
 const page=p.locator('.page[aria-label="AIs"]');
 const add=async()=>{
   if(!await more.isVisible())await p.locator('.head [aria-label^="Details"]').first().click();
   await more.click();
   await panel.getByRole("button",{name:"Manage models",exact:true}).click();
   await page.locator(".others summary").click();
   await page.locator(".others").getByRole("button",{name:"OpenRouter",exact:true}).click();
   const entry=page.locator('[data-ai="openrouter"]');
   await entry.getByPlaceholder("Key",{exact:true}).fill("fixture-example-choice");
   const ack=p.waitForResponse(r=>r.url().endsWith("/v1/ais")&&r.request().method()==="POST");
   await entry.getByRole("button",{name:"Add",exact:true}).click();
   return ack;
 };
 // An earlier client was able to queue an instruction before setup.
 w.tellAgent(a,"Draft a public seed label");
 assert.ok(w.agentBusy(a.id));assert.equal(w.agentWorkerEligible(a),false);
 const first=await add();
 assert.equal(first.status(),423);
 await page.getByRole("alert").filter({hasText:/Orchard/}).waitFor();
 assert.match(await page.innerText(),/Stop/);
 await shot("waiting");
 assert.equal(await field.inputValue(),draft);
 const id=w.queueList()[0]!.id;
 assert.equal(w.queueList()[0]!.status,"queued");
 assert.equal(w.ais.all().filter(x=>x.preset==="openrouter").length,0);
 await page.getByRole("button",{name:"Close",exact:true}).click();
 await page.waitFor({state:"hidden"});
 if(await panel.isVisible())await panel.getByRole("button",{name:"Close the details"}).click();
 const posted=p.waitForResponse(r=>r.url().endsWith("/orchard/chat")&&r.request().method()==="POST");
 await field.fill("Stop");await field.press("Enter");
 assert.equal((await (await posted).json()).kind,"received");
 await p.locator(".said").filter({hasText:/I stopped the current job/}).first().waitFor();
 assert.equal(w.agentBusy(a.id),false);
 await field.fill(draft);
 const next=await add();assert.equal(next.status(),200);
 assert.notEqual(first.request().postDataJSON().addRef,next.request().postDataJSON().addRef);
 await page.locator(".model-result").filter({hasText:/saved/i}).waitFor();
 assert.equal(w.ais.all().filter(x=>x.preset==="openrouter").length,1);
 assert.equal(await field.inputValue(),draft);
 assert.deepEqual(w.queueList().map(q=>[q.id,q.status,q.attempts]),[[id,"cancelled",0]]);
 assert.equal(calls,2);
 console.log("AFTERSTOP",JSON.stringify({blocked:first.status(),after:next.status(),calls,cancelled:1,executions:0}));
});
