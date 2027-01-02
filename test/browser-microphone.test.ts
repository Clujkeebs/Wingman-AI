import {test,type TestContext} from "node:test";
import assert from "node:assert/strict";
import {join} from "node:path";
import {webkit,chromium} from "playwright-core";
import {Browsers} from "../src/hands/browser.ts";
import {local} from "./audit-rig.ts";
const wk=process.env.WINGMAN_TEST_WEBKIT,engine=wk?webkit:chromium;
const opt={skip:!wk&&!Browsers.here?"No local browser":false,timeout:48000};
const prompt="How do oak trees survive the winter?",words="They conserve energy during dormancy.";
const draft="  Keep the orchard draft here.  ";
// Synthetic track, no permission or audio engine. The page controls drive the
// real composer. A permission grant can be held until after a change of intent.
function fakeAudio(trouble:string){
  localStorage.setItem("aloud","0");
  const state={requests:0,tracks:0,releases:0,constructors:0,started:0,ends:0,closed:0};
  const gate:((stream:unknown)=>void)[]=[];
  let releaseStop=()=>{},fail=()=>{};
  const grant=()=>{
    const next=gate.shift();if(!next)throw Error("No pending permission");
    state.tracks++;
    const track={stop(){state.releases++}};
    next({getTracks(){return [track]}});
  };
  // WebKit can omit a Blob body from the interception protocol. Check the
  // exact original Blob in both engines and still intercept every upload.
  const upstream=window.fetch.bind(window),uploads:string[]=[];
  const progress={aborted:0,late:0};
  window.fetch=async(resource,options)=>{
    if(typeof resource==="string"&&resource==="/v1/transcribe"){
      const data=options?.body;
      if(!(data instanceof Blob))throw Error("Expected a Blob");
      uploads.push(await data.text());
      options?.signal?.addEventListener("abort",()=>progress.aborted++,{once:true});
      if(trouble==="late"){
        // Simulate an already committed response arriving after cancellation.
        const r=await upstream(resource,{...options,signal:undefined});
        progress.late++;return r;
      }
    }
    return upstream(resource,options);
  };
  Object.assign(window,{audioProbe:{state,grant,uploads,progress,finish:()=>releaseStop(),fail:()=>fail()}});
  Object.defineProperty(navigator,"mediaDevices",{configurable:true,value:{
    getUserMedia:()=>{state.requests++;return new Promise(r=>gate.push(r))}
  }});
  class Recorder{
    static isTypeSupported(){return true;}
    mimeType="audio/webm";state="inactive";onerror:(()=>void)|null=null;ondataavailable:((e:{data:Blob})=>void)|null=null;onstop:(()=>void)|null=null;
    constructor(){
      state.constructors++;
      if(trouble==="constructor"&&state.constructors===1)throw Error("Unavailable recorder");
    }
    start(){
      if(trouble==="start"&&state.constructors===1)throw Error("Recorder could not start");
      this.state="recording";state.started++;
      fail=()=>{this.state="inactive";this.onerror?.()};
    }
    stop(){
      if(this.state!=="recording")throw Error("Already stopped");
      this.state="inactive";state.ends++;
      releaseStop=()=>{this.ondataavailable?.({data:new Blob(["synthetic"])});
        this.onstop?.()};
      if(trouble!=="deferred")queueMicrotask(releaseStop);
    }
  }
  class Meter{
    constructor(){if(trouble==="context"&&state.constructors===1)throw Error("Meter unavailable")}
    createAnalyser(){return {fftSize:1024,getFloatTimeDomainData:(v:Float32Array)=>v.fill(0)}}
    createMediaStreamSource(){return {connect(){}}}
    async close(){state.closed++}
  }
  Object.defineProperty(window,"MediaRecorder",{configurable:true,value:Recorder});
  Object.defineProperty(window,"AudioContext",{configurable:true,value:Meter});
}
async function setup(t:TestContext,width:number,trouble=""){
  const f=await local(),w=f.w;
  w.makeAgent({name:"Orchard",role:"Prepare planting labels"});
  const id=Number(w.db.prepare("insert into ais(preset,name,url,model,key,ok) values('openai','Greenhouse','https://example.invalid/v1','spruce-1','',1)").run().lastInsertRowid);
  w.chooseReply(id);
  const calls:number[]=[],errors:string[]=[],writes:string[]=[],forbidden:string[]=[];
  w.ais.chat=async a=>{calls.push(a.id);return {text:words,model:a.model,input:6,output:8} as any};
  w.ais.fetcher=async()=>{forbidden.push("provider");throw Error("No outside model in this test")};
  const b=await engine.launch({headless:true,executablePath:wk||process.env.WINGMAN_CHROMIUM});
  const p=await b.newPage({viewport:{width,height:width<500?844:900},reducedMotion:"reduce",hasTouch:width<1000});
  let release!:()=>void,started!:()=>void;
  let done!:()=>void;const delivered=new Promise<void>(r=>done=r);
  const gate=new Promise<void>(r=>release=r),begun=new Promise<void>(r=>started=r);
  t.after(async()=>{release();await b.close();await f.close();assert.equal(f.starts(),0);assert.deepEqual(forbidden,[]);assert.deepEqual(errors,[])});
  p.setDefaultTimeout(6500);
  p.on("pageerror",e=>errors.push(e.message));
  p.on("request",r=>{if(r.method()==="POST"&&new URL(r.url()).pathname.startsWith("/v1/"))writes.push(new URL(r.url()).pathname)});
  await p.addInitScript({content:"{const __name=fn=>fn;("+fakeAudio.toString()+")("+JSON.stringify(trouble)+")}"});
  await p.route("**/v1/transcribe",async route=>{
    const submitted=await p.evaluate(()=>(window as any).audioProbe.uploads);
    const intercepted=route.request().postDataBuffer();
    console.log("AUDIOBODY",JSON.stringify({length:intercepted?.length??null,matches:submitted[0]==="synthetic"}));
    if(submitted.length!==1||submitted[0]!=="synthetic"||
       (intercepted?.length&&intercepted.toString()!=="synthetic"))forbidden.push("unexpected audio");
    started();await gate;
    await route.fulfill({json:{text:prompt}}).catch(()=>{});done();
  });
  await p.route("**/v1/speech",async route=>{forbidden.push("speech");await route.abort()});
  const frames:string[]=[];
  p.on("websocket",socket=>socket.on("framereceived",frame=>{
    try{
      const payload=JSON.parse(String(frame.payload));
      if(payload.type==="talk")frames.push(payload.on+"-"+payload.n);
    }catch{/* only JSON shortcut events matter */}
  }));
  async function wire(on:boolean,n:number,drop=false){
    for(let i=0;!w.knowing&&i<200;i++)await new Promise(r=>setTimeout(r,20));
    assert.ok(w.knowing,"The browser must be on its live connection");
    // The same inbound message shape as the paired computer helper. No OS key hook.
    const start=frames.length;
    w.emit({type:"talk",on,n,drop} as any);
    for(let i=0;frames.length===start&&i<200;i++)await new Promise(r=>setTimeout(r,20));
    assert.equal(frames[start],on+"-"+n);
    await frame();
  }
  await p.goto("http://127.0.0.1:"+f.port+"/app");
  await p.getByText("I set up this server myself").click();
  await p.getByPlaceholder("Key of your server").fill("test-local-audit");
  await p.getByRole("button",{name:"Come in"}).click();await p.waitForSelector(".desk");
  const box=p.locator(".field textarea"),button=p.locator(".field .talkkey");
  if(!await box.isVisible())await p.locator(".side .wingman").click();
  await box.waitFor();
  const begin=async(n=1)=>{await button.click();await p.waitForFunction(n=>(window as any).audioProbe.state.requests===n,n)};
  const frame=()=>p.evaluate(()=>new Promise<void>(r=>requestAnimationFrame(()=>requestAnimationFrame(()=>r()))));
  const grant=async()=>{await p.evaluate(()=>(window as any).audioProbe.grant());await frame()};
  const read=async(tag:string)=>{
    await frame();
    const data={tag,width,...await p.evaluate(()=>(window as any).audioProbe.state),writes:[...writes],calls:[...calls],
      rows:w.db.prepare("select id from tasks where client_ref is not null").all().length,
      key:await button.getAttribute("aria-label"),draft:await box.inputValue(),disabled:await box.isDisabled()};
    console.log("MICCHECK",JSON.stringify(data));
    return data;
  };
  const shot=async(tag:string)=>{if(process.env.PROOF_DIR)await p.screenshot({path:join(process.env.PROOF_DIR,process.env.PHASE+"-"+width+"-"+tag+".png")})};
  const waitSend=()=>p.locator(".field .talkkey[aria-label=Send]").waitFor();
  return {w,wire,p,box,button,begin,grant,read,shot,waitSend,release,begun,id,delivered};
}
function discarded(d:any,opened=0,text="",uploads=0){
  assert.equal(d.releases,1,"release the track exactly once");
  assert.equal(d.tracks,1);
  assert.equal(d.started,opened,"never record after cancellation");
  assert.equal(d.ends,opened);
  assert.deepEqual(d.writes,uploads?["/v1/transcribe"]:[]);
  assert.deepEqual(d.calls,[]);assert.equal(d.rows,0);
  assert.equal(d.key,text?"Send":"Talk");
  assert.equal(d.draft,text);
  assert.equal(d.disabled,false);
}
for(const mode of ["send","discard","late-transcript"] as const)
test("Talk in the main chat / "+mode,opt,async t=>{
  const {p,button,begin,grant,read,shot,waitSend,release,begun,id,delivered}=await setup(t,390,mode==="late-transcript"?"late":"");
  await begin();await grant();await waitSend();
  if(mode==="discard"){
    await p.getByRole("button",{name:"Stop listening"}).click();
    discarded(await read(mode),1);return;
  }
  const posted=p.waitForRequest("**/v1/transcribe");await button.click();await posted;await begun;
  if(mode==="late-transcript"){
    await shot("writing");
    await p.keyboard.press("Escape");
  }
  release();await delivered;
  await p.waitForFunction(()=>!document.querySelector<HTMLTextAreaElement>(".field textarea")?.disabled);
  if(mode==="late-transcript")await p.waitForFunction(()=>(window as any).audioProbe.progress.late===1);
  if(mode==="send")await p.getByText(words,{exact:true}).first().waitFor();
  const d=await read(mode);
  if(mode==="send"){
    assert.equal(d.releases,1);assert.equal(d.started,1);assert.equal(d.ends,1);
    assert.deepEqual(d.writes,["/v1/transcribe","/v1/say"]);
    assert.deepEqual(d.calls,[id]);assert.equal(d.rows,1);
  }else discarded(d,1,"",1);
});
for(const mode of ["escape","typing","room"] as const)
test("Talk abandons a late microphone grant after "+mode,opt,async t=>{
  const {p,box,begin,grant,read,shot}=await setup(t,820);
  await begin();if(mode==="escape")await p.keyboard.press("Escape");
  if(mode==="typing")await box.fill(draft);
  if(mode==="room")await p.locator('.who:has-text("Orchard")').first().click();
  await grant();
  if(mode==="room")await shot("room");
  discarded(await read(mode),0,mode==="typing"?draft:"");
});
for(const failure of ["constructor","context","start"] as const)
test("Talk releases the stream on recorder failure and can retry / "+failure,opt,async t=>{
  const {p,begin,grant,read,waitSend}=await setup(t,1280,failure);
  await begin();await grant();
  const d=await read(failure);discarded(d);
  await begin(2);await grant();await waitSend();
  await p.getByRole("button",{name:"Stop listening"}).click();
  const after=await read(failure+"-retry");
  assert.equal(after.releases,2);assert.equal(after.started,1);
  assert.deepEqual(after.writes,[]);assert.equal(after.rows,0);
});

