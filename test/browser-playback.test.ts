import {test,type TestContext} from "node:test";
import assert from "node:assert/strict";
import {join} from "node:path";
import {chromium,webkit} from "playwright-core";
import {Browsers} from "../src/hands/browser.ts";
import {Speech,useSpeech} from "../src/brain/speech.ts";
import {local} from "./audit-rig.ts";
const wk=process.env.WINGMAN_TEST_WEBKIT,engine=wk?webkit:chromium;
const opt={skip:!wk&&!Browsers.here?"No local browser":false,timeout:45_000};
const prompt="How do trees shade a garden?",draft="  Remind me about the little oak later.  ";
const chunks=["Leaves filter direct sunlight.",
  "The crown also casts a moving shadow across the ground as the sun passes from east to west throughout a clear day.",
  "Gardeners can observe which beds get an hour of direct sun in the morning before deciding what to plant there."];
const reply=chunks.join(" ");

// Run in the page, retain real network and object URLs, simulate only media playback and an interrupted body.
function instrument(voice:string,mode:string){
  if (localStorage.getItem("voice")===null) localStorage.setItem("voice",voice);
  const trace=(window as any).__read={created:0,freed:0,plays:0,pauses:0,finished:0,responses:0,bodyFailures:0,endPause:()=>{},
    aborts:0,active:0,uploads:0,bodyDone:0,finish:()=>{},fail:()=>{},pause:()=>{}};
  // Confirm the event arrived at the document, even when header and body updates
  // are in different scheduler turns. Leave delivery to the real WebSocket.
  const heard:string[]=(window as any).__heard=[];
  window.WebSocket=class extends WebSocket{
    constructor(url:string|URL,protocols?:string|string[]){
      super(url,protocols);
      this.addEventListener("message",e=>{
        try{const m=JSON.parse(String(e.data));if(m.type==="speak")heard.push(m.text)}catch{/* unrelated frame */}
      });
    }
  };
  const real=window.fetch;
  window.fetch=async function(input,init){
    if(!String(input).endsWith("/v1/speech"))return real(input,init);
    trace.uploads++;
    init?.signal?.addEventListener("abort",()=>trace.aborts++,{once:true});
    const result=await real(input,mode==="loading late"?{...init,signal:undefined}:init);trace.responses++;
    const blob=result.blob.bind(result);
    result.blob=async()=>{
      const b=await blob();trace.bodyDone++;
      if(mode==="body"){trace.bodyFailures++;throw new Error("Interrupted synthetic body");}
      return b;
    };
    return result;
  };
  const create=URL.createObjectURL.bind(URL),free=URL.revokeObjectURL.bind(URL);
  const opened=new Set<string>();
  URL.createObjectURL=b=>{const url=create(b);opened.add(url);trace.created++;return url};
  URL.revokeObjectURL=url=>{if(opened.delete(url))trace.freed++;return free(url)};
  class FakeAudio {
    onended?:()=>void;onerror?:()=>void;onpause?:()=>void;
    live=false;ended=false;
    constructor(public url:string){if(!opened.has(url))throw new Error("No audio resource")}
    stop(){if(this.live){trace.active--;this.live=false;}}
    play(){
      trace.plays++;
      if(mode==="blocked")return Promise.reject(new Error("Synthetic autoplay refusal"));
      trace.active++;this.live=true;
      trace.endPause=()=>{this.stop();this.ended=true;this.onpause?.();this.onended?.()};
      trace.finish=()=>{this.stop();trace.finished++;this.onended?.()};
      trace.fail=()=>{this.stop();this.onerror?.()};
      trace.pause=()=>{this.stop();this.onpause?.()};
      return Promise.resolve();
    }
    pause(){trace.pauses++;this.stop();if(mode!=="quiet")this.onpause?.()}
  }
  Object.defineProperty(window,"Audio",{value:FakeAudio});
}

