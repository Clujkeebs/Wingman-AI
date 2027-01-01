import {join} from "node:path";
import {chromium,webkit} from "playwright-core";
import {Browsers} from "../src/hands/browser.ts";
import {test} from "node:test";
import assert from "node:assert/strict";
import {randomUUID} from "node:crypto";
import {HashEmbedder} from "../src/core/memory.ts";
import {local} from "./audit-rig.ts";

const prompt="Draft a two-line introduction for the Sunstone gallery.";
const first="The Sunstone gallery uses an ochre poster.";
const second="The Sunstone gallery uses a green poster.";
const other="I prefer trains with quiet coaches.";
const fact="context/fact", forget="context/forget";
const signal=()=>{
  let release!:()=>void;
  const ready=new Promise<void>(resolve=>{release=resolve});
  return {ready,release};
};
// Hold only the query. Both document vectors and the released request use
// the real offline implementation. The old and new facts remain unembedded.
class HeldQuery extends HashEmbedder {
  started=signal(); resume=signal(); calls=0;
  constructor(readonly fail=false){super()}
  override async embed(texts:string[]){
    if(texts.includes(prompt)){
      this.calls++; this.started.release(); await this.resume.ready;
      if(this.fail)throw Error("synthetic encoder interruption");
    }
    return super.embed(texts);
  }
}
async function rig(fail=false){
  const f=await local(),{w,request}=f;
  const pending=new HeldQuery(fail);
  (w.memory as any).embedder=pending;
  const created=await request(fact,{consent:true,text:first});
  assert.equal(created.status,200);
  const id=created.data.id,revision=created.data.revision;
  assert.match(revision,/^personal:/);
  const change=async(action:"edit"|"remove"|"stale")=>{
    const update=action==="remove" ? await request(forget,{id,revision,kind:"fact"})
      : await request(fact,{id,revision:action==="edit"?revision:"personal:"+"0".repeat(32),consent:true,text:second});
    assert.equal(update.status,action==="stale"?409:200);
    const saved=(await request("context?preferences=all")).data.facts;
    assert.deepEqual(saved.map((r:any)=>r.body),action==="remove"?[]:[action==="edit"?second:first]);
  };
  return {...f,id,pending,change};
}
async function atQuery<T>(held:HeldQuery,request:Promise<T>,act:()=>Promise<void>){
  try{
    await Promise.race([held.started.ready,request.then(()=>assert.fail("request did not need memory"))]);
    await act();
  }finally{held.resume.release()}
  return await request;
}
for(const provider of ["account","keyed"])for(const action of ["remove","edit","stale"] as const)
test("live preference: "+provider+" prompt after "+action,{timeout:20000},async t=>{
  const f=await rig(),{w,pending,request,change}=f;
  t.after(async()=>{pending.resume.release();await f.close()});
  const inputs:string[]=[];
  w.ais.fetcher=async()=>{throw Error("No network in this fixture")};
  w.chatgpt.account=async()=>({connected:true});
  w.chatgpt.agent=async job=>{
    assert.equal(provider,"account");inputs.push(job.prompt);
    return {text:"An introduction to the gallery.",model:"fixture",input:2,output:2};
  };
  w.ais.chat=async(a,messages)=>{
    assert.equal(provider,"keyed");inputs.push(JSON.stringify(messages));
    return {text:"An introduction to the gallery.",model:a.model,input:2,output:2} as any;
  };
  const choice=provider==="account" ? "chatgpt" : Number(w.db.prepare(
    "insert into ais(preset,name,url,model,key,ok) values('openai','Workshop','https://example.invalid/v1','garden-1','',1)").run().lastInsertRowid);
  assert.equal((await request("ais/reply",{choice})).status,200);
  const route=action==="edit"?"work/say":"say-bound";
  const input={ref:randomUUID(),text:prompt,replyBinding:w.replyBinding(),originDevice:"ipad",
    ...(provider==="account"?{requireCodex:true}:{})};
  const response=await atQuery(pending,request(route+"?json=1",input),async()=>{
    assert.equal(inputs.length,0);await change(action);assert.equal(inputs.length,0);
  });
  assert.equal(response.status,200);assert.equal(response.data.lane,"quick");assert.equal(response.data.ok,true);
  assert.equal(inputs.length,1);assert.equal(f.starts(),0);
  const observed={original:inputs[0]!.includes(first),updated:inputs[0]!.includes(second)};
  console.log("FACTSEND",JSON.stringify({provider,action,route,calls:inputs.length,...observed}));
  assert.deepEqual(observed,{original:action==="stale",updated:action==="edit"});
});
for(const fail of [false,true])test("live preference: forgotten fact is absent from an in-flight search, fallback "+fail,{timeout:20000},async t=>{
  const f=await rig(fail),{w,id,pending,request,change}=f;
  t.after(async()=>{pending.resume.release();await f.close()});
  const q="memory?q="+encodeURIComponent(prompt);
  const search=await atQuery(pending,request(q),async()=>{
    await change("remove");
    const replacement=await request(fact,{consent:true,text:other});
    assert.equal(replacement.status,200);
    // SQLite can reuse the last deleted id. An old search must not
    // count a use against its unrelated replacement, either.
    assert.equal(replacement.data.id,id);
  });
  assert.equal(search.status,200);
  const row=w.db.prepare("select body,uses from memory where id=?").get(id)!;
  assert.equal(row.body,other);
  const found={matches:search.data.length,uses:row.uses};
  console.log("FACTSEARCH",JSON.stringify({fail,...found}));
  assert.deepEqual(found,{matches:0,uses:0});
  assert.deepEqual((await request(q)).data,[]);
});

