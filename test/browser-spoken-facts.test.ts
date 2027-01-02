import {test} from "node:test";
import assert from "node:assert/strict";
import {join} from "node:path";
import {chromium,webkit} from "playwright-core";
import {Browsers} from "../src/hands/browser.ts";
import {MAX_TEXT} from "../src/brain/speech.ts";
import {local} from "./audit-rig.ts";

const wk=process.env.WINGMAN_TEST_WEBKIT,engine=wk?webkit:chromium;
const opt={skip:!wk&&!Browsers.here?"No local browser":false,timeout:70_000};
type Story={id:string;reply:string;spoken:string;hold?:boolean;partial?:boolean};
const capped=Array.from({length:15},(_,i)=>"Stop "+(i+1)+" includes the old rail station, the flower market and the little museum on the hill.");
const ordinary=(id:string,line:string):Story=>({id,reply:line,spoken:line});
const sections:Record<string,Story[]>={
  limits:[
    {id:"code-only",reply:"```example\norchard-demo\n```",spoken:"",hold:true},
    {id:"long-token",reply:"X".repeat(MAX_TEXT+1),spoken:"",hold:true},
    {id:"cap",reply:capped.join(" "),spoken:capped.slice(0,14).join(" "),partial:true}
  ],
  shopping:[
    ordinary("price","The fare is $19.95 before tax. Add $1.50 for the seat, not $5."),
    ordinary("credit","The store owes you $1,204.08. Shipping is excluded."),
    ordinary("quantity","Buy 1.5 kg of apples and 0.75 kg of pears. Leave the peaches."),
    ordinary("percent","Revenue rose 4.8%, but the margin fell 0.6 percentage points.")
  ],
  trips:[
    ordinary("zones","Leave at 8:05 a.m. PT, not 8:50 a.m. ET. Boarding closes early."),
    ordinary("names","Dr. Rivera will meet Ms. Patel by Gate 6. The voucher is for two."),
    ordinary("trail","The first stop is 4.25 miles from the trailhead, not 42 miles."),
    ordinary("clock","The transfer is at 13:05 UTC. Arrive by 12:45 UTC.")
  ],
  software:[
    ordinary("build","Version 2.4.10 requires Node 20.18.1. Keep the lockfile."),
    ordinary("address","Use the local address 127.0.0.1 on port 4000."),
    ordinary("contrast","Rated 4.6 out of 5, not 5 out of 5. No purchase is authorized."),
    ordinary("two","Please save the design. Do not publish it.")
  ],
  excerpts:[
    {id:"source",reply:"Visit https://example.invalid/orders?tag=orchard-demo for details. No booking yet.",spoken:"Visit a link for details. No booking yet."},
    {id:"linked",reply:"See [the guide](https://example.invalid/page?code=orchard-demo). The total is $20.",spoken:"See the guide. The total is $20."},
    {id:"code",reply:"Keep the note.\n~~~txt\norchard-demo\n~~~\nThe rest stays private.",spoken:"Keep the note. The rest stays private."},
    {id:"truncated",reply:"The patch is ready.\n```text\norchard-demo",spoken:"The patch is ready."},
    {id:"inline",reply:"Use the sample `answer(input, 'orchard-demo')` only in a test.",spoken:"Use the sample only in a test."}
  ],
  longer:[
    ordinary("paragraph","The packing list includes "+Array.from({length:37},(_,i)=>"labelled bundle "+(i+1)).join(", ")+", but excludes the camera."),
    ordinary("copies","Print 1 copy for review. Print 1 copy for review. Do not email either."),
    ordinary("mixed","Bring a bottle. Keep 2.25 litres of water per person for each day of the hike.")
  ]
};

