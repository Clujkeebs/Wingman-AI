import {test,type TestContext} from "node:test";
import assert from "node:assert/strict";
import {join} from "node:path";
import {chromium,webkit} from "playwright-core";
import {Browsers} from "../src/hands/browser.ts";
import {GITHUB_CODE_PAGE} from "../src/core/github.ts";
import {serviceList} from "../src/brain/connectors.ts";
import {local} from "./audit-rig.ts";

const wk=process.env.WINGMAN_TEST_WEBKIT;
const opt={skip:!wk&&!Browsers.here?"no browser":false,timeout:60000};
const draft="  Prepare a README outline. No repository edits.  ";
const example="DEMO-0000";
async function rig(t:TestContext,width=380,height=480) {
  const f=await local(),host="http://127.0.0.1:"+f.port;
  const w=f.w;
  const b=await (wk?webkit:chromium).launch({headless:true,executablePath:wk||process.env.WINGMAN_CHROMIUM});
  const p=await b.newPage({viewport:{width,height},reducedMotion:"reduce",serviceWorkers:"block",
    colorScheme:width<480?"dark":"light",hasTouch:width<1000});
  const calls={starts:0,status:0,direct:0,lists:0};
  const state={pending:"",available:true,configured:false,linked:false};
  let release!:()=>void;
  const held=new Promise<void>(resolve=>{release=resolve});
  const errors:string[]=[];
  t.after(async()=>{release();await b.close();await f.close();assert.equal(f.starts(),0);assert.deepEqual(errors,[])});
  // Keep the real server start/status routes, the service list builder and
  // paired cookie. Substitute the CLI and network-dependent service checks.
  w.github.start=async()=>{
    calls.starts++;
    await held;
    state.pending=example;
    return {url:GITHUB_CODE_PAGE,code:example};
  };
  Object.defineProperties(w.github,{
    configured:{get:()=>state.configured?"synthetic":""},
    pending:{get:()=>state.pending}
  });
  w.services=async()=>{
    calls.lists++;
    const linked:Record<string,{ok:boolean;detail:string}>=state.linked?{github:{ok:true,detail:"Test account"}}:{};
    return serviceList({linked,custom:{},githubCode:state.available,githubPending:state.pending,githubError:""});
  };
  p.on("pageerror",e=>errors.push(e.name));
  p.setDefaultTimeout(6000);
  // Never open an external destination. A 204 makes the old unwanted
  // navigation observable without replacing the page or using the network.
  await p.route("**/*",async route=>{
    const url=new URL(route.request().url());
    if(url.href===GITHUB_CODE_PAGE){calls.direct++;return route.fulfill({status:204})}
    if(url.origin!==host){errors.push("nonfixture");return route.abort()}
    if(url.pathname==="/v1/oauth/github/status")calls.status++;
    if(url.pathname==="/v1/say"||url.pathname.startsWith("/v1/codex/"))errors.push("dispatch");
    await route.continue();
  });
  await p.goto(host+"/app");
  await p.getByText("I set up this server myself").click();
  await p.getByPlaceholder("Key of your server").fill("test-local-audit");
  await p.getByRole("button",{name:"Come in"}).click();await p.waitForSelector(".desk");
  const box=p.locator(".field textarea");
  if(!await box.isVisible())await p.locator(".side .wingman").click();
  await box.fill(draft);
  if(!await p.locator(".cog").isVisible())await p.locator(".head .back").click();
  await p.locator(".cog").click();
  const page=p.locator(".page");
  const row=page.locator("li").filter({has: p.getByText("GitHub",{exact:true})});
  const sign=row.getByRole("button",{name:"Sign in",exact:true});
  const prompt=page.getByRole("region",{name:"GitHub sign-in",exact:true});
  const settings=async()=>{
    await p.getByText("Apps and accounts",{exact:true}).click();
    await row.waitFor();
  };
  const close=async()=>{
    await page.getByRole("button",{name:"Close",exact:true}).click();
    if(!await box.isVisible())await p.locator(".side .wingman").click();
    assert.equal(await box.inputValue(),draft);
  };
  const shot=async(label:string)=>{
    if(process.env.PROOF_DIR)await p.screenshot({path:join(process.env.PROOF_DIR,process.env.PHASE+"-"+width+"-"+label+".png")});
  };
  const start=async(twice=false)=>{
    const request=p.waitForRequest(r=>r.url().endsWith("/v1/oauth/github/start"));
    if(twice)await sign.evaluate((x:HTMLElement)=>{x.click();x.click()});
    else await sign.click();
    await request;
  };
  const ready=async()=>{
    const result=p.waitForResponse(r=>r.url().endsWith("/v1/oauth/github/start"));
    release();await (await result).finished();
    await prompt.waitFor({timeout:2000}).catch(()=>{});
    console.log("GITHUBSTART",JSON.stringify({width,...calls,shown:await prompt.count()}));
  };
  return {p,page,settings,close,shot,sign,prompt,row,start,ready,release,state,calls};
}
for (const [width,height] of [[380,480],[820,1024],[1280,800]] as const)
test("GitHub shows its code before a deliberate visit and checks the saved sign-in / "+width,opt,async t=>{
  const {p,settings,close,shot,prompt,sign,row,start,ready,state,calls}=await rig(t,width,height);
  await settings();await start(true);
  await ready();
  assert.equal(calls.starts,1);
  assert.equal(calls.direct,0);
  assert.equal(await prompt.count(),1);
  assert.equal(await prompt.getByText(example,{exact:true}).count(),1);
  const link=prompt.getByRole("link",{name:"Open GitHub"});
  assert.equal(await link.getAttribute("href"),GITHUB_CODE_PAGE);
  assert.equal(await link.getAttribute("target"),"_blank");
  assert.match(await link.getAttribute("rel")??"",/noreferrer/);
  assert.equal(await p.locator(".note").filter({hasText:example}).count(),0);
  const check=prompt.getByRole("button",{name:"Check sign-in"});
  await link.scrollIntoViewIfNeeded();await shot("github");
  const bounds=await prompt.evaluate(el=>{
    const r=el.getBoundingClientRect(),header=el.closest(".page")!.querySelector("header")!.getBoundingClientRect();
    return {fits:r.left>=0&&r.right<=innerWidth+1&&el.scrollWidth<=el.clientWidth+1,
      visible:r.y>=header.bottom-1&&r.bottom<=innerHeight+1};
  });
  console.log("GITHUBBOUNDS",JSON.stringify({width,...bounds}));
  assert.deepEqual(bounds,{fits:true,visible:true});
  assert.equal(calls.status,0);
  await check.click();
  await prompt.getByText(/Waiting for GitHub/).waitFor();
  assert.equal(calls.status,1);
  assert.equal(await prompt.getByText(example,{exact:true}).count(),1);
  state.pending="";state.configured=true;state.linked=true;
  await check.click();
  await row.getByText("Test account",{exact:true}).waitFor();
  assert.equal(calls.status,2);
  assert.equal(calls.starts,1);assert.equal(calls.direct,0);
  assert.equal(await p.getByText(example,{exact:true}).count(),0);
  assert.equal(await sign.count(),0);
  await close();
});

