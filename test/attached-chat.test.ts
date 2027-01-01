import {test,type TestContext} from "node:test";
import assert from "node:assert/strict";
import {randomUUID} from "node:crypto";
import {join} from "node:path";
import {chromium,webkit} from "playwright-core";
import {Browsers} from "../src/hands/browser.ts";
import {local} from "./audit-rig.ts";

// These cases always use isolated SQLite, a synthetic service and loopback.
process.env.WINGMAN_QUIET="1";process.env.WINGMAN_WARM="0";process.env.WINGMAN_HOST="127.0.0.1";
for(const name of ["CLAUDE_CODE_OAUTH_TOKEN","WINGMAN_CLAUDE_LOGIN","OPENROUTER_API_KEY","ANTHROPIC_API_KEY","WINGMAN_CODEX","TACT_MCP_TOKEN","TACT_MCP_URL"])delete process.env[name];

const label="Which herb is printed on this label in the photo?";
const carry="The label says ORCHID."; // a deliberately wrong response if the image was dropped
const actual="The label says BASIL.";
const plain="Parsley is another culinary herb.";
const ordinary="Suggest another herb to grow in a container.";
const synthetic=Buffer.concat([Buffer.from([255,216]),Buffer.alloc(280,33),Buffer.from([255,217])]).toString("base64");

async function setup(t:TestContext,rejection:number){
  const f=await local(), {w}=f;
  const id=Number(w.db.prepare("insert into ais(preset,name,url,model,key,ok) values('openai','Pine','https://example.invalid/v1','test-camera','',1)").run().lastInsertRowid);
  w.chooseReply(id);
  const attempts:number[]=[];
  let accepted=false, textOnly=false;
  w.ais.fetcher=async(_url,options)=>{
    const request=JSON.parse(String(options?.body));
    const images=request.messages.flatMap((m:any)=>Array.isArray(m.content)?m.content.filter((c:any)=>c.type==="image_url"):[]);
    attempts.push(images.length);
    assert.equal(request.model,"test-camera");
    for(const i of images)assert.match(i.image_url.url,/^data:image\/jpeg;base64,\S+$/);
    if(images.length&&!accepted)return new Response("FIXTURE_PRIVATE_DETAIL",{status:rejection});
    const text=images.length?actual:textOnly?plain:carry;
    return new Response("data: "+JSON.stringify({choices:[{delta:{content:text}}]})+"\n\ndata: [DONE]\n\n",
      {headers:{"content-type":"text/event-stream"}});
  };
  const saved=()=>w.db.prepare("select ok,reply from tasks where client_ref is not null order by id").all() as {ok:number,reply:string}[];
  t.after(async()=>{
    assert.equal(f.starts(),0);
    assert.equal(w.ais.get(id)?.ok,1);
    assert.doesNotMatch(JSON.stringify(saved()),/FIXTURE_PRIVATE_DETAIL/);
    await f.close();
  });
  return {f,w,attempts,saved,allowPictures:()=>{accepted=true},normalChat:()=>{textOnly=true}};
}

for(const status of [400,404,413,415,422])
test("camera question rejected with "+status+" never becomes a successful answer about an absent photo",async t=>{
  const {w,f,attempts,saved,allowPictures,normalChat}=await setup(t,status);
  const ref=randomUUID();
  const send=(key:string,text:string,pictures?:string[])=>f.request("say?json=1",{ref:key,text,pictures,replyBinding:w.replyBinding()});
  const first=await send(ref,label,[synthetic]);
  const duplicate=await send(ref,label,[synthetic]);
  const initial=attempts.slice();
  allowPictures();
  const second=await send(randomUUID(),"Read both labels in these photos.",[synthetic,synthetic]);
  normalChat();
  const third=await send(randomUUID(),ordinary);
  const rows=saved();
  console.log("PHOTO",JSON.stringify({status,initial,attempts,transport:[first.status,duplicate.status,second.status,third.status],
    outcomes:rows.map(r=>r.ok),invented:rows.some(r=>r.reply===carry),restored:rows[1]?.reply===actual}));
  assert.deepEqual(initial,[1]);
  assert.deepEqual(attempts,[1,2,0]);
  assert.equal(first.status,200);
  assert.equal(duplicate.data.say,first.data.say);
  assert.equal(rows.length,3);
  assert.equal(rows[0]!.ok,0);
  assert.match(rows[0]!.reply,/photo|image/i);
  assert.match(rows[0]!.reply,status===413?/smaller/i:/model/i);
  assert.deepEqual(rows.map(x=>x.ok),[0,1,1]);
  assert.equal(rows[1]!.reply,actual);assert.equal(rows[2]!.reply,plain);
});

