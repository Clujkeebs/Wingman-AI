import {test,type TestContext} from "node:test";
import assert from "node:assert/strict";
import {join} from "node:path";
import {chromium,webkit} from "playwright-core";
import {Browsers} from "../src/hands/browser.ts";
import {kvGet,kvSet} from "../src/core/db.ts";
import {local} from "./audit-rig.ts";
const wk=process.env.WINGMAN_TEST_WEBKIT,engine=wk?webkit:chromium;
const opt={skip:!wk&&!Browsers.here?"No local browser":false,timeout:65000};
const ask="Which herb should the label name?",original="Draft a label for the garden";
const draft="  Compare the second tray tomorrow  ";
const result="Label ready for review.";
const post=/\/v1\/agents\/orchard\/(say|chat)$/;
async function make(t:TestContext,width=390,free=false){
  const f=await local(),w=f.w;
  const a=w.makeAgent({name:"Orchard",role:"Help with planting notes"});
  const id=Number(w.db.prepare("insert into ais(preset,name,url,model,key,ok) values('openrouter','Workshop','https://example.invalid/v1','spruce-1','',1)").run().lastInsertRowid);
  w.agentAi(a,id);
  let network=0;const inputs:string[]=[];
  w.ais.fetcher=async()=>{network++;throw Error("No provider")};
  w.runAgent=async (_w:any,_a:any,o:any)=>{
    inputs.push(o.first);
    o.onAnswer(inputs.length===1?"QUESTION: "+ask+(free?"":"\nOPTIONS: Mint | Thyme"):result);
    return {text:"",sessionId:"fixture",tokensIn:1,tokensOut:1,costUsd:0,ms:1,ok:true,rateLimited:false,model:"fixture",acted:false};
  };
  const b=await engine.launch({headless:true,executablePath:wk||process.env.WINGMAN_CHROMIUM});
  const p=await b.newPage({viewport:{width,height:width===390?844:900},reducedMotion:"reduce",hasTouch:width<1000});
  p.setDefaultTimeout(5500);
  const writes:any[]=[],errors:string[]=[],dismissals:string[]=[];
  p.on("pageerror",e=>errors.push(e.message));
  p.on("request",r=>{
    if(r.method()==="POST"&&post.test(r.url()))writes.push({path:new URL(r.url()).pathname,...r.postDataJSON()});
    if(r.url().includes("/notices/")&&r.method()==="POST")dismissals.push(new URL(r.url()).pathname);
  });
  t.after(async()=>{await b.close();await f.close();assert.equal(network,0);assert.deepEqual(errors,[])});
  await p.goto("http://127.0.0.1:"+f.port+"/app");
  await p.getByText("I set up this server myself").click();
  await p.getByPlaceholder("Key of your server").fill("test-local-audit");
  await p.getByRole("button",{name:"Come in"}).click();await p.waitForSelector(".desk");
  const who=p.locator('.who:has-text("Orchard")').first();
  if(!await who.isVisible()&&await p.locator(".head .back").isVisible())await p.locator(".head .back").click();
  await who.click();
  await p.locator(".head").getByText(/spruce-1/).waitFor();
  const field=p.locator(".field textarea");
  await field.fill(original);await field.press("Enter");
  const key="agent:options:"+a.id,current=()=>JSON.parse(kvGet(w.db,key)||"null");
  for(let i=0;i<150&&(!current()?.id||w.agents.byId(a.id)?.status!=="waiting");i++)await new Promise(r=>setTimeout(r,20));
  const question=current();
  assert.ok(question?.id);assert.equal(question.q,ask);assert.equal(inputs.length,1);
  const shot=async(name:string)=>{if(process.env.PROOF_DIR)await p.screenshot({path:join(process.env.PROOF_DIR,process.env.PHASE+"-"+width+"-"+name+".png")})};
  const block=p.getByRole("region",{name:"Orchard asks"});
  const rows=()=>w.agents.messages(a.id).filter(row=>row.who==="owner").map(row=>row.text);
  return {server:f.server,w,a,p,field,writes,dismissals,inputs,shot,key,current,question,block,rows,id};
}
test("a choice in the agent conversation names its question and preserves an unrelated draft",opt,async t=>{
  const {p,field,writes,dismissals,inputs,shot,current,question,block,rows}=await make(t);
  await block.waitFor();await field.fill(draft);
  assert.match(await p.locator(".head").innerText(),/spruce-1/);
  await shot("choice");
  const reply=p.waitForResponse(r=>r.request().method()==="POST"&&post.test(r.url()));
  await block.getByRole("button",{name:"Thyme",exact:true}).click();
  const response=await reply;
  console.log({path:writes[1]?.path,linked:writes[1]?.question===question.id,status:response.status(),earlyDismissals:dismissals.length});
  assert.equal(writes[1]?.question,question.id);assert.equal(writes[1]?.intent,"answer");
  assert.ok(writes[1]?.ref);assert.equal(writes[1]?.text,"Thyme");
  await p.locator(".said").filter({hasText:result}).waitFor();
  assert.equal(current(),null);assert.equal(inputs.length,2);
  assert.deepEqual(rows(),[original,"Thyme"]);assert.equal(await field.inputValue(),draft);
  assert.equal(await block.count(),0);assert.equal(writes.length,2);
  assert.equal(dismissals.length,0);
  await shot("answered");
});
test("an open question without choices can be answered intentionally from the same input",opt,async t=>{
  const {p,field,writes,inputs,shot,current,question,block,rows}=await make(t,820,true);
  await p.waitForFunction(()=>document.body.innerText.includes("Which herb should the label name?"));
  await shot("free");
  await block.waitFor();
  const send=block.getByRole("button",{name:"Send answer",exact:true});
  await field.fill("Thyme");
  await field.press("Enter");
  await p.getByText(/answer the open question first/i).waitFor();
  assert.equal(await field.inputValue(),"Thyme");assert.equal(current().id,question.id);
  assert.deepEqual(rows(),[original]);assert.equal(inputs.length,1);
  await send.click();await p.locator(".said").filter({hasText:result}).waitFor();
  assert.equal(writes[2]?.question,question.id);assert.equal(writes[2]?.intent,"answer");
  assert.deepEqual(rows(),[original,"Thyme"]);assert.equal(await field.inputValue(),"");assert.equal(inputs.length,2);
  assert.equal(await p.locator(".field textarea").count(),1);
});
test("an old choice cannot answer a new question with identical wording",opt,async t=>{
  const {server,w,p,field,writes,inputs,shot,key,current,question,block,rows}=await make(t,1280);
  await block.waitFor();await field.fill(draft);
  // The displayed question is still the original when tapped. Change the
  // revision at server ingress, not on a race against a scheduled refresh.
  server.prependListener("request",req=>{
    if(req.method==="POST"&&post.test(req.url??""))
      kvSet(w.db,key,JSON.stringify({...question,id:"later-revision"}));
  });
  const sent=p.waitForResponse(r=>r.request().method()==="POST"&&post.test(r.url()));
  await block.getByRole("button",{name:"Mint",exact:true}).click();const reply=await sent,status=reply.status();
  const body=await reply.json();
  assert.equal(body.kind,"blocked");assert.equal(body.reason,"revision");
  assert.equal(writes.length,2);assert.equal(writes[1].question,question.id);
  console.log({status,oldLinked:writes[1]?.question===question.id,current:current()?.id==="later-revision",ownerRows:rows().length,starts:inputs.length});
  assert.equal(current()?.id,"later-revision");
  assert.equal(inputs.length,1);assert.deepEqual(rows(),[original]);assert.equal(await field.inputValue(),draft);
  await p.getByText(/question changed/i).waitFor();await shot("stale");
});

