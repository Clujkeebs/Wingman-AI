import { test } from "node:test";
import assert from "node:assert/strict";
import { createHash, randomUUID } from "node:crypto";
import { join } from "node:path";
import { chromium, type Page } from "playwright-core";
import { Browsers } from "../src/hands/browser.ts";
import { local } from "./audit-rig.ts";

const request = "Pack a checklist for the trip from these items: raincoat, notebook, charger.";
const expected = Buffer.from("# Packing checklist\n\n- [ ] raincoat\n- [ ] notebook\n- [ ] charger\n");
const fileName = "packing-checklist.md";
const panel = (p: Page) => p.locator(".room .task-page");
const button = (p: Page, name: string) => panel(p).getByRole("button", {name, exact:true});
async function open(p: Page) {
  if (!await p.locator(".side").isVisible()) await p.locator(".head .back").click();
  await p.getByRole("button",{name:"Tasks",exact:true}).click();
  await panel(p).waitFor();
}
async function capture(p: Page, stage:string) {
  const box=panel(p);
  assert.equal(await box.evaluate(el=>el.scrollWidth<=el.clientWidth+1),true);
  assert.equal(await box.getByText(/connect my computer|\d{3} \d{3}/i).count(),0);
  assert.equal(await p.locator(".field textarea").count(),1);
  assert.equal(await box.evaluate(el=>[...el.querySelectorAll("button")].filter(b=>b.getBoundingClientRect().height>0).every(b=>b.getBoundingClientRect().height>=44)),true);
  if (process.env.PROOF_DIR) await box.screenshot({path:join(process.env.PROOF_DIR,stage+"-"+p.viewportSize()!.width+".png")});
}
test("paired browsers reopen the same job, save its actual file and never restart or stop it", {skip:Browsers.here?false:"no local browser",timeout:85_000}, async t=>{
  const f=await local(), other=await local(), w=f.w as any;
  const browser=await chromium.launch({headless:true,chromiumSandbox:false,executablePath:process.env.WINGMAN_CHROMIUM});
  let finish!:()=>void, entered!:()=>void;
  const gate=new Promise<void>(r=>finish=r), accepted=new Promise<void>(r=>entered=r);
  t.after(async()=>{finish();await browser.close();await f.close();await other.close()});
  const writes:string[]=[],errors:string[]=[];
  async function paired(width:number,height:number,host=f) {
    const c=await browser.newContext({viewport:{width,height},hasTouch:width<1000,acceptDownloads:true,colorScheme:width===820?"dark":"light",reducedMotion:width===1280?"no-preference":"reduce"});
    const p=await c.newPage();p.setDefaultTimeout(7000);
    p.on("pageerror",e=>errors.push(e.name+" "+e.message));
    await p.goto("http://127.0.0.1:"+host.port+"/app");
    await p.waitForFunction(()=>/\d{3} \d{3}/.test(document.querySelector(".digits")?.textContent??""));
    await host.w.handle("connect my computer "+await p.textContent(".digits"),{source:"voice"});
    await p.waitForSelector(".desk");
    p.on("request",r=>{
      const path=new URL(r.url()).pathname;
      if (r.method()!=="GET" && /\/v1\/(say|work|tasks|share|answer|confirm)/.test(path)) writes.push(path);
    });
    return p;
  }
  const phone=await paired(390,844);
  await open(phone);
  await panel(phone).getByText("No recent tasks").waitFor();
  await button(phone,"Close").click();
  const tablet=await paired(820,1024), desktop=await paired(1280,840);
  const clients=[phone,tablet,desktop];
  const doorIds=await Promise.all(clients.map(async p=>{
    const d=await (await p.request.get(new URL("/v1/doors",p.url()).href)).json();
    return d.list.find((v:any)=>v.me).id;
  }));
  assert.equal(new Set(doorIds).size,3);
  const ref=randomUUID(), binding=(await f.request("ais")).data.replyBinding;
  const body={text:request,ref,source:"chat",originDevice:"iPhone",replyBinding:binding};
  let calls=0, id=0, file=0;
  // The only stand-in is the provider. HTTP, ledger, SQLite, cards, files and UI are real.
  w.runLane=async()=>{
    assert.equal(w.work.current.ref,ref);calls++;
    const row=w.db.prepare("SELECT id,text FROM tasks WHERE client_ref=?").get(ref);
    id=row.id; entered();await gate;
    const items=row.text.split(": ")[1].replace(/\.$/,"").split(", ");
    const bytes=Buffer.from("# Packing checklist\n\n"+items.map((item:string)=>"- [ ] "+item+"\n").join(""));
    file=w.shelf.take(fileName,bytes,true).id;
    w.shelf.show({kind:"file",id:file},{task:id});
    return {ok:true,say:"Your packing checklist is ready.",tokens:0,model:"fixture"};
  };
  const abort=new AbortController();
  const send=fetch("http://127.0.0.1:"+f.port+"/v1/work/say?json=1",{method:"POST",headers:{"content-type":"application/json",authorization:"Bearer test-local-audit"},body:JSON.stringify(body),signal:abort.signal}).then(()=>"response",e=>e.name);
  await Promise.race([accepted,send.then(()=>assert.fail("no managed acceptance"))]);
  assert.ok(id>0);assert.equal(calls,1);abort.abort();assert.equal(await send,"AbortError");
  const draft="  Compare two schedules\nKeep Friday free.  ";
  const box=desktop.locator(".field textarea");await box.fill(draft);
  await desktop.locator(".composer input[type=file]").first().setInputFiles({name:"week.txt",mimeType:"text/plain",buffer:Buffer.from("unsubmitted")});
  await desktop.locator(".files .chip").waitFor();
  for(const p of clients){
    await open(p);
    await panel(p).getByRole("button").filter({hasText:"Pack a checklist"}).click();
    await panel(p).getByText("Running",{exact:true}).waitFor();
    assert.equal(await panel(p).getByText(request,{exact:true}).count(),1);
    if (p.viewportSize()!.width<1000) assert.equal(await panel(p).evaluate(el=>el.getAnimations({subtree:true}).length),0);
    await capture(p,"running");
  }
  finish();
  const replay=await f.request("work/say?json=1",body);
  assert.equal(replay.data.task,id);assert.equal(calls,1);
  assert.equal((await f.request("work/say?json=1",{...body,text:"Other request"})).status,409);
  for(const p of clients){
    await button(p,"Refresh").click();
    await button(p,"Save "+fileName).waitFor();
    await capture(p,"reply");
    const [download]=await Promise.all([p.waitForEvent("download"),button(p,"Save "+fileName).click()]);
    const chunks:Buffer[]=[];for await(const chunk of (await download.createReadStream())!)chunks.push(chunk);
    assert.equal(download.suggestedFilename(),fileName);
    assert.deepEqual(Buffer.concat(chunks),expected);
    await button(p,"Back").click();
    await panel(p).getByRole("button").filter({hasText:"Pack a checklist"}).waitFor();
    await capture(p,"list");
    await button(p,"Close").click();
  }
  assert.equal(await box.inputValue(),draft);
  assert.equal(await desktop.locator(".files .chip").count(),1);
  await phone.reload();await phone.waitForSelector(".desk");await open(phone);
  await panel(phone).getByRole("button").filter({hasText:"Pack a checklist"}).click();
  await button(phone,"Save "+fileName).waitFor();
  const stranger=await paired(390,844,other);
  await open(stranger);await panel(stranger).getByText("No recent tasks").waitFor();
  assert.equal((await stranger.request.get(new URL("/v1/files/"+file,stranger.url()).href)).status(),404);
  assert.equal((await stranger.request.get(new URL("/v1/deliveries/"+ref,stranger.url()).href)).status(),200);
  assert.equal((await (await stranger.request.get(new URL("/v1/deliveries/"+ref,stranger.url()).href)).json()).received,false);
  assert.equal((await stranger.request.get(new URL("/v1/work",phone.url()).href)).status(),401);
  assert.equal((await phone.request.get(new URL("/v1/work",phone.url()).href)).status(),403);
  w.shelf.drop(file);
  await button(phone,"Save "+fileName).click();
  await panel(phone).getByText("File unavailable. Refresh to check again.").waitFor();
  assert.equal(await panel(phone).getByText("Your packing checklist is ready.").count(),0);
  await phone.context().clearCookies();
  await button(phone,"Refresh").click();await phone.waitForSelector(".door");
  assert.equal(await panel(phone).count(),0);
  assert.equal(calls,1);assert.equal(f.starts()+other.starts(),0);
  assert.deepEqual(writes,[]);assert.deepEqual(errors,[]);
  console.log(JSON.stringify({profiles:3,calls,id,ref,file,bytes:expected.length,sha256:createHash("sha256").update(expected).digest("hex"),writes,errors}));
});