for(const [group,stories] of Object.entries(sections))
test("Read aloud preserves the answer through the selected speech service / "+group,opt,async t=>{
  const old=process.env.WINGMAN_TTS;process.env.WINGMAN_TTS="off";
  const f=await local(),w=f.w;
  const id=Number(w.db.prepare("insert into ais(preset,name,url,model,key,ok) values('openai','Garden','https://example.invalid/v1','orchard','',1)").run().lastInsertRowid);
  w.chooseReply(id);
  const width=group==="shopping"?390:group==="trips"?820:1280;
  const b=await engine.launch({headless:true,executablePath:wk||process.env.WINGMAN_CHROMIUM});
  const p=await b.newPage({viewport:{width,height:width===390?844:950},hasTouch:width<1000,reducedMotion:"reduce"});
  const spoken:string[]=[],sent:string[]=[],errors:string[]=[],unwanted:string[]=[];
  let text="",chats=0;
  w.ais.chat=async a=>{chats++;return {text,model:a.model,input:5,output:100} as any};
  w.ais.fetcher=async(url,options)=>{
    if(url!=="https://example.invalid/v1/audio/speech"){unwanted.push("unexpected request");throw Error("No real provider")}
    const request=JSON.parse(String(options?.body));
    if(request.voice!=="coral")unwanted.push("unexpected voice");
    spoken.push(request.input);
    return new Response(new Uint8Array(512));
  };
  t.after(async()=>{
    await b.close();await f.close();
    if(old===undefined)delete process.env.WINGMAN_TTS;else process.env.WINGMAN_TTS=old;
    assert.equal(f.starts(),0);assert.deepEqual(errors,[]);assert.deepEqual(unwanted,[]);
  });
  p.on("pageerror",e=>errors.push(e.message));
  p.on("request",r=>{
    if(new URL(r.url()).pathname==="/v1/speech")sent.push(r.postDataJSON().text);
  });
  await p.addInitScript({content:`
    localStorage.setItem("voice","own:${id}:coral");
    window.Audio=class {
      async play(){setTimeout(()=>this.onended?.(),90)}
      pause(){this.onpause?.()}
    };
  `});
  p.setDefaultTimeout(7200);
  await p.goto("http://127.0.0.1:"+f.port+"/app");
  await p.getByText("I set up this server myself").click();
  await p.getByPlaceholder("Key of your server").fill("test-local-audit");
  await p.getByRole("button",{name:"Come in"}).click();await p.waitForSelector(".desk");
  const box=p.locator(".field textarea"),read=p.locator(".acts").getByRole("button",{name:"Read aloud",exact:true});
  if(!await box.isVisible())await p.locator(".side .wingman").click();
  const misses:string[]=[];
  for(const [i,item] of stories.entries()){
    spoken.length=sent.length=0;text=item.reply;
    const prompt="How would you explain the example on card "+(i+1)+"?";
    await box.fill(prompt);await box.press("Enter");
    await p.locator(".turn").filter({hasText:prompt}).locator(".said").waitFor();
    await read.waitFor();
    const draft="  Ask about "+group+" later.  ";
    await box.fill(draft);
    if(item.hold){
      await p.locator(".note.on").waitFor({state:"detached"});
      await read.click();
      const status=p.locator(".note.on[role=status]").filter({hasText:/can.t read this aloud/});
      await status.waitFor();
      await p.evaluate(()=>new Promise<void>(r=>requestAnimationFrame(()=>requestAnimationFrame(()=>r()))));
      console.log("SAYLIMIT",JSON.stringify({id:item.id,posted:sent.length,calls:spoken.length}));
      assert.equal(await box.inputValue(),draft);assert.equal(sent.length,0);assert.equal(spoken.length,0);
      continue;
    }
    const first=p.waitForResponse("**/v1/speech");
    await read.click();const response=await first;await response.finished();
    await p.waitForFunction(()=>Array.from(document.querySelectorAll(".acts button")).some(x=>x.textContent==="Read aloud"));
    if(item.partial){
      await p.getByRole("status").filter({hasText:/read the first part/}).waitFor();
      assert.equal(sent.length,14);
    }
    if((i===0||item.partial)&&process.env.PROOF_DIR)await p.screenshot({path:join(process.env.PROOF_DIR,process.env.PHASE+"-"+width+"-"+group+".png")});
    assert.equal(await box.inputValue(),draft);
    const actual=spoken.join(" "),extra=sent.some(s=>s.includes("orchard-demo"));
    console.log("SAYFACT",JSON.stringify({id:item.id,status:response.status(),width,sent,spoken,extra,
      exact:item.spoken===actual,longest:Math.max(...sent.map(s=>s.length))}));
    if(item.spoken!==actual||extra||sent.length!==spoken.length||!response.ok()||sent.some(s=>s.length>MAX_TEXT))misses.push(item.id);
  }
  assert.equal(chats,stories.length);
  assert.deepEqual(misses,[]);
});
