import {test, type TestContext} from "node:test";
import assert from "node:assert/strict";
import {join} from "node:path";
import {chromium,webkit} from "playwright-core";
import {Browsers} from "../src/hands/browser.ts";
import {local} from "./audit-rig.ts";

const wk=process.env.WINGMAN_TEST_WEBKIT, engine=wk?webkit:chromium;
const opt={skip:!wk&&!Browsers.here?"No local browser":false, timeout:45000};
const proof=process.env.PROOF_DIR;
const dimensions=[[380,480],[820,1080],[1280,800]] as const;
async function setup(t:TestContext,width:number,height:number){
  const f=await local(), errors:string[]=[];
  const b=await engine.launch({headless:true,executablePath:wk||process.env.WINGMAN_CHROMIUM});
  t.after(async()=>{await b.close();await f.close();assert.equal(f.starts(),0);assert.deepEqual(errors,[])});
  const p=await b.newPage({viewport:{width,height},colorScheme:width===820?"dark":"light",
    reducedMotion:width===380?"reduce":"no-preference",hasTouch:width<1000});
  p.setDefaultTimeout(9000);
  p.on("pageerror",e=>errors.push(e.name));
  let knocks=0,posts=0;
  // Static, unusable digits. No pairing code or entered value is collected.
  await p.route("**/door/knock",r=>r.fulfill({json:{code:++knocks===1?"111111":"222222",secret:"fake",seconds:300}}));
  p.on("request",r=>{if(new URL(r.url()).pathname==="/door/key")posts++});
  const input=p.getByPlaceholder("Key of your server");
  const open=async()=>{
    const started=Date.now();
    await p.goto("http://127.0.0.1:"+f.port+"/app");
    await p.getByText("111 111",{exact:true}).waitFor();
    const ready=Date.now();
    await p.getByText("I set up this server myself").click();
    await input.fill("test-local-audit");
    await input.focus();
    console.log("PAIRREADY",JSON.stringify({width,ready:ready-started,open:Date.now()-ready}));
  };
  return {p,input,open,counts:()=>({knocks,posts})};
}

for(const [width,height] of dimensions)
test("renewing the browser pairing number keeps the open setup field and focus at "+width,opt,async t=>{
  const {p,input,open,counts}=await setup(t,width,height);
  let release!:()=>void;
  const typed=new Promise<void>(r=>{release=r});
  let renewed=false;
  await p.route("**/door/wait",async r=>{
    await typed;
    const state=renewed?"waiting":"over";renewed=true;
    await r.fulfill({json:{state}});
  });
  try{
    await open();
    const original=await input.elementHandle();
    release();
    await p.getByText("222 222",{exact:true}).waitFor();
    const view=await original!.evaluate(el=>({
      same:el.isConnected, focus:el===document.activeElement,
      expanded:!!el.closest("details[open]"),
      retained:(el as HTMLInputElement).value==="test-local-audit",
      reachable:el.getBoundingClientRect().top>=0 && el.getBoundingClientRect().bottom<=innerHeight,
    }));
    const state={width,...view,...counts()};
    console.log("RENEW",JSON.stringify(state));
    if(proof)await p.screenshot({path:join(proof,process.env.PHASE+"-"+width+".png"),animations:"disabled",mask:[input]});
    assert.deepEqual(state,{width,same:true,focus:true,expanded:true,retained:true,reachable:true,knocks:2,posts:0});
    assert.equal(await p.locator(".digits").getAttribute("aria-label"),"2 2 2 2 2 2");
    await input.press("Enter");
    await p.waitForSelector(".desk");
    assert.equal(counts().posts,1);
    assert.ok(await original!.evaluate(el=>!(el as HTMLInputElement).value));
  }finally{release()}
});