async function rig(t:TestContext,mode:string,width=1280){
  const old=process.env.WINGMAN_TTS;process.env.WINGMAN_TTS="off";
  const f=await local(),w=f.w;
  const id=Number(w.db.prepare("insert into ais(preset,name,url,model,key,ok) values('openai','Garden','https://example.invalid/v1','orchard','',1)").run().lastInsertRowid);
  w.chooseReply(id);
  const selected=mode==="local"?"":"own:"+id+":coral";
  const calls:number[]=[],speech:string[]=[],fallback:string[]=[],voices:string[]=[],errors:string[]=[],requests:any[]=[],messages:string[]=[];
  w.ais.chat=async a=>{calls.push(a.id);return {text:reply,model:a.model,input:8,output:65} as any};
  let release!:()=>void,seen!:()=>void,aborted=0;
  const held=new Promise<void>(r=>release=r),started=new Promise<void>(r=>seen=r);
  const localOnly=new Speech({load:async()=>{},make:async text=>{fallback.push(text);return new Float32Array(128).fill(.3)}});
  useSpeech(localOnly);await localOnly.warm([]);fallback.length=0;
  if(mode==="unavailable"||mode==="local")process.env.WINGMAN_TTS="on";
  w.ais.speak=async(a,v,text,signal)=>{
    speech.push(text);voices.push(a.id+":"+v);seen();
    const stopped=()=>aborted++;
    signal?.addEventListener("abort",stopped,{once:true});
    if(mode.startsWith("loading")&&speech.length===1)await held;
    signal?.removeEventListener("abort",stopped);
    if(mode==="unavailable")throw Error("test speech unavailable");
    return Buffer.alloc(512,4);
  };
  const b=await engine.launch({headless:true,executablePath:wk||process.env.WINGMAN_CHROMIUM});
  t.after(async()=>{
    release();await b.close();await f.close();useSpeech(undefined);
    if(old===undefined)delete process.env.WINGMAN_TTS;else process.env.WINGMAN_TTS=old;
    assert.equal(f.starts(),0);assert.deepEqual(calls,[id]);assert.deepEqual(messages,[prompt]);
  });
  const context=await b.newContext({viewport:{width,height:width===390?844:960},hasTouch:width<1000,reducedMotion:"reduce"});
  const p=await context.newPage();
  p.setDefaultTimeout(7000);
  const frames:string[]=[];
  p.on("websocket",socket=>socket.on("framereceived",frame=>{
    try{const event=JSON.parse(String(frame.payload));if(event.type==="speak")frames.push(event.text)}catch{/* ignore non-JSON */}
  }));
  const automatic=async(text:string)=>{
    for(let i=0;i<160&&!w.knowing;i++)await new Promise(r=>setTimeout(r,20));
    assert.ok(w.knowing);
    w.emit({type:"speak",always:true,text});
    for(let i=0;i<160&&!frames.includes(text);i++)await new Promise(r=>setTimeout(r,20));
    assert.ok(frames.includes(text),"Expected the real browser socket event");
    await p.waitForFunction(value=>(window as any).__heard.includes(value),text);
  };
  p.on("pageerror",e=>errors.push(e.message));
  p.on("request",r=>{
    if(r.method()!=="POST")return;
    const path=new URL(r.url()).pathname;
    if(path==="/v1/speech")requests.push(r.postDataJSON());
    if(path==="/v1/say")messages.push(r.postDataJSON().text);
  });
  await p.addInitScript({content:"{const __name=fn=>fn;("+instrument.toString()+")("+JSON.stringify(selected)+","+JSON.stringify(mode)+")}"});
  const enter=async()=>{
    await p.getByText("I set up this server myself").click();
    await p.getByPlaceholder("Key of your server").fill("test-local-audit");
    await p.getByRole("button",{name:"Come in"}).click();await p.waitForSelector(".desk");
  };
  await p.goto("http://127.0.0.1:"+f.port+"/app");
  await enter();
  const box=p.locator(".field textarea");
  if(!await box.isVisible())await p.locator(".side .wingman").click();
  await box.fill(prompt);await box.press("Enter");
  await p.getByText(reply,{exact:true}).first().waitFor();
  const button=(name:string)=>p.locator(".acts").getByRole("button",{name,exact:true});
  const read=button("Read aloud"),stop=button("Stop reading");
  await read.waitFor();await box.fill(draft);
  const inspect=async(tag:string)=>{
    const state=await p.evaluate(()=>{
      const {finish,fail,pause,...other}=(window as any).__read;
      return other as Record<string,number>;
    });
    const data={mode,width,tag,read:await read.isVisible(),stop:await stop.isVisible(),aborted,errors:[...errors],speech:speech.length,voices:[...voices],
      posted:requests.length,exact:requests.every(x=>x.exact===true),fallback:fallback.length,...state};
    console.log("PLAYCHECK",JSON.stringify(data));
    return {state,data};
  };
  const shot=async(tag:string)=>{if(process.env.PROOF_DIR)await p.screenshot({path:join(process.env.PROOF_DIR,process.env.PHASE+"-"+width+"-"+tag+".png")})};
  const playing=async(n=1)=>{await p.waitForFunction(count=>(window as any).__read.plays===count,n)};
  const finish=()=>p.evaluate(()=>(window as any).__read.finish());
  const out=async()=>{
    await p.locator(".cog").click();await p.getByRole("button",{name:/^Sign this .* out$/}).click();await p.locator(".door .digits").waitFor();
  };
  const settled=async()=>{await p.waitForFunction(()=>[...document.querySelectorAll(".acts button")].some(el=>el.textContent==="Read aloud"),null,{timeout:1800}).catch(()=>{});};
  return {p,box,automatic,read,stop,inspect,shot,finish,playing,started,release,enter,out,settled,requests,selected,speech};
}

