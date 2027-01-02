import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { chromium } from "playwright-core";
import { openDb } from "../src/core/db.ts";
import { startServer } from "../src/brain/server.ts";
import { Wingman } from "../src/brain/wingman.ts";

for (const conflict of [false,true])
test("delayed dispatch stays in the originating room on 1280px browser, "+(conflict?"uncertain":"confirmed refusal"), {timeout:60_000},async t=>{
  const width=1280,height=840;
  process.env.WINGMAN_TOKEN="generated-loopback-only-synthetic-owner";
  const dir=mkdtempSync(join(tmpdir(),"wm-room-"));
  const brain=new Wingman({dataDir:dir,db:openDb(join(dir,"w.db"))});
  const server=startServer(brain,0);
  t.after(()=>{server.closeAllConnections();server.close()});
  await new Promise<void>(resolve=>server.listening ? resolve() : server.once("listening",resolve));
  const origin="http://127.0.0.1:"+(server.address() as AddressInfo).port;
  const a=brain.agents.create({name:"Elite Coder",role:"Review drafts"});
  brain.agents.say(a.id,"agent","I have the design notes.");
  brain.notices.add({kind:"done",agent:a.slug,title:"Elite Coder reviewed a file",still:true});
  brain.notices.add({kind:"done",group:"lab",title:"Lab room finished a survey",still:true});
  brain.notices.add({kind:"done",title:"Your schedule is ready",still:true});
  const browser=await chromium.launch({headless:true,chromiumSandbox:false,executablePath:process.env.WINGMAN_CHROMIUM});
  t.after(()=>browser.close());
  const ctx=await browser.newContext({viewport:{width,height},hasTouch:width<1000, deviceScaleFactor:1,colorScheme:"light"});
  const p=await ctx.newPage();p.setDefaultTimeout(6500);
  const errors:string[]=[], writes:string[]=[];
  p.on("pageerror",e=>errors.push(e.message));
  p.on("request",r=>{if(r.method()==="POST"&&/\/(?:say|chat|attachment|share|confirm|answer)(?:\/|$|\?)/.test(new URL(r.url()).pathname))writes.push(new URL(r.url()).pathname)});
  await p.goto(origin+"/app");
  await p.waitForFunction(()=>/\d{3} \d{3}/.test(document.querySelector(".digits")?.textContent??""));
  await brain.handle("connect my computer "+await p.textContent(".digits"),{source:"voice"});
  await p.waitForSelector(".desk");
  const box=p.locator(".field textarea"), files=p.locator(".files .chip");
  const pick=async(name:string)=>{
    if(!await p.locator(".side").isVisible())await p.locator(".head .back").click();
    await p.locator(".side .who").filter({hasText:name}).first().click();
    await box.waitFor({state:"visible"});
  };
  await p.getByText("Your schedule is ready",{exact:true}).first().waitFor();
  const checks: Record<string,boolean>={};
  const delay = async (path:string, fn:()=>Promise<void>, next:string, status:number) => {
    let release!:()=>void, started!:()=>void;
    const hold=new Promise<void>(res=>release=res), sent=new Promise<void>(res=>started=res);
    await p.route("**/v1/"+path,async r=>{
      started(); await hold;
      await r.fulfill({status,contentType:"application/json",body:JSON.stringify({error:"Synthetic rejection "+status})});
    },{times:1});
    await fn();await sent;
    try {
      await p.locator(".side .who").filter({hasText:next}).first().click();
      checks["canComposeElsewhere"+status]=await box.isVisible();
    } finally { release() }
    await p.locator(".note").filter({hasText:"Synthetic rejection "+status}).waitFor();
  };
  const attach=p.locator('.composer input[type=file]').first();
  await p.evaluate(()=>{
    const win=window as any;
    const decode=win.createImageBitmap;
    win.createImageBitmap=async (...args:any[])=>{
      await new Promise<void>(r=>win.resumeDecode=r);
      win.createImageBitmap=decode;
      return decode.apply(win,args);
    };
  });
  const png=await p.evaluate(()=>document.createElement("canvas").toDataURL().split(",")[1]);
  await attach.setInputFiles({name:"scene.png",mimeType:"image/png",buffer:Buffer.from(png,"base64")});
  await p.waitForFunction(()=>!!(window as any).resumeDecode);
  await pick("Elite Coder");
  await p.evaluate(()=>(window as any).resumeDecode());
  await p.waitForFunction(()=>!(window as any).createImageBitmap.toString().includes("resumeDecode"));
  await p.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r))));
  checks.noLatePictureInAgent=await files.count()===0;
  await pick("Wingman");
  await files.first().waitFor();
  checks.pictureReturned=await files.count()===1;
  await files.first().locator("button").click();
  await pick("Elite Coder");
  const words="  Review the private preview  ";
  await box.fill(words);
  // The paired UI uses /chat. A definitive refusal may restore a draft.
  // An ambiguous 409 may only look up the receipt and preserve a review copy.
  const path="/v1/agents/"+a.slug+"/chat";
  let release!:()=>void;
  const hold=new Promise<void>(r=>release=r);
  const receipts:string[]=[];
  const receiptBase="/v1/agents/"+a.slug+"/deliveries/";
  server.on("request",q=>{ if(q.method==="GET" && q.url?.startsWith(receiptBase)) receipts.push(q.url); });
  // Retiring the last interception just after a synthetic 409 can drop
  // the immediate GET in Chromium. Keep it registered and count all calls.
  let attempts=0;
  await p.route(origin+path,async r=>{
    if (++attempts>1) return r.abort();
    await hold;
    if(conflict)await r.fulfill({status:409,json:{error:"Delivery is unconfirmed."}});
    else await r.continue(); // real server with no eligible worker
  });
  const sent=p.waitForRequest(origin+path), answer=p.waitForResponse(origin+path);
  await box.press("Enter");
  const request=await sent,payload=request.postDataJSON();
  assert.ok(payload.ref);assert.equal(payload.direct,true);assert.equal(payload.text,words.trim());
  const lookup=conflict?p.waitForResponse(origin+"/v1/agents/"+a.slug+"/deliveries/"+payload.ref):null;
  try{
    await pick("Wingman");
    checks.canComposeElsewhere=await box.isVisible();
  }finally{release()}
  const reply=await answer;
  if(lookup){
    assert.equal(reply.status(),409);assert.equal((await (await lookup).json()).kind,"unknown");
  }else{
    assert.equal(reply.status(),200);const result=await reply.json();
    assert.equal(result.kind,"blocked");assert.equal(result.reason,"worker");
    assert.equal(result.ref,payload.ref);
  }
  await p.evaluate(()=>new Promise<void>(r=>requestAnimationFrame(()=>requestAnimationFrame(()=>r()))));
  checks.noAgentErrorInRoot=await box.inputValue()===""&&!await p.locator(".agent-recovery").isVisible();
  assert.equal(brain.agents.messages(a.id).filter(m=>m.who==="owner").length,0);
  assert.equal(brain.queueList().length,0);
  await pick("Elite Coder");
  const recovery=p.locator(".agent-recovery");
  await recovery.getByText(conflict?/delivery unconfirmed/i:/not sent/i).waitFor();
  if(conflict){
    await recovery.getByText("Review message",{exact:true}).click();
    checks.originalSpacing=await recovery.locator("details p").textContent()===words;
    checks.notRearmed=await box.inputValue()===""&&await recovery.getByRole("button",{name:"Restore draft"}).count()===0;
    const receipt=p.waitForResponse(origin+"/v1/agents/"+a.slug+"/deliveries/"+payload.ref);
    await recovery.getByRole("button",{name:"Check delivery"}).click();
    assert.equal((await (await receipt).json()).kind,"unknown");
    await recovery.getByText(/delivery unconfirmed/i).waitFor();
  }else checks.originalSpacing=await box.inputValue()===words;
  await box.fill("");
  await p.click(".who.new");await p.click('button:has-text("New agent")');
  await box.fill("Review sample palettes");
  await delay("agents/make",()=>box.press("Enter"),"Wingman",403);
  checks.noSetupInRoot=await box.inputValue()==="";
  await p.click(".who.new");await p.click('button:has-text("New agent")');
  checks.setupRestored=await box.inputValue()==="Review sample palettes";
  // A receipt already arrived. Failing the separate home refresh must not re-arm creation.
  let accepted=0;
  await p.route("**/v1/agents/make", async r=>{
    accepted++;
    await p.route("**/v1/home", home=>home.fulfill({status:503,json:{error:"Synthetic list outage"}}),{times:1});
    await r.fulfill({status:200,json:{slug:a.slug}});
  });
  await box.fill("Organize draft colors");
  await box.press("Enter");
  await p.locator(".note").filter({hasText:"Synthetic list outage"}).waitFor();
  await box.waitFor({state:"visible"});
  checks.creationWasNotRearmed=accepted===1 && await box.inputValue()==="";
  await pick("Wingman");
  // The unrelated chat must leave this prompt pending through every assertion.
  // Only the fixture may cancel its own question when the test ends.
  const stop = new AbortController();
  const pending = brain.under(stop.signal, () => brain.askConfirm(
    "Send the synthetic preview?", ["Nothing leaves this test."], false, undefined, ["send"]));
  t.after(async () => {
    stop.abort();
    assert.equal(await pending, "stopped");
    assert.equal(brain.pendingApprovals().length, 0);
  });
  await p.waitForSelector(".ask .later");
  await box.fill("What time is it?");
  await box.press("Enter");
  await p.locator(".talk .said").first().waitFor();
  checks.approvalStillPending=brain.pendingApprovals().length===1;
  checks.onlyOneMainSend=writes.filter(x=>x==="/v1/say").length===1;
  checks.onlyOneAgentAttempt=writes.filter(x=>x===path).length===1&&!writes.some(x=>x.endsWith("/say")&&x.includes("/agents/"));
  checks.noApprovalOrUpload=!writes.some(x=>/share|attachment|answer|confirm/.test(x));
  console.log("event checks",JSON.stringify(checks),JSON.stringify(writes));
  assert.equal(attempts,1);
  const scoped=receiptBase+payload.ref;
  assert.deepEqual(receipts,conflict?[scoped,scoped]:[]);
  assert.deepEqual(errors,[]);
  assert.deepEqual(Object.entries(checks).filter(([,ok])=>!ok).map(([k])=>k),[]);
});
