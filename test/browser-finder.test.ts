import {test,type TestContext} from "node:test";
import assert from "node:assert/strict";
import {join} from "node:path";
import {chromium,webkit} from "playwright-core";
import {Browsers} from "../src/hands/browser.ts";
import {kvSet} from "../src/core/db.ts";
import {local} from "./audit-rig.ts";

const wk=process.env.WINGMAN_TEST_WEBKIT;
const opt={skip:!wk&&!Browsers.here?"no browser":false,timeout:55000};
const source="  Write a one-paragraph introduction.  ";
const deferred=()=>{
  let give!:()=>void;
  const ready=new Promise<void>(resolve=>{give=resolve});
  return {ready,give};
};
async function app(t:TestContext,width=820,height=1024,options:{guest?:boolean;agent?:boolean}={}){
  const f=await local(),w=f.w;
  kvSet(w.db,"gpt:use","1");
  const original=w.replyBinding();
  if(options.agent)w.makeAgent({name:"Orchard Studio",role:"Create planting checklists."});
  const b=await (wk?webkit:chromium).launch({headless:true,executablePath:wk||process.env.WINGMAN_CHROMIUM});
  const p=await b.newPage({viewport:{width,height},reducedMotion:"reduce",colorScheme:width<500?"dark":"light",hasTouch:width<1000});
  const mutations:string[]=[],errors:string[]=[],reads:string[]=[];
  const blocked=async():Promise<never>=>{mutations.push("provider");throw Error("No live provider")};
  w.ais.fetcher=blocked;w.ais.chat=blocked;w.gptAccount=blocked;w.services=blocked;
  p.setDefaultTimeout(6500);
  p.on("pageerror",e=>errors.push(e.name));
  p.on("request",r=>{
    const path=new URL(r.url()).pathname;
    if(path.startsWith("/v1/")){
      if(r.method()==="GET")reads.push(path);
      else mutations.push(path);
    }
  });
  t.after(async()=>{
    await b.close();
    const binding=w.replyBinding();
    await f.close();
    assert.equal(binding,original);assert.deepEqual(errors,[]);
    assert.equal(f.starts(),0);
    assert.deepEqual(mutations,[]);
  });
  // Simulate the browser role only. Real authorization stays on the server.
  if(options.guest)await p.route("**/v1/home",async r=>{
    const reply=await r.fetch();
    await r.fulfill({response:reply,json:{...await reply.json(),guest:true}});
  });
  await p.goto("http://127.0.0.1:"+f.port+"/app");
  await p.getByText("I set up this server myself").click();
  await p.getByPlaceholder("Key of your server").fill("test-local-audit");
  await p.getByRole("button",{name:"Come in"}).click();
  await p.waitForSelector(".desk");
  const box=p.locator(".field textarea");
  if(!await box.isVisible())await p.locator(".side .wingman").click();
  await box.fill(source);
  const dialog=p.getByRole("dialog",{name:"Find",exact:true});
  const combo=dialog.getByRole("combobox");
  const selected=dialog.locator('[role=option][aria-selected=true]');
  const open=async()=>{
    if(width<500){
      if(!await p.locator(".find").isVisible())await p.locator(".head .back").click();
      await p.locator(".find").click();
    } else await p.keyboard.press("Control+k");
    await combo.waitFor();
  };
  const close=async()=>{
    await p.locator(".page").getByRole("button",{name:"Close",exact:true}).click();
    if(!await box.isVisible())await p.locator(".side .wingman").click();
    assert.equal(await box.inputValue(),source);
  };
  const proof=async(tag:string)=>{
    if(process.env.PROOF_DIR)await p.screenshot({path:join(process.env.PROOF_DIR,process.env.PHASE+"-"+width+"-"+tag+".png")});
  };
  return {p,box,dialog,combo,selected,open,close,proof,reads};
}

