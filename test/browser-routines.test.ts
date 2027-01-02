import {test, type TestContext} from "node:test";
import assert from "node:assert/strict";
import {join} from "node:path";
import {chromium,webkit,type Browser} from "playwright-core";
import {Browsers} from "../src/hands/browser.ts";
import {local} from "./audit-rig.ts";

const wk=process.env.WINGMAN_TEST_WEBKIT;
const engine=wk?webkit:chromium;
const opt={skip:wk||Browsers.here?false:"missing local browser",timeout:65_000};
const proof=process.env.PROOF_DIR;
type Gap={dropped:number,opened:number,disconnect?:()=>Promise<void>};
async function enter(t:TestContext,width:number,timezoneId?:string,shared?:{f:Awaited<ReturnType<typeof local>>,b:Browser},legacy=false,gap?:Gap) {
  const f=shared?.f??await local(),{w}=f;
  const agent=w.agents.get("orchard")??w.makeAgent({name:"Orchard",role:"Draft planting checklists."});
  const b=shared?.b??await engine.launch({headless:true,executablePath:wk||process.env.WINGMAN_CHROMIUM});
  const p=await b.newPage({timezoneId,locale:"en-US",viewport:{width,height:width<500?844:900},hasTouch:width<1000,reducedMotion:"reduce"});
  const errors:string[]=[],writes:string[]=[];
  p.on("pageerror",e=>errors.push(e.message));
  p.on("request",r=>{const u=new URL(r.url());if(r.method()==="POST" && u.pathname.includes("/routines"))writes.push(u.pathname)});
  t.after(async()=>{if(!shared){await b.close();await f.close();}assert.deepEqual(errors,[]);assert.equal(f.starts(),0)});
  if(legacy)await p.route("**/v1/agents/orchard?*",async route=>{
    const response=await route.fetch(),json=await response.json();
    delete json.routineClock;
    delete json.routineEdit;
    return route.fulfill({response,json});
  });
  if(gap)await p.routeWebSocket(/\/v1\/dot/,peer=>{
    const live=peer.connectToServer();
    gap.opened++;
    gap.disconnect=async()=>{await peer.close();await live.close()};
    live.onMessage(data=>{
      if(JSON.parse(data.toString()).type==="flows"&&!gap.dropped){gap.dropped++;return}
      peer.send(data);
    });
  });
  p.setDefaultTimeout(6000);
  await p.goto("http://127.0.0.1:"+f.port+"/app");
  await p.getByText("I set up this server myself").click();
  await p.getByPlaceholder("Key of your server").fill("test-local-audit");
  await p.getByRole("button",{name:"Come in"}).click();await p.waitForSelector(".desk");
  const who=p.locator('.who:has-text("Orchard")').first();
  if(!await who.isVisible() && await p.locator(".head .back").isVisible()) await p.locator(".head .back").click();
  await who.click();
  const input=p.getByLabel("Add a routine",{exact:true});
  if(!await p.locator(".page.person").isVisible())await p.locator('.head [aria-label^="Details"]').first().click();
  await input.waitFor({state:"visible"});
  const shot=async(tag:string)=>{if(proof)await p.screenshot({path:join(proof,process.env.PHASE+"-"+width+"-"+tag+".png")})};
  return {p,input,shot,w,agent,writes,f,b};
}
for(const width of [390,820,1280]){
  test("agent panel keeps the next draft and reports an unavailable Run now at "+width,opt,async t=>{
    const {p,input,shot,w,agent,writes}=await enter(t,width);
    let ready!:()=>void,go!:()=>void;
    const received=new Promise<void>(r=>ready=r),hold=new Promise<void>(r=>go=r);
    await p.route("**/v1/agents/orchard/routines",async route=>{
      if(route.request().method()!=="POST")return route.continue();
      const response=await route.fetch();ready();await hold;await route.fulfill({response});
    },{times:1});
    const second="Read seed catalogs every Friday at noon";
    await input.fill("Draft planting notes every Monday at 9");
    await input.press("Enter");
    await received;await input.fill(second);go();
    const title=p.locator(".person button.w").filter({hasText:"Draft planting notes"});
    await title.waitFor({state:"visible"});
    await p.waitForFunction(()=>!document.querySelector<HTMLButtonElement>(".person .adder button")?.disabled);
    const retained=await input.inputValue()===second;
    await title.click();
    const run=p.getByRole("button",{name:"Run now",exact:true});
    const response=p.waitForResponse(r=>r.url().includes("/routines/m1/requests/"));
    await run.click();
    const status=(await response).status();
    const result=p.locator(".note:visible,.person .run-feedback:visible").last();
    await result.waitFor({state:"visible"});
    await p.waitForFunction(()=>document.querySelector(".run-feedback")?.textContent!=="Requesting a run…");
    const line=await result.innerText();
    await shot("run");
    const rows=w.queueList().length, messages=w.agents.messages(agent.id).length;
    console.log(JSON.stringify({browser:engine.name(),width,retained,status,line,rows,messages,writes}));
    assert.equal(retained,true);
    assert.equal(status,409); assert.match(line,/connect|choose/i); assert.doesNotMatch(line,/does it now/i);
    assert.equal(rows,0);assert.equal(messages,0);
    assert.equal(w.routines.list(agent).length,1);
    assert.equal(writes.length,2);
    assert.equal(writes[0],"/v1/agents/orchard/routines");
    assert.match(writes[1]!,/^\/v1\/agents\/orchard\/routines\/m1\/requests\/[a-f0-9-]{36}$/);
    assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
  });
}

test("an incomplete time stays editable until the corrected day and minute are saved",opt,async t=>{
  const {input,p,shot,w,agent,writes}=await enter(t,390);
  const send=async(words:string)=>{
    const r=p.waitForResponse(x=>x.url().endsWith("/routines")&&x.request().method()==="POST");
    await input.fill(words);await input.press("Enter");
    const status=(await r).status();
    await p.waitForFunction(()=>!document.querySelector<HTMLButtonElement>(".person .adder button")?.disabled);
    return status;
  };
  const invalid="Draft notes every Monday at 9:85";
  const status=await send(invalid);
  const value=await input.inputValue(), rows=w.routines.list(agent);
  console.log({engine:engine.name(),status,value,rows:rows.map(r=>[r.when,r.task])});
  await shot("time");
  assert.equal(status,400);assert.deepEqual(rows,[]);assert.equal(value,invalid);
  assert.match(await p.locator(".person .adder [role=alert]:visible").innerText(),/time.*9:30 AM/i);
  assert.equal(await send("Draft notes every Monday at 9:45"),200);
  await p.getByText("Every Monday at 9:45 AM",{exact:true}).waitFor({state:"visible"});
  assert.equal(await input.inputValue(),"");assert.equal(writes.length,2);
  assert.deepEqual(w.routines.list(agent).map(r=>[r.task,r.schedule]),[["Draft notes","weekly mon 09:45"]]);
});

test("Los Angeles phone makes a 9 AM routine, New York tablet reads noon here without moving the job",opt,async t=>{
  const original=process.env.WINGMAN_TZ;
  process.env.WINGMAN_TZ="America/New_York";
  t.after(()=>{if(original===undefined)delete process.env.WINGMAN_TZ;else process.env.WINGMAN_TZ=original});
  const phone=await enter(t,390,"America/Los_Angeles");
  await phone.input.fill("Draft field notes every Monday at 9");
  await phone.input.press("Enter");
  async function open(profile:typeof phone){
    const title=profile.p.locator(".person button.w").filter({hasText:"Draft field notes"});
    await title.click();
    const row=profile.p.locator(".person li.open");
    await row.getByText(/^Next:/).waitFor({state:"visible"});
    return (await row.innerText()).replace(/\s+/g," ");
  }
  const fromPhone=await open(phone);await phone.shot("local");
  const jobs=()=>phone.w.db.prepare("select id,next_at,spec,schedule from jobs where kind='agent' and active=1").all() as any[];
  const before=jobs();
  const tablet=await enter(t,820,"America/New_York",phone);
  const fromTablet=await open(tablet);await tablet.shot("remote");
  const row=before[0];
  console.log(JSON.stringify({browser:engine.name(),fromPhone,fromTablet,storedZone:JSON.parse(row.spec).timezone,at:new Date(row.next_at).toISOString()}));
  assert.match(fromPhone,/Every Monday at 9 AM.*Next:.*9:00 AM/);
  assert.match(fromTablet,/Every Monday at 9 AM.*Los Angeles.*Next:.*12:00 PM here/);
  assert.equal(before.length,1);assert.equal(JSON.parse(row.spec).timezone,"America/Los_Angeles");
  assert.deepEqual(jobs(),before);
  assert.equal(tablet.writes.length,0);assert.equal(phone.writes.length,1);
  for(const {p} of [phone,tablet])assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
});

test("an older server keeps the draft visible with no wrong-zone retry",opt,async t=>{
  const {input,writes,p,w,agent,shot}=await enter(t,390,"America/Los_Angeles",undefined,true);
  const words="Draft plans every Monday at 9";
  await input.fill(words);await input.press("Enter");
  const recovery=p.locator(".person .adder [role=alert]:visible");
  await recovery.waitFor({state:"visible"});
  assert.match(await recovery.innerText(),/update the server/i);
  assert.equal(await input.inputValue(),words);assert.deepEqual(writes,[]);assert.deepEqual(w.routines.list(agent),[]);
  await shot("old-server");
});

test("My things → Automations can pause and resume an existing agent routine",opt,async t=>{
  const {writes,p,w,agent,shot}=await enter(t,820);
  w.routines.add(agent,{task:"Compare basil prices",schedule:"weekly fri 09:00"});
  await p.getByRole("button",{name:"Close the details",exact:true}).click();
  if(!await p.locator(".things").isVisible())await p.locator(".head .back").click();
  await p.locator(".things").click();
  await p.locator('.page .line:has-text("Automations")').click();
  const control=p.getByRole("switch",{name:"Compare basil prices: on",exact:true});
  assert.equal(await control.isChecked(),true);
  for(const enabled of [false,true]){
    const change=p.waitForResponse(r=>r.url().endsWith("/agents/orchard/routines/m1")&&r.request().method()==="PATCH");
    const read=p.waitForResponse(r=>r.url().endsWith("/v1/flows")&&r.request().method()==="GET");
    await control.click();
    const r=await change;await read;
    const sent=r.request().postDataJSON();
    assert.deepEqual(Object.keys(sent),["toggle"]);
    const {to,revision}=sent.toggle;
    assert.match(to,/^[0-9a-f]{64}$/);
    assert.match(revision,/^[0-9a-f]{64}$/);
    assert.deepEqual(sent.toggle,{to,revision,on:enabled});
    assert.deepEqual((await r.json()).changed,{id:"m1",to,revision,on:enabled});
    console.log({expected:enabled,code:r.status(),saved:w.routines.get(agent,"m1").on});
    await shot(enabled?"enabled":"disabled");
    assert.equal(r.status(),200);
    assert.equal(w.routines.get(agent,"m1").on,enabled);
    assert.equal(await control.isChecked(),enabled);
    assert.equal(w.agents.messages(agent.id).length,0);assert.equal(w.queueList().length,0);
  }
  assert.deepEqual(writes,[],"no unguarded POST");
});

