import {test,type TestContext} from "node:test";
import assert from "node:assert/strict";
import {join} from "node:path";
import {chromium,webkit} from "playwright-core";
import {Browsers} from "../src/hands/browser.ts";
import {kvSet} from "../src/core/db.ts";
import {local} from "./audit-rig.ts";

const wk=process.env.WINGMAN_TEST_WEBKIT;
const opt={skip:!wk&&!Browsers.here?"no browser":false,timeout:58000};
const draft="  Explain a lunar eclipse.  ";
async function start(t:TestContext,width=380,height=480,hash="",guestView=false) {
  const f=await local(), w=f.w;
  const host="http://127.0.0.1:"+f.port;
  kvSet(w.db,"gpt:use","1");
  const binding=w.replyBinding();
  const b=await (wk?webkit:chromium).launch({headless:true,executablePath:wk||process.env.WINGMAN_CHROMIUM});
  const p=await b.newPage({viewport:{width,height},reducedMotion:"reduce",
    colorScheme:width===380?"dark":"light",hasTouch:width<1000});
  const errors:string[]=[],actions:string[]=[];
  let reads=0;
  t.after(async()=>{
    await b.close();
    const current=w.replyBinding();
    await f.close();
    assert.equal(f.starts(),0);
    assert.equal(current,binding);
    assert.deepEqual(actions,[]);
    assert.deepEqual(errors,[]);
  });
  w.services=async()=>{reads++;return []};
  const forbidden=async():Promise<never>=>{actions.push("provider");throw Error("No provider in this fixture")};
  w.ais.chat=forbidden; w.ais.fetcher=forbidden; w.gptAccount=forbidden;
  p.on("pageerror",e=>errors.push(e.name));
  p.on("request",r=>{
    const path=new URL(r.url()).pathname;
    if(/^\/v1\/(codex|oauth)(\/|$)/.test(path)||
       (r.method()!=="GET"&&/^\/v1\/(ais|say|prefs|services)(\/|$)/.test(path)))actions.push(path);
  });
  p.setDefaultTimeout(6500);
  // Only the guest UI is simulated here. Authorization remains a server concern.
  if(guestView)await p.route("**/v1/home",async route=>{
    const reply=await route.fetch();
    await route.fulfill({response:reply,json:{...await reply.json(),guest:true}});
  });
  await p.goto(host+"/app"+hash);
  await p.getByText("I set up this server myself").click();
  await p.getByPlaceholder("Key of your server").fill("test-local-audit");
  await p.getByRole("button",{name:"Come in"}).click();await p.waitForSelector(".desk");
  const box=p.locator(".field textarea");
  const open=async()=>{
    if(!await box.isVisible())await p.locator(".side .wingman").click();
    await box.fill(draft);
    if(!await p.locator(".cog").isVisible())await p.locator(".head .back").click();
    await p.locator(".cog").click();
    await p.getByText("Apps and accounts",{exact:true}).click();
    return p.getByPlaceholder("Find an app");
  };
  const shot=async(tag:string)=>{
    if(process.env.PROOF_DIR)await p.screenshot({path:join(process.env.PROOF_DIR,process.env.PHASE+"-"+width+"-"+tag+".png")});
  };
  return {p,open,shot,box,reads:()=>reads,host,errors};
}
test("return address cannot certify a connection or trigger verification",opt,async t=>{
  const {p,shot,reads,errors,host}=await start(t,820,1024,"#signedin=ChatGPT");
  const events=[];
  for(const fragment of ["ChatGPT","Old%20Mail","%"]){
    if(fragment!=="ChatGPT"){
      await p.goto("about:blank");
      await p.goto(host+"/app#signedin="+fragment);
      await p.waitForSelector(".desk");
    }
    await p.locator(".note").waitFor({state:"attached",timeout:1600}).catch(()=>{});
    const info=await p.locator(".note").allTextContents();
    events.push({fragment,info,hashCleared:new URL(p.url()).hash===""});
    if(fragment==="ChatGPT")await shot("return");
  }
  console.log("RETURN",JSON.stringify({events,errors,reads:reads()}));
  assert.equal(reads(),0);
  for(const {info,hashCleared} of events){
    assert.equal(info.length,1);
    assert.match(info[0]!,/Check Settings.*Apps and accounts/);
    assert.doesNotMatch(info[0]!,/is connected|Old Mail|ChatGPT/);
    assert.ok(hashCleared);
  }
});
for(const [width,height,term] of [[380,480,"ChatGPT"],[820,1024,"chat gpt"],[1280,800,"OpenAI"]] as const)
test("app discovery gives accurate ChatGPT setup without redirecting a draft / "+width,opt,async t=>{
  const {p,box,open,shot,reads}=await start(t,width,height);
  const find=await open();
  await p.locator(".page .dim").filter({hasText:"apps in all"}).waitFor();
  const done=p.waitForResponse(r=>r.url().includes("/v1/services/find?q=")&&!r.url().endsWith("q="));
  await find.fill(term);
  assert.equal((await done).status(),200);
  await p.locator(".page .looks").waitFor({state:"hidden"});
  const page=p.locator(".page");
  const summary=page.getByText("ChatGPT for replies",{exact:true});
  const empty=(await page.innerText()).includes("Nothing by that name");
  console.log("DISCOVERY",JSON.stringify({width,empty,instructions:await summary.count(),rows:await page.locator("li").count(),reads:reads()}));
  await shot("lookup");
  assert.equal(await summary.count(),1);
  assert.equal(empty,false);
  if(term==="OpenAI"){
    assert.equal(await page.getByText("OpenAI API",{exact:true}).count(),1);
    assert.equal(await page.locator("li").count(),1);
    assert.equal(await page.getByRole("button",{name:"Set up API",exact:true}).count(),1);
  }
  await summary.click();
  const help=page.locator(".reply-help[open]");
  const text=await help.innerText();
  assert.match(text,/Models & sign-in → ChatGPT → Sign in with ChatGPT/);
  assert.match(text,/Copy code and open OpenAI/);
  assert.match(text,/Check sign-in/);
  assert.match(text,/Use ChatGPT/);
  assert.match(text,/Codex access/);
  assert.match(text,/API billing is separate/);
  await help.scrollIntoViewIfNeeded();await shot("help");
  assert.ok(await help.evaluate(el=>el.scrollWidth<=el.clientWidth+1));
  await find.fill("maps");
  assert.equal(await summary.count(),0);
  await page.getByRole("button",{name:"Close",exact:true}).click();
  if(!await box.isVisible())await p.locator(".side .wingman").click();
  assert.equal(await box.inputValue(),draft);
});