for(const mode of ["file","double-tap","page-hidden","cancel-and-restart"] as const)
test("permission waits for the same Talk request / "+mode,opt,async t=>{
  const {p,begin,grant,shot,button,read,waitSend}=await setup(t,390);
  await begin();
  const cancel=p.getByRole("button",{name:"Cancel microphone request",exact:true});
  if(mode==="file"){
    await p.locator(".composer input[type=file]").first().setInputFiles({name:"orchard.txt",mimeType:"text/plain",buffer:Buffer.from("leaf")});
    await p.locator(".files .chip").waitFor();await grant();
    const d=await read(mode);
    assert.equal(d.started,0);assert.equal(d.releases,1);
    assert.deepEqual(d.writes,[]);assert.equal(d.rows,0);assert.equal(await p.locator(".files .chip").count(),1);
  }
  if(mode==="double-tap"){
    const rect=await button.boundingBox();assert.ok(rect);
    // A second physical press while pending must not create another request.
    await p.touchscreen.tap(rect.x+rect.width/2,rect.y+rect.height/2);
    await grant();await waitSend();
    await p.getByRole("button",{name:"Stop listening"}).click();
    const d=await read(mode);assert.equal(d.requests,1);discarded(d,1);
  }
  if(mode==="page-hidden"){
    await p.evaluate(()=>window.dispatchEvent(new Event("pagehide")));await grant();
    discarded(await read(mode));
  }
  if(mode==="cancel-and-restart"){
    await shot("request");
    assert.equal(await cancel.isVisible(),true);
    const hit=await cancel.boundingBox();assert.ok(hit&&hit.height>=44&&hit.width>=44&&hit.x>=0&&hit.x+hit.width<=390);
    await cancel.click();await begin(2);
    await grant();
    const old=await read("earlier-grant");
    assert.equal(old.started,0);assert.equal(old.releases,1);assert.equal(await cancel.isVisible(),true);
    await grant();await waitSend();
    await p.getByRole("button",{name:"Stop listening"}).click();
    const d=await read(mode);
    assert.equal(d.requests,2);assert.equal(d.releases,2);assert.equal(d.started,1);assert.equal(d.ends,1);
    assert.deepEqual(d.writes,[]);assert.equal(d.rows,0);
  }
});