// The details page must reflect the due slot without a refresh, keep the
// next unsent draft, and clearly separate a skipped slot from a result.
for(const width of [390,820,1280]){
  test("missed slot in the live agent panel leaves the next draft intact at "+width,opt,async t=>{
    const {p,input,shot,w,agent,writes}=await enter(t,width,"UTC");
    const task="Draft a planting checklist";
    const submit=p.waitForResponse(r=>r.request().method()==="POST" && r.url().endsWith("/routines"));
    await input.fill(task+" every day at 9");await input.press("Enter");assert.equal((await submit).status(),200);
    const title=p.locator(".person button.w").filter({hasText:task});
    await title.waitFor({state:"visible"});
    await p.waitForFunction(()=>!document.querySelector<HTMLButtonElement>(".person .adder button")?.disabled);
    const next="Compare herbs next month";
    await input.fill(next);
    const now=Date.now(),due=now-5000;
    w.db.prepare("update jobs set next_at=? where kind='agent' and active=1").run(due);
    await w.tick(now);
    assert.equal(w.routines.get(agent,"m1").last,null);
    assert.equal(w.routines.get(agent,"m1").missed?.at,due);
    await title.click();
    const message=p.locator(".person .routine-miss:visible");
    try {await message.waitFor({state:"visible",timeout:3500})}
    finally {await title.scrollIntoViewIfNeeded();console.log('expanded', (await p.locator('.person li.open').first().innerText()).slice(0,230));await shot("missed")}
    const line=await message.innerText();
    assert.match(line,/No AI was available/i);assert.match(line,/Run now/i);
    const opened=p.locator(".person li.open").filter({hasText:task});
    assert.match(await opened.innerText(),/next/i);
    assert.doesNotMatch(await opened.innerText(),/last run|completed|was sent/i);
    assert.equal(await input.inputValue(),next);
    const run=opened.getByRole("button",{name:"Run now",exact:true});
    await run.scrollIntoViewIfNeeded();
    const dims=await run.evaluate(el=>{const r=el.getBoundingClientRect();const hit=document.elementFromPoint(r.x+r.width/2,r.y+r.height/2);return {h:r.height,w:r.width,hit:!!hit&&el.contains(hit),overflow:document.documentElement.scrollWidth-window.innerWidth}});
    assert.ok(dims.h>=44&&dims.w>=44);assert.ok(dims.hit);assert.ok(dims.overflow<=1);
    assert.equal(writes.length,1);assert.equal(w.queueList().length,0);
    const requests=worker(w,agent);await w.tick(now+1000);assert.equal(requests.length,0);
    const response=p.waitForResponse(r=>r.request().method()==="POST" && r.url().endsWith("/m1/recover"));
    await run.click();assert.equal((await response).status(),200);
    await opened.getByText(/Request accepted/).waitFor();
    for(let i=0;i<150&&w.agentBusy(agent.id);i++)await new Promise(r=>setTimeout(r,10));
    assert.equal(requests.length,1);assert.ok(requests[0]!.includes(task));
    assert.equal(w.agents.messages(agent.id).at(-1)?.text,"Garden draft ready for review.");
    assert.equal(await input.inputValue(),next);assert.equal(writes.length,2);
    console.log({engine:engine.name(),width,dims,writes,starts:requests.length});
    await shot("recover");
  });
}

type Panel=Awaited<ReturnType<typeof enter>>;
function worker(w:Panel["w"],agent:Panel["agent"]){
    const requests:string[]=[];
    w.ais.fetcher=async()=>{throw Error("No provider access")};
    w.runAgent=async(_w:any,_a:any,o:any)=>{
      requests.push(o.first);o.onAnswer("Garden draft ready for review.");
      return {text:"",sessionId:"fixture",tokensIn:1,tokensOut:1,costUsd:0,ms:1,ok:true,rateLimited:false,model:"fixture",acted:false};
    };
    const model=Number(w.db.prepare("insert into ais(preset,name,url,model,key,ok) values('openrouter','Workshop','https://example.invalid/v1','spruce-1','',1)").run().lastInsertRowid);
    w.agentAi(agent,model);
    return requests;
}

test("missed slot waiting on a question keeps its real receipt after the one-time row goes away",opt,async t=>{
  const {p,input,shot,w,agent,writes}=await enter(t,820,"UTC");
  const requests=worker(w,agent);
  const next="  Keep three empty pots  ";
  await input.fill(next);
  const name="Draft a tray label";
  const pending=w.agents.ask(agent.id,"test","Allow a fictional draft?",["send"]);
  w.runAgentAt(agent,Date.now()-1000,name);
  const id=w.routines.list(agent).find(r=>r.id.startsWith("o"))!.id;
  await w.tick();
  const title=p.locator(".person button.w").filter({hasText:name});
  await title.click();
  const message=p.locator(".person .routine-miss:visible");
  await message.waitFor();
  assert.match(await message.innerText(),/needed your answer/i);
  assert.equal(await p.locator(".person li.open").getByRole("switch").count(),0);
  assert.equal(await p.locator(".person li.open").getByRole("button",{name:"Change"}).count(),0);
  assert.equal(await p.locator(".person li.open").getByRole("button",{name:"Remove"}).count(),1);
  const run=p.getByRole("button",{name:"Run now",exact:true});
  const attempt=async()=>{
    const response=p.waitForResponse(r=>r.request().method()==="POST" && r.url().endsWith("/"+id+"/recover"));
    await run.click();return (await response).status();
  };
  assert.equal(await attempt(),409);
  const feedback=p.locator(".person .run-feedback:visible");
  await feedback.filter({hasText:/answer|waiting|question/i}).waitFor();
  await shot("waiting");
  assert.equal(w.agents.openAsks()[0]?.id,pending.id);
  assert.equal(requests.length,0);assert.equal(await input.inputValue(),next);
  w.agents.close(agent.id,"test");
  await w.tick();assert.equal(requests.length,0);
  assert.equal(await attempt(),200);
  await title.waitFor({state:"detached"});
  await feedback.filter({hasText:"Request accepted"}).waitFor();
  assert.match(await feedback.innerText(),/Draft a tray label/);
  assert.equal(await p.getByText("No routines scheduled.",{exact:true}).count(),1);
  assert.equal(await input.inputValue(),next);assert.equal(w.routines.list(agent).length,0);
  assert.equal(writes.length,2);assert.equal(requests.length,1);
  assert.ok(requests[0]!.includes(name));
  await shot("recovered-once");
});


test("missed slot with a lost acknowledgement stays uncertain across collapse and reopen",opt,async t=>{
  const {p,input,shot,w,agent,writes}=await enter(t,390,"UTC");
  const name="Review the basil list";
  w.routines.add(agent,{task:name,schedule:"daily 14:00"});
  w.db.prepare("update jobs set next_at=? where kind='agent' and active=1").run(Date.now()-5000);
  await w.tick();
  const title=p.locator(".person button.w").filter({hasText:name});
  await title.click();
  await p.locator(".person .routine-miss:visible").waitFor();
  const requests=worker(w,agent);
  await p.locator(".person li.open").getByText(/Runs with.*spruce-1/).waitFor();
  const stale=await p.request.get(p.url().split("/app")[0]+"/v1/agents/orchard?n=80");
  assert.equal(stale.status(),200);
  await p.route("**/v1/agents/orchard?*",route=>route.fulfill({response:stale}));
  await input.fill("Compare pots tomorrow");
  let admitted=0;
  await p.route("**/routines/m1/recover",async route=>{
    const reply=await route.fetch();
    if(reply.status()===200) admitted++;
    await route.abort();
  },{times:1});
  const run=p.getByRole("button",{name:"Run now",exact:true});
  await run.click();
  const unsure=p.locator(".person .run-feedback:visible").filter({hasText:"Run not confirmed"});
  await unsure.waitFor();
  await title.click();await title.click();
  await shot("unsure");
  assert.equal(await run.isDisabled(),true);assert.equal(await unsure.count(),1);
  assert.equal(admitted,1);assert.equal(writes.length,1);
  assert.equal(requests.length,1);assert.equal(await input.inputValue(),"Compare pots tomorrow");
});

test("two paired browsers see one missed request and recover the same disposition after reload",opt,async t=>{
  const phone=await enter(t,390,"America/Los_Angeles");
  const {w,agent}=phone;
  const name="Draft a rosemary summary",next="  Keep two seed trays  ";
  w.routines.add(agent,{task:name,schedule:"daily 15:00",timezone:"UTC"});
  w.db.prepare("update jobs set next_at=? where kind='agent' and active=1").run(Date.now()-5000);
  await w.tick();
  const starts=worker(w,agent);
  const tablet=await enter(t,820,"America/New_York",phone);
  const label=(profile:Panel)=>profile.p.locator(".person button.w").filter({hasText:name});
  const open=async(profile:Panel)=>{
    await label(profile).click();
    const row=profile.p.locator(".person li.open");
    await row.getByRole("button",{name:"Run now",exact:true}).waitFor();
    return row.getByRole("button",{name:"Run now",exact:true});
  };
  const one=await open(phone),two=await open(tablet);
  await phone.input.fill(next);await tablet.input.fill("Different plan");
  const outcome=(profile:Panel)=>profile.p.locator(".person .run-feedback:visible").filter({hasText:"Request accepted"});
  assert.equal(await two.isEnabled(),true);
  await one.click();
  try { await outcome(phone).waitFor();await outcome(tablet).waitFor(); }
  finally {
    await tablet.shot("peer-after-request");
    console.log("paired disposition",{starts:starts.length,phoneWrites:phone.writes,tabletWrites:tablet.writes,
      seenTablet:await outcome(tablet).count(),serverAccepted:w.routines.get(agent,"m1").recovery?.accepted});
  }
  assert.equal(await two.isDisabled(),true);
  assert.equal(await tablet.input.inputValue(),"Different plan");
  assert.equal(await phone.input.inputValue(),next);
  await phone.shot("shared");await tablet.shot("shared");
  const restored=await enter(t,1280,"UTC",phone);
  assert.match(await label(restored).innerText(),/Request accepted/i);
  await label(restored).click();
  await outcome(restored).waitFor();
  assert.equal(await restored.p.getByRole("button",{name:"Run now",exact:true}).isDisabled(),true);
  assert.equal(await restored.p.locator(".routine-miss:visible").count(),0);
  await restored.p.reload();
  await restored.p.waitForSelector(".desk");
  const title=label(restored);
  if(!await title.isVisible()) {
    await restored.p.locator('.who:has-text("Orchard")').first().click();
    if(!await restored.p.locator(".page.person").isVisible())await restored.p.locator('.head [aria-label^="Details"]').first().click();
  }
  await title.waitFor();
  assert.match(await title.innerText(),/Request accepted/i);
  await restored.shot("reloaded");
  assert.deepEqual(phone.writes,["/v1/agents/orchard/routines/m1/recover"]);
  assert.deepEqual(tablet.writes,[]);assert.deepEqual(restored.writes,[]);
  assert.equal(starts.length,1);
  assert.equal(w.agents.messages(agent.id).filter(m=>m.who==="note").length,1);
  assert.equal(w.routines.get(agent,"m1").recovery?.accepted,true);
});
test("an older server with no slot binding offers no unguarded recovery",opt,async t=>{
  const phone=await enter(t,390,"UTC");
  const {w,agent,p,shot,writes,input}=phone;
  const task="Draft rhubarb notes";
  await p.route("**/v1/agents/orchard?*",async route=>{
    const response=await route.fetch(),json=await response.json();
    for(const item of json.routines)delete item.recovery;
    return route.fulfill({response,json});
  });
  await input.fill("Keep this separate");
  w.routines.add(agent,{task,schedule:"daily 14:00"});
  w.db.prepare("update jobs set next_at=? where kind='agent' and active=1").run(Date.now()-5000);
  await w.tick();const calls=worker(w,agent);
  await p.locator(".person button.w").filter({hasText:task}).click();
  await p.locator(".routine-miss:visible").waitFor();
  assert.equal(await p.getByRole("button",{name:"Run now",exact:true}).isDisabled(),true);
  assert.match(await p.locator(".routine-miss:visible").innerText(),/update the server/i);
  assert.equal(await input.inputValue(),"Keep this separate");
  await shot("unsupported-recovery");
  assert.deepEqual(writes,[]);assert.equal(calls.length,0);
});