test("two alike requests stay distinct across owner cancellation, stale receipts and offline refresh", {skip:Browsers.here?false:"no local browser",timeout:55_000}, async t=>{
  const f=await local(), w=f.w as any;
  const browser=await chromium.launch({headless:true,chromiumSandbox:false,executablePath:process.env.WINGMAN_CHROMIUM});
  const ctx=await browser.newContext({viewport:{width:390,height:844},reducedMotion:"reduce",hasTouch:true});
  const p=await ctx.newPage();p.setDefaultTimeout(6000);
  const releases=new Map<string,()=>void>(), keys=new Map<string,number>();
  let calls=0;
  t.after(async()=>{for(const resolve of releases.values())resolve();await browser.close();await f.close()});
  await p.goto("http://127.0.0.1:"+f.port+"/app");
  await p.waitForFunction(()=>/\d{3} \d{3}/.test(document.querySelector(".digits")?.textContent??""));
  await f.w.handle("connect my computer "+await p.textContent(".digits"),{source:"voice"});
  await p.waitForSelector(".desk");
  const writes:string[]=[];
  p.on("request",r=>{if(r.method()!=="GET" && /\/v1\/(say|work|tasks|confirm)/.test(r.url()))writes.push(new URL(r.url()).pathname)});
  const binding=(await f.request("ais")).data.replyBinding;
  const text="Draft three headings for our flyer";
  const make=()=>({text,ref:randomUUID(),replyBinding:binding});
  const a=make(), b=make();
  w.runLane=async()=>{
    const ref=w.work.current.ref, signal=w.stopSignal;
    calls++;
    keys.set(ref,w.db.prepare("SELECT id FROM tasks WHERE client_ref=?").get(ref).id);
    await new Promise<void>(resolve=>{releases.set(ref,resolve);signal.addEventListener("abort",()=>resolve(),{once:true})});
    return {ok:!signal.aborted,say:signal.aborted?"Stopped.":"Walk, run, ride.",model:"fixture",tokens:0};
  };
  const first=f.request("work/say?json=1",a), second=f.request("work/say?json=1",b);
  for(let n=0;n<150&&keys.size<2;n++)await new Promise(r=>setTimeout(r,20));
  assert.equal(keys.size,2);
  await open(p);
  const list=panel(p).getByRole("button").filter({hasText:text});
  await list.first().waitFor();assert.equal(await list.count(),2);
  const select=async (ref:string)=>list.filter({hasText:"Task "+keys.get(ref)+" ·"}).click();
  await select(a.ref);
  await panel(p).getByText("Running",{exact:true}).waitFor();
  const interrupt=await f.request("work/interrupt",{refs:[a.ref]});
  assert.deepEqual(interrupt.data.stopped,[a.ref]);
  await first;
  const board=(await f.request("work")).data.jobs;
  assert.equal(board.find((j:any)=>j.ref===a.ref).state,"cancelled");
  assert.equal(board.find((j:any)=>j.ref===b.ref).state,"running");
  await button(p,"Refresh").click();
  await panel(p).getByText("Stopped or failed",{exact:true}).waitFor();
  await button(p,"Back").click();await select(b.ref);
  await panel(p).getByText("Running",{exact:true}).waitFor();
  releases.get(b.ref)!();assert.equal((await second).data.ok,true);
  await button(p,"Refresh").click();
  await panel(p).getByText("Walk, run, ride.",{exact:true}).waitFor();
  await p.route("**/v1/deliveries/"+b.ref,r=>r.fulfill({json:{received:true,task:keys.get(a.ref),ok:1}}),{times:1});
  await button(p,"Refresh").click();
  await panel(p).getByText("Task could not be verified.",{exact:false}).waitFor();
  assert.equal(await panel(p).getByText("Walk, run, ride.").count(),0);
  await p.route("**/v1/tasks?n=100",r=>r.abort("internetdisconnected"),{times:1});
  await button(p,"Refresh").click();
  await panel(p).getByText("Can’t verify these tasks.",{exact:false}).waitFor();
  await button(p,"Refresh").click();
  await panel(p).getByText("Walk, run, ride.",{exact:true}).waitFor();
  assert.equal(calls,2);assert.equal(f.starts(),0);assert.deepEqual(writes,[]);
});
