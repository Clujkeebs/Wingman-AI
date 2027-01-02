import {test} from "node:test";
import assert from "node:assert/strict";
import {join} from "node:path";
import {chromium,webkit} from "playwright-core";
import {Browsers} from "../src/hands/browser.ts";
import {kvSet} from "../src/core/db.ts";
import {local} from "./audit-rig.ts";

const wk=process.env.WINGMAN_TEST_WEBKIT,engine=wk?webkit:chromium;
const proof=process.env.PROOF_DIR;
const opt={skip:!wk&&!Browsers.here?"no browser":false,timeout:60000};
const draft="  Which route answers this?  ";
const lab="orchard-works/seedling-11b-tiny-v3";
for (const state of ["tools","connect","ready","long","broken"] as const)
test("one readable reply choice beside the active agent board / "+state,opt,async t=>{
 const f=await local(), w=f.w;
 const a=w.makeAgent({name:"Orchard",role:"Draft garden notes"});
 w.scheduleAgent(a,"daily 08:00","Review seed prices","America/Los_Angeles");
 let traffic=0;
 w.ais.fetcher=async()=>{traffic++;throw Error("no provider in this fixture")};
 if (state==="connect")kvSet(w.db,"gpt:use","1");
 if (state==="ready"||state==="long"||state==="broken") {
   const id=Number(w.db.prepare("insert into ais(preset,name,url,model,key,ok) values('openai','Garden','https://example.invalid/v1',?,'',1)").run(state==="long"?lab:"maple-2").lastInsertRowid);
   w.chooseReply(id);
   if(state==="broken")w.db.prepare("update ais set ok=0 where id=?").run(id);
 }
 const b=await engine.launch({headless:true,executablePath:wk||process.env.WINGMAN_CHROMIUM});
 t.after(async()=>{await b.close();await f.close();assert.equal(f.starts(),0);assert.equal(traffic,0)});
 const p=await b.newPage({viewport:{width:380,height:480},reducedMotion:"reduce",hasTouch:true});
 p.setDefaultTimeout(9000);
 const errors:string[]=[],posted:string[]=[];
 p.on("pageerror",e=>errors.push(e.message));
 await p.goto("http://127.0.0.1:"+f.port+"/app");
 await p.getByText("I set up this server myself").click();
 await p.getByPlaceholder("Key of your server").fill("test-local-audit");
 await p.getByRole("button",{name:"Come in"}).click();
 await p.waitForSelector(".desk");
 p.on("request",r=>{if(r.method()==="POST")posted.push(new URL(r.url()).pathname)});
 const entry=p.locator(".field textarea");
 if(!await entry.isVisible())await p.locator(".side .wingman").click();
 const root=p.locator(".head.has-route:not(.thin)"),button=root.locator(".reply-route");
 await button.waitFor();
 await p.waitForFunction(()=>!["Connecting…","Not connected",""].includes(document.querySelector(".head .whois p")?.textContent||""));
 const before=w.replySummary(),visible=({tools:"Choose model",connect:"Reconnect ChatGPT",ready:"maple-2",long:lab,broken:"Check model"})[state];
 const label=await button.locator("span").textContent();
 await entry.fill(draft);
 const results=[];
 for(const [width,height] of [[320,560],[380,480],[390,844],[430,820],[620,680],[820,1024],[1280,820]] as const){
   await p.setViewportSize({width,height});
   await p.evaluate(async()=>{await document.fonts.ready;await new Promise<void>(ok=>requestAnimationFrame(()=>requestAnimationFrame(()=>ok())))});
   const m=await root.evaluate(el=>{
     const fits=["h1",".whois p",".reply-route span"].map(s=>{
       const x=el.querySelector<HTMLElement>(s)!,r=x.getBoundingClientRect();
       return !r.width|| (x.scrollWidth<=x.clientWidth+1&&x.scrollHeight<=x.clientHeight+1&&r.left>=0&&r.right<=innerWidth+1);
     });
     const hit=Array.from(el.querySelectorAll("button")).every(b=>{
       const r=b.getBoundingClientRect();
       return !r.width||r.width>=44&&r.height>=44&&b.contains(document.elementFromPoint(r.left+r.width/2,r.top+r.height/2));
     });
     const h=el.getBoundingClientRect().height, box=document.querySelector(".field textarea")!.getBoundingClientRect();
     return {status:el.querySelector(".whois p")!.textContent,title:fits[0],info:fits[1],label:fits[2],
       hit,height:h,overflow:document.documentElement.scrollWidth-innerWidth,
       composer:box.bottom<=innerHeight+1&&box.top>=h,actions:el.querySelectorAll(".reply-route").length};
   });
   const ok=m.title&&m.info&&m.label&&m.hit&&m.height<=100&&m.overflow<=1&&m.composer&&m.actions===1;
   console.log("MODELHEAD",JSON.stringify({state,width,model:label,ok,...m}));
   results.push({width,ok});
   if(proof && [320,380,390,820].includes(width))await p.screenshot({path:join(proof,process.env.PHASE+"-"+state+"-"+width+".png")});
 }
 await p.setViewportSize({width:380,height:480});
 await button.click();
 const saved=p.locator(".page .reply-name");
 await saved.waitFor();
 const from=(await saved.innerText()).trim();
 assert.equal(from,state==="tools"?"No model connected":before.reply);
 if(state==="connect")await p.locator(".reply-help[open]").getByText(/server owner can connect ChatGPT/i).waitFor();
 await p.locator(".page").getByRole("button",{name:"Close",exact:true}).click();
 await button.waitFor();
 assert.equal(await entry.inputValue(),draft);
 assert.deepEqual(w.replySummary(),before);
 assert.deepEqual(errors,[]);
 assert.deepEqual(posted.filter(x=>/^\/v1\/(?:say|ais|codex|work)/.test(x)),[]);
 assert.equal(label,visible);
 assert.deepEqual(results.filter(x=>!x.ok).map(x=>x.width),[]);
});