const wk=process.env.WINGMAN_TEST_WEBKIT, engine=wk?webkit:chromium;
for(const width of [390,820,1280])
test("photo rejection is visible, then a deliberate second photo reaches the same model at "+width,
  {skip:!wk&&!Browsers.here?"no local browser":false,timeout:48000},async t=>{
  const b=await engine.launch({headless:true,executablePath:wk||process.env.WINGMAN_CHROMIUM});
  t.after(async()=>{await b.close()});
  const {f,attempts,saved,allowPictures,normalChat}=await setup(t,415);
  const p=await b.newPage({viewport:{width,height:width===390?844:930},hasTouch:width<1000,reducedMotion:"reduce"});
  p.setDefaultTimeout(8500);
  const posts:number[]=[];
  p.on("request",r=>{if(new URL(r.url()).pathname==="/v1/say")posts.push(r.postDataJSON().pictures?.length??0)});
  await p.goto("http://127.0.0.1:"+f.port+"/app");
  await p.getByText("I set up this server myself").click();
  await p.getByPlaceholder("Key of your server").fill("test-local-audit");
  await p.getByRole("button",{name:"Come in"}).click();
  await p.waitForSelector(".desk");
  const box=p.locator(".field textarea");
  if(!await box.isVisible())await p.locator(".side .wingman").click();
  const image=await p.evaluate(()=>{
    const c=document.createElement("canvas");c.width=240;c.height=120;
    const g=c.getContext("2d")!;
    g.fillStyle="white";g.fillRect(0,0,c.width,c.height);g.fillStyle="#142d24";g.font="bold 42px sans-serif";
    g.fillText("BASIL",44,76);
    return c.toDataURL().split(",")[1]!;
  });
  const attach=async()=>{
    await p.locator(".composer input[type=file]").first().setInputFiles({name:"label.png",mimeType:"image/png",buffer:Buffer.from(image,"base64")});
    await p.locator(".files .chip img").waitFor();
  };
  const send=async(text:string,i:number)=>{
    await box.fill(text);
    const ack=p.waitForResponse(r=>new URL(r.url()).pathname==="/v1/say");
    if(width===820)await p.locator(".field").getByRole("button",{name:"Send",exact:true}).click();
    else await box.press("Enter");
    assert.equal((await ack).status(),200);
    const result=p.locator(".turn .said").nth(i);
    await result.waitFor();
    for(let tries=0;tries<100 && saved()[i]?.ok==null;tries++)await new Promise(r=>setTimeout(r,15));
    await p.locator(".turn .said").nth(i).filter({hasText:saved()[i]!.reply}).waitFor();
    return await result.innerText();
  };
  const shot=async(name:string)=>{
    if(process.env.PROOF_DIR)await p.screenshot({path:join(process.env.PROOF_DIR,process.env.PHASE+"-"+width+"-"+name+".png")});
  };
  await attach();const first=await send(label,0);await shot("reject");
  const marked=await p.locator(".turn .said.bad").count();
  allowPictures();await attach();const retry=await send("Read the lettering in this image.",1);
  await shot("next");
  normalChat();const last=await send(ordinary,2);
  const rows=saved();
  console.log("BROWSERPHOTO",JSON.stringify({engine:wk?"webkit":"chromium",width,posts,attempts,marked,
    outcomes:rows.map(r=>r.ok),invented:first.includes("ORCHID"),restored:retry.includes("BASIL")}));
  assert.deepEqual(posts,[1,1,0]);assert.deepEqual(attempts,[1,1,0]);
  assert.equal(marked,1);assert.match(first,/photo|image/i);assert.doesNotMatch(first,/ORCHID|FIXTURE_PRIVATE_DETAIL/);
  assert.equal(retry,actual);assert.equal(last,plain);
  assert.deepEqual(rows.map(r=>r.ok),[0,1,1]);assert.equal(await p.locator(".turn .you").count(),3);
});

test("a rejected picture in a tool-free question never returns the text-only substitute",async t=>{
  const {w,attempts}=await setup(t,422);
  const {think}=await import("../src/brain/think.ts");
  const result=await think(w,"Describe what you see",label,8000,undefined,200,[Buffer.from(synthetic,"base64")])
    .then(text=>({ok:true,text}),e=>({ok:false,text:String(e.message)}));
  console.log("BARE",JSON.stringify({attempts,ok:result.ok,invented:result.text===carry}));
  assert.deepEqual(attempts,[1]);assert.equal(result.ok,false);
  assert.match(result.text,/photo/i);assert.doesNotMatch(result.text,/FIXTURE_PRIVATE_DETAIL|ORCHID/);
});