for(const [width,height] of [[380,480],[820,1024],[1280,800]] as const)
test("Find opens the intended destination without submitting or reassigning a draft / "+width,opt,async t=>{
  const {p,dialog,combo,selected,open,close,proof,reads}=await app(t,width,height);
  await open();
  await combo.fill(width===380?"connect ChatGPT":width===820?"chat gpt":"ChatGPT sign in");
  const found=await selected.allTextContents();
  console.log("FINDER",JSON.stringify({width,count:found.length,guide:found[0]?.includes("ChatGPT")??false}));
  await proof("match");
  assert.equal(found.length,1);
  assert.match(found[0]!,/ChatGPT/);
  await combo.press("Enter");
  const guide=p.locator(".page");
  await guide.getByText(/server owner can connect ChatGPT/).waitFor();
  const text=await guide.innerText();
  assert.match(text,/Models & sign-in/);
  assert.match(text,/ChatGPT subscription/);
  assert.match(text,/Make ChatGPT the server default/);
  assert.match(text,/Use ChatGPT for answers only/);
  assert.match(text,/Use ChatGPT/);
  assert.equal(await guide.locator('input[type=password]').count(),0);
  assert.equal(reads.some(x=>x.startsWith("/v1/codex")||x.startsWith("/v1/services")),false);
  assert.ok(!reads.some(x=>["/v1/vault","/v1/referrals","/v1/hosted"].includes(x)));
  assert.ok(await guide.evaluate(el=>el.scrollWidth<=el.clientWidth+1));
  // Text can exist while the narrow sheet is still offscreen. Wait for
  // a real hit target, then check both ends of the scrollable guide.
  const closeTarget=guide.getByRole("button",{name:"Close",exact:true});
  await closeTarget.click({trial:true});
  const fits=await closeTarget.evaluate(el=>{
    const r=el.getBoundingClientRect();
    return r.width>=44&&r.height>=44&&r.right<=innerWidth+1&&r.top>=0&&r.bottom<=innerHeight+1&&
      el.contains(document.elementFromPoint(r.left+r.width/2,r.top+r.height/2));
  });
  const focused=await guide.evaluate(el=>el.contains(document.activeElement));
  const dimensions=await closeTarget.evaluate(el=>{
    const {width,height}=el.getBoundingClientRect();
    return {width,height};
  });
  const before=await p.evaluate(()=>document.activeElement?.tagName);
  await p.keyboard.press("Enter");
  const intact=await p.locator(".field textarea").inputValue()===source;
  console.log("FINDERFOCUS",JSON.stringify({width,dimensions,focused,before,intact}));
  assert.ok(focused&&intact);
  assert.ok(await guide.isVisible());
  await proof("guide");
  const tail=guide.getByText(/API billing is separate/);
  await tail.scrollIntoViewIfNeeded();
  const tailVisible=await tail.evaluate(el=>{
    const r=el.getBoundingClientRect();
    return r.top>=0&&r.bottom<=innerHeight+1&&el.contains(document.elementFromPoint(r.left+r.width/2,r.bottom-4));
  });
  console.log("FINDERFIT",JSON.stringify({width,fits,tailVisible}));
  assert.ok(fits&&tailVisible);
  await proof("end");await close();
  for(const [term,label,title] of [["my tasks","Tasks","Tasks"],["automations","Automations","Automations"],["add a model","Models","AIs"],["my things","My things","My things"]] as const){
    await open();
    await combo.fill(term);
    await selected.filter({hasText:label}).waitFor();
    if(width<500)await selected.click();
    else await combo.press("Enter");
    await dialog.waitFor({state:"hidden"});
    await p.locator(".page header h1").filter({hasText:new RegExp("^"+title+"$")}).first().waitFor();
    await close();
  }
  assert.ok(reads.filter(x=>x==="/v1/flows/stats").length<=1);
});

test("an expired pairing removes Find and its words before the next account can open it",opt,async t=>{
  const {p,combo,open,proof}=await app(t);
  const held=p.waitForResponse(r=>new URL(r.url()).pathname==="/v1/home"&&r.status()===401);
  await p.route("**/v1/home",async r=>{
    await r.fulfill({status:401,json:{error:"Synthetic pairing expired"}}).catch(()=>{});
  },{times:1});
  await open();
  await combo.fill("Fictional Orchard Brief");
  await p.evaluate(()=>document.dispatchEvent(new Event("visibilitychange")));
  await held;
  await p.locator(".door:not(.away)").waitFor({state:"attached"});
  const left=await p.locator("dialog.finder").count();
  console.log("FINDEREXIT",JSON.stringify({dialogs:left}));
  await proof("expired");
  assert.equal(left,0);
  assert.equal(await p.getByText(/Fictional Orchard Brief/).count(),0);
  await p.getByText("I set up this server myself").click();
  await p.getByPlaceholder("Key of your server").fill("test-local-audit");
  await p.getByRole("button",{name:"Come in"}).click();
  await p.waitForSelector(".desk");await open();
  assert.equal(await combo.inputValue(),"");
});