test("a mismatched acknowledgement never claims acceptance or falls back to an ordinary run",opt,async t=>{
  const {w,p,agent,input,writes,shot}=await enter(t,820,"UTC");
  const label="Draft a fig memo";
  w.routines.add(agent,{task:label,schedule:"daily 10:00"});
  w.db.prepare("update jobs set next_at=? where kind='agent' and active=1").run(Date.now()-5000);
  await w.tick();const starts=worker(w,agent);
  await p.locator(".person button.w").filter({hasText:label}).click();
  await p.locator(".person li.open").getByText(/Runs with.*spruce-1/).waitFor();
  await input.fill("Keep this note");
  await p.route("**/routines/m1/recover",route=>route.fulfill({json:{ok:true,accepted:true,slot:"0".repeat(64)}}));
  const run=p.getByRole("button",{name:"Run now",exact:true});
  await run.click();
  const feedback=p.locator(".person .run-feedback:visible");
  await feedback.filter({hasText:"Run not confirmed"}).waitFor();
  assert.equal(await run.isDisabled(),true);assert.equal(await input.inputValue(),"Keep this note");
  assert.doesNotMatch(await feedback.innerText(),/accepted|completed/i);
  assert.deepEqual(writes,["/v1/agents/orchard/routines/m1/recover"]);
  assert.equal(starts.length,0);assert.equal(w.routines.get(agent,"m1").recovery?.accepted,false);
  await shot("mismatched");
});
test("agent model change during a tap requires a new decision and holds both drafts",opt,async t=>{
  const phone=await enter(t,390,"UTC");
  const {w,p,agent,input,writes,shot}=phone, name="Draft a melon list";
  w.routines.add(agent,{task:name,schedule:"daily 18:00"});
  w.db.prepare("update jobs set next_at=? where kind='agent' and active=1").run(Date.now()-5000);
  await w.tick();const starts=worker(w,agent);
  const tablet=await enter(t,820,"UTC",phone);
  await tablet.input.fill("Keep tablet text");await input.fill("Keep phone text");
  await p.locator(".person button.w").filter({hasText:name}).click();
  await p.locator(".person li.open").getByText(/Runs with.*spruce-1/).waitFor();
  await p.route("**/routines/m1/recover",async route=>{
    const id=Number(w.db.prepare("insert into ais(preset,name,url,model,key,ok) values('openrouter','Second Workshop','https://example.invalid/v1','spruce-2','',1)").run().lastInsertRowid);
    w.agentAi(w.agents.byId(agent.id)!,id);
    await route.continue();
  },{times:1});
  const ack=p.waitForResponse(x=>x.url().endsWith("/m1/recover"));
  const run=p.getByRole("button",{name:"Run now",exact:true});
  await run.click();
  assert.equal((await ack).status(),409);
  await p.locator(".person li.open").getByText(/Runs with.*spruce-2/).waitFor();
  assert.match(await p.locator(".routine-miss:visible").innerText(),/routine or AI changed/i);
  await shot("changed");
  assert.equal(starts.length,0);assert.equal(w.queueList().length,0);
  assert.equal(await tablet.input.inputValue(),"Keep tablet text");assert.equal(await input.inputValue(),"Keep phone text");
  assert.equal(writes.length,1);assert.equal(tablet.writes.length,0);
  const retry=p.waitForResponse(x=>x.url().endsWith("/m1/recover"));
  await run.click();assert.equal((await retry).status(),200);
  await p.locator(".person .run-feedback:visible").filter({hasText:"Request accepted"}).waitFor();
  assert.equal(writes.length,2);assert.equal(starts.length,1);
});

for(const [width,mode] of [[390,"intact"],[820,"drop"],[1280,"drop"],[390,"drop"],[820,"cut"]] as const){
  test("manual run response "+mode+" at "+width,opt,async t=>{
    const {p,shot,input,w,agent,f,writes}=await enter(t,width,"UTC");
    const calls=worker(w,agent);
    const text="Draft planting notes every Monday at 9";
    const later="  Leave these seeds for tomorrow  ";
    await input.fill(text);await input.press("Enter");
    const title=p.locator(".person button.w").filter({hasText:"Draft planting notes"});
    await title.waitFor({state:"visible"});await input.fill(later);
    await title.click();
    const btn=p.getByRole("button",{name:"Run now",exact:true});
    await btn.waitFor();
    const path="/v1/agents/orchard/routines/m1/";
    let count=0, reads=0, first=0, closed=false, waited=false;
    f.server.prependListener("request",(req,res)=>{
      if(req.method==="GET"&&req.url?.startsWith(path+"requests/"))reads++;
      if(req.method!=="POST"||!req.url?.startsWith(path))return;
      count++;
      if(count!==1||mode==="intact")return;
      res.end=(()=>{
        first=res.statusCode;
        if(mode==="cut")res.write('{"ok":');
        const begun=Date.now();
        const drop=()=>{
          if((!calls.length||w.agentBusy(agent.id))&&Date.now()-begun<2000){setTimeout(drop,10);return;}
          waited=!!calls.length&&!w.agentBusy(agent.id);
          closed=true;res.destroy();
        };
        setTimeout(drop,80);return res;
      }) as typeof res.end;
    });
    await btn.click();
    await p.waitForFunction(()=>{const node=document.querySelector(".run-feedback");return node && !node.hasAttribute("hidden") && /Request accepted|Run not confirmed/.test(node.textContent??"")});
    for(let i=0;i<180&&(!calls.length||w.agentBusy(agent.id));i++)await new Promise(r=>setTimeout(r,15));
    await shot("manual-"+mode);
    const line=await p.locator(".person .run-feedback").innerText();
    const issued=writes.filter(x=>x.startsWith(path)).length;
    const held=await input.inputValue()===later;
    const wire={width,mode,issued,serverPOST:count,reads,starts:calls.length,first,closed,waited,held,line};
    console.log("WIRERUN",JSON.stringify(wire));
    assert.equal(issued,1);assert.ok(held);
    if(mode!=="intact"){assert.ok(closed);assert.ok(waited);assert.equal(first,200)}
    assert.equal(calls.length,1);
    assert.match(line,/Request accepted/);
    assert.doesNotMatch(line,/completed|finished/i);
    assert.ok(writes[1]?.startsWith(path+"requests/"));
    assert.ok(reads<=1);
    if(mode==="cut")assert.equal(reads,1);
    if(mode==="intact")assert.equal(reads,0);
  });
}
test("manual run on a server without a revision never uses the plain run endpoint",opt,async t=>{
  const {p,shot,w,agent,input,writes}=await enter(t,390,"UTC");
  const calls=worker(w,agent);
  w.routines.add(agent,{task:"Draft a second label",schedule:"daily 10:30",timezone:"UTC"});
  await p.route("**/v1/agents/orchard?*",async route=>{
    const response=await route.fetch(),json=await response.json();
    for(const row of json.routines)delete row.manual;
    return route.fulfill({response,json});
  });
  await p.evaluate(()=>document.dispatchEvent(new Event("visibilitychange")));
  await p.locator(".person button.w").filter({hasText:"Draft a second label"}).click();
  await input.fill("  Save my idea  ");
  await p.getByText(/update your server to run this routine safely/i).waitFor();
  assert.ok(await p.getByRole("button",{name:"Run now",exact:true}).isDisabled());
  await shot("manual-legacy");
  assert.deepEqual(writes,[]);assert.equal(calls.length,0);
  assert.equal(await input.inputValue(),"  Save my idea  ");
});
test("manual run checks the exact receipt, holds uncertainty on collapse and never posts twice",opt,async t=>{
  const {p,shot,w,agent,input,writes}=await enter(t,820,"UTC");
  const calls=worker(w,agent);
  await input.fill("Draft labels every Monday at 9");await input.press("Enter");
  const label=p.locator(".person button.w").filter({hasText:"Draft labels"});
  await label.waitFor();await input.fill("  Leave the other tray  ");await label.click();
  let writesSeen=0,readsSeen=0;
  await p.route("**/routines/m1/requests/*",async route=>{
    const r=await route.fetch(),json=await r.json();
    if(route.request().method()==="POST"){writesSeen++;json.ref="different-tap";}
    else {readsSeen++;json.revision="0".repeat(64)}
    return route.fulfill({response:r,json});
  });
  const button=p.getByRole("button",{name:"Run now",exact:true});
  await button.click();await p.getByText(/Run not confirmed/).waitFor();
  await label.click();await label.click();
  await p.getByText(/Run not confirmed/).waitFor();
  assert.ok(await button.isDisabled());
  assert.equal(await p.getByText(/Request accepted/).count(),0);
  assert.equal(await input.inputValue(),"  Leave the other tray  ");
  assert.equal(writesSeen,1);assert.equal(readsSeen,1);
  assert.equal(writes.length,2);assert.equal(calls.length,1);
  await shot("manual-uncertain");
});
test("a deliberate later Run now gets a different reference and keeps the later draft",opt,async t=>{
  const {p,w,agent,input,writes}=await enter(t,1280,"UTC");
  const calls=worker(w,agent);
  await input.fill("Draft labels every Monday at 9");await input.press("Enter");
  const label=p.locator(".person button.w").filter({hasText:"Draft labels"});
  await label.waitFor();await input.fill("  Keep new text  ");await label.click();
  for(let n=1;n<=2;n++){
    const ack=p.waitForResponse(r=>r.request().method()==="POST"&&r.url().includes("/routines/m1/requests/"));
    await p.getByRole("button",{name:"Run now",exact:true}).click();
    const response=await ack;
    assert.equal(response.status(),200);assert.equal((await response.json()).duplicate,false);
    await p.getByText(/Request accepted/).waitFor();
    for(let i=0;i<180&&w.agentBusy(agent.id);i++)await new Promise(r=>setTimeout(r,15));
    assert.equal(calls.length,n);assert.equal(await input.inputValue(),"  Keep new text  ");
  }
  assert.equal(writes.length,3);assert.notEqual(writes[1],writes[2]);
});