for(const mode of ["tap","other chat","page hide"] as const)
test("abandoned transcription never becomes a send / "+mode,opt,async t=>{
  const {p,button,begin,grant,read,waitSend,release,delivered,begun,box,shot}=await setup(t,mode==="tap"?390:820);
  await begin();await grant();await waitSend();
  const request=p.waitForRequest("**/v1/transcribe");await button.click();await request;await begun;
  if(mode==="tap"){
    const cancel=p.getByRole("button",{name:"Cancel transcription",exact:true});
    await shot("writing-cancel");
    assert.equal(await cancel.isVisible(),true);
    const hit=await cancel.boundingBox();assert.ok(hit&&hit.height>=44&&hit.width>=44&&hit.x>=0&&hit.x+hit.width<=390);
    await cancel.click();
  }
  if(mode==="other chat")await p.locator('.who:has-text("Orchard")').first().click();
  if(mode==="page hide")await p.evaluate(()=>window.dispatchEvent(new Event("pagehide")));
  const immediate=await read(mode+"-held");
  release();await delivered;
  assert.equal(immediate.disabled,false);
  assert.equal(await p.evaluate(()=>(window as any).audioProbe.progress.aborted),1);
  await box.fill(draft);
  const final=await read(mode);
  discarded(final,1,draft,1);
});
test("a key release cannot submit a microphone started with the on-screen button",opt,async t=>{
  const {p,button,begin,grant,read,waitSend,release}=await setup(t,1280);
  await begin();await grant();await waitSend();
  await p.evaluate(()=>{(document.activeElement as HTMLElement)?.blur()});
  await p.keyboard.down("Space");
  // The physical key goes up after the app's 350ms hold threshold.
  await p.waitForTimeout(420);
  await p.keyboard.up("Space");
  const d=await read("unowned-release");
  release();
  assert.equal(d.requests,1);assert.equal(d.ends,0);assert.deepEqual(d.writes,[]);
  assert.equal(await button.getAttribute("aria-label"),"Send");
  await p.getByRole("button",{name:"Stop listening"}).click();
  discarded(await read("own-cancel"),1);
});
test("hold Space and release sends one intended message",opt,async t=>{
  const {p,grant,read,waitSend,release}=await setup(t,1280);
  await p.evaluate(()=>{(document.activeElement as HTMLElement)?.blur()});
  await p.keyboard.down("Space");await p.waitForFunction(()=>(window as any).audioProbe.state.requests===1);
  await grant();await waitSend();await p.waitForTimeout(420);
  release();await p.keyboard.up("Space");
  await p.getByText(words,{exact:true}).first().waitFor();
  const d=await read("own-space");
  assert.equal(d.requests,1);assert.equal(d.releases,1);
  assert.deepEqual(d.writes,["/v1/transcribe","/v1/say"]);assert.equal(d.rows,1);
});
test("a late recorder stop after Escape cannot start transcription",opt,async t=>{
  const {p,begin,grant,waitSend,button,read,release}=await setup(t,820,"deferred");
  await begin();await grant();await waitSend();
  await button.click();await p.keyboard.press("Escape");
  await p.evaluate(()=>(window as any).audioProbe.finish());
  const d=await read("late-stop");release();discarded(d,1);
});
test("a recorder error without a stop event leaves no capture or speech behind",opt,async t=>{
  const {p,begin,grant,read,waitSend}=await setup(t,820);
  await begin();await grant();await waitSend();
  await p.evaluate(()=>(window as any).audioProbe.fail());
  const d=await read("recording-error");
  assert.equal(d.key,"Talk");assert.equal(d.started,1);assert.equal(d.ends,0);
  assert.equal(d.releases,1);assert.equal(d.closed,1);assert.deepEqual(d.writes,[]);
  await begin(2);await grant();await waitSend();await p.keyboard.press("Escape");
  const after=await read("error-retry");
  assert.equal(after.releases,2);assert.equal(after.started,2);assert.equal(after.ends,1);
  assert.deepEqual(after.writes,[]);assert.equal(after.rows,0);
});