test("search is useful while services are offline, without touching the draft",opt,async t=>{
  const {p,open,box,shot}=await start(t);
  await p.route("**/v1/services?v=2",r=>r.fulfill({status:503,json:{error:"Synthetic directory unavailable"}}));
  const find=await open();
  await p.getByText("Synthetic directory unavailable",{exact:true}).waitFor();
  await find.fill("Codex");
  const summary=p.locator(".page").getByText("ChatGPT for replies",{exact:true});
  assert.equal(await summary.count(),1);
  await summary.click();await shot("offline-help");
  assert.ok(await p.locator(".page").getByRole("button",{name:"Try again"}).isVisible());
  await p.locator(".page").getByRole("button",{name:"Close",exact:true}).click();
  if(!await box.isVisible())await p.locator(".side .wingman").click();
  assert.equal(await box.inputValue(),draft);
});

test("guest view gives the owner boundary, never an invitation to enter a code",opt,async t=>{
  const {p,open}=await start(t,820,1024,"",true);
  const find=await open();
  await find.fill("ChatGPT");
  const page=p.locator(".page");
  assert.match(await page.innerText(),/Only the server owner can connect ChatGPT/);
  assert.equal(await page.locator(".reply-help").count(),0);
  await p.getByText("Apps and accounts",{exact:true}).waitFor();
});

test("the app directory cannot complete a search after this settings page closes",opt,async t=>{
  const {p,open}=await start(t,1280,800);
  const find=await open();
  await p.locator(".page .dim").filter({hasText:"apps in all"}).waitFor();
  let finish!:()=>void;
  const release=new Promise<void>(r=>{finish=r});
  const held=new Promise<void>(resolve=>{
    void p.route("**/v1/services/find?q=maps",async route=>{
      resolve();await release;
      await route.fulfill({status:503,json:{error:"Synthetic stale lookup"}}).catch(()=>{});
    });
  });
  const settled=new Promise<void>(resolve=>{
    const mark=(r:{url():string})=>{if(r.url().endsWith("/v1/services/find?q=maps"))resolve()};
    p.on("requestfinished",mark);p.on("requestfailed",mark);
  });
  try{
    await find.fill("maps"); await held;
    await p.locator(".page").getByRole("button",{name:"Close",exact:true}).click();
  } finally {finish()}
  await settled;
  await p.evaluate(()=>new Promise<void>(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve()))));
  assert.equal(await p.locator(".note").filter({hasText:"Synthetic stale lookup"}).count(),0);
});