for(const mode of ["blocked","body","unavailable"] as const)
test("Read aloud stops before further disclosure after "+mode,opt,async t=>{
  const {p,box,read,settled,inspect,shot}=await rig(t,mode,mode==="blocked"?390:820);
  const response=p.waitForResponse("**/v1/speech");await read.click();
  const r=await response;await r.finished();
  await settled();
  const {state,data}=await inspect("service");
  await shot(mode);
  assert.equal(await box.inputValue(),draft);
  assert.equal(data.speech,1);assert.equal(data.posted,1);
  assert.equal(data.fallback,0);assert.equal(data.exact,true);
  assert.equal(r.status(),mode==="unavailable"?503:200);
  assert.equal(data.read,true);assert.equal(data.stop,false);
  assert.equal(state.active,0);assert.equal(state.freed,state.created);
  assert.equal(state.plays,mode==="blocked"?1:0);
  assert.deepEqual(data.errors,[]);
  await p.getByRole("status").filter({hasText:/voice.+unavailable|couldn.t play|playback.+(blocked|stopped)|couldn.t read/i}).waitFor();
});

for(const action of ["sign out","page exit","Stop reading","Escape"])
test("an unfinished speech response cannot start playback after "+action,opt,async t=>{
  const {p,box,read,stop,inspect,started,release,out,enter}=await rig(t,"loading "+action);
  await read.click();await started;await stop.waitFor();
  if(action==="sign out"){await out();await enter();await box.waitFor()}
  if(action==="page exit")await p.evaluate(()=>window.dispatchEvent(new Event("pagehide")));
  if(action==="Stop reading")await stop.click();
  if(action==="Escape")await p.keyboard.press("Escape");
  release();
  await p.waitForFunction(()=>{const a=(window as any).__read;return a.aborts||a.plays||a.bodyDone});
  await p.evaluate(()=>new Promise<void>(r=>requestAnimationFrame(()=>requestAnimationFrame(()=>r()))));
  const {state,data}=await inspect("safe");
  assert.equal(await box.inputValue(),action==="sign out"?"":draft);
  assert.equal(state.plays,0);assert.equal(state.active,0);assert.equal(state.created,0);
  assert.equal(state.aborts,1);assert.equal(data.speech,1);assert.equal(data.posted,1);
  assert.equal(data.stop,false);assert.deepEqual(data.errors,[]);
});

test("Read aloud completes three ordered segments once each",opt,async t=>{
  const {box,read,requests,playing,finish,inspect,speech,selected}=await rig(t,"normal");
  await read.click();
  for(let i=1;i<=chunks.length;i++){await playing(i);await inspect("segment"+i);await finish()}
  await read.waitFor();
  const {state,data}=await inspect("end");
  assert.equal(await box.inputValue(),draft);
  assert.deepEqual(requests.map(r=>r.voice),[selected,selected,selected]);
  assert.deepEqual(requests.map(r=>r.text),chunks);assert.deepEqual(speech,chunks);
  assert.equal(state.created,3);assert.equal(state.freed,3);assert.equal(state.finished,3);
  assert.equal(state.active,0);assert.deepEqual(data.errors,[]);
});