for(const width of [320,390,820,1280])
test("Talk status fits beside Cancel without hiding the typed message / "+width,opt,async t=>{
  const {p,box,begin,grant,button,waitSend,release,begun,delivered,shot,read}=await setup(t,width);
  await p.emulateMedia({reducedMotion:width===320||width===820?"reduce":"no-preference",colorScheme:width===320||width===1280?"dark":"light"});
  if(width===320)await p.setViewportSize({width,height:560});
  const status=async(tag:string,name:string)=>{
    const cancel=p.getByRole("button",{name,exact:true});
    await cancel.waitFor();
    const metric=await cancel.evaluate(el=>{
      const rect=el.getBoundingClientRect(),text=el.parentElement!.querySelector("textarea")!;
      const style=getComputedStyle(text,"::placeholder");
      const padding=getComputedStyle(text);
      const context=document.createElement("canvas").getContext("2d")!;
      context.font=style.fontWeight+" "+style.fontSize+" "+style.fontFamily;
      const available=text.clientWidth-parseFloat(padding.paddingLeft)-parseFloat(padding.paddingRight);
      const needs=Math.ceil(context.measureText(text.placeholder).width);
      const main=el.parentElement!.querySelector(".talkkey")!.getBoundingClientRect();
      const hit=document.elementFromPoint(rect.left+rect.width/2,rect.top+rect.height/2);
      return {w:rect.width,h:rect.height,inside:rect.left>=0&&rect.bottom<=innerHeight&&main.right<=innerWidth,
        hit:el.contains(hit),clear:text.getBoundingClientRect().right<=rect.left&&rect.right<=main.left,
        available,needs,status:text.placeholder};
    });
    console.log("MICSESSION",JSON.stringify({tag,width,...metric}));
    await shot("fit-"+tag);
    return metric;
  };
  await begin();
  const pending=await status("permission","Cancel microphone request");
  await grant();await waitSend();
  const speaking=await status("recording","Stop listening");
  await button.click();await begun;
  const writing=await status("transcribing","Cancel transcription");
  await p.getByRole("button",{name:"Cancel transcription"}).click();
  release();await delivered;
  await box.fill(draft);
  discarded(await read("layout"),1,draft,1);
  for(const m of [pending,speaking,writing]){
    assert.ok(m.inside && m.hit && m.clear);
    assert.ok(m.w>=44&&m.h>=44);
    assert.ok(m.needs>0&&m.available>=m.needs,"The full "+m.status+" status must fit");
  }
});

