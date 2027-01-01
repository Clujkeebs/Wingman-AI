import { test } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { join } from "node:path";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { chromium, type Page } from "playwright-core";
import { Browsers } from "../src/hands/browser.ts";
import { local } from "./audit-rig.ts";

const panel=(p:Page)=>p.locator(".room .task-page");
const button=(p:Page,name:string)=>panel(p).getByRole("button",{name,exact:true});
async function tasks(p:Page){
  if(!await p.locator(".side").isVisible())await p.locator(".head .back").click();
  await p.getByRole("button",{name:"Tasks",exact:true}).click();
  await panel(p).waitFor();
}
async function screen(p:Page,name:string){
  await p.evaluate(()=>document.fonts.ready);
  const geometry=await panel(p).evaluate(el=>({
    overflow:el.scrollWidth-el.clientWidth,
    small:[...el.querySelectorAll("button")].filter(b=>b.offsetHeight && b.offsetHeight<44).length,
    moving:el.getAnimations({subtree:true}).length
  }));
  assert.ok(geometry.overflow<=1);assert.equal(geometry.small,0);
  if(p.viewportSize()!.width<1000)assert.equal(geometry.moving,0);
  if(process.env.PROOF_DIR)await p.screenshot({path:join(process.env.PROOF_DIR,name+".png")});
}
async function until(pred:()=>boolean){
  for(let n=0;n<400;n++){if(pred())return;await new Promise(r=>setTimeout(r,15))}
  assert.fail("Expected a work ledger transition");
}
test("paired task controls: confirm one stop, reopen unstarted job, lose reply, recover once on another browser",
 {skip:Browsers.here?false:"no local browser",timeout:110_000},async t=>{
  const f=await local(), browser=await chromium.launch({headless:true,chromiumSandbox:false,executablePath:process.env.WINGMAN_CHROMIUM});
  const start=(host:typeof f)=>"http://127.0.0.1:"+host.port+"/app";
  const errors:string[]=[], writes:string[]=[],calls:string[]=[], resumed:string[]=[];
  const unblock=new Map<string,()=>void>();
  let again:typeof f|undefined;
  const outgoing:Promise<any>[]=[];
  t.after(async()=>{
    f.w.work.cancelAll();again?.w.work.cancelAll();
    for(const release of unblock.values())release();
    await Promise.allSettled(outgoing);await browser.close();await f.close();await again?.close();
  });
  async function pair(width:number,height:number){
    const context=await browser.newContext({viewport:{width,height},reducedMotion:width<1000?"reduce":"no-preference",
      hasTouch:width<1000,colorScheme:width===820?"dark":"light"});
    const p=await context.newPage();p.setDefaultTimeout(10000);
    p.on("pageerror",e=>errors.push(e.message));p.on("request",r=>{
      if(r.method()==="POST" && /\/v1\/(task-controls|work|say|confirm|tasks)/.test(r.url()))writes.push(new URL(r.url()).pathname);
    });
    await p.goto(start(f));
    await p.waitForFunction(()=>/\d{3} \d{3}/.test(document.querySelector(".digits")?.textContent??""));
    await f.w.handle("connect my computer "+await p.textContent(".digits"),{source:"voice"});
    await p.waitForSelector(".desk");
    return p;
  }
  const phone=await pair(390,844),tablet=await pair(820,1024),desktop=await pair(1280,840);
  const w=f.w as any;
  w.runLane=async()=>{
    const ref=w.work.current?.ref??"casual", signal=w.stopSignal;
    calls.push(ref);
    if(ref!=="casual")await new Promise<void>(resolve=>{unblock.set(ref,resolve);signal.addEventListener("abort",()=>resolve(),{once:true})});
    return {ok:!signal.aborted,say:signal.aborted?"Stopped.":"Independent reply",tokens:0,model:"fixture"};
  };
  const make=(text:string)=>({ref:randomUUID(),text,replyBinding:w.replyBinding(),originDevice:"ipad"});
  const send=(msg:ReturnType<typeof make>)=>{const pending=f.request("work/say?json=1",msg);outgoing.push(pending);return pending};
  const a=make("Draft a schedule for Saturday"),b=make("Draft an equipment list");
  const pa=send(a),pb=send(b);await until(()=>calls.length===2);
  const field=desktop.locator(".field textarea");
  await field.fill("How does a basketball trade work?");
  await desktop.locator(".composer").getByRole("button",{name:"Send",exact:true}).click();
  await until(()=>calls.includes("casual"));
  assert.equal(w.work.state(a.ref),"running");assert.equal(w.work.state(b.ref),"running");
  const draft="  Keep this separate.\nLeave Sunday open.  ";
  await field.fill(draft);
  await desktop.locator(".composer input[type=file]").first().setInputFiles({name:"notes.txt",mimeType:"text/plain",buffer:Buffer.from("Do not send")});
  await desktop.locator(".files .chip").waitFor();
  const c=make("Draft directions for the lake"),d=make("Draft a rainy day packing list");
  send(c);await until(()=>w.work.state(c.ref)==="queued");
  send(d);await until(()=>w.work.state(d.ref)==="queued");
  for(const p of [phone,desktop]){
    if(p===desktop)await p.locator(".composer .halt").click();
    else await tasks(p);
    await panel(p).getByRole("button").filter({hasText:a.text}).click();
    await button(p,"Cancel task").click();await button(p,"Confirm cancellation").waitFor();
  }
  await button(phone,"Go back").click();assert.equal(w.work.state(a.ref),"running");
  await button(phone,"Cancel task").click();
  await screen(phone,"phone-confirm");
  assert.deepEqual(writes,["/v1/say"]);
  await button(phone,"Confirm cancellation").dblclick();
  assert.equal((await pa).data.ok,false);
  await until(()=>w.work.state(a.ref)==="cancelled" && calls.includes(c.ref));
  assert.equal(w.work.state(b.ref),"running");assert.equal(w.work.state(d.ref),"queued");
  await button(desktop,"Refresh").click();
  await panel(desktop).getByText("Cancelled. Check for earlier effects.").waitFor();
  await screen(desktop,"desktop-cancelled");
  await button(desktop,"Close").click();
  assert.equal(await field.inputValue(),draft);assert.equal(await desktop.locator(".files .chip").count(),1);
  assert.deepEqual(writes,["/v1/say","/v1/task-controls"]);
  // Durable image at abrupt loss. Stop the old fixture before opening the new one.
  const dest=mkdtempSync(join(tmpdir(),"wm-controls-reopen-"));
  const thread=w.work.threadOf(d.ref);
  w.db.exec("VACUUM INTO '"+join(dest,"test.db").replaceAll("'","''")+"'");
  await phone.goto("about:blank");await tablet.goto("about:blank");
  w.work.cancel(d.ref);unblock.get(b.ref)!();unblock.get(c.ref)!();
  assert.equal((await pb).data.ok,true);await Promise.all(outgoing);
  again=await local(dest);const next=again.w as any;
  next.runLane=async()=>{
    resumed.push(next.work.current.ref);
    return {ok:true,say:"Bring a waterproof jacket and dry socks.",model:"fixture",tokens:0};
  };
  for(const p of [phone,tablet]){
    await p.goto(start(again));await p.waitForSelector(".desk");
    await p.locator(".said").filter({hasText:"Outcome unknown."}).first().waitFor();
    await tasks(p);
    await panel(p).getByRole("button").filter({hasText:d.ref.slice(0,8)}).click();
    await button(p,"Restart task").waitFor();
  }
  await button(tablet,"Restart task").click();
  const original=panel(tablet).getByLabel("Original request");
  await original.fill(d.text+" plus a snack");await button(tablet,"Confirm restart").click();
  await panel(tablet).getByText(/Check the exact original/).waitFor();assert.deepEqual(resumed,[]);
  await original.fill(d.text);assert.equal(await panel(tablet).getByText(/Check the exact original/).count(),0);await screen(tablet,"tablet-restart");
  let accepted=0;
  await tablet.route("**/v1/task-controls",async route=>{
    if(route.request().method()!=="POST")return route.continue();
    const response=await route.fetch();accepted=response.status();await route.abort("connectionclosed");
  });
  await button(tablet,"Confirm restart").click();
  await panel(tablet).getByText(/Change unconfirmed/).waitFor();assert.equal(accepted,202);
  await tablet.close();
  await until(()=>next.work.state(d.ref)==="completed");
  await button(phone,"Refresh").click();
  await panel(phone).getByText("Bring a waterproof jacket and dry socks.").waitFor();
  await screen(phone,"phone-recovered");
  assert.equal(next.work.threadOf(d.ref),thread);assert.deepEqual(resumed,[d.ref]);
  assert.equal(next.db.prepare("SELECT count(*) AS n FROM tasks WHERE client_ref=?").get(d.ref).n,1);
  assert.equal(await button(phone,"Restart task").count(),0);
  assert.equal(await button(phone,"Cancel task").count(),0);
  assert.equal(next.work.state(b.ref),"uncertain");
  assert.deepEqual(writes,["/v1/say","/v1/task-controls","/v1/task-controls","/v1/task-controls"]);
  assert.deepEqual(errors,[]);
});