for(const how of ["error","pause","quiet","end-pause","automatic","pagehide","sign-out"])
test("interrupting active audio frees the actual player / "+how,opt,async t=>{
  const {p,box,read,stop,settled,playing,inspect,out,automatic}=await rig(t,how);
  if(how==="automatic")await automatic(reply);else await read.click();
  await playing();await stop.waitFor();
  if(how==="end-pause"){
    await p.evaluate(()=>(window as any).__read.endPause());
    await playing(2);
    await stop.click();
  }else if(how==="error"||how==="pause"){
    await p.evaluate(which=>(window as any).__read[which](),how==="error"?"fail":"pause");
  }else if(how==="pagehide")await p.evaluate(()=>window.dispatchEvent(new Event("pagehide")));
  else if(how==="sign-out")await out();
  else await stop.click();
  if(how!=="sign-out")await settled();
  const {data,state}=await inspect("interrupt");
  assert.equal(state.active,0);
  assert.equal(state.freed,state.created);
  assert.equal(data.stop,false);
  assert.equal(data.speech,how==="end-pause"?2:1);
  assert.deepEqual(data.errors,[]);
  if(how!=="sign-out")assert.equal(await box.inputValue(),draft);
  if(how==="quiet"){
    // Even with no pause event, the previous completion must be inert after restart.
    await p.evaluate(()=>{(window as any).oldFinish=(window as any).__read.finish});
    await read.click();await playing(2);
    await p.evaluate(()=>(window as any).oldFinish());
    assert.equal((await inspect("replacement")).state.active,1);
    assert.equal(await stop.isVisible(),true);
    await stop.click();await read.waitFor();
    const after=await inspect("second stop");
    assert.equal(after.state.active,0);assert.equal(after.state.freed,2);
  }
  if(how==="error"||how==="pause")await p.getByRole("status").filter({hasText:/couldn.t play/i}).waitFor();
});

test("replacing an active voice from Settings speaks only the new preview",opt,async t=>{
  const {p,read,requests,playing,finish,inspect}=await rig(t,"sample");
  await read.click();await playing();
  await p.locator(".cog").click();
  await p.locator(".page").getByText("Voice",{exact:true}).click();
  await p.locator(".pickone").filter({hasText:"Ash"}).filter({hasText:"Garden"}).click();
  await playing(2);await finish();
  const {state,data}=await inspect("changed");
  assert.equal(state.active,0);assert.equal(state.freed,2);assert.deepEqual(data.errors,[]);
  assert.equal(data.posted,2);assert.equal(data.speech,2);
  assert.equal(requests[0].text,chunks[0]);assert.equal(requests[1].text,"This is how I sound now.");
  assert.deepEqual(data.voices,["1:coral","1:ash"]);
});

test("a delayed old clip cannot replace the player of a new request",opt,async t=>{
  const {p,read,stop,box,started,playing,inspect,release}=await rig(t,"loading late");
  await read.click();await started;
  await stop.click();await read.click();
  await playing();
  release();
  await p.waitForFunction(()=>{const s=(window as any).__read;return s.responses>=2});
  await p.evaluate(()=>new Promise<void>(r=>requestAnimationFrame(()=>requestAnimationFrame(()=>r()))));
  const {data,state}=await inspect("late");
  assert.equal(data.speech,2);assert.equal(state.aborts,1);assert.equal(state.active,1);assert.equal(state.plays,1);
  await stop.click();await read.waitFor();
  assert.equal(await box.inputValue(),draft);
  assert.equal((await inspect("late-stop")).state.freed,1);
});

test("a delayed sign-out stops speech as soon as the user asks",opt,async t=>{
  const {p,read,playing,inspect,out,automatic}=await rig(t,"leaving");
  await read.click();await playing();
  let release!:()=>void,started!:()=>void;
  const gate=new Promise<void>(r=>release=r),leaving=new Promise<void>(r=>started=r);
  await p.route("**/v1/doors/me",async r=>{started();await gate;await r.continue()});
  const done=out();
  await leaving;
  try{
    const before=await inspect("leaving");
    assert.equal(before.state.active,0);
    await automatic("This is a late announcement.");
    await p.evaluate(()=>new Promise<void>(r=>requestAnimationFrame(()=>requestAnimationFrame(()=>r()))));
    assert.equal((await inspect("late-message")).state.uploads,1);
  }finally{release();await done}
  assert.equal((await inspect("signed-out")).state.active,0);
});