for(const kind of ["system","dropped","unrelated release"] as const)
test("only the matching browser shortcut can finish a held voice session / "+kind,opt,async t=>{
  const {p,begin,grant,read,waitSend,release,wire}=await setup(t,1280);
  if(kind==="unrelated release"){await begin();await grant();await waitSend()}
  await wire(true,42);
  if(kind!=="unrelated release"){
    await p.waitForFunction(()=>(window as any).audioProbe.state.requests===1);
    await grant();await waitSend();
    await wire(false,41);
    const interim=await read("wrong-key");
    assert.equal(interim.started,1);assert.equal(interim.ends,0);assert.deepEqual(interim.writes,[]);
  }
  release();await wire(false,42,kind==="dropped");
  if(kind==="system"){
    await p.getByText(words,{exact:true}).first().waitFor();
    const final=await read(kind);
    assert.equal(final.releases,1);assert.equal(final.rows,1);
    assert.deepEqual(final.writes,["/v1/transcribe","/v1/say"]);
  }else{
    if(kind==="unrelated release"){
      const interim=await read("system-v-button");
      assert.equal(interim.ends,0);assert.deepEqual(interim.writes,[]);
      await p.getByRole("button",{name:"Stop listening"}).click();
    }
    discarded(await read(kind),1);
  }
});
for(const state of ["permission","transcribing"] as const)
test("signing out ends a Talk request at "+state,opt,async t=>{
  const {p,begin,grant,button,waitSend,box,release,begun,delivered,read}=await setup(t,1280,"late");
  await begin();
  if(state==="transcribing"){await grant();await waitSend();await button.click();await begun}
  await p.locator(".cog").click();
  await p.getByRole("button",{name:/^Sign this .* out$/}).click();
  await p.locator(".door .digits").waitFor();
  if(state==="permission")await grant();
  else {release();await delivered;await p.waitForFunction(()=>(window as any).audioProbe.progress.late===1)}
  await p.getByText("I set up this server myself").click();
  await p.getByPlaceholder("Key of your server").fill("test-local-audit");
  await p.getByRole("button",{name:"Come in"}).click();await p.waitForSelector(".desk");
  assert.equal(await box.inputValue(),"");
  const d=await read("signout-"+state);
  discarded(d,state==="permission"?0:1,"",state==="permission"?0:1);
});

