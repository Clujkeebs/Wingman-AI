import {test} from "node:test";
import assert from "node:assert/strict";
import {join} from "node:path";
import {chromium,webkit} from "playwright-core";
import {Browsers} from "../src/hands/browser.ts";
import {local} from "./audit-rig.ts";
const wk=process.env.WINGMAN_TEST_WEBKIT,engine=wk?webkit:chromium;
const opt={skip:!wk&&!Browsers.here?"No local browser":false,timeout:45000};
const one="Why do leaves change colour?",two="  Which season does that happen in?  ";
const first="Leaves lose chlorophyll in cooler weather.",second="Autumn is a common time.";
for(const [width,status] of [[390,404],[820,429],[1280,401]] as const)
test("Read aloud failure leaves the selected text model ready / "+width,opt,async t=>{
  // Never launch a local speech engine when the chosen voice fails.
  const old=process.env.WINGMAN_TTS;process.env.WINGMAN_TTS="off";
  const f=await local(),w=f.w;
  const add=w.db.prepare("insert into ais(preset,name,url,model,key,ok) values('openai','Garden','https://example.invalid/v1',?,'',1)");
  const id=Number(add.run("orchard").lastInsertRowid);
  add.run("unused");
  w.chooseReply(id);
  const selected=w.replyBinding(),voice="own:"+id+":coral";
  const calls:string[]=[],audio:string[]=[],errors:string[]=[],unexpected:string[]=[],messages:any[]=[];
  w.ais.fetcher=async(url,options)=>{
    const body=JSON.parse(String(options?.body));
    if(url==="https://example.invalid/v1/audio/speech"){
      audio.push(body.input+" / "+body.voice);
      return Response.json({error:{message:"Voice unavailable here."}},{status});
    }
    if(url!=="https://example.invalid/v1/chat/completions"){unexpected.push("other service");throw Error("No remote connections")}
    calls.push(body.model);
    const text=calls.length===1?first:second;
    return new Response("data: "+JSON.stringify({choices:[{index:0,delta:{content:text},finish_reason:"stop"}]})+"\n\ndata: [DONE]\n\n");
  };
  const b=await engine.launch({headless:true,executablePath:wk||process.env.WINGMAN_CHROMIUM});
  const p=await b.newPage({viewport:{width,height:width===390?844:960},hasTouch:width<1000,reducedMotion:"reduce"});
  t.after(async()=>{
    await b.close();await f.close();if(old===undefined)delete process.env.WINGMAN_TTS;else process.env.WINGMAN_TTS=old;
    assert.equal(f.starts(),0);assert.deepEqual(unexpected,[]);assert.deepEqual(errors,[]);
  });
  p.setDefaultTimeout(7000);
  p.on("pageerror",e=>errors.push(e.message));
  p.on("request",r=>{
    if(r.method()!=="POST")return;
    const path=new URL(r.url()).pathname;
    if(path==="/v1/say")messages.push(r.postDataJSON());
    else if(path.startsWith("/v1/")&&path!=="/v1/speech")unexpected.push(path);
  });
  // Use source text so the serialized mock never depends on compiler helpers.
  await p.addInitScript({content:`
    localStorage.setItem("voice",${JSON.stringify(voice)});
    Object.defineProperty(window,"Audio",{value:class NoPlayback {constructor(){throw Error("No playback on a service error")}}});
  `});
  const shot=async(tag:string)=>{if(process.env.PROOF_DIR)await p.screenshot({path:join(process.env.PROOF_DIR,process.env.PHASE+"-"+width+"-"+tag+".png")})};
  await p.goto("http://127.0.0.1:"+f.port+"/app");
  assert.equal(await p.evaluate(()=>window.Audio.name),"NoPlayback");
  await p.getByText("I set up this server myself").click();
  await p.getByPlaceholder("Key of your server").fill("test-local-audit");
  await p.getByRole("button",{name:"Come in"}).click();await p.waitForSelector(".desk");
  const box=p.locator(".field textarea");
  if(!await box.isVisible())await p.locator(".side .wingman").click();
  await box.fill(one);await box.press("Enter");
  await p.getByText(first,{exact:true}).first().waitFor();
  const button=p.getByRole("button",{name:"Read aloud",exact:true});
  await button.waitFor();await box.fill(two);
  const spoken=p.waitForResponse("**/v1/speech");
  await button.click();
  const r=await spoken;await r.finished();
  assert.equal(r.status(),503);
  assert.equal(r.request().postDataJSON().voice,voice);
  assert.deepEqual(audio,[first+" / coral"]);
  await button.waitFor();
  assert.equal(await box.inputValue(),two);
  const view=w.replyView(),sent=p.waitForResponse("**/v1/say");
  if(width===820)await p.locator(".field .talkkey").click();else await box.press("Enter");
  const result=await sent;await result.finished();
  if(result.ok())await p.getByText(second,{exact:true}).first().waitFor();
  else await p.getByText(/Reconnect ChatGPT|Check the selected model|check the model before sending/i).first().waitFor();
  const rows=w.db.prepare("select id from tasks where client_ref is not null").all().length;
  const data={width,status,playback:r.status(),ready:view.replyReady,same:view.replyBinding===selected,
    messages:messages.length,bound:messages.every(m=>m.replyBinding===selected),result:result.status(),
    kept:(await box.inputValue())===two,rows,calls,audio};
  console.log("READSPEECH",JSON.stringify(data));
  await shot("follow-up");
  assert.equal(data.same,true);
  assert.equal(data.ready,true);
  assert.equal(data.bound,true);
  assert.equal(messages.length,2);assert.notEqual(messages[0].ref,messages[1].ref);
  assert.deepEqual(messages.map(x=>x.text),[one,two.trim()]);
  assert.equal(data.result,200);assert.deepEqual(calls,["orchard","orchard"]);
  assert.equal(rows,2);assert.equal(await box.inputValue(),"");
});