test("leaving the app list before the response prevents a late redirect",opt,async t=>{
  const {p,settings,start,close,release,calls}=await rig(t);
  await settings();await start();
  const finished=p.waitForResponse(r=>r.url().endsWith("/v1/oauth/github/start"));
  await close();release();
  await (await finished).finished();
  // Barrier for navigation as well as document callbacks.
  await p.evaluate(()=>new Promise<void>(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve()))));
  assert.equal(calls.starts,1);assert.equal(calls.direct,0);
  assert.equal(await p.getByText(example,{exact:true}).count(),0);
});

test("a changed or expired GitHub code is hidden without a replacement or a new request",opt,async t=>{
  const {p,settings,start,ready,prompt,calls,state,close}=await rig(t,820,1024);
  await settings();await start();await ready();
  assert.equal(await prompt.count(),1);
  state.pending="NEXT-0000";
  await prompt.getByRole("button",{name:"Check sign-in"}).click();
  await prompt.getByText(/code is no longer current/).waitFor();
  assert.equal(await p.getByText(/DEMO-0000|NEXT-0000/).count(),0);
  assert.equal(await prompt.getByRole("link").count(),0);
  assert.deepEqual(calls,{starts:1,status:1,direct:0,lists:1});
  await close();
});

test("an unavailable GitHub connector never appears ready to start",opt,async t=>{
  const {settings,sign,row,calls,state,close}=await rig(t,820,1024);
  state.available=false;await settings();
  assert.equal(await sign.count(),0);
  assert.match(await row.innerText(),/Sign-in isn't on this brain yet/);
  assert.deepEqual(calls,{starts:0,status:0,direct:0,lists:1});
  await close();
});
test("a failed GitHub check keeps the code local and can be checked again without a second start",opt,async t=>{
  const {p,settings,prompt,start,ready,row,close,calls,state}=await rig(t,380,480);
  await settings();await start();await ready();
  assert.equal(await prompt.count(),1);
  const check=prompt.getByRole("button",{name:"Check sign-in"});
  await p.route("**/v1/oauth/github/status",r=>r.fulfill({status:503,json:{error:"Synthetic status failure"}}),{times:1});
  await check.click();await prompt.getByText(/Sign-in unconfirmed/).waitFor();
  assert.equal(await prompt.getByText(example,{exact:true}).count(),1);
  assert.equal(calls.starts,1);assert.equal(calls.direct,0);
  state.pending="";state.linked=state.configured=true;
  await check.click();await row.getByText("Test account",{exact:true}).waitFor();
  assert.equal(await prompt.count(),0);
  assert.equal(calls.starts,1);
  assert.deepEqual(await p.evaluate((code:string)=>{
    return [localStorage,sessionStorage].map(store=>Object.values(store).some(v=>String(v).includes(code)));
  },example),[false,false]);
  await close();
});

test("only the known GitHub page can be offered, and dismissal clears the prompt",opt,async t=>{
  const {p,settings,prompt,sign,close,calls}=await rig(t);
  await p.route("**/v1/oauth/github/start",r=>r.fulfill({status:200,json:{code:example,url:"https://example.invalid/"}}));
  await settings();await sign.click();
  await prompt.getByText(/No usable GitHub code/).waitFor();
  assert.equal(await prompt.getByRole("link").count(),0);
  assert.equal(await p.getByText(example,{exact:true}).count(),0);
  await prompt.getByRole("button",{name:"Dismiss"}).click();
  assert.equal(await prompt.count(),0);
  assert.ok(await sign.evaluate(el=>el===document.activeElement));
  assert.equal(calls.direct,0);
  await close();
});

test("a stale page sign-in cannot take a different settings page away from the user",opt,async t=>{
  const {p,page,settings,close,calls}=await rig(t,1280,800);
  let finish!:()=>void;
  const wait=new Promise<void>(r=>{finish=r});
  let attempts=0,visits=0;
  const redirect=new URL("/synthetic-return",p.url()).href;
  await p.route(redirect,r=>{visits++;return r.fulfill({status:204})});
  await p.route("**/v1/oauth/railway/start",async r=>{
    attempts++;await wait;
    await r.fulfill({status:200,json:{url:redirect}});
  });
  await settings();
  await p.getByPlaceholder("Find an app").fill("Railway");
  await page.locator(".looks").waitFor({state:"hidden"});
  const pageSign=page.locator("li").filter({has:p.getByText("Railway",{exact:true})}).getByRole("button",{name:"Sign in"});
  const request=p.waitForRequest(r=>r.url().endsWith("/v1/oauth/railway/start"));
  const response=p.waitForResponse(r=>r.url().endsWith("/v1/oauth/railway/start"));
  try{
    await pageSign.evaluate((x:HTMLElement)=>{x.click();x.click()});
    await request;
    await close();
  } finally {finish()}
  await (await response).finished();
  await p.evaluate(()=>new Promise<void>(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve()))));
  assert.equal(attempts,1);assert.equal(visits,0);
  assert.equal(calls.starts,0);
});
test("a GitHub prompt closes at the local lifetime limit without making another request",opt,async t=>{
  const {p,settings,prompt,start,ready,calls,close}=await rig(t,820,1024);
  await p.clock.install();
  await settings();await start();await ready();
  assert.equal(await prompt.count(),1);
  await p.clock.fastForward(15*60*1000+1);
  assert.equal(await p.getByText(example,{exact:true}).count(),0);
  assert.equal(await prompt.count(),0);
  assert.equal(calls.starts,1);assert.equal(calls.status,0);assert.equal(calls.direct,0);
  await close();
});