type Mic = Awaited<ReturnType<typeof setup>>;
async function spokenCase(t:TestContext,width:number){
  const m=await setup(t,width);
  const {p,w,wire,begin,grant,button,waitSend,begun,box}=m;
  const second=Number(w.db.prepare("insert into ais(preset,name,url,model,key,ok) values('openai','Workshop','https://example.invalid/v1','maple-2','',1)").run().lastInsertRowid);
  const route=p.locator(".head .reply-route");
  await route.filter({hasText:"spruce-1"}).waitFor();
  const choose=async (choice?:number)=>{
    await route.click();
    const select=p.getByRole("combobox",{name:"Reply model"});
    await select.waitFor();
    if(choice){
      await select.selectOption(String(choice));
      const saved=p.waitForResponse(r=>new URL(r.url()).pathname==="/v1/ais/reply");
      await p.getByRole("button",{name:"Use for replies",exact:true}).click();
      assert.equal((await saved).status(),200);
      await p.locator(".reply-name").filter({hasText:choice===second?"maple-2":"spruce-1"}).waitFor();
      assert.equal(w.replyView().replyChoice,choice);
    }
    await p.locator(".page").getByRole("button",{name:"Close",exact:true}).click();
    await route.filter({hasText:choice===second?"maple-2":"spruce-1"}).waitFor();
    await box.waitFor();
  };
  const record=async (keyed=false,when="transcription")=>{
    if(keyed){
      await wire(true,431);
      await p.waitForFunction(()=>(window as any).audioProbe.state.requests===1);
    }else await begin();
    if(when==="permission")await choose(second);
    await grant();await waitSend();
    if(when==="recording")await choose(second);
    if(keyed)await wire(false,431);else await button.click();
    await begun;
  };
  const finish=async()=>{
    m.release();await m.delivered;
    await p.waitForFunction(()=>!document.querySelector<HTMLTextAreaElement>(".field textarea")?.disabled);
  };
  return {...m,record,finish,choose,second};
}
async function confirmTranscript(m:Mic,id:number,expected:string){
  const {p,box,button,read,w}=m;
  assert.equal(await box.inputValue(),prompt);
  const edited=prompt+" A brief answer, please.";
  await box.fill(edited);
  const post=p.waitForRequest("**/v1/say");
  await button.click();
  const sent=(await post).postDataJSON();
  assert.equal(sent.text,edited);assert.equal(sent.replyBinding,w.replyBinding());
  await p.getByText(words,{exact:true}).first().waitFor();
  const d=await read("confirmed-"+expected);
  assert.deepEqual(d.calls,[id]);assert.equal(d.rows,1);
  assert.equal(d.writes.filter((x:string)=>x==="/v1/say").length,1);
  assert.equal(d.writes.filter((x:string)=>x==="/v1/transcribe").length,1);
  assert.equal(d.draft,"");
  assert.equal(await p.getByText(/Review the transcript/i).count(),0);
}
for (const [width,when,keyed] of [
  [390,"permission",false],[820,"recording",false],[1280,"transcription",false],
  [1280,"transcription",true],[390,"round trip",false],[820,"inspect",false]
] as const) test("the reply model of a voice message / "+when+" / "+(keyed?"paired":"Talk"),opt,async t=>{
  const m=await spokenCase(t,width);
  const {p,box,id,record,finish,choose,second,shot,read}=m;
  await record(keyed,when);
  if(when==="transcription" || when==="round trip")await choose(second);
  if(when==="round trip")await choose(id);
  if(when==="inspect")await choose();
  const name=when.replace(" ","-")+(keyed?"-key":"");
  await finish();
  if(when==="inspect"){
    await p.getByText(words,{exact:true}).first().waitFor();
    const d=await read(name);
    assert.equal(d.rows,1);assert.deepEqual(d.calls,[id]);
    assert.deepEqual(d.writes,["/v1/transcribe","/v1/say"]);return;
  }
  await p.waitForFunction(()=>!!document.querySelector<HTMLTextAreaElement>(".field textarea")?.value||!!document.querySelector(".talk .said"));
  const d=await read(name);
  await shot(name);
  assert.equal(d.rows,0);assert.deepEqual(d.calls,[]);assert.equal(d.draft,prompt);
  assert.equal(d.writes.filter((x:string)=>x==="/v1/say").length,0);
  assert.equal(d.releases,1);assert.equal(d.started,1);
  assert.equal(await p.getByText(/Review the transcript/i).isVisible(),true);
  assert.equal(await box.isDisabled(),false);
  await confirmTranscript(m,when==="round trip"?id:second,name);
});