for(const when of ["dispatched","refreshed"] as const)
test(when==="dispatched" ? "a missing worker keeps the same question, text and unsubmitted file available" :
  "a refreshed disconnected worker refuses the choice without losing the file",opt,async t=>{
  const {server,w,id,p,field,block,question,current,writes,rows,inputs,dismissals,shot}=await make(t);
  await block.waitFor();await field.fill(draft);
  const uploads:string[]=[];
  p.on("request",r=>{if(r.url().includes("/v1/share"))uploads.push(new URL(r.url()).pathname)});
  await p.locator(".composer input[type=file][multiple]").setInputFiles({name:"plot.txt",mimeType:"text/plain",buffer:Buffer.from("New planting plan")});
  const chip=p.getByRole("button",{name:"Leave out plot.txt"});await chip.waitFor();
  // A live model update can replace the choice during a tap. Exercise each
  // side of that boundary deliberately, without relying on refresh timing.
  if(when==="dispatched") {
    server.prependListener("request",req=>{
      if(req.method==="POST"&&post.test(req.url??""))w.ais.mark(w.ais.get(id)!,"Unavailable");
    });
  } else {
    w.ais.mark(w.ais.get(id)!,"Unavailable");
    await p.evaluate(()=>document.dispatchEvent(new Event("visibilitychange")));
    await p.getByText(/Model changed. No agent model connected/).waitFor();
  }
  const response=p.waitForResponse(r=>post.test(r.url()));
  await block.getByRole("button",{name:"Thyme"}).click();
  const receipt=await (await response).json();
  assert.equal(receipt.kind,"blocked");
  assert.equal(receipt.reason,when==="dispatched"?"selection":"worker");
  await p.locator(".agent-recovery").getByText(/not sent/i).waitFor();
  await shot(when==="dispatched"?"blocked-choice":"blocked-refreshed");
  assert.deepEqual(current(),question);assert.equal(writes.length,2);
  assert.deepEqual(rows(),[original]);assert.equal(inputs.length,1);
  assert.equal(await field.inputValue(),draft);assert.ok(await chip.isVisible());assert.ok(await block.isVisible());
  assert.equal(dismissals.length,0);assert.deepEqual(uploads,[]);
});
for(const transport of ["lost","truncated"] as const)
test(transport==="lost" ? "a lost answer acknowledgment needs one read and no retry at 380 by 480" :
  "a truncated answer over the real socket needs one read and no retry at 380 by 480",opt,async t=>{
  const {server,p,field,writes,inputs,shot,current,block,rows}=await make(t);
  await block.waitFor();await field.fill(draft);
  await p.setViewportSize({width:380,height:480});
  const button=block.getByRole("button",{name:"Thyme"});await button.scrollIntoViewIfNeeded();
  const geometry=await p.evaluate(()=>[...document.querySelectorAll<HTMLElement>(".ask h2, .ask .options button, .field textarea")].map(node=>{
    const r=node.getBoundingClientRect(),{x,y,width,height}=r;
    const hit=node.contains(document.elementFromPoint(x+width/2,y+height/2));
    return {x,y,width,height,hit};
  }));
  console.log({geometry});await shot(transport==="lost"?"compact":"compact-truncated");
  assert.equal(geometry.length,4);
  for(const g of geometry){assert.ok(g.hit&&g.x>=0&&g.y>=0&&g.x+g.width<=380&&g.y+g.height<=480)}
  for(const g of geometry.slice(1,3))assert.ok(g.height>=44&&g.width>=44);
  assert.equal(await p.getByText(ask,{exact:true}).count(),1);
  const reads:string[]=[];
  p.on("request",r=>{if(r.url().includes("/deliveries/"))reads.push(new URL(r.url()).pathname)});
  let onWire=0, receiptReads=0, committed=0, dropped=0;
  server.prependListener("request",(req,res)=>{
    if(req.method==="GET"&&req.url?.includes("/deliveries/"))receiptReads++;
    if(req.method!=="POST"||!post.test(req.url??""))return;
    onWire++;
    if(transport==="truncated"&&onWire===1) {
      // The real handler has committed the answer when it writes its response.
      // Send headers and an incomplete body so the browser cannot parse a receipt.
      res.end=(()=>{
        committed=res.statusCode;dropped++;
        res.write('{"kind":');
        setTimeout(()=>res.destroy(),0);
        return res;
      }) as typeof res.end;
    }
  });
  // Keep interception active for the page lifetime. Expiring the last
  // handler during the failed POST can also stall the immediate receipt GET.
  // Only drop the first response. A second POST must reach the wire and fail the counts.
  if(transport==="lost")await p.route(post,async route=>{
    if(dropped)return route.continue();
    const r=await route.fetch();committed=r.status();assert.equal(committed,200);
    dropped++;await route.abort("failed");
  });
  const read=p.waitForResponse(r=>r.url().includes("/deliveries/"));
  await button.click();
  try { assert.equal((await read).status(),200); }
  finally { console.log("answer transport",{transport,committed,dropped,onWire,receiptReads}); }
  assert.equal(committed,200);assert.equal(dropped,1);
  await p.locator(".said").filter({hasText:result}).waitFor();
  await p.locator(".agent-recovery").waitFor({state:"hidden"});
  assert.deepEqual(reads,["/v1/agents/orchard/deliveries/"+writes[1].ref]);
  assert.equal(onWire,1);assert.equal(receiptReads,1);
  assert.deepEqual(rows(),[original,"Thyme"]);assert.equal(inputs.length,2);
  assert.equal(await field.inputValue(),draft);assert.equal(writes.length,2);assert.equal(current(),null);
});
test("successful deliberate choice after worker recovery clears only its previous refusal",opt,async t=>{
  const {w,id,p,field,block,question,current,writes,rows,inputs,shot}=await make(t);
  await block.waitFor();await field.fill(draft);
  w.ais.mark(w.ais.get(id)!,"Unavailable");
  await p.evaluate(()=>document.dispatchEvent(new Event("visibilitychange")));
  await p.getByText(/Model changed. No agent model connected/).waitFor();
  await block.getByRole("button",{name:"Thyme"}).click();
  await p.locator(".agent-recovery").getByText(/not sent/i).waitFor();
  await p.getByText(/Model changed. No agent model connected/).waitFor();
  assert.equal(current().id,question.id);assert.equal(inputs.length,1);
  w.ais.mark(w.ais.get(id)!,"");w.emit({type:"agents"});
  await p.evaluate(()=>document.dispatchEvent(new Event("visibilitychange")));
  await p.getByText(/Model changed. No agent model connected/).waitFor({state:"hidden"});
  assert.equal(inputs.length,1);assert.equal(writes.length,2);
  await block.getByRole("button",{name:"Thyme"}).click();
  await p.locator(".said").filter({hasText:result}).waitFor();
  assert.equal(current(),null);assert.deepEqual(rows(),[original,"Thyme"]);assert.equal(inputs.length,2);
  assert.equal(await field.inputValue(),draft);
  await shot("resumed");
  assert.equal(await p.locator(".agent-recovery").isVisible(),false);
});