async function editorActions(form:import("playwright-core").Locator) {
  const geometry=await form.evaluate(el=>{
    const panel=el.closest(".page")!.getBoundingClientRect();
    const top=Math.max(panel.top,0),bottom=Math.min(panel.bottom,innerHeight);
    return [...el.querySelectorAll("[role=alert],button")].map(node=>{
      const box=node.getBoundingClientRect();
      return {top,bottom,y:box.y,end:box.bottom,inside:box.top>=top-1 && box.bottom<=bottom+1 &&
        box.left>=0 && box.right<=innerWidth+1 && node.contains(document.elementFromPoint(box.x+box.width/2,box.y+box.height/2))};
    });
  });
  console.log("BOUNDS",engine.name(),JSON.stringify(geometry));
  assert.equal(geometry.length,3);
  assert.ok(geometry.every(g=>g.inside));
}

async function editGarden(t:TestContext,width:number) {
  const d=await enter(t,width,"America/Los_Angeles"), {p,input}=d;
  const patches:string[]=[], endpoint="/v1/agents/orchard/routines/m1";
  p.on("request",r=>{if(r.method()==="PATCH"&&new URL(r.url()).pathname===endpoint) patches.push(r.method())});
  await input.fill("Draft planting notes every Monday at 9");
  await input.press("Enter");
  const line=p.locator(".person button.w").filter({hasText:"Draft planting notes"});
  await line.click();
  const other="  Compare herbs every Tuesday at noon  ";
  await input.fill(other);
  const row=p.locator(".person li.open");
  await row.getByRole("button",{name:"Change",exact:true}).click();
  const form=row.locator("form.entry"), name=form.getByLabel("Name",{exact:true}), task=form.getByLabel("What it does"),
    at=form.getByLabel("At",{exact:true}), days=form.getByLabel("Which days");
  const save=form.getByRole("button",{name:"Save",exact:true});
  const after=async()=>{
    assert.equal(await input.inputValue(),other);
    assert.equal(d.writes.length,1);
    assert.equal(d.w.agents.messages(d.agent.id).length,0);assert.equal(d.w.queueList().length,0);
    assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
    const current=d.w.routines.get(d.agent,"m1");
    assert.equal(current.timezone,"America/Los_Angeles");
    return current;
  };
  const ack=()=>p.waitForResponse(r=>r.request().method()==="PATCH"&&new URL(r.url()).pathname===endpoint);
  await name.waitFor();
  return {...d,form,name,task,at,days,save,patches,after,ack,endpoint,row};
}

test("routine edit keeps a cleared time empty until the owner supplies one",opt,async t=>{
  const {p,form,at,days,save,patches,after,ack,shot}=await editGarden(t,390);
  assert.equal((await at.inputValue()).slice(0,5),"09:00");
  await days.selectOption("weekdays");await at.fill("");
  await save.click();
  await p.waitForFunction(()=>!document.querySelector(".person li.open form.entry") ||
    !!document.querySelector(".person li.open form.entry [role=alert]:not([hidden])"));
  await shot("cleared");await editorActions(form);
  const before=await after();
  console.log("CLEARED",engine.name(),before.schedule,patches.length,await form.isVisible());
  assert.equal(before.schedule,"weekly mon 09:00");assert.deepEqual(patches,[]);
  assert.equal(await at.inputValue(),"");assert.equal(await days.inputValue(),"weekdays");
  assert.match(await form.getByRole("alert").innerText(),/time/i);
  await at.fill("16:37");
  const saved=ack();await save.click();assert.equal((await saved).status(),200);await form.waitFor({state:"hidden"});
  assert.equal((await after()).schedule,"weekdays 16:37");assert.equal(patches.length,1);
});

test("routine edit preserves exact draft after a real refusal and saves only a deliberate correction",opt,async t=>{
  const {name,task,days,at,save,form,patches,after,ack,shot}=await editGarden(t,820);
  const title="  Basil review  ", text="  Review basil prices\nnever mind.  ";
  await name.fill(title);await task.fill(text);await days.selectOption("weekly wed");await at.fill("17:20");
  const refused=ack();await save.click();assert.equal((await refused).status(),400);
  const before=await after();await shot("refused");
  console.log("REFUSED",engine.name(),before.schedule,patches.length,await form.isVisible());
  assert.equal(before.schedule,"weekly mon 09:00");assert.equal(before.task,"Draft planting notes");
  assert.ok(await form.isVisible());
  await form.getByRole("alert").waitFor();await shot("held");
  assert.match(await form.getByRole("alert").innerText(),/held/i);
  assert.equal(await name.inputValue(),title);assert.equal(await task.inputValue(),text);
  assert.equal(await days.inputValue(),"weekly wed");assert.equal((await at.inputValue()).slice(0,5),"17:20");
  await task.fill("Compare basil prices");
  const sent=ack();await save.click();assert.equal((await sent).status(),200);
  await form.waitFor({state:"hidden"});
  const final=await after();
  assert.deepEqual([final.title,final.task,final.schedule],["Basil review","Compare basil prices","weekly wed 17:20"]);
  assert.equal(patches.length,2);
});

test("routine edit shows overlong and blank fields without silently trimming or rewriting the schedule",opt,async t=>{
  const {p,form,name,task,at,days,save,patches,after,ack,shot}=await editGarden(t,1280);
  for (const [field,words,expected] of [
    [name,"c".repeat(61),/60/],[name,"   ",/name/i],[task,"t".repeat(2001),/2,?000/],[task,"  ",/does|task/i]
  ] as const){
    const had=await field.inputValue();
    await field.fill(words);await save.click();
    await p.waitForFunction(()=>!document.querySelector(".person li.open form.entry") ||
      !!document.querySelector(".person li.open form.entry [role=alert]:not([hidden])"));
    assert.ok(await form.isVisible());
    assert.match(await form.getByRole("alert").innerText(),expected);
    assert.equal(await field.inputValue(),words);assert.deepEqual(patches,[]);
    if(words.length===61)await shot("long-name");
    await field.fill(had);
  }
  assert.equal((await after()).schedule,"weekly mon 09:00");
  await at.fill("");await days.selectOption("every 2h");
  assert.ok(!await at.isVisible());
  const saved=ack();await save.click();assert.equal((await saved).status(),200);await form.waitFor({state:"hidden"});
  assert.equal((await after()).schedule,"every 2h");assert.equal(patches.length,1);
});

test("routine edit checks a lost save reply without another write or losing the draft",opt,async t=>{
  const {p,form,task,name,save,after,patches,endpoint,shot}=await editGarden(t,390);
  const words="  Compare mint prices  ";
  await task.fill(words);await name.fill("Mint");
  let stored!:()=>void,release!:()=>void;
  const landed=new Promise<void>(r=>stored=r),gate=new Promise<void>(r=>release=r);
  await p.route("**"+endpoint,async route=>{
    if(route.request().method()!=="PATCH")return route.continue();
    const response=await route.fetch();assert.equal(response.status(),200);stored();
    await gate;await route.abort("failed");
  });
  await save.click();await landed;
  const waiting=await form.isVisible();
  if(waiting)await form.evaluate(el=>el.dispatchEvent(new Event("submit",{bubbles:true,cancelable:true})));
  release();
  console.log("LOST",engine.name(),waiting,(await after()).task);
  assert.ok(waiting);
  const check=form.getByRole("button",{name:"Check saved version"});
  await check.waitFor();await shot("unknown");await editorActions(form);
  assert.match(await form.getByRole("alert").innerText(),/confirm|saved/i);
  assert.equal(await task.inputValue(),words);assert.equal(patches.length,1);
  const read=p.waitForResponse(r=>r.request().method()==="GET"&&new URL(r.url()).pathname===endpoint);
  await check.click();assert.equal((await read).status(),200);
  await form.waitFor({state:"hidden"});
  assert.equal((await after()).task,"Compare mint prices");
  assert.equal(patches.length,1);
});

test("routine edit respects notification-only events and their separate task limit",opt,async t=>{
  const {f,b,w,agent}=await enter(t,390);
  w.makeAgent({name:"Garden",role:"Write summaries."});
  const rule=w.whens.add({title:"Garden review",on:{kind:"agent",agent:"Garden"},agent:agent.slug,then:"",once:false});
  const {p,shot}=await enter(t,820,"Europe/Paris",{b,f});
  const line=p.locator(".person button.w").filter({hasText:"Garden review"});
  await line.click();
  const item=p.locator(".person li.open");
  await item.getByRole("button",{name:"Change",exact:true}).click();
  const edit=item.locator("form.entry"),name=edit.getByLabel("Name",{exact:true}),task=edit.getByLabel("What it does");
  const save=edit.getByRole("button",{name:"Save",exact:true});
  const patches:string[]=[];
  p.on("request",r=>{if(r.method()==="PATCH")patches.push(r.method())});
  assert.equal(await task.inputValue(),"");assert.equal(await edit.getByLabel("Which days").count(),0);
  await name.fill("Garden update");
  await task.fill("x".repeat(1001));await save.click();
  assert.match(await edit.getByRole("alert").innerText(),/1,000/);assert.deepEqual(patches,[]);
  await shot("event");
  await task.fill("");await save.click();
  await edit.waitFor({state:"hidden"});
  const stored=w.whens.get(rule.id)!;
  assert.equal(stored.spec.title,"Garden update");
  assert.equal(stored.spec.then,"");assert.equal(stored.on,true);
  assert.equal(w.queueList().length,0);assert.deepEqual(patches,["PATCH"]);
});

test("routine edit keeps a mismatched acknowledgement unresolved and does not replay on check",opt,async t=>{
  const {p,form,name,endpoint,save,after,patches,shot}=await editGarden(t,390);
  const before=await after();
  await p.route("**"+endpoint,route=>route.request().method()==="PATCH"?
    route.fulfill({json:{routine:{...before,id:"t93",title:"Basil"}}}):route.continue());
  await name.fill("Basil");await save.click();
  const check=form.getByRole("button",{name:"Check saved version"});
  await check.waitFor();await check.click();
  await form.getByRole("alert").filter({hasText:"matched"}).waitFor();
  await shot("mismatch");await editorActions(form);
  assert.equal((await after()).title,before.title);assert.equal(await name.inputValue(),"Basil");
  assert.equal(patches.length,1);
  await form.getByRole("button",{name:"Close",exact:true}).click();
  assert.equal(await form.count(),0);assert.equal(patches.length,1);
});