test("a paired voice review leaves a typed message and file alone",opt,async t=>{
  const m=await spokenCase(t,1280);
  const {p,box,record,finish,choose,second,shot,read}=m;
  await box.fill(draft);
  await p.locator('.composer input[type=file]').first().setInputFiles({name:"draft.txt",mimeType:"text/plain",buffer:Buffer.from("Still here")});
  const file=p.locator(".files .chip");
  await file.waitFor();
  await record(true);await choose(second);await finish();
  const review=p.getByText("Review transcript",{exact:true});
  await p.waitForFunction(()=>!!document.querySelector(".agent-hold details")||!!document.querySelector(".talk .said"));
  const d=await read("file");
  await shot("kept-file");
  assert.deepEqual(d.calls,[]);assert.equal(d.rows,0);assert.equal(d.draft,draft);
  assert.equal(d.writes.some((x:string)=>/share|attachment|say/.test(x)),false);
  assert.equal(await file.count(),1);
  await review.click();
  assert.equal(await p.locator(".agent-hold details p").textContent(),prompt);
  const edit=p.getByRole("button",{name:"Use transcript",exact:true});
  await edit.click();
  assert.equal(await box.inputValue(),draft);assert.equal(await file.count(),1);
  await box.fill("");await file.locator("button").click();
  await edit.click();
  await confirmTranscript(m,second,"file");
});

for(const source of ["Talk","paired"] as const)
test("a changed reply route refused by the server keeps the spoken draft / "+source,opt,async t=>{
  const {p,w,record,finish,id,second,read,shot}=await spokenCase(t,820);
  await record(source==="paired");
  const binding=w.replyBinding();
  assert.equal(w.replyView().replyChoice,id);
  // Simulate a second authorized choice after the browser commits its request.
  await p.route("**/v1/say",async r=>{
    assert.equal(r.request().postDataJSON().replyBinding,binding);
    w.chooseReply(second);await r.continue();
  });
  const rejected=p.waitForResponse("**/v1/say");
  await finish();
  const response=await rejected;
  const body=await response.json();
  console.log("MODELREFUSAL",JSON.stringify({status:response.status(),held:!!body.beforeDispatch}));
  assert.equal(response.status(),409);
  assert.ok(body.beforeDispatch);
  await p.waitForFunction(()=>!!document.querySelector<HTMLTextAreaElement>(".field textarea")?.value||!!document.querySelector(".talk .said"));
  const d=await read(source+"-refused");await shot(source+"-refused");
  assert.equal(d.draft,prompt);assert.deepEqual(d.calls,[]);
  assert.equal(d.writes.filter((x:string)=>x==="/v1/say").length,1);
  assert.equal(d.rows,0);assert.equal(await p.locator(".talk .said").count(),0);
});
for(const width of [320,1280]) test("spoken review controls remain usable with another draft / "+width,opt,async t=>{
  const m=await spokenCase(t,width);
  const {p,w,box,record,choose,second,read,shot,finish}=m;
  if(width===320)await p.setViewportSize({width,height:520});
  await p.emulateMedia({colorScheme:width===320?"dark":"light"});
  await box.fill(draft);
  await record(true);await choose(second);await finish();
  await p.waitForFunction(()=>!!document.querySelector(".agent-hold details")||!!document.querySelector(".talk .said"));
  const d=await read("parked");
  assert.deepEqual(d.calls,[]);assert.equal(d.rows,0);
  const sizes=async()=>{
    const results=[];
    for(const name of ["Use transcript","Dismiss"]){
      const action=p.locator(".agent-hold").getByRole("button",{name,exact:true});
      await action.scrollIntoViewIfNeeded();
      results.push(await action.evaluate(el=>{
        const r=el.getBoundingClientRect();
        const editor=document.querySelector(".field textarea")!.getBoundingClientRect();
        return {height:r.height,width:r.width,hit:el.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2)),
          fits:r.top>=0&&r.left>=0&&r.right<=innerWidth&&r.bottom<=editor.top};
      }));
    }
    return results;
  };
  const actions=await sizes();await shot("voice-choices");
  console.log("TRANSCRIPTUI",JSON.stringify({width,actions}));
  await p.locator(".agent-hold").getByRole("button",{name:"Dismiss",exact:true}).click();
  assert.equal(await box.inputValue(),draft);
  assert.equal(await p.getByText("Review transcript",{exact:true}).count(),0);
  assert.equal(w.replyView().replyChoice,second);
  for(const a of actions)assert.ok(a.hit&&a.fits&&a.height>=44&&a.width>=44);
});