test("late page availability preserves a keyboard choice, including Enter and an empty result",opt,async t=>{
  const {p,combo,open,close,dialog,selected}=await app(t,1280,800);
  const started=p.waitForRequest(r=>new URL(r.url()).pathname==="/v1/referrals"),release=deferred();
  t.after(release.give);
  await p.route("**/v1/referrals",async r=>{
    await release.ready;
    await r.fulfill({status:200,json:{}}).catch(()=>{});
  },{times:1});
  await open();await combo.fill("friends");await started;
  await combo.fill("absent searchable string");
  const stale=await combo.getAttribute("aria-activedescendant");
  await combo.fill("");
  await combo.press("ArrowDown");
  const stable=await selected.innerText();
  assert.notEqual(stable,"Wingman");
  release.give();
  await dialog.getByText("Friends and partners",{exact:true}).waitFor({state:"attached"});
  const after=await selected.innerText();
  console.log("FINDERLATE",JSON.stringify({stable,after,stale:!!stale}));
  assert.equal(after,stable);
  assert.equal(stale,null);
  await combo.fill("No such page 4242");
  await combo.press("Enter");
  assert.ok(await combo.isVisible());
  await combo.fill("settings");
  await combo.dispatchEvent("keydown",{key:"Enter",isComposing:true,bubbles:true});
  assert.ok(await combo.isVisible());
  await combo.dispatchEvent("keydown",{key:"Enter",repeat:true,bubbles:true});
  assert.ok(await combo.isVisible());
  await combo.press("Enter");
  await p.getByRole("heading",{name:"Settings",exact:true}).waitFor();
  await close();
});

test("Find keeps the guest boundary and closes on leaving the page",opt,async t=>{
  const {p,combo,selected,open,reads}=await app(t,820,1024,{guest:true});
  await open();await combo.fill("chatgpt");
  assert.equal(await selected.count(),0);
  await combo.fill("my tasks");
  assert.equal(await selected.count(),0);
  await combo.fill("help");
  assert.equal(await selected.count(),1);
  await p.evaluate(()=>window.dispatchEvent(new Event("pagehide")));
  const left=await p.locator("dialog.finder").count();
  console.log("FINDERHIDE",JSON.stringify({dialogs:left}));
  assert.equal(left,0);
  assert.ok(!reads.includes("/v1/vault"));
});

test("an exact agent still opens the right chat and the main draft stays private",opt,async t=>{
  const {p,box,open,combo,selected}=await app(t,1280,800,{agent:true});
  await open();await combo.fill("orchard studio");
  assert.match(await selected.innerText(),/Orchard Studio/);
  await combo.press("Enter");
  await p.waitForURL(/#agent=orchard-studio$/);
  assert.equal(await box.inputValue(),"");
  await open();await combo.fill("wingman");
  await combo.press("Enter");
  assert.equal(await box.inputValue(),source);
});

test("old servers never get a model write when a page is absent",opt,async t=>{
  const {p,combo,open,selected,reads}=await app(t);
  await p.route("**/v1/ais",r=>r.fulfill({status:404,json:{error:"Unavailable"}}));
  const seen=p.waitForResponse(r=>new URL(r.url()).pathname==="/v1/ais"&&r.status()===404);
  await open();await combo.fill("model");await seen;
  await combo.press("Enter");
  assert.equal(await selected.count(),0);assert.ok(await combo.isVisible());
  await combo.fill("connect ChatGPT");
  assert.match(await selected.innerText(),/ChatGPT/);
  assert.equal(reads.filter(x=>x==="/v1/ais").length,1);
});


for(const width of [820,1280])
test("keyboard use inside a found page cannot send the chat underneath / "+width,opt,async t=>{
  const {p,combo,open,box}=await app(t,width,840);
  const sends:boolean[]=[];
  // Hold all accidental sends on this side of the loopback server. Counting
  // just bubbles or comparing the text misses a fast 409 that restores it.
  await p.route("**/v1/say",async r=>{
    sends.push(r.request().postDataJSON().text===source.trim());
    await r.fulfill({status:409,json:{error:"Synthetic hold",beforeDispatch:"model"}});
  });
  await p.evaluate(`{
    window.mics=0;
    if(navigator.mediaDevices)Object.defineProperty(navigator.mediaDevices,"getUserMedia",{
      configurable:true,value:()=>{ window.mics++;return Promise.reject(new DOMException("No mic","NotAllowedError")); }
    });
  }`);
  await open();
  await combo.fill("settings");await combo.press("Enter");
  const page=p.getByRole("region",{name:"Settings",exact:true});
  await page.getByRole("button",{name:"Close",exact:true}).click({trial:true});
  const focused=await page.evaluate(el=>el.contains(document.activeElement));
  await p.keyboard.press("Enter");
  await p.keyboard.press("Space");
  await p.evaluate(()=>new Promise<void>(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve()))));
  const result={width,focused,sends,mics:await p.evaluate(()=>(window as any).mics),intact:await box.inputValue()===source};
  console.log("FINDERSEND",JSON.stringify(result));
  assert.deepEqual(result,{width,focused:true,sends:[],mics:0,intact:true});
  assert.ok(await page.isVisible());
});