test("routine revision keeps a newer phone save when a tablet submits an earlier draft",opt,async t=>{
  const phone=await editGarden(t,390);
  const tab=await enter(t,820,"America/New_York",phone);
  const {p,input,shot}=tab;
  const path=phone.endpoint;
  const changes:string[]=[];
  p.on("request",r=>{if(r.method()==="PATCH")changes.push(new URL(r.url()).pathname)});
  await p.locator(".person button.w").filter({hasText:"Draft planting notes"}).click();
  const row=p.locator(".person li.open");
  const open=()=>row.getByRole("button",{name:"Change",exact:true}).click();
  await open();
  const form=row.locator("form.entry");
  const task=form.getByLabel("What it does"), title=form.getByLabel("Name",{exact:true});
  assert.equal(await task.inputValue(),"Draft planting notes");
  assert.match(await form.innerText(),/Los Angeles/);
  const proposed="  Soil checklist  ", other="  Check the north beds every day at noon  ";
  await input.fill(other);await title.fill(proposed);
  const ack=()=>p.waitForResponse(r=>r.request().method()==="PATCH"&&new URL(r.url()).pathname===path);
  const submit=()=>form.getByRole("button",{name:"Save",exact:true}).click();
  const words="Review the three greenhouse trays";
  await phone.task.fill(words);await phone.days.selectOption("weekly fri");await phone.at.fill("15:45");
  const stored=phone.ack();await phone.save.click();assert.equal((await stored).status(),200);
  await phone.form.waitFor({state:"hidden"});
  const first=await phone.after();assert.equal(first.task,words);assert.equal(first.schedule,"weekly fri 15:45");
  await p.evaluate(()=>document.dispatchEvent(new Event("visibilitychange")));
  assert.equal(await title.inputValue(),proposed);
  const stale=ack();await submit();const status=(await stale).status();
  const current=await phone.after();
  console.log("COMPETING",engine.name(),status,JSON.stringify({phone:first.task,left:current.task,schedule:current.schedule}));
  assert.equal(status,409);assert.deepEqual(current,first);
  const alert=form.getByRole("alert");await alert.waitFor();
  await shot("conflict");
  assert.match(await alert.innerText(),/changed|newer/i);
  assert.equal(await title.inputValue(),proposed);assert.equal(await task.inputValue(),"Draft planting notes");
  assert.equal(await input.inputValue(),other);
  assert.deepEqual(changes,[path]);
  await form.getByRole("button",{name:"Cancel",exact:true}).click();
  await row.getByText(words,{exact:true}).waitFor();await open();assert.equal(await task.inputValue(),words);
  await title.fill(proposed);
  const confirmed=ack();await submit();assert.equal((await confirmed).status(),200);
  await form.waitFor({state:"hidden"});
  const final=await phone.after();assert.equal(final.title,proposed.trim());assert.equal(final.task,words);
  assert.equal(final.schedule,first.schedule);assert.equal(final.next,first.next);assert.equal(final.on,true);
  assert.deepEqual(changes,[path,path]);assert.equal(phone.patches.length,1);
  assert.equal(await input.inputValue(),other);
  await shot("reviewed");
});

test("routine revision holds an edit without a supporting server and keeps the unsent text",opt,async t=>{
  const primary=await editGarden(t,390);
  const {p,shot}=await enter(t,390,"America/Los_Angeles",primary,true);
  const edits:string[]=[];
  p.on("request",r=>{if(r.method()==="PATCH")edits.push(r.method())});
  await p.locator(".person button.w").filter({hasText:"Draft planting notes"}).click();
  const row=p.locator(".person li.open");
  await row.getByRole("button",{name:"Change",exact:true}).click();
  const form=row.locator("form.entry"),task=form.getByLabel("What it does");
  await task.fill("  Hold the draft  ");
  await form.getByRole("button",{name:"Save",exact:true}).click();
  await p.waitForFunction(()=>!document.querySelector(".person li.open form.entry")||
    !!document.querySelector(".person li.open form.entry [role=alert]:not([hidden])"));
  const kept=await primary.after();
  console.log("OLDER",engine.name(),edits.length,kept.task);
  assert.deepEqual(edits,[]);assert.equal(kept.task,"Draft planting notes");
  assert.equal(await task.inputValue(),"  Hold the draft  ");await shot("older-edit");
  assert.match(await form.getByRole("alert").innerText(),/update the server/i);
});

test("routine handoff edit refuses a loop while keeping the original notification and unsent words",opt,async t=>{
  const {f,b,w,agent}=await enter(t,390);
  const seed=w.makeAgent({name:"Seed",role:"Compare the seed counts."});
  const check=w.makeAgent({name:"Check",role:"Review the list."});
  const one=w.whens.add({title:"Seed count",on:{kind:"agent",agent:agent.slug},agent:seed.slug,then:"Count new trays",once:false});
  w.whens.add({title:"Check list",on:{kind:"agent",agent:seed.slug},agent:check.slug,then:"Review the list",once:false});
  const last=w.whens.add({title:"Review ready",on:{kind:"agent",agent:check.slug},agent:agent.slug,then:"",once:false});
  const {p,shot,input}=await enter(t,390,"America/Los_Angeles",{b,f});
  await p.locator(".person button.w").filter({hasText:"Review ready"}).click();
  const row=p.locator(".person li.open");
  await row.getByRole("button",{name:"Change",exact:true}).click();
  const form=row.locator("form.entry"),task=form.getByLabel("What it does");
  const words="  Update the tray list  ",other="  Price the pots every Friday at 10  ";
  await input.fill(other);await task.fill(words);
  const save=form.getByRole("button",{name:"Save",exact:true});
  const ack=()=>p.waitForResponse(r=>r.request().method()==="PATCH"&&new URL(r.url()).pathname.endsWith("/routines/w"+last.id));
  const response=ack();await save.click();const status=(await response).status();
  const stored=w.whens.get(last.id)!;
  const recipients:string[]=[];
  // Inject completion events and capture the proposed handoffs. No worker.
  w.tellAgent=next=>{recipients.push(next.slug)};
  for(const source of [agent,seed,check])w.whens.agent(source.slug,"Two trays checked.");
  console.log("HANDOFF",engine.name(),status,JSON.stringify({saved:!!stored.spec.then,recipients}));
  assert.equal(status,400);
  assert.deepEqual(stored,last);
  assert.deepEqual(recipients,[seed.slug,check.slug]);
  await form.getByRole("alert").waitFor();await shot("loop");
  assert.match(await form.getByRole("alert").innerText(),/loop/i);
  assert.equal(await task.inputValue(),words);assert.equal(await input.inputValue(),other);
  await editorActions(form);
  assert.equal(w.agents.messages(agent.id).length,0);assert.equal(w.queueList().length,0);
  // Once the old return edge is off, reopening and saving is legitimate.
  w.whens.set(one.id,false);
  await form.getByRole("button",{name:"Cancel",exact:true}).click();
  // Firing also changed last and the edit revision. Reopen only once the
  // panel has actually rendered the new occurrence, or 409 is correct.
  await row.getByText(/Previous time/).waitFor({state:"visible"});
  await row.getByRole("button",{name:"Change",exact:true}).click();
  await task.fill(words);
  const sent=ack();await save.click();assert.equal((await sent).status(),200);
  await form.waitFor({state:"hidden"});assert.equal(w.whens.get(last.id)!.spec.then,words.trim());
  w.whens.agent(check.slug,"The second report is ready.");
  assert.deepEqual(recipients,[seed.slug,check.slug,agent.slug]);
  assert.equal(await input.inputValue(),other);await shot("linked");
});

for(const width of [390,820,1280]){
  test("one-time routine stays scheduled in Automations until removal is confirmed at "+width,opt,async t=>{
    const {p,w,shot,agent}=await enter(t,width,"America/Los_Angeles");
    const title="Check the north trays",another="Review the tray labels";
    const at=Date.now()+5400_000;
    w.routines.add(agent,{task:"Review each week",schedule:"weekly thu 11:00"});
    w.runAgentAt(agent,at,another);w.runAgentAt(agent,at+60000,title);
    const saved=w.routines.list(agent),timer=saved.find(r=>r.task===title)!;
    const path="/v1/agents/orchard/routines/"+timer.id;
    const writes:string[]=[];
    p.on("request",r=>{if(new URL(r.url()).pathname.includes("/routines/")&&r.method()!=="GET")writes.push(r.method())});
    await p.getByRole("button",{name:"Close the details",exact:true}).click();
    if(!await p.locator(".things").isVisible())await p.locator(".head .back").click();
    await p.locator(".things").click();
    await p.locator('.page .line:has-text("Automations")').click();
    const open=p.getByRole("button",{name:new RegExp(title)}).last();
    await open.waitFor();await open.scrollIntoViewIfNeeded();await shot("once");
    const toggle=p.getByRole("switch",{name:title+": on",exact:true});
    assert.equal(await p.getByRole("switch",{name:"Review each week: on",exact:true}).count(),1);
    const exposed=await toggle.count();
    let status=0;
    if(exposed){
      const response=p.waitForResponse(r=>new URL(r.url()).pathname===path&&r.request().method()==="POST");
      await toggle.click();status=(await response).status();
    }
    console.log("PAUSE",engine.name(),width,JSON.stringify({exposed,status,writes,left:w.onceOf(agent.id).length}));
    assert.deepEqual(w.routines.list(agent),saved);
    assert.equal(exposed,0);assert.deepEqual(writes,[]);
    await open.click();
    const selected=p.locator(".person li.open").filter({hasText:title});
    const remove=selected.getByRole("button",{name:"Remove",exact:true});
    await remove.waitFor();
    await remove.scrollIntoViewIfNeeded();
    assert.equal(await selected.getByRole("switch").count(),0);
    const warn=p.getByRole("alertdialog",{name:/Remove.*north trays/i});
    await remove.click();await warn.waitFor();await shot("confirm");
    const keep=warn.getByRole("button",{name:"Keep it",exact:true});
    const confirm=warn.getByRole("button",{name:"Remove task",exact:true});
    for(const b of [keep,confirm]){
      assert.ok(await b.evaluate(el=>{
        const r=el.getBoundingClientRect();
        return r.top>=0&&r.bottom<=innerHeight&&r.left>=0&&r.right<=innerWidth&&
          el.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2));
      }));
    }
    await keep.click();assert.deepEqual(writes,[]);assert.deepEqual(w.routines.list(agent),saved);
    await remove.click();
    const ack=p.waitForResponse(r=>new URL(r.url()).pathname===path&&r.request().method()==="DELETE");
    await confirm.click();assert.equal((await ack).status(),200);
    await selected.waitFor({state:"hidden"});
    assert.deepEqual(writes,["DELETE"]);
    assert.deepEqual(w.routines.list(agent),saved.filter(r=>r.id!==timer.id));
    assert.deepEqual(w.onceOf(agent.id),[at]);
    assert.equal(w.queueList().length,0);assert.equal(w.agents.messages(agent.id).length,0);
    assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
    await shot("kept-others");
  });
}