test("a failed sign-out leaves Read aloud available without replaying missed speech",opt,async t=>{
  const {p,box,read,stop,playing,inspect,automatic}=await rig(t,"leave-failed");
  let release!:()=>void,started!:()=>void;
  const gate=new Promise<void>(r=>release=r),leaving=new Promise<void>(r=>started=r);
  await p.route("**/v1/doors/me",async r=>{started();await gate;await r.fulfill({status:503,json:{error:"Offline fixture"}})});
  await read.click();await playing();
  await p.locator(".cog").click();await p.getByRole("button",{name:/^Sign this .* out$/}).click();
  await leaving;
  try{await automatic("Hold this announcement.")}finally{release()}
  await p.getByText(/still signed in/).waitFor();
  await p.locator(".page").getByRole("button",{name:"Close",exact:true}).click();
  const paused=await inspect("failed-leave");
  assert.equal(paused.state.active,0);assert.equal(paused.state.uploads,1);
  await read.click();await playing(2);await stop.click();await read.waitFor();
  const {data,state}=await inspect("back");
  assert.equal(data.speech,2);assert.equal(state.active,0);
  assert.equal(await box.inputValue(),draft);
});

test("leaving a page suppresses late speech until it returns",opt,async t=>{
  const {p,read,stop,box,playing,inspect,automatic}=await rig(t,"show");
  await read.click();await playing();
  await p.evaluate(()=>window.dispatchEvent(new Event("pagehide")));
  await automatic("A message to skip.");
  await p.evaluate(()=>new Promise<void>(r=>requestAnimationFrame(()=>requestAnimationFrame(()=>r()))));
  const left=await inspect("away");
  assert.equal(left.state.uploads,1);assert.equal(left.state.active,0);
  await p.evaluate(()=>window.dispatchEvent(new Event("pageshow")));
  await automatic("A message after return.");
  await playing(2);
  await stop.click();await read.waitFor();
  const {data,state}=await inspect("returned");
  assert.equal(data.speech,2);assert.equal(state.active,0);assert.deepEqual(data.errors,[]);
  assert.equal(await box.inputValue(),draft);
});

test("the default server voice can prepare one clip ahead and stop cleanly",opt,async t=>{
  const {p,read,stop,box,playing,inspect,requests}=await rig(t,"local",820);
  await read.click();await playing();
  await p.waitForFunction(()=>(window as any).__read.bodyDone>=2);
  const active=await inspect("local-active");
  assert.equal(active.state.uploads,2);
  assert.equal(active.data.speech,0);assert.equal(active.data.fallback,2);
  assert.ok(requests.every(r=>r.voice==null&&!r.exact));
  await stop.click();await read.waitFor();
  const {data,state}=await inspect("local-stop");
  assert.equal(data.speech,0);assert.equal(state.plays,1);assert.equal(state.active,0);
  assert.equal(state.freed,1);assert.deepEqual(data.errors,[]);
  assert.equal(await box.inputValue(),draft);
});