test("a delayed directory repaint cannot swallow or repeat a deliberate service visit",opt,async t=>{
  const {p,page,settings,close}=await rig(t,1280,800);
  let release!:()=>void,deliver!:()=>void;
  const lookup=new Promise<void>(resolve=>{release=resolve});
  const stalled=new Promise<void>(resolve=>{deliver=resolve});
  let attempts=0,visits=0;
  const target=new URL("/synthetic-return",p.url()).href;
  await p.route(target,r=>{visits++;return r.fulfill({status:204})});
  await p.route("**/v1/services/find?q=railway",async r=>{
    await lookup;
    await r.fulfill({status:200,json:{found:[],all:100}});
  });
  await p.route("**/v1/oauth/railway/start",async r=>{
    attempts++;await stalled;
    await r.fulfill({status:200,json:{url:target}});
  });
  await settings();
  const service=page.locator("li").filter({has:p.getByText("Railway",{exact:true})}).getByRole("button",{name:"Sign in"});
  const pending=p.waitForRequest(r=>r.url().endsWith("/v1/services/find?q=railway"));
  await p.getByPlaceholder("Find an app").fill("railway");
  await pending;
  const action=p.waitForRequest(r=>r.url().endsWith("/v1/oauth/railway/start"));
  const done=p.waitForResponse(r=>r.url().endsWith("/v1/oauth/railway/start"));
  const visit=p.waitForResponse(r=>r.url()===target,{timeout:4500}).catch(()=>null);
  try{
    await service.click();await action;
    release();
    await page.locator(".looks").waitFor({state:"hidden"});
    await service.evaluate((x:HTMLElement)=>x.click());
  } finally {release();deliver()}
  await (await done).finished();
  await visit;
  console.log("SERVICEVISIT",JSON.stringify({attempts,visits}));
  assert.deepEqual({attempts,visits},{attempts:1,visits:1});
  await close();
});