// The live room can replace an identical-looking choice between the user
// seeing it and activating it. Exercise the DOM replacement, including a
// pointer already down on the old control. No timer chooses the revision.
for(const [width,phase] of [[390,"before tap"],[820,"while pressed"],[1280,"before tap"]] as const)
test("same prompt with a new identity "+phase+" at "+width,opt,async t=>{
  const {w,p,field,block,writes,inputs,key,current,rows,question,shot,dismissals}=await make(t,width);
  await block.waitFor();await field.fill(draft);
  const mint=block.getByRole("button",{name:"Mint",exact:true});
  const old=await mint.elementHandle();
  const choose=async(id:string)=>{
    kvSet(w.db,key,JSON.stringify({...question,id}));
    const refreshed=p.waitForResponse(async r=>r.request().method()==="GET"&&r.url().includes("/orchard?n=")&&
      (await r.json().catch(()=>null))?.asks?.id===id);
    await p.evaluate(()=>document.dispatchEvent(new Event("visibilitychange")));
    assert.equal((await (await refreshed).json()).asks.id,id);
  };
  if(phase==="while pressed"){
    await mint.scrollIntoViewIfNeeded();const box=await mint.boundingBox();assert.ok(box);
    await p.mouse.move(box.x+box.width/2,box.y+box.height/2);await p.mouse.down();
    assert.equal(await old.evaluate(b=>b.matches(":active")),true);
  }
  await choose("second-revision");
  await p.waitForFunction(b=>!b.isConnected,old);
  if(phase==="while pressed"){
    await p.mouse.up();
    await p.evaluate(()=>new Promise<void>(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve()))));
    assert.equal(writes.length,1,"releasing the original pointer must not submit the replacement");
  }
  const firstAction=block.getByRole("button",{name:/^(Mint|Review new question)$/});
  await firstAction.waitFor();
  await shot("replacement-"+width);
  const label=await firstAction.innerText();
  if(width===390)await firstAction.tap();else await firstAction.click();
  await p.evaluate(()=>new Promise<void>(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve()))));
  console.log("REVISION",JSON.stringify({phase,width,label,writes:writes.length,linked:writes[1]?.question==="second-revision",starts:inputs.length,rows:rows().length}));
  assert.equal(writes.length,1);
  assert.equal(label,"Review new question");
  assert.equal(current()?.id,"second-revision");assert.equal(inputs.length,1);assert.deepEqual(rows(),[original]);
  assert.equal(await field.inputValue(),draft);assert.equal(dismissals.length,0);
  await mint.waitFor();
  assert.equal(await p.locator(".field textarea").count(),1);
  const accepted=p.waitForResponse(r=>r.request().method()==="POST"&&post.test(r.url()));
  await block.getByRole("button",{name:"Thyme",exact:true}).click();
  assert.equal((await accepted).status(),200);
  await p.locator(".said").filter({hasText:result}).waitFor();
  assert.equal(writes.length,2);assert.equal(writes[1].question,"second-revision");
  assert.equal(writes[1].text,"Thyme");assert.equal(current(),null);
  assert.deepEqual(rows(),[original,"Thyme"]);assert.equal(inputs.length,2);
  assert.equal(await field.inputValue(),draft);assert.equal(dismissals.length,0);
});
test("a repeated keyboard activation reviews a replacement without choosing or submitting the draft",opt,async t=>{
  const {w,p,field,block,writes,inputs,key,current,rows,question,shot}=await make(t,1280);
  await block.waitFor();await field.fill(draft);
  const mint=block.getByRole("button",{name:"Mint",exact:true});
  const review=block.getByRole("button",{name:"Review new question",exact:true});
  const update=async(id:string,text=question.q)=>{
    kvSet(w.db,key,JSON.stringify({...question,id,q:text}));
    const read=p.waitForResponse(async r=>r.request().method()==="GET"&&r.url().includes("/orchard?n=")&&
      (await r.json().catch(()=>null))?.asks?.id===id);
    await p.evaluate(()=>document.dispatchEvent(new Event("visibilitychange")));
    await read;
  };
  await update(question.id);
  await mint.waitFor();
  assert.equal(await review.count(),0);
  await update("other","Which herb will grow this season?");
  await block.getByText("Which herb will grow this season?",{exact:true}).waitFor();
  assert.equal(await review.count(),0);
  await update("again","Which herb will grow this season?");
  await review.waitFor();await review.focus();
  await p.keyboard.down("Enter");await p.keyboard.down("Enter");await p.keyboard.up("Enter");
  await mint.waitFor();
  assert.equal(await block.locator("h2").evaluate(x=>document.activeElement===x),true);
  assert.equal(writes.length,1);assert.equal(current()?.id,"again");assert.equal(inputs.length,1);
  assert.deepEqual(rows(),[original]);assert.equal(await field.inputValue(),draft);
  // An unchanged read must not re-arm the same prompt. A third revision does.
  await update("again","Which herb will grow this season?");
  await mint.waitFor();assert.equal(await review.count(),0);
  await update("third","Which herb will grow this season?");
  await review.waitFor();
  assert.equal(await mint.count(),0);assert.equal(writes.length,1);assert.equal(inputs.length,1);
  await shot("third");
});