// The two real /app pages share only a browser profile and its paired cookie.
// Use the Settings control in the other page, wait for the actual storage event,
// and measure the first page’s HTTP requests separately from the new preview.
async function voiceTab(r:Awaited<ReturnType<typeof rig>>,separate=false){
 const {p,selected}=r;
 const other=separate?await p.context().browser()!.newPage({viewport:{width:1280,height:900},reducedMotion:"reduce"}):await p.context().newPage();
 other.setDefaultTimeout(7000);
 const errors:string[]=[],posts:any[]=[];
 other.on("pageerror",e=>errors.push(e.message));
 other.on("request",r=>{
   if(r.method()==="POST"&&new URL(r.url()).pathname==="/v1/speech")posts.push(r.postDataJSON());
 });
 await other.addInitScript({content:"{const __name=fn=>fn;("+instrument.toString()+")("+JSON.stringify(selected)+",'other')}"});
 await other.goto(new URL("/app",p.url()).href);
 if(separate){
   await other.getByText("I set up this server myself").click();
   await other.getByPlaceholder("Key of your server").fill("test-local-audit");
   await other.getByRole("button",{name:"Come in"}).click();
 }
 await other.waitForSelector(".desk");
 await other.locator(".cog").click();
 await other.locator(".page").getByText("Voice",{exact:true}).click();
 const ash=other.locator(".pickone").filter({hasText:"Ash"}).filter({hasText:"Garden"});
 await ash.waitFor();
 await p.evaluate(()=>{
   (window as any).__changes=[];
   addEventListener("storage",e=>{if(e.storageArea===localStorage)(window as any).__changes.push(e.key)});
 });
 const choose=async(mute=false)=>{
   if(mute)await other.getByText("Answer out loud when I talk",{exact:true}).click();
   else {
     await ash.click();
     await other.waitForFunction(()=>(window as any).__read.plays===1);
     await other.evaluate(()=>(window as any).__read.finish());
   }
   if(!separate)await p.waitForFunction(k=>(window as any).__changes.includes(k),mute?"aloud":"voice");
   await p.bringToFront();
   assert.deepEqual(errors,[]);
   assert.deepEqual(posts.map(x=>x.text),mute?[]:["This is how I sound now."]);
 };
 return {other,choose};
}
for(const phase of ["playing","loading late","mute"] as const)
test("a second voice tab stops a prior reading / "+phase,opt,async t=>{
 const r=await rig(t,phase);
 const {p,box,read,requests,started,release,finish,playing,settled,inspect,selected}=r;
 const {choose}=await voiceTab(r);
 await read.click();
 if(phase==="loading late")await started;else await playing();
 try{await choose(phase==="mute")}finally{release()}
 if(phase==="loading late")await p.waitForFunction(()=>(window as any).__read.responses===1);
 else await finish(); // Even a delayed completion may not submit the next sentence.
 await settled();
 const {state,data}=await inspect("after-change");
 console.log("VOICECHANGE",JSON.stringify({phase,sent:requests.length,plays:state.plays,open:state.active,freed:state.freed}));
 assert.deepEqual(data.errors,[]);
 assert.equal(await box.inputValue(),draft);
 assert.deepEqual(requests.map(x=>[x.voice,x.text]),[[selected,chunks[0]]]);
 assert.equal(state.plays,phase==="loading late"?0:1);
 if(phase==="loading late"){
   // The synthetic transport delivers the real response despite abort. A
   // revoked reader must discard it before reading or playing its body.
   assert.equal(state.responses,1);
   assert.equal(state.aborts,1);
   assert.equal(state.bodyDone,0);
   assert.equal(state.created,0);
 }
 assert.equal(state.active,0);
 assert.equal(state.created,state.freed);
 if(phase==="mute"){
   // Turning off automatic answers does not revoke manual Read aloud.
   await read.click();await playing(2);await r.stop.click();
   assert.equal(requests.length,2);
 }
});
test("a second voice tab cannot silently reroute a reply or leave a stale checked service",opt,async t=>{
 const r=await rig(t,"old setting");
 const {p,box,read,stop,playing,finish,requests,shot}=r;
 const {choose}=await voiceTab(r);
 await choose();
 await read.click();
 await p.waitForFunction(()=> (window as any).__read.uploads>0 ||
     [...document.querySelectorAll('[role="status"]')].some(x=>/voice changed/i.test(x.textContent||"")));
 console.log("VOICECHANGE",JSON.stringify({phase:"before reading",sent:requests.length,providerUsed:requests[0]?.voice}));
 assert.equal(requests.length,0);
 await p.getByRole("status").filter({hasText:/voice changed/i}).waitFor();
 await p.locator(".cog").click();await p.locator(".page").getByText("Voice",{exact:true}).click();
 const ash=p.locator(".pickone").filter({hasText:"Ash"}).filter({hasText:"Garden"});
 await ash.waitFor();assert.equal(await p.locator('.pickone input[name="voice"]:checked').count(),0);
 await p.locator(".page").getByText(/voice changed/i).waitFor();
 await shot("review-voice");
 await ash.click();await playing(1);await finish();
 await p.locator(".page").getByRole("button",{name:"Close",exact:true}).click();
 await read.click();await playing(2);await stop.click();
 assert.deepEqual(requests.map(x=>x.text),["This is how I sound now.",chunks[0]]);
 assert.ok(requests.every(x=>x.voice===r.selected.replace(/:coral$/,":ash")&&x.exact));
 assert.equal(await box.inputValue(),draft);
});
test("a second voice tab in a different browser profile leaves the first reader alone",opt,async t=>{
 const r=await rig(t,"independent");
 const {box,read,stop,playing,finish,requests,selected}=r;
 const {choose}=await voiceTab(r,true);
 await read.click();await playing(1);
 await choose();await finish();await playing(2);
 await stop.click();await read.waitFor();
 assert.equal(await box.inputValue(),draft);
 assert.deepEqual(requests.map(x=>[x.voice,x.text]),chunks.slice(0,2).map(x=>[selected,x]));
});
test("a second voice tab revokes the visible selection in place without an automatic preview",opt,async t=>{
 const r=await rig(t,"panel");
 const {p,box,requests,playing,finish,read,stop}=r;
 const {choose}=await voiceTab(r);
 await p.bringToFront();
 await p.locator(".cog").click();
 await p.locator(".page").getByText("Voice",{exact:true}).click();
 const coral=p.locator(".pickone").filter({hasText:"Coral"}).filter({hasText:"Garden"});
 const choice=coral.locator("input");
 await choice.waitFor({state:"attached"});
 assert.ok(await choice.isChecked());
 const previous=await choice.elementHandle();
 const list=await p.locator(".pickone").count();
 await choose();
 assert.equal(await choice.isChecked(),false);
 await p.locator(".page").getByText(/voice changed/i).waitFor();
 assert.equal(await p.locator('.pickone input[name="voice"]:checked').count(),0);
 assert.ok(await previous!.evaluate(el=>el.isConnected));
 assert.equal(await p.locator(".pickone").count(),list);
 assert.equal(requests.length,0);
 await coral.click();await playing(1);await finish();
 assert.ok(await choice.isChecked());
 await p.locator(".page").getByRole("button",{name:"Close",exact:true}).click();
 await read.click();await playing(2);await stop.click();
 assert.deepEqual(requests.map(x=>x.text),["This is how I sound now.",chunks[0]]);
 assert.ok(requests.every(x=>x.voice===r.selected&&x.exact));
 assert.equal(await box.inputValue(),draft);
});