// Pair the browser the same way as an owner at the desk. A second session
// uses the native client's HTTP contract to edit or forget during Send.
for (const width of [390,820])test("paired preference: "+width,{
  timeout:45000,skip:!process.env.WINGMAN_TEST_WEBKIT&&!Browsers.here?"no browser":false
},async t=>{
  const f=await rig(),{w,pending,change}=f;
  const wk=process.env.WINGMAN_TEST_WEBKIT;
  const b=await (wk?webkit:chromium).launch({headless:true,executablePath:wk||process.env.WINGMAN_CHROMIUM});
  t.after(async()=>{pending.resume.release();await b.close();await f.close()});
  const p=await b.newPage({viewport:{width,height:width===390?844:940},
    hasTouch:true,reducedMotion:"reduce",colorScheme:width===820?"dark":"light"});
  p.setDefaultTimeout(9500);
  const messages:string[]=[],inputs:string[]=[],errors:string[]=[];
  w.ais.fetcher=async()=>{throw Error("No network in this fixture")};
  const service=Number(w.db.prepare("insert into ais(preset,name,url,model,key,ok) values('openai','Workshop','https://example.invalid/v1','garden-1','',1)").run().lastInsertRowid);
  w.chooseReply(service);
  w.ais.chat=async(a,m)=>{
    const captured=JSON.stringify(m);inputs.push(captured);
    const colors=[captured.includes(first)?"ochre":"",captured.includes(second)?"green":""].filter(Boolean);
    return {text:"Test input · poster preferences: "+(colors.join(", ")||"none")+".",model:a.model,input:0,output:0} as any;
  };
  p.on("pageerror",e=>errors.push(e.message));
  p.on("request",r=>{
    if(r.method()==="POST"&&new URL(r.url()).pathname==="/v1/say")messages.push(r.postDataJSON().text);
  });
  await p.goto("http://127.0.0.1:"+f.port+"/app");
  await p.getByText("I set up this server myself").click();
  await p.getByPlaceholder("Key of your server").fill("test-local-audit");
  await p.getByRole("button",{name:"Come in"}).click();await p.waitForSelector(".desk");
  const field=p.locator(".field textarea");
  if(!await field.isVisible())await p.locator(".side .wingman").click();
  await field.fill(prompt);
  const action=width===390?"remove":"edit",note="  Keep the next draft here.  ";
  const turn=p.locator(".turn").filter({has:p.locator(".you").filter({hasText:prompt})});
  const said=turn.locator(".said").filter({hasText:"Test input"});
  await p.locator(".field").getByRole("button",{name:"Send",exact:true}).click();
  await atQuery(pending,said.waitFor(),async()=>{
    assert.equal(inputs.length,0);
    await field.fill(note);
    await change(action);
    assert.equal(inputs.length,0);
  });
  if(process.env.PROOF_DIR)await p.screenshot({path:join(process.env.PROOF_DIR,process.env.PHASE+"-preference-"+width+".png")});
  const snapshot={width,action,sends:messages.length,providers:inputs.length,old:inputs[0]?.includes(first),
    revised:inputs[0]?.includes(second),kept:await field.inputValue()===note};
  console.log("FACTVIEW",JSON.stringify(snapshot));
  assert.deepEqual(messages,[prompt]);assert.deepEqual(errors,[]);assert.equal(f.starts(),0);
  assert.deepEqual(snapshot,{width,action,sends:1,providers:1,old:false,revised:action==="edit",kept:true});
  assert.match(await said.innerText(),action==="edit"?/green\./:/none\./);
});
