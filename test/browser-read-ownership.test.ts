import {test,type TestContext} from "node:test";
import assert from "node:assert/strict";
import {chromium,webkit} from "playwright-core";
import {Browsers} from "../src/hands/browser.ts";
import {local} from "./audit-rig.ts";

const wk=process.env.WINGMAN_TEST_WEBKIT,engine=wk?webkit:chromium;
const opt={skip:!wk&&!Browsers.here?"No local browser":false,timeout:50000};
function latch(){
  let release!:()=>void;
  const ready=new Promise<void>(r=>release=r);
  return {ready,release};
}
async function paired(t:TestContext,width=1280){
  const f=await local(),w=f.w;
  const a=w.makeAgent({name:"Orchard",role:"Draft planting notes"});
  const b=await engine.launch({headless:true,executablePath:wk||process.env.WINGMAN_CHROMIUM});
  const p=await b.newPage({viewport:{width,height:width<500?844:900},reducedMotion:"reduce",hasTouch:width<1000});
  p.setDefaultTimeout(7000);
  const errors:string[]=[],timeline:string[]=[];
  const clock=Date.now();
  const log=(what:string)=>timeline.push([Date.now()-clock,what].join(" "));
  p.on("pageerror",e=>{errors.push(e.message);log("error "+e.name+" "+e.message.slice(0,115))});
  p.on("framenavigated",frame=>{if(frame===p.mainFrame())log("navigation")});
  p.on("request",r=>{const path=new URL(r.url()).pathname;if(path==="/v1/home")log("home start")});
  p.on("requestfailed",r=>{const path=new URL(r.url()).pathname;if(path.startsWith("/v1/"))log("request failed "+path+" "+r.failure()?.errorText)});
  p.on("response",r=>{const path=new URL(r.url()).pathname;if(path==="/v1/home")log("home response "+r.status())});
  t.after(async()=>{
    await b.close();await f.close();
    console.log({engine:engine.name(),timeline});
    assert.equal(f.starts(),0);assert.deepEqual(errors,[]);
  });
  await p.goto("http://127.0.0.1:"+f.port+"/app");
  await p.getByText("I set up this server myself").click();
  await p.getByPlaceholder("Key of your server").fill("test-local-audit");
  await p.getByRole("button",{name:"Come in"}).click();await p.waitForSelector(".desk");
  if(!await p.locator(".who").first().isVisible()&&await p.locator(".head .back").isVisible())await p.locator(".head .back").click();
  await p.locator('.who:has-text("Orchard")').first().waitFor();
  await p.waitForFunction(()=>!document.body.innerText.includes("Not connected"));
  const paint=()=>p.evaluate(()=>new Promise<void>(r=>requestAnimationFrame(()=>requestAnimationFrame(()=>r()))));
  return {p,w,a,f,log,paint};
}
test("a delayed older home refresh cannot replace the newer agent list",opt,async t=>{
  const {p,w,a,paint}=await paired(t);
  const held=latch(),release=latch(),finished=latch();
  t.after(release.release);
  await p.route("**/v1/home",async r=>{
    const reply=await r.fetch();held.release();await release.ready;
    try{await r.fulfill({response:reply})}finally{finished.release()}
  },{times:1});
  await p.evaluate(()=>document.dispatchEvent(new Event("visibilitychange")));
  await held.ready;
  w.agents.set(a.id,{name:"Marigold"});w.emit({type:"agents"});
  await p.locator('.who:has-text("Marigold")').waitFor();
  release.release();await finished.ready;await paint();
  assert.equal(await p.locator('.who:has-text("Orchard")').count(),0);
  assert.equal(await p.locator('.who:has-text("Marigold")').count(),1);
});
test("a slow real home read interrupted by reload does not leave a page error or lose the saved model",opt,async t=>{
  const {p,w,a,f,log}=await paired(t,390);
  const id=Number(w.db.prepare("insert into ais(preset,name,url,model,key,ok) values('openrouter','Workshop','https://example.invalid/v1','spruce-1','',1)").run().lastInsertRowid);
  await p.locator('.who:has-text("Orchard")').first().click();
  await p.locator('.head [aria-label^="Details"]').first().click();
  await p.locator(".page.person").getByRole("tab",{name:"More",exact:true}).click();
  const select=p.locator(".person select").first();
  await select.selectOption(String(id));
  const held=latch(),release=latch();
  let hold=true;
  f.server.prependListener("request",(req,res)=>{
    if(!hold||req.url!=="/v1/home")return;
    hold=false;
    const end=res.end.bind(res);
    res.end=((...args:any[])=>{
      log("response held");held.release();
      void release.ready.then(()=>{if(!res.destroyed)(end as any)(...args)});
      return res;
    }) as typeof res.end;
    res.on("close",()=>log("previous socket closed"));
  });
  try{
    await p.getByRole("button",{name:"Use for Orchard"}).click();
    await p.locator(".person").getByText(/Saved.*spruce-1/i).waitFor();
    await held.ready;log("reload");
    await p.reload();await p.waitForSelector(".desk");
  }finally{release.release()}
  assert.equal(w.agents.byId(a.id)?.ai,id);
  await p.locator(".head").getByText(/spruce-1/).waitFor();
});
for (const result of ["previous list","previous sign-out"] as const)
test(result+" arriving after a fresh pairing cannot replace or end the current session",opt,async t=>{
  const {p,w,a,paint}=await paired(t);
  const held=latch(),release=latch(),returned=latch();
  t.after(release.release);
  await p.route("**/v1/home",async route=>{
    const r=await route.fetch();
    held.release();await release.ready;
    try{
      await route.fulfill(result==="previous list"?{response:r}:{status:401,json:{error:"Former session ended"}});
    }finally{returned.release()}
  },{times:1});
  await p.evaluate(()=>document.dispatchEvent(new Event("visibilitychange")));await held.ready;
  await p.locator(".cog").click();await p.getByText("Sign this computer out",{exact:true}).click();
  await p.locator(".door").waitFor();
  const cleared=await p.evaluate(async()=>{
    const path="/desk/api.js";const {S}=await import(path);
    return !S.home&&!S.board&&!S.confirms.length&&!S.agents.size&&!S.talks.size&&!S.groups&&!S.rules.length;
  });
  w.agents.set(a.id,{name:"Marigold"});
  await p.getByText("I set up this server myself").click();
  await p.getByPlaceholder("Key of your server").fill("test-local-audit");
  await p.getByRole("button",{name:"Come in"}).click();
  await p.locator('.who:has-text("Marigold")').waitFor();
  const field=p.locator(".field textarea");
  await field.fill("Hold this new draft");
  const read=p.waitForResponse(r=>new URL(r.url()).pathname==="/v1/home");
  release.release();await returned.ready;await (await read).finished();await paint();
  const state={cleared,active:await p.locator(".desk").count(),old:await p.locator('.who:has-text("Orchard")').count(),fresh:await p.locator('.who:has-text("Marigold")').count()};
  console.log(state);
  assert.deepEqual(state,{cleared:true,active:1,old:0,fresh:1});
  assert.equal(await field.inputValue(),"Hold this new draft");
});