for(const mode of ["reenter","reload","announcement","local","keep"] as const)
test("browser voice after session transition / "+mode,opt,async t=>{
  const {p,read,box,out,enter,requests,automatic,playing,finish,stop,inspect,shot,selected}=await rig(t,mode);
  // Use real UI instances. The harness seeds a previous selection only on first
  // load. The synthetic server stays the same so the old voice would still work.
  if(mode==="keep"){
    await p.reload();await p.waitForSelector(".desk");
  }else{
    await out();
    if(mode==="reload"){await p.reload();await p.waitForSelector(".door .digits")}
    await enter();
  }
  await read.waitFor();await box.fill("  The next answer can wait.  ");
  if(mode==="announcement")await automatic("Check the seed order.");
  else await read.click();
  await p.waitForFunction(()=> (window as any).__read.uploads>0 ||
      [...document.querySelectorAll('[role="status"]')].some(x=>/choose a voice/i.test(x.textContent||"")));
  const retained=await p.evaluate(()=>localStorage.getItem("voice"));
  const review=await p.evaluate(()=>localStorage.getItem("voiceReview"));
  console.log("VOICESESSION",JSON.stringify({mode,sent:requests.length,review:!!review,same:retained===selected,custom:!!requests[0]?.voice}));
  assert.equal(retained,selected);
  if(mode==="local"||mode==="keep"){
    assert.equal(review,null);
    await playing();await stop.click();
    assert.equal(requests[0].voice??"",selected);
  }else{
    assert.equal(requests.length,0);
    assert.equal((await inspect("review")).data.speech,0);
    assert.equal(review,"1");
    await p.getByRole("status").filter({hasText:/choose a voice/i}).waitFor();
    await p.locator(".cog").click();await p.locator(".page").getByText("Voice",{exact:true}).click();
    const coral=p.locator(".pickone").filter({hasText:"Coral"}).filter({hasText:"Garden"});
    await coral.waitFor();
    assert.equal(await p.locator('.pickone input[name="voice"]:checked').count(),0);
    await p.locator(".page").getByText(/signing in again/i).waitFor();
    if(mode==="reenter")await shot("sign-in-review");
    await coral.click();await playing(1);await finish();
    assert.equal(await p.evaluate(()=>localStorage.getItem("voiceReview")),null);
    await p.locator(".page").getByRole("button",{name:"Close",exact:true}).click();
    await read.click();await playing(2);await stop.click();
    assert.deepEqual(requests.map(x=>x.text),["This is how I sound now.",chunks[0]]);
    assert.ok(requests.every(x=>x.voice===selected&&x.exact));
  }
  assert.equal(await box.inputValue(),"  The next answer can wait.  ");
  assert.deepEqual((await inspect("done")).data.errors,[]);
});