test("one-time routine uses device time, a whole-row target and a safe default on repeated Enter",opt,async t=>{
  const {p,w,agent,shot}=await enter(t,390,"America/Los_Angeles");
  const title="Count seed packets",at=new Date(Date.now()+3*86400_000);
  at.setUTCHours(19,41,0,0);w.runAgentAt(agent,+at,title);
  const saved=w.routines.list(agent),writes:string[]=[];
  p.on("request",r=>{if(new URL(r.url()).pathname.includes("/routines/")&&r.method()!=="GET")writes.push(r.method())});
  await p.getByRole("button",{name:"Close the details",exact:true}).click();
  if(!await p.locator(".things").isVisible())await p.locator(".head .back").click();
  await p.locator(".things").click();
  await p.locator('.page .line:has-text("Automations")').click();
  const open=p.getByRole("button",{name:new RegExp(title)}).last();
  await open.waitFor();
  const time=await p.evaluate(t=>new Intl.DateTimeFormat(undefined,{hour:"numeric",minute:"2-digit"}).format(t),+at);
  const board=await open.innerText();
  const empty=await p.getByText(/Nothing runs by itself yet/).count();
  const tap=await open.evaluate(b=>{
    const r=b.closest("li")!.querySelector("svg")!.getBoundingClientRect();
    return {x:r.x+r.width/2,y:r.y+r.height/2};
  });
  const whole=await open.evaluate((b,pt)=>b.contains(document.elementFromPoint(pt.x,pt.y)),tap);
  if(whole)await p.touchscreen.tap(tap.x,tap.y);else await open.click();
  const selected=p.locator(".person li.open").filter({hasText:title});
  const remove=selected.getByRole("button",{name:"Remove",exact:true});
  await remove.waitFor();
  const detail=await selected.getByRole("button",{name:new RegExp(title)}).innerText();
  await remove.press("Enter");await p.getByRole("alertdialog").waitFor();
  const focused=await p.evaluate(()=>document.activeElement?.textContent);
  console.log("ENTER",JSON.stringify({time,board,detail,whole,empty,focused}));
  await shot("keyboard");
  await p.keyboard.press("Enter");await p.getByRole("alertdialog").waitFor({state:"hidden"});
  assert.deepEqual({empty,whole,focused,writes},{empty:0,whole:true,focused:"Keep it",writes:[]});
  assert.deepEqual(w.routines.list(agent),saved);
  for(const label of [board,detail]){
    assert.ok(label.replace(/\s/g,"").includes(time.replace(/\s/g,"")),label);
    assert.match(label,/here/i);
  }
});

test("one-time routine navigation respects the first focus choice before the next frame",opt,async t=>{
  const {p,w,agent}=await enter(t,390,"America/Los_Angeles");
  const title="Label sample boxes";
  w.runAgentAt(agent,Date.now()+3600000,title);
  const saved=w.routines.list(agent);
  await p.getByRole("button",{name:"Close the details",exact:true}).click();
  if(!await p.locator(".things").isVisible())await p.locator(".head .back").click();
  await p.locator(".things").click();
  await p.locator('.page .line:has-text("Automations")').click();
  const open=p.getByRole("button",{name:new RegExp(title)}).last();
  await open.waitFor();
  // Reproduce a keyboard user reaching Remove before the panel's
  // queued reveal, independently of the engine's frame interval.
  await p.evaluate(()=>{
    const watch=new MutationObserver(()=>{
      const remove=document.querySelector<HTMLButtonElement>(".person li.open .fold button.bad");
      if(!remove)return;
      watch.disconnect();remove.focus();
      document.documentElement.dataset.chosen=document.activeElement?.textContent??"none";
      requestAnimationFrame(()=>requestAnimationFrame(()=>{
        document.documentElement.dataset.after=document.activeElement?.textContent??"none";
      }));
    });
    watch.observe(document.body,{childList:true,subtree:true});
  });
  await open.click();
  await p.waitForFunction(()=>document.documentElement.dataset.after!==undefined);
  const observed=await p.evaluate(()=>[document.documentElement.dataset.chosen,document.documentElement.dataset.after]);
  console.log("FOCUS",JSON.stringify(observed));
  assert.deepEqual(observed,["Remove","Remove"]);
  await p.keyboard.press("Enter");await p.getByRole("alertdialog").waitFor();
  await p.keyboard.press("Escape");await p.getByRole("alertdialog").waitFor({state:"hidden"});
  assert.deepEqual(w.routines.list(agent),saved);
});

test("routine removal from a stale tablet cannot erase the phone's new work",opt,async t=>{
  const phone=await editGarden(t,390);
  const {p,input,w,agent,shot}=await enter(t,820,"America/New_York",phone);
  const path=phone.endpoint,origin=new URL(p.url()).origin;
  const get=origin+"/v1/agents/orchard?n=80", stale=await p.request.get(get);
  assert.equal(stale.status(),200);
  let frozen=true;
  await p.route("**/v1/agents/orchard?*",r=>frozen?r.fulfill({response:stale}):r.continue());
  const row=p.locator(".person li.open"),draft="  Tomorrow, compare seed trays  ";
  await p.locator(".person button.w").filter({hasText:"Draft planting notes"}).click();
  await input.fill(draft);
  const writes:string[]=[];
  p.on("request",r=>{if(new URL(r.url()).pathname===path&&r.method()!=="GET"){
    // Keep this tablet stale until the write actually leaves. A refresh before
    // the click should cancel it locally, covered by the open-dialog case.
    writes.push(r.method());frozen=false;
  }});
  const next="Review the greenhouse temperature";
  await phone.task.fill(next);
  const saved=phone.ack();await phone.save.click();assert.equal((await saved).status(),200);
  await phone.form.waitFor({state:"hidden"});
  const keep=await phone.after();
  assert.equal(keep.task,next);
  const response=()=>p.waitForResponse(r=>new URL(r.url()).pathname===path&&r.request().method()!=="GET");
  const remove=row.getByRole("button",{name:"Remove",exact:true});
  const warning=p.getByRole("alertdialog");
  const commit=warning.getByRole("button",{name:"Remove routine",exact:true});
  assert.match(await row.innerText(),/Draft planting notes/);
  await remove.click();
  await warning.waitFor();
  const prompted=await warning.isVisible();
  assert.deepEqual(writes,[]);
  assert.match(await warning.innerText(),/Draft planting notes/);
  assert.equal(await p.evaluate(()=>document.activeElement?.textContent),"Keep it");
  await shot("confirm");
  await p.keyboard.press("Enter");await warning.waitFor({state:"hidden"});
  assert.deepEqual(writes,[]);
  await remove.click();
  await warning.waitFor();
  const result=response();await commit.click();
  const r=await result;
  const current=w.routines.list(agent);
  console.log("REMOVESAVE",engine.name(),JSON.stringify({prompted,status:r.status(),writes,after:current.map(x=>x.task)}));
  assert.deepEqual(current,[keep]);assert.equal(r.status(),409);assert.equal(prompted,true);
  assert.deepEqual(writes,["PATCH"]);assert.equal(await input.inputValue(),draft);
  await p.locator(".note.on").filter({hasText:/changed/i}).waitFor();
  await row.getByText(next,{exact:true}).first().waitFor();
  await shot("retained");
  const now=response();await remove.click();await commit.click();
  const ack=await now;assert.equal(ack.status(),200);
  const j=await ack.json();assert.equal(j.removed,"m1");
  assert.equal(j.revision,ack.request().postDataJSON().remove.revision);
  await row.waitFor({state:"hidden"});
  assert.equal(await input.inputValue(),draft);
  assert.deepEqual(writes,["PATCH","PATCH"]);
  assert.deepEqual(w.routines.list(agent),[]);assert.equal(w.queueList().length,0);
});

test("routine removal stays unconfirmed on lost reply and keeps a replacement using the same alias",opt,async t=>{
  const {p,endpoint,w,agent,form,input,shot}=await editGarden(t,390);
  await form.getByRole("button",{name:"Cancel",exact:true}).click();
  const draft=await input.inputValue();
  const writes:string[]=[];
  await p.route("**"+endpoint,async r=>{
    if(r.request().method()==="GET")return r.continue();
    writes.push(r.request().method());
    const answer=await r.fetch();assert.equal(answer.status(),200);
    assert.deepEqual(w.routines.list(agent),[]);
    const fresh=w.routines.add(agent,{task:"Count seedlings",schedule:"daily 15:30"});
    assert.equal(fresh.id,"m1");
    await r.abort("failed");
  });
  const remove=p.locator(".person li.open").getByRole("button",{name:"Remove",exact:true});
  await remove.click();
  const question=p.getByRole("alertdialog");
  if(await question.isVisible())await question.getByRole("button",{name:"Remove routine"}).click();
  await p.locator(".note.on").waitFor();
  console.log("LOSTREMOVAL",engine.name(),JSON.stringify({writes,note:await p.locator(".note.on").innerText()}));
  assert.match(await p.locator(".note.on").innerText(),/couldn.t confirm|unconfirmed/i);
  await p.locator(".person button.w").filter({hasText:"Count seedlings"}).waitFor();
  await shot("lost-ack");
  assert.equal(await input.inputValue(),draft);
  assert.deepEqual(writes,["PATCH"]);
  assert.deepEqual(w.routines.list(agent).map(r=>r.task),["Count seedlings"]);
  assert.equal(w.queueList().length,0);
});

for(const mode of ["old server","wrong receipt","delayed success"] as const){
  test("routine removal protects a newer draft on "+mode,opt,async t=>{
    const {p,w,agent,input,shot}=await enter(t,390,"UTC");
    const watch="/v1/agents/orchard/routines/m1";
    const changes:string[]=[];
    p.on("request",r=>{if(r.method()!=="GET"&&new URL(r.url()).pathname===watch)changes.push(r.method())});
    if(mode==="old server")await p.route("**/v1/agents/orchard?*",async req=>{
      const response=await req.fetch(), json=await response.json();
      delete json.routineRemove;return req.fulfill({response,json});
    });
    w.routines.add(agent,{task:"Check the south beds",schedule:"daily 12:15",timezone:"UTC"});
    await p.evaluate(()=>document.dispatchEvent(new Event("visibilitychange")));
    await p.locator(".person button.w").filter({hasText:"Check the south beds"}).click();
    const row=p.locator(".person li.open");
    const value="  Write up the other beds  ";await input.fill(value);
    const saved=w.routines.list(agent);
    let release!:()=>void,accepted!:()=>void;
    const hold=new Promise<void>(r=>release=r),first=new Promise<void>(r=>accepted=r);
    if(mode!=="old server")await p.route("**"+watch,async req=>{
      if(req.request().method()==="GET")return req.continue();
      if(mode==="wrong receipt")return req.fulfill({json:{removed:"m1",revision:"0".repeat(64)}});
      const response=await req.fetch();
      assert.equal(response.status(),200);assert.deepEqual(w.routines.list(agent),[]);
      w.routines.add(agent,{task:"Review another plot",schedule:"weekly fri 09:45",timezone:"UTC"});
      accepted();await hold;
      return req.fulfill({response});
    });
    await row.getByRole("button",{name:"Remove",exact:true}).click();
    if(mode==="old server"){
      await p.locator(".note.on").filter({hasText:/update the server/i}).waitFor();
      assert.deepEqual(changes,[]);assert.deepEqual(w.routines.list(agent),saved);
      assert.equal(await p.getByRole("alertdialog").count(),0);
    }else{
      const ack=p.waitForResponse(r=>new URL(r.url()).pathname===watch&&r.request().method()!=="GET");
      await p.getByRole("button",{name:"Remove routine",exact:true}).click();
      if(mode==="wrong receipt"){
        await ack;
        await p.locator(".note.on").filter({hasText:/confirm removal/i}).waitFor();
        assert.deepEqual(w.routines.list(agent),saved);
        await p.locator(".person button.w").filter({hasText:"Check the south beds"}).waitFor();
      }else{
        try{
          await first;
          await p.evaluate(()=>document.dispatchEvent(new Event("visibilitychange")));
          await row.getByText("Review another plot",{exact:true}).first().waitFor();
          await row.getByRole("button",{name:"Change",exact:true}).click();
          await row.getByLabel("What it does").fill("  Keep this proposal  ");
        }finally{release()}
        await ack;
        const read=p.waitForResponse(r=>new URL(r.url()).pathname==="/v1/agents/orchard"&&r.request().method()==="GET");
        await p.evaluate(()=>document.dispatchEvent(new Event("visibilitychange")));await read;
        await p.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r))));
        assert.equal(await row.getByLabel("What it does").inputValue(),"  Keep this proposal  ");
        assert.equal(w.routines.get(agent,"m1").task,"Review another plot");
      }
      assert.deepEqual(changes,["PATCH"]);
    }
    console.log("REMOVEACK",engine.name(),JSON.stringify({mode,changes,count:w.routines.list(agent).length}));
    await shot("remove-"+mode.replace(" ","-"));
    assert.equal(await input.inputValue(),value);
    assert.equal(w.queueList().length,0);assert.equal(w.agents.messages(agent.id).length,0);
  });
}