test("browser setup submits only once while waiting and permits one deliberate retry after refusal",opt,async t=>{
  const {p,input,open,counts}=await setup(t,820,1080);
  let finish!:()=>void, accepted=false;
  const paused=new Promise<void>(r=>{finish=r});
  await p.route("**/door/wait",r=>r.fulfill({json:{state:"waiting"}}));
  await p.route("**/door/key",async r=>{
    if(accepted)return r.continue();
    await paused;
    await r.fulfill({status:503,json:{error:"Temporarily unavailable."}});
  });
  try{
    await open();
    const first=p.waitForRequest("**/door/key");
    await input.press("Enter");
    await first;
    const button=p.getByRole("button",{name:"Come in"});
    const locked=await button.isDisabled();
    // Simulate a second form submission, even if the browser blocks a second button click.
    await p.locator(".door form").evaluate(form=>(form as HTMLFormElement).requestSubmit());
    await input.press("Enter");
    finish();
    await p.getByText("Temporarily unavailable.",{exact:true}).waitFor();
    const state={locked,available:await button.isEnabled(),...counts()};
    console.log("PAIRDUP",JSON.stringify(state));
    assert.deepEqual(state,{locked:true,available:true,knocks:1,posts:1});
    assert.ok(await input.evaluate(el=>(el as HTMLInputElement).value==="test-local-audit"));
    accepted=true;
    await button.click();
    await p.waitForSelector(".desk");
    assert.equal(counts().posts,2);
  }finally{finish()}
});

test("code service retry keeps manual entry and never submits it",opt,async t=>{
  const {p,input,open,counts}=await setup(t,820,1080);
  let release!:()=>void;
  const typed=new Promise<void>(r=>{release=r});
  let renew=false;
  await p.route("**/door/wait",async r=>{
    await typed;
    const state=renew?"waiting":"over";renew=true;
    await r.fulfill({json:{state}});
  });
  try{
    await open();
    const original=await input.elementHandle();
    await p.route("**/door/knock",r=>r.fulfill({status:503,json:{}}),{times:1});
    release();
    await p.getByText(/retry in 20 seconds/i).waitFor();
    const gone=await p.locator(".digits").getAttribute("aria-label");
    const same=await original!.evaluate(el=>el.isConnected&&el===document.activeElement);
    console.log("PAIRERROR",JSON.stringify({same,stale:!!gone,...counts()}));
    assert.ok(same);
    assert.ok(!gone);
    await p.getByText("222 222",{exact:true}).waitFor({timeout:29000});
    assert.ok(await original!.evaluate(el=>el.isConnected&&el===document.activeElement));
    assert.equal(counts().posts,0);
  }finally{release()}
});

test("unverified browser setup returns to a usable pairing form instead of claiming a connection",opt,async t=>{
  const {p,open,input,counts}=await setup(t,1280,800);
  await p.route("**/door/wait",r=>r.fulfill({json:{state:"waiting"}}));
  // Acknowledgement with no usable cookie. The real home read must still succeed.
  await p.route("**/door/key",r=>r.fulfill({json:{ok:true}}),{times:1});
  await open();
  const read=p.waitForResponse("**/v1/home");
  await input.press("Enter");
  assert.equal((await read).status(),401);
  await p.getByText(/couldn’t confirm this browser/i).waitFor();
  assert.equal(await p.locator(".desk").count(),0);
  assert.equal(counts().posts,1);
  await p.getByText("I set up this server myself").click();
  await input.fill("test-local-audit");
  await input.press("Enter");
  await p.waitForSelector(".desk");
  assert.equal(counts().posts,2);
});

// On slow first paint a frame can be delayed past a code rotation. The
// just-focused form must already fit when the browser accepts input.
test("the compact setup form is fully visible on focus without waiting for animation",opt,async t=>{
  const {p,input,open}=await setup(t,380,480);
  await p.route("**/door/wait",r=>r.fulfill({json:{state:"waiting"}}));
  await open();
  const bounds=await input.evaluate(async el=>{
    const field=el as HTMLInputElement;
    field.blur();
    const scroller=field.closest(".scene")!;
    scroller.scrollTop=0;
    field.focus();
    await Promise.resolve();
    const rect=field.form!.getBoundingClientRect();
    const first={top:rect.top,bottom:rect.bottom,height:innerHeight,focus:field===document.activeElement};
    await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));
    return {first,later:field.form!.getBoundingClientRect().bottom};
  });
  console.log("PAIRFIRST",JSON.stringify(bounds));
  assert.equal(bounds.first.focus,true);
  assert.ok(bounds.first.top>=0 && bounds.first.bottom<=bounds.first.height-8);
  assert.equal(bounds.later,bounds.first.bottom);
});