for(const returned of [false,true])
test("another paired session changes its model while the main chat is transcribing / "+(returned?"then switches back":"review first"),opt,async t=>{
  const m=await spokenCase(t,1280);
  const {p,w,box,id,record,finish,second,read,button,shot}=m;
  await record();
  const route=p.locator(".head .reply-route");
  const update=async(next:number,marker:string)=>{
    w.chooseReply(next);
    const reloaded=p.waitForResponse(r=>new URL(r.url()).pathname==="/v1/home");
    await p.evaluate(()=>document.dispatchEvent(new Event("visibilitychange")));
    assert.equal((await reloaded).status(),200);
    await route.filter({hasText:marker}).waitFor();
  };
  await update(second,"Review model");
  if(returned)await update(id,"spruce-1");
  await finish();
  await p.waitForFunction(()=>!!document.querySelector<HTMLTextAreaElement>(".field textarea")?.value||!!document.querySelector(".talk .said"));
  const d=await read("remote"+returned);
  await shot("remote-"+returned);
  assert.deepEqual(d.writes,["/v1/transcribe"]);
  assert.equal(d.rows,0);assert.equal(d.draft,prompt);
  if(!returned){
    assert.equal(await button.isDisabled(),true);
    await box.press("Enter");
    assert.deepEqual((await read("stale-enter")).writes,["/v1/transcribe"]);
    await route.click();await p.locator(".reply-name").filter({hasText:"maple-2"}).waitFor();
    await p.locator(".page").getByRole("button",{name:"Close",exact:true}).click();
    await route.filter({hasText:"maple-2"}).waitFor();
  }
  await confirmTranscript(m,returned?id:second,"remote"+returned);
});

test("a lost paired voice acknowledgement is never restored as an unsent draft",opt,async t=>{
  const {p,w,id,record,finish,read,box}=await spokenCase(t,1280);
  await record(true);
  let sent=0,accepted=false;
  await p.route("**/v1/say",async r=>{
    if(++sent!==1)return r.abort();
    const response=await r.fetch({maxRedirects:0,maxRetries:0});
    accepted=response.ok()&&Number.isSafeInteger((await response.json()).id);
    await r.fulfill({status:503,json:{error:"Receipt not returned."}});
  });
  const failed=p.waitForResponse("**/v1/say");await finish();
  assert.equal((await failed).status(),503);
  assert.ok(accepted);assert.equal(w.replyView().replyChoice,id);
  const completed=w.db.prepare("SELECT ok,reply FROM tasks WHERE client_ref IS NOT NULL");
  for(let i=0;i<150&&completed.get()?.ok!==1;i++)await new Promise(r=>setTimeout(r,20));
  assert.equal(completed.get()?.reply,words);
  const d=await read("lost-ack");
  assert.equal(sent,1);assert.equal(d.rows,1);assert.equal(await box.inputValue(),"");
  assert.equal(await p.getByText(/Review (the )?transcript/i).count(),0);
  assert.deepEqual(d.writes,["/v1/transcribe","/v1/say"]);assert.deepEqual(d.calls,[id]);
});
test("a voice draft for review follows its conversation and expires on sign-out",opt,async t=>{
  const m=await spokenCase(t,1280);
  const {p,box,record,finish,second,read,choose}=m;
  await record();await choose(second);await finish();
  await p.waitForFunction(()=>!!document.querySelector<HTMLTextAreaElement>(".field textarea")?.value||!!document.querySelector(".talk .said"));
  assert.equal(await box.inputValue(),prompt);
  await p.locator(".side .who").filter({hasText:"Orchard"}).first().click();
  assert.equal(await box.inputValue(),"");
  assert.equal(await p.getByText(/Review the transcript/i).isVisible(),false);
  await p.locator(".side .wingman").click();
  await p.getByText(/Review the transcript/i).waitFor();
  assert.equal(await box.inputValue(),prompt);
  await p.locator(".cog").click();
  await p.getByRole("button",{name:/^Sign this .* out$/}).click();
  await p.locator(".door .digits").waitFor();
  await p.getByText("I set up this server myself").click();
  await p.getByPlaceholder("Key of your server").fill("test-local-audit");
  await p.getByRole("button",{name:"Come in"}).click();await p.waitForSelector(".desk");
  await box.waitFor();
  const result=await read("after-login");
  assert.equal(result.draft,"");assert.deepEqual(result.calls,[]);assert.equal(result.rows,0);
  assert.equal(result.writes.filter((x:string)=>x==="/v1/say").length,0);
  assert.equal(await p.getByText(/Review the transcript/i).count(),0);
});