test("routine removal reports a refresh while the confirmation is still open",opt,async t=>{
  const {p,w,agent,input,shot,form,endpoint}=await editGarden(t,390);
  await form.getByRole("button",{name:"Cancel",exact:true}).click();
  const draft=await input.inputValue(),writes:string[]=[];
  p.on("request",r=>{if(r.method()!=="GET"&&new URL(r.url()).pathname===endpoint)writes.push(r.method())});
  const row=p.locator(".person li.open");
  await row.getByRole("button",{name:"Remove",exact:true}).click();
  const question=p.getByRole("alertdialog");
  await question.waitFor();
  const next="Draft a different list";
  w.routines.change(agent,"m1",{task:next});
  await p.evaluate(()=>document.dispatchEvent(new Event("visibilitychange")));
  await row.getByText(next,{exact:true}).first().waitFor();
  const open=await question.isVisible();
  if(open)await question.getByRole("button",{name:"Remove routine",exact:true}).click();
  await shot("latest");
  const shown=await p.locator(".note.on").allTextContents();
  console.log("CHANGED",engine.name(),JSON.stringify({open,shown,writes,kept:w.routines.get(agent,"m1").task===next}));
  assert.deepEqual(writes,[]);
  assert.equal(w.routines.get(agent,"m1").task,next);
  assert.equal(await input.inputValue(),draft);
  assert.match(shown.join(" "),/changed/i);
});

async function switchView(t:TestContext,location:"agent"|"automations",width:number,old=false) {
 const fixture=await enter(t,width,"America/Los_Angeles");
 const {p,input,w,agent}=fixture;
 if(old)await p.route("**/v1/**",async route=>{
   const u=new URL(route.request().url());
   if(route.request().method()!=="GET"||!["/v1/flows","/v1/agents/orchard"].includes(u.pathname))return route.fallback();
   const response=await route.fetch(),json=await response.json();
   delete json.routineSwitch;
   for(const row of json.others??[])delete row.switch;
   return route.fulfill({response,json});
 });
 await input.fill("Compare basil prices every Friday at 9");await input.press("Enter");
 const control=p.getByRole("switch",{name:"Compare basil prices: on",exact:true});
 await control.waitFor();
 const draft=location==="agent"?input:p.locator(".page.flows textarea, .page .flowmake textarea").first();
 if(location==="automations"){
   await p.getByRole("button",{name:"Close the details",exact:true}).click();
   if(!await p.locator(".things").isVisible())await p.locator(".head .back").click();
   await p.locator(".things").click();
   await p.locator('.page .line:has-text("Automations")').click();
   await p.locator(".page").filter({hasText:"Set up earlier"}).getByRole("switch",{name:"Compare basil prices: on",exact:true}).waitFor();
 }
 const words="  Keep the mint notes for tomorrow.  ";
 await draft.fill(words);
 const path="/v1/agents/orchard/routines/m1";
 const updates:string[]=[];
 p.on("request",req=>{if(new URL(req.url()).pathname===path&&req.method()!=="GET")updates.push(req.method())});
 const initial=w.routines.get(agent,"m1");
 assert.equal(initial.on,true);assert.equal(await control.isChecked(),true);
 return {...fixture,control,path,updates,draft,words,initial};
}
for(const [location,width] of [["agent",390],["automations",820]] as const){
 test("a delayed switch cannot pause a replacement / "+location,opt,async t=>{
  const {p,w,agent,path,draft,words,updates,control,shot,f}=await switchView(t,location,width);
  let release!:()=>void,arrived!:()=>void;
  const sent=new Promise<void>(r=>arrived=r),barrier=new Promise<void>(r=>release=r);
  t.after(()=>release());
  await p.route("**"+path,async route=>{arrived();await barrier;await route.continue()});
  const reply=p.waitForResponse(r=>new URL(r.url()).pathname===path);
  await control.click();
  await sent;
  const pending=await control.evaluate((el:any)=>({checked:el.checked,disabled:el.disabled}));
  await shot(location+"-pending");
  // A different paired owner has just replaced the saved clock.
  const other=w.doors.make("Other tablet");
  const {COOKIE}=await import("../src/brain/doors.ts");
  const origin="http://127.0.0.1:"+f.port;
  const headers={cookie:COOKIE+"="+other.key,origin,"sec-fetch-site":"same-origin","content-type":"application/json"};
  const view=await fetch(origin+"/v1/agents/orchard",{headers}).then(r=>r.json() as Promise<any>);
  const update={edit:{revision:view.routines[0].edit,to:view.chat.to,fields:{title:"Orchard delivery",task:"Compare apple sizes",schedule:"weekly wed 15:10"}}};
  const b=await fetch(origin+path,{headers,method:"PATCH",body:JSON.stringify(update)});
  assert.equal(b.status,200);
  const next=w.routines.get(agent,"m1");assert.equal(next.task,update.edit.fields.task);
  release();
  const r=await reply,stored=w.routines.get(agent,"m1");
  console.log("DELAYEDSWITCH",JSON.stringify({location,width,pending,updates,status:r.status(),on:stored.on,draft:await draft.inputValue()===words,started:f.starts()}));
  assert.deepEqual(stored,next,"a stale switch changed the new schedule");
  assert.equal(r.status(),409);
  assert.deepEqual(pending,{checked:true,disabled:true});
  assert.equal(updates.length,1);
  assert.equal(await draft.inputValue(),words);
  const latest=p.getByRole("switch",{name:"Orchard delivery: on",exact:true});
  await latest.waitFor();assert.equal(await latest.isChecked(),true);
  assert.equal(await draft.inputValue(),words);
  await shot(location+"-changed");
 });
 test("a legacy view cannot offer an unsafe schedule switch / "+location,opt,async t=>{
  const {control,updates,initial,w,agent,words,draft,shot}=await switchView(t,location,width,true);
  const disabled=await control.isDisabled();
  console.log("OLDSWITCH",JSON.stringify({location,width,disabled}));
  assert.ok(disabled);assert.deepEqual(w.routines.get(agent,"m1"),initial);
  assert.equal(await draft.inputValue(),words);assert.deepEqual(updates,[]);
  await shot(location+"-legacy");
 });
}

for(const [location,width,lost] of [["agent",390,"before"],["automations",820,"receipt"],["agent",1280,"after"]] as const){
  test("switch recovery never replays a write / "+location+" "+lost,opt,async t=>{
    const {p,w,agent,path,draft,words,updates,control,shot,initial}=await switchView(t,location,width);
    const refreshPath=location==="agent"?"/v1/agents/orchard":"/v1/flows";
    let arrived=false;
    await p.route("**"+path,async route=>{
      arrived=true;
      if(lost==="before")return route.abort();
      const saved=await route.fetch();
      assert.equal(saved.status(),200);
      if(lost==="after")return route.abort();
      // A well formed but unrelated receipt is not proof.
      const data=await saved.json();
      data.changed={...data.changed,id:"m5"};
      await route.fulfill({response:saved,json:data});
    },{times:1});
    const actualRead=p.waitForResponse(r=>arrived&&r.request().method()==="GET"&&new URL(r.url()).pathname===refreshPath);
    await control.click();
    const read=await actualRead;
    assert.equal(read.status(),200);
    const restored=await read.json();
    const serverState=location==="agent"?restored.routines.find((row:any)=>row.id==="m1"):
      restored.others.find((row:any)=>row.key==="orchard:m1");
    assert.equal(serverState.on,lost==="before");
    await p.getByText(/Couldn’t confirm the switch/).first().waitFor();
    await p.waitForFunction(on=>{
      const input=document.querySelector<HTMLInputElement>('[role="switch"][aria-label="Compare basil prices: on"]');
      return input?.checked===on && !input.disabled;
    },lost==="before");
    assert.deepEqual(updates,["PATCH"]);
    assert.equal(await draft.inputValue(),words);
    const stored=w.routines.get(agent,"m1");
    assert.equal(stored.on,lost==="before");
    assert.equal(stored.task,initial.task);
    await shot("lost-"+lost);
    // The next write is strictly a new, deliberate switch with a current revision.
    const second=p.waitForResponse(r=>new URL(r.url()).pathname===path);
    await control.click();assert.equal((await second).status(),200);
    assert.deepEqual(updates,["PATCH","PATCH"]);
    assert.equal(w.routines.get(agent,"m1").on,!stored.on);
    assert.equal(await draft.inputValue(),words);
    console.log("SWITCHREADBACK",JSON.stringify({location,width,lost,saved:stored.on,after:w.routines.get(agent,"m1").on,writes:updates.length}));
  });
}

test("an identical later read unlocks the last verified switch after a refused pause",opt,async t=>{
  const {p,w,agent,path,draft,words,updates,control,shot,initial}=await switchView(t,"agent",390);
  let active=false,reads=0;
  const latch=()=>{
    let release!:()=>void;
    const promise=new Promise<void>(resolve=>release=resolve);
    return {promise,release};
  };
  const first=latch(),second=latch(),allowFirst=latch(),allowSecond=latch();
  t.after(()=>{allowFirst.release();allowSecond.release()});
  await p.route("**/v1/agents/orchard?*",async route=>{
    if(!active)return route.continue();
    const read=++reads;
    const response=await route.fetch();
    if(read===1){
      first.release();
      await allowFirst.promise;
    }else{
      second.release();
      await allowSecond.promise;
    }
    await route.fulfill({response});
  });
  // An unrelated refresh can start while the pause is still in flight.
  // Only hold recovery reads after the browser sees the failed write.
  p.on("requestfailed",request=>{
    if(request.method()==="PATCH" && new URL(request.url()).pathname===path)active=true;
  });
  await p.route("**"+path,route=>route.abort());
  await control.click();
  await first.promise;
  // A simultaneous progress event starts a second authoritative read.
  // The superseded HTTP response must not be used for an early unlock.
  w.emit({type:"agents"});
  await second.promise;
  allowFirst.release();
  await p.waitForFunction(()=>{
    const input=document.querySelector<HTMLInputElement>('[role="switch"][aria-label="Compare basil prices: on"]');
    return input && !input.hasAttribute("aria-busy");
  });
  const whileHeld=await control.isDisabled();
  assert.ok(whileHeld);
  const done=p.waitForResponse(r=>r.request().method()==="GET"&&new URL(r.url()).pathname==="/v1/agents/orchard");
  allowSecond.release();
  const r=await done;await r.finished();
  await p.waitForFunction(()=>{
    const input=document.querySelector<HTMLInputElement>('[role="switch"][aria-label="Compare basil prices: on"]');
    return input?.checked && !input.disabled;
  }).catch(async e=>{
    console.log("STUCKSWITCH",JSON.stringify({reads,writes:updates.length,whileHeld,enabled:await control.isEnabled().catch(()=>null)}));
    await shot("refused-stuck").catch(()=>{});
    throw e;
  });
  console.log("REJOINED",JSON.stringify({reads,whileHeld,writes:updates.length,enabled:await control.isEnabled()}));
  assert.deepEqual(updates,["PATCH"]);
  assert.deepEqual(w.routines.get(agent,"m1"),initial);
  assert.equal(await draft.inputValue(),words);
  await shot("refused-fresh");
});