for(const broken of [false,true])
test(broken?"an unfinished screen reply cannot switch drivers":"a screen model's photo rejection cannot produce text-only success or switch drivers",async t=>{
  const {FakeRunner}=await import("../src/ictrl/fake-runner.ts");
  const {HttpTransport}=await import("../src/ictrl/client.ts");
  const {Wingman}=await import("../src/brain/wingman.ts");
  const {openDb}=await import("../src/core/db.ts");
  const {mkdtempSync}=await import("node:fs");
  const {tmpdir}=await import("node:os");
  const device=new FakeRunner();
  const w=new Wingman({transport:new HttpTransport(await device.listen()),db:openDb(":memory:"),dataDir:mkdtempSync(join(tmpdir(),"wm-vision-"))});
  t.after(()=>{device.close();w.chatgpt.close();w.db.close()});
  await w.hands.client.pair("test");
  w.hands.picture=async()=>({data:synthetic,mime:"image/jpeg",w:32,h:32,at:Date.now()});
  const id=Number(w.db.prepare("insert into ais(preset,name,url,model,key,ok) values('openai','Pine','https://example.invalid/v1','test-camera','',1)").run().lastInsertRowid);
  w.ais.setRole("screen",id);
  const seen:number[]=[];
  let other=0;
  // Only an injected, inert alternative. The fallback must never run.
  w.smallProvider=()=>"anthropic-api";
  (w as any).fast.chat=async()=>{other++;throw Error("unexpected alternate driver")};
  w.ais.fetcher=async(_url,options)=>{
    const request=JSON.parse(String(options?.body));
    const count=request.messages.flatMap((m:any)=>Array.isArray(m.content)?m.content.filter((c:any)=>c.type==="image_url"):[]).length;
    seen.push(count);
    if(broken)return new Response('data: {"choices":[{"delta":{},"finish_reason":"length"}]}\n\n');
    if(count)return new Response("FIXTURE_PRIVATE_DETAIL",{status:415});
    const chunk={choices:[{delta:{content:'done "ORCHID"\n'}}]};
    return new Response("data: "+JSON.stringify(chunk)+"\n\ndata: [DONE]\n\n");
  };
  const result=await w.screenTask("Read the label on the visible card","me").catch(e=>({ok:false,summary:String(e.message)}));
  console.log("SCREEN",JSON.stringify({seen,other,ok:result.ok,actions:w.hands.acts}));
  assert.deepEqual(seen,[1]);assert.equal(other,0);assert.equal(w.hands.acts,0);
  assert.equal(result.ok,false);assert.match(result.summary,broken?/incomplete/i:/photo/i);assert.doesNotMatch(result.summary,/FIXTURE_PRIVATE_DETAIL|ORCHID/);
});

test("cut replies cannot silently switch providers for a private image",async t=>{
  const {w}=await setup(t,422);
  const {think}=await import("../src/brain/think.ts");
  const attempts:number[]=[],alternate:number[]=[];
  const wire="data: "+JSON.stringify({choices:[{delta:{content:"An incomplete label"}}]})+"\n\n";
  const count=(init?:RequestInit)=>JSON.parse(String(init?.body)).messages.flatMap((m:any)=>Array.isArray(m.content)?m.content.filter((c:any)=>c.type==="image_url"):[]).length;
  w.ais.fetcher=async(_url,init)=>{attempts.push(count(init));return new Response(wire)};
  const stub=globalThis.fetch;
  // No live destination. Count any attempt to resend the picture to another model.
  globalThis.fetch=async(_url,init)=>{alternate.push(count(init));return new Response(wire+"data: [DONE]\n\n")};
  process.env.OPENROUTER_API_KEY="fixture";
  let result:string;
  try{
    result=await think(w,"Describe what you see",label,8000,undefined,200,[Buffer.from(synthetic,"base64")]).then(x=>"response:"+x,e=>String(e.message));
  }finally{
    delete process.env.OPENROUTER_API_KEY;
    globalThis.fetch=stub;
  }
  console.log("CUTIMAGE",JSON.stringify({attempts,alternate,result}));
  assert.deepEqual(attempts,[1]);
  assert.deepEqual(alternate,[]);
  assert.match(result,/incomplete/i);
  assert.doesNotMatch(result,/response:|label/);
});