for(const [width,event,mode] of [[820,false,"live"],[1280,true,"live"],[820,false,"reconnect"],[1280,true,"foreground"]] as const)
test("another paired Automations page sees pause without refreshing / "+width+" "+mode,opt,async t=>{
 const phone=await enter(t,390,"America/Los_Angeles");
 const {w,agent}=phone;
 let id:string,title:string;
 if(event){
   w.makeAgent({name:"Scout",role:"Prepare planting dates"});
   const row=w.whens.add({title:"Review dates",on:{kind:"agent",agent:"Scout"},agent:agent.slug,then:"Compare calendar days",once:false});
   id="w"+row.id;title=row.spec.title;
 }else{
   const row=w.routines.add(agent,{task:"Count lettuce",schedule:"daily 14:00",timezone:"America/Los_Angeles"});
   id=row.id;title=row.title;
 }
 const path="/v1/agents/orchard/routines/"+id;
 w.emit({type:"agents"});
 const control={name:title+": on",exact:true};
 const onPhone=phone.p.getByRole("switch",control);
 await onPhone.waitFor();
 const gap:Gap|undefined=mode==="live"?undefined:{dropped:0,opened:0};
 const {p,shot}=await enter(t,width,"America/New_York",phone,false,gap);
 await p.getByRole("button",{name:"Close the details",exact:true}).click();
 if(!await p.locator(".things").isVisible())await p.locator(".head .back").click();
 await p.locator(".things").click();
 await p.locator('.page .line:has-text("Automations")').click();
 const onOther=p.locator(".page").filter({hasText:"Set up earlier"}).getByRole("switch",control);
 await onOther.waitFor();
 assert.equal(await onOther.isChecked(),true);
 const editor=p.locator(".page .flowmake textarea").first();
 const draft="  Compare notes before deciding.  ";
 await editor.fill(draft);
 const label=onOther.locator("..").locator(".w");
 const zoneBefore=await label.innerText();
 const counts={writes:0,remote:0,refresh:0};
 p.on("request",r=>{
   if(new URL(r.url()).pathname==="/v1/flows"&&r.method()==="GET")counts.refresh++;
   if(r.method()!=="GET")counts.remote++;
 });
 phone.p.on("request",r=>{if(new URL(r.url()).pathname===path&&r.method()==="PATCH")counts.writes++});
 const focusAt=await editor.evaluate((el:HTMLTextAreaElement)=>el.selectionStart);
 const before=Date.now();
 const receipt=phone.p.waitForResponse(r=>new URL(r.url()).pathname===path);
 await onPhone.click();
 const response=await receipt;
 assert.equal(response.status(),200);
 assert.equal((await response.json()).changed.id,id);
 assert.equal(w.routines.get(agent,id).on,false);
 if(gap) {
   // Simulate losing the notification while away. Never change server state in this probe.
   for(let i=0;i<50&&!gap.dropped;i++)await p.waitForTimeout(20);
   assert.equal(gap.dropped,1);assert.equal(gap.opened,1);
   assert.equal(await onOther.isChecked(),true);
   if(mode==="reconnect")await gap.disconnect!();
   else await p.evaluate(()=>document.dispatchEvent(new Event("visibilitychange")));
 }
 const updated=await p.waitForFunction(name=>{
   const input=Array.from(document.querySelectorAll<HTMLInputElement>('.page [role="switch"]')).find(x=>x.getAttribute("aria-label")===name);
   return !!input&&!input.checked;
 },control.name,{timeout:4000}).then(()=>true,()=>false);
 const ms=Date.now()-before;
 const zoneAfter=await label.innerText();
 console.log("REMOTEPAUSE",JSON.stringify({width,event,mode,gap,updated,zoneBefore,zoneAfter,ms,server:w.routines.get(agent,id).on,checked:await onOther.isChecked(),counts,draft:await editor.inputValue()===draft}));
 await shot(mode+"-remote");
 if(gap)assert.equal(gap.opened,mode==="reconnect"?2:1);
 assert.equal(counts.remote,0);
 assert.equal(counts.writes,1);
 assert.equal(await editor.inputValue(),draft);
 assert.equal(updated,true);
 assert.equal(counts.refresh,1);
 assert.equal(await editor.evaluate((el:HTMLTextAreaElement)=>el===document.activeElement&&el.selectionStart===el.selectionEnd&&el.selectionStart),focusAt);
 assert.equal(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
 if(event) {
    assert.doesNotMatch(zoneBefore+zoneAfter,/server time|Los Angeles|Next:/);
 }else{
    assert.match(zoneBefore,/Every day at 2 PM.*Los Angeles time[\s\S]*Next:.*5:00 PM here/);
    assert.match(zoneAfter,/Every day at 2 PM.*Los Angeles time/);
    assert.doesNotMatch(zoneAfter,/Next:/);
 }
 // Resuming from the second device must not change the model or the clock.
 const saved=w.routines.get(agent,id);
 const model=w.agentModelView(agent).binding;
 await phone.p.waitForFunction(name=>{
   const input=Array.from(document.querySelectorAll<HTMLInputElement>('.person [role="switch"]')).find(x=>x.getAttribute("aria-label")===name);
   return input && !input.checked && !input.disabled;
 },control.name);
 const resume=p.waitForResponse(r=>new URL(r.url()).pathname===path&&r.request().method()==="PATCH");
 await onOther.click();
 assert.equal((await resume).status(),200);
 await phone.p.waitForFunction(name=>{
   const input=Array.from(document.querySelectorAll<HTMLInputElement>('.person [role="switch"]')).find(x=>x.getAttribute("aria-label")===name);
   return input && input.checked && !input.disabled;
 },control.name);
 const current=w.routines.get(agent,id);
 assert.equal(current.on,true);
 assert.equal(w.agentModelView(agent).binding,model);
 assert.equal(current.timezone,saved.timezone);
 assert.equal(current.task,saved.task);
 assert.equal(await editor.inputValue(),draft);
 await p.waitForFunction(name=>{
   const input=Array.from(document.querySelectorAll<HTMLInputElement>('.page [role="switch"]')).find(x=>x.getAttribute("aria-label")===name);
   return input && input.checked && !input.disabled;
 },control.name);
 // Observe through both the 150ms debounce and next idle opportunity.
 await p.waitForTimeout(450);
 assert.equal(counts.writes,1);assert.equal(counts.remote,1);
 console.log("RESUMEREADS",JSON.stringify({width,event,mode,reads:counts.refresh,remote:counts.remote}));
 assert.equal(counts.refresh,2);
 assert.equal(w.queueList().length,0);
 assert.equal(w.agents.messages(agent.id).length,0);
 await shot(mode+"-resumed");
});

test("an Orchard routine added by phone keeps its clock after a tablet chat edit and undo",opt,async t=>{
  const phone=await enter(t,390,"America/Los_Angeles");
  const {w,agent,b,f}=phone;
  await phone.input.fill("Draft field notes every day at 8");
  await phone.input.press("Enter");
  const title=phone.p.locator(".person button.w").filter({hasText:"Draft field notes"});
  await title.waitFor();
  const primary=()=>w.routines.get(agent,"m1");
  assert.equal(primary().timezone,"America/Los_Angeles");
  const p=await b.newPage({timezoneId:"America/New_York",locale:"en-US",viewport:{width:820,height:900},hasTouch:true,reducedMotion:"reduce"});
  p.setDefaultTimeout(7000);
  const errors:string[]=[],sent:string[]=[];
  p.on("pageerror",e=>errors.push(e.message));
  p.on("request",r=>{
    if(new URL(r.url()).pathname==="/v1/say"&&r.method()==="POST")sent.push(r.postDataJSON().tz);
  });
  await p.goto("http://127.0.0.1:"+f.port+"/app");
  await p.getByText("I set up this server myself").click();
  await p.getByPlaceholder("Key of your server").fill("test-local-audit");
  await p.getByRole("button",{name:"Come in"}).click();
  await p.waitForSelector(".desk");
  const entry=p.locator(".field textarea");
  if(!await entry.isVisible())await p.locator(".side .wingman").click();
  async function ask(text:string,pattern:RegExp) {
    await entry.fill(text);
    await p.locator(".composer").getByRole("button",{name:"Send",exact:true}).click();
    const reply=p.getByText(pattern).first();
    await reply.waitFor({state:"visible"});
    return reply.innerText();
  }
  const draft="  Check the other orchards next month  ";
  await phone.input.fill(draft);
  const initial=primary();
  const hours=await ask("when does Orchard run again",/Orchard runs every day/);
  assert.deepEqual(primary(),initial);
  const weekdays=await ask("make it run only on weekdays",/Orchard now runs every weekday/);
  const edited=primary();
  await phone.p.getByText(/Every weekday at 8 AM/).first().waitFor();
  const undo=await ask("undo",/Orchard runs every day.*again\./);
  const restored=primary();
  await phone.p.getByText(/Every day at 8 AM/).first().waitFor();
  console.log("BOTHCLOCKS",JSON.stringify({hours,weekdays,undo,zone:edited.timezone,restored:restored.timezone,sent,draft:await phone.input.inputValue()===draft}));
  if(proof)await p.screenshot({path:join(proof,process.env.PHASE+"-820-chat-clock.png")});
  await phone.shot("after-chat");
  assert.deepEqual(sent,Array(3).fill("America/New_York"));
  assert.equal(await phone.input.inputValue(),draft);
  assert.equal(edited.schedule,"weekdays 08:00");
  assert.equal(edited.timezone,initial.timezone);
  assert.equal(restored.timezone,initial.timezone);
  assert.equal(restored.schedule,"daily 08:00");
  assert.equal(restored.task,initial.task);assert.equal(edited.task,initial.task);
  assert.match(hours,/8 AM Los Angeles time.*11 AM New York time/);
  assert.match(weekdays,/8 AM Los Angeles time/);
  assert.match(undo,/8 AM Los Angeles time/);
  assert.deepEqual(errors,[]);
  assert.equal(w.agents.messages(agent.id).length,0);
  assert.equal(w.routines.list(agent).length,1);
  assert.equal(w.queueList().length,0);
});
