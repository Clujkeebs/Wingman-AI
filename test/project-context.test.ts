import { test } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { join } from "node:path";
import { chromium, webkit } from "playwright-core";
import { Browsers } from "../src/hands/browser.ts";
import { COOKIE } from "../src/brain/doors.ts";
import { local } from "./audit-rig.ts";

type Capture={prompt:string; recent:string[][]; thread?:string};
const garden="Draft a short introduction to the Larkspring garden club.";
const radio="Draft a short introduction to the Brightfern radio club.";
const side="Is this basketball trade fair for the Northvale team?";
const revisit="Make it more concise.";
const names=["Larkspring","Brightfern","Northvale"];
const included=(s:string)=>names.filter(n=>s.includes(n));

async function contextRig(dir?:string) {
  const f=await local(dir);
  const {w,request}=f;
  const records:Capture[]=[];
  w.chatgpt.account=async()=>({connected:true});
  w.chatgpt.ask=async()=>{throw Error("Unexpected advice call")};
  w.chatgpt.agent=async job=>{
    const data=JSON.parse(job.prompt.split("\n<<<\n")[1]!.split("\n>>>")[0]!);
    records.push({prompt:job.prompt,recent:data.recent,thread:w.work.current?.thread});
    const goal=job.prompt.split("Current owner goal:\n").at(-1)!;
    const label=included(goal)[0]??"Revised";
    return {text:label+" is the fictional subject.",model:"fixture",input:10,output:6};
  };
  assert.equal((await request("ais/reply",{choice:"chatgpt"})).status,200);
  const route={replyBinding:w.replyBinding(),requireCodex:true,originDevice:"ipad"};
  const make=(text:string,thread?:string)=>({...route,ref:randomUUID(),text,...(thread?{thread}:{})});
  async function deliver(input:ReturnType<typeof make>,main=false){
    const n=records.length;
    const r=await request(main?"say-bound?json=1":"work/say?json=1",input);
    assert.equal(r.status,200,JSON.stringify(r.data));
    assert.equal(r.data.ok,true,JSON.stringify(r.data));
    assert.equal(r.data.lane,"quick");
    assert.equal(records.length,n+1);
    const capture=records.at(-1)!;
    assert.equal(capture.thread,r.data.thread);
    console.log("HISTORY",JSON.stringify({room:main?"main":"work",ask:included(input.text),
      prior:included(JSON.stringify(capture.recent)),bytes:Buffer.byteLength(JSON.stringify(capture.recent))}));
    return {input,data:r.data,capture};
  }
  return {...f,make,deliver,records};
}

test("model receives only the chosen work conversation, including after a basketball tangent",async()=>{
  const f=await contextRig();
  try{
    const a=await f.deliver(f.make(garden));
    const b=await f.deliver(f.make(radio));
    const casual=await f.deliver(f.make(side),true);
    const followA=await f.deliver(f.make(revisit,a.data.thread));
    const followB=await f.deliver(f.make(revisit,b.data.thread));
    const followMain=await f.deliver(f.make(revisit),true);
    assert.notEqual(a.data.thread,b.data.thread);
    assert.deepEqual([a,b,casual,followA,followB,followMain].map(x=>included(JSON.stringify(x.capture.recent))),
      [[],[],[],["Larkspring"],["Brightfern"],["Northvale"]]);
    for(const [entry,label] of [[followA,"Larkspring"],[followB,"Brightfern"],[followMain,"Northvale"]] as const){
      assert.deepEqual(included(entry.capture.prompt),[label]);
      assert.equal(entry.capture.recent.length,1);
      assert.equal(entry.capture.recent[0]![1],label+" is the fictional subject.");
    }
    const replay=await f.request("work/say?json=1",followA.input);
    assert.equal(replay.status,200);assert.equal(replay.data.task,followA.data.task);
    assert.equal(f.records.length,6);assert.equal(f.starts(),0);
  }finally{await f.close()}
});

test("reopening storage retains the intended conversation beyond five other successful turns",async()=>{
  let f=await contextRig();
  try{
    const a=await f.deliver(f.make(garden));
    for(let i=0;i<6;i++)await f.deliver(f.make(radio+" Style "+i+"."));
    const directory=f.dataDir;
    await f.close();f=await contextRig(directory);
    const back=await f.deliver(f.make(revisit,a.data.thread));
    assert.deepEqual(included(back.capture.prompt),["Larkspring"]);
    assert.deepEqual(back.capture.recent,[[garden,a.data.say]]);
    assert.equal(back.data.thread,a.data.thread);
    assert.equal(f.starts(),0);
  }finally{await f.close()}
});

test("recent context respects a reset while saved work is still available for review",async()=>{
  const f=await contextRig();
  try {
    const a=await f.deliver(f.make(garden));
    assert.equal((await f.request("context/reset",{})).status,200);
    const follow=await f.deliver(f.make(revisit,a.data.thread));
    assert.deepEqual(follow.capture.recent,[]);
    assert.equal(f.w.work.state(a.input.ref),"completed");
    assert.equal(f.w.work.history(a.data.thread)?.turns.length,2);
  }finally{await f.close()}
});

for(const hidden of ["uncertain","mismatched","sensitive","test","incomplete"]){
  test("recent model input skips "+hidden+" work without restoring it to main",async()=>{
    const f=await contextRig();
    try {
      const a=await f.deliver(f.make(garden));
      const db=f.w.db;
      if(hidden==="uncertain")db.prepare("update owner_work set state='uncertain' where ref=?").run(a.input.ref);
      if(hidden==="mismatched")db.prepare("update owner_work set task=null where ref=?").run(a.input.ref);
      if(hidden==="sensitive")db.prepare("update tasks set reply=? where id=?").run("The Larkspring article explains password safety.",a.data.task);
      if(hidden==="test")db.prepare("update tasks set origin='test' where id=?").run(a.data.task);
      if(hidden==="incomplete")db.prepare("update tasks set done_ms=null where id=?").run(a.data.task);
      const main=await f.deliver(f.make(revisit),true);
      assert.deepEqual(included(main.capture.prompt),[]);
      if(hidden!=="uncertain"){
        const work=await f.deliver(f.make(revisit,a.data.thread));
        assert.deepEqual(work.capture.recent,[]);
      }
      assert.equal(f.starts(),0);
    }finally{await f.close()}
  });
}

test("main chat still finds its last reply behind newer unrelated work",async()=>{
  const f=await contextRig();
  try{
    const root=await f.deliver(f.make(side),true);
    for(let i=0;i<6;i++)await f.deliver(f.make(garden+" Style "+i+"."));
    const follow=await f.deliver(f.make(revisit),true);
    assert.deepEqual(follow.capture.recent,[[side,root.data.say]]);
    assert.deepEqual(included(follow.capture.prompt),["Northvale"]);
  }finally{await f.close()}
});

const wk=process.env.WINGMAN_TEST_WEBKIT;
for(const width of [390,820,1280])
test("paired browser keeps its own reply when switching between two native work conversations at "+width,
  {skip:!wk&&!Browsers.here?"no browser":false,timeout:54000},async t=>{
  const f=await contextRig();
  const engine=wk?webkit:chromium;
  const b=await engine.launch({headless:true,executablePath:wk||process.env.WINGMAN_CHROMIUM});
  t.after(async()=>{await b.close();await f.close()});
  const p=await b.newPage({viewport:{width,height:width===390?844:940},
    hasTouch:width<1000,reducedMotion:"reduce",colorScheme:width===820?"dark":"light"});
  const errors:string[]=[];
  p.on("pageerror",e=>errors.push(e.message));p.setDefaultTimeout(10000);
  const send=async(text:string,label:string)=>{
    const box=p.locator(".field textarea");
    if(!await box.isVisible())await p.locator(".side .wingman").click();
    await box.fill(text);
    const ack=p.waitForResponse(r=>new URL(r.url()).pathname==="/v1/say");
    await p.locator(".field").getByRole("button",{name:"Send",exact:true}).click();
    const response=await ack;
    assert.equal(response.status(),200);
    assert.equal(response.request().postDataJSON().replyBinding,f.w.replyBinding());
    const turn=p.locator(".turn").filter({has:p.locator(".you").filter({hasText:text})});
    await turn.locator(".said").filter({hasText:label+" is the fictional subject."}).waitFor();
    return f.records.at(-1)!;
  };
  const a=await f.deliver(f.make(garden));
  const bRoom=await f.deliver(f.make(radio));
  await p.goto("http://127.0.0.1:"+f.port+"/app");
  await p.getByText("I set up this server myself").click();
  await p.getByPlaceholder("Key of your server").fill("test-local-audit");
  await p.getByRole("button",{name:"Come in"}).click();
  await p.waitForSelector(".desk");
  const casual=await send(side,"Northvale");
  const back=await f.deliver(f.make(revisit,a.data.thread));
  await p.reload();await p.waitForSelector(".desk");
  const root=await send("Can you simplify that?","Revised");
  const views=[casual,back.capture,root].map(r=>included(JSON.stringify(r.recent)));
  console.log("PAIRED",JSON.stringify({width,views,calls:f.records.length}));
  if(process.env.PROOF_DIR)await p.screenshot({path:join(process.env.PROOF_DIR,process.env.PHASE+"-"+width+"-return.png")});
  assert.deepEqual(views,[[],["Larkspring"],["Northvale"]]);
  assert.equal(f.records.length,5);
  assert.equal(f.w.work.state(bRoom.input.ref),"completed");
  assert.equal(f.w.work.state(a.input.ref),"completed");
  assert.equal(await p.locator(".turn .you").filter({hasText:side}).count(),1);
  const shown=await p.locator(".turn .you").allTextContents();
  console.log("MAINVIEW",JSON.stringify({width,count:shown.length,other:shown.filter(t=>t===garden||t===radio||t===revisit).length}));
  assert.deepEqual(shown,[side,"Can you simplify that?"]);
  const draft="  Friday is still open.  ";
  await p.locator(".field textarea").fill(draft);
  if(!await p.locator(".side").isVisible())await p.locator(".head .back").click();
  await p.getByRole("button",{name:"Tasks",exact:true}).click();
  const panel=p.locator(".room .task-page");
  await panel.getByRole("button").filter({hasText:radio}).waitFor();
  await panel.getByRole("button").filter({hasText:garden}).click();
  await panel.getByText("Larkspring is the fictional subject.",{exact:true}).waitFor();
  await panel.getByText("Reply saved",{exact:true}).waitFor();
  assert.ok(await panel.evaluate(el=>el.scrollWidth<=el.clientWidth+1));
  assert.equal(await p.locator(".field textarea").inputValue(),draft);
  assert.equal(f.records.length,5);
  if(process.env.PROOF_DIR)await p.screenshot({path:join(process.env.PROOF_DIR,process.env.PHASE+"-"+width+"-access.png")});
  assert.equal(f.starts(),0);assert.deepEqual(errors,[]);
});

test("two live model conversations keep separate histories while a duplicate joins only its original",async()=>{
  const f=await contextRig();
  let release!:()=>void,enter!:()=>void;
  const ready=new Promise<void>(r=>enter=r),hold=new Promise<void>(r=>release=r);
  try{
    const a=await f.deliver(f.make(garden));
    const b=await f.deliver(f.make(radio));
    const original=f.w.chatgpt.agent;
    f.w.chatgpt.agent=async(job,signal)=>{
      const result=await original(job,signal);
      if(f.w.work.current?.thread===a.data.thread){enter();await hold}
      return result;
    };
    const input=f.make(revisit,a.data.thread);
    const inflight=f.request("work/say?json=1",input);
    assert.equal(await Promise.race([ready.then(()=>"held"),inflight.then(()=>"early")]),"held");
    const duplicate=f.request("work/say?json=1",input);
    const next=await f.deliver(f.make(revisit,b.data.thread));
    assert.equal(f.w.work.state(input.ref),"running");
    assert.equal(f.w.work.state(next.input.ref),"completed");
    release();
    const [first,retry]=await Promise.all([inflight,duplicate]);
    assert.equal(first.status,200);assert.equal(retry.status,200);
    assert.equal(first.data.task,retry.data.task);
    assert.equal(first.data.thread,retry.data.thread);
    assert.equal(f.records.length,4);
    assert.deepEqual(f.records.slice(2).map(x=>[x.thread,...included(x.prompt)]),
      [[a.data.thread,"Larkspring"],[b.data.thread,"Brightfern"]]);
    assert.equal(f.starts(),0);
  }finally{release();await f.close()}
});

test("main conversation keeps a safe owner request without echoing a sensitive reply",async()=>{
  const f=await contextRig();
  try {
    const a=await f.deliver(f.make(garden),true);
    f.w.db.prepare("update tasks set reply=? where id=?").run("Northvale password policy guidance.",a.data.task);
    const next=await f.deliver(f.make(revisit),true);
    assert.deepEqual(next.capture.recent,[[garden,""]]);
    assert.deepEqual(included(next.capture.prompt),["Larkspring"]);
    assert.equal(f.starts(),0);
  }finally{await f.close()}
});

async function pairedRead(f:Awaited<ReturnType<typeof contextRig>>) {
  const base="http://127.0.0.1:"+f.port;
  const owner=f.w.doors.make("Tablet");
  return async(n:number,main=true)=>{
    const r=await fetch(base+"/v1/tasks?n="+n,{headers:{cookie:COOKIE+"="+owner.key,origin:base,
      "sec-fetch-site":"same-origin",...(main?{"x-wingman-main-chat":"1"}:{})}});
    assert.equal(r.status,200);
    const rows=await r.json() as {id:number;text:string;workState:string|null}[];
    return {rows,work:r.headers.get("x-wingman-open-work"),cache:r.headers.get("cache-control")};
  };
}

test("paired main conversation survives over forty newer project messages, even with the same text",async()=>{
  const f=await contextRig();
  try {
    const read=await pairedRead(f);
    const first=await f.deliver(f.make(garden),true);
    const latest=await f.deliver(f.make(side),true);
    for(let i=0;i<42;i++)await f.deliver(f.make(garden));
    const board=await read(100,false),main=await read(40);
    const legacy=await f.request("tasks?n=100");
    console.log("MAINDEPTH",JSON.stringify({board:board.rows.length,legacy:legacy.data.length,main:main.rows.length}));
    assert.equal(board.rows.length,44);assert.equal(board.work,null);
    assert.deepEqual(board.rows,legacy.data);
    assert.equal(board.rows.filter(r=>r.workState==="completed").length,42);
    assert.deepEqual(main.rows.map(r=>r.id),[latest.data.task,first.data.task]);
    assert.equal(main.work,"0");assert.match(main.cache??"",/no-store/);
    assert.equal(f.records.length,44);assert.equal(f.starts(),0);
  } finally {await f.close()}
});

test("paired main conversation excludes both halves of an incomplete link and a waiting task",async()=>{
  const f=await contextRig();
  try{
    const read=await pairedRead(f);
    const root=await f.deliver(f.make(side),true);
    const a=await f.deliver(f.make(garden)),b=await f.deliver(f.make(radio)),c=await f.deliver(f.make(radio));
    f.w.db.prepare("UPDATE owner_work SET task=null WHERE ref=?").run(a.input.ref);
    f.w.db.prepare("UPDATE tasks SET client_ref=null WHERE id=?").run(b.data.task);
    f.w.db.prepare("UPDATE owner_work SET state='waiting' WHERE ref=?").run(c.input.ref);
    const main=await read(40);
    assert.deepEqual(main.rows.map(r=>r.id),[root.data.task]);
    assert.equal(main.work,"1");
    assert.equal((await read(100,false)).rows.length,4);
    assert.equal(f.records.length,4);assert.equal(f.starts(),0);
  }finally{await f.close()}
});

for(const legacy of [false,true])
test("paired browser keeps a live project out of chat while offering its scoped controls on "+(legacy?"unscoped":"scoped")+" history",
  {skip:!wk&&!Browsers.here?"no browser":false,timeout:54000},async t=>{
    const f=await contextRig();
    const b=await (wk?webkit:chromium).launch({headless:true,executablePath:wk||process.env.WINGMAN_CHROMIUM});
    let release!:()=>void,enter!:()=>void;
    const started=new Promise<void>(r=>enter=r), hold=new Promise<void>(r=>release=r);
    let pending:ReturnType<typeof f.request>|undefined;
    t.after(async()=>{release();await pending;await b.close();await f.close()});
    const p=await b.newPage({viewport:{width:380,height:640},hasTouch:true,reducedMotion:"reduce"});
    p.setDefaultTimeout(10500);
    const writes:string[]=[],errors:string[]=[];
    let reads=0;
    p.on("pageerror",e=>errors.push(e.message));
    p.on("request",r=>{
      const u=new URL(r.url());
      if(u.pathname==="/v1/tasks" && u.search==="?n=40")reads++;
      if(r.method()==="POST" && u.pathname.startsWith("/v1/"))writes.push(u.pathname);
    });
    if(legacy)await p.route(/\/v1\/tasks\?n=40$/,r=>{
      const headers=r.request().headers();delete headers["x-wingman-main-chat"];
      return r.continue({headers});
    });
    await f.deliver(f.make(side),true);
    await p.goto("http://127.0.0.1:"+f.port+"/app");
    await p.getByText("I set up this server myself").click();
    await p.getByPlaceholder("Key of your server").fill("test-local-audit");
    await p.getByRole("button",{name:"Come in"}).click();
    await p.locator(".turn .you").filter({hasText:side}).waitFor();
    const draft="  What about the second pick?  ";
    const box=p.locator(".field textarea");
    await box.fill(draft);
    const run=f.w.chatgpt.agent;
    f.w.chatgpt.agent=async(job,signal)=>{enter();await hold;return run(job,signal)};
    const msg=f.make(garden);
    const ack=p.waitForResponse(r=>new URL(r.url()).pathname==="/v1/tasks" && new URL(r.url()).search==="?n=40");
    pending=f.request("work/say?json=1",msg);
    await started;
    const reply=await ack;
    await p.locator(".composer .halt").waitFor();
    const label=await p.locator(".composer .halt").innerText();
    console.log("MAINLIVE",JSON.stringify({legacy,label,count:await p.locator(".turn .you").count(),reads}));
    assert.equal(label,"View tasks");
    assert.equal(reply.headers()["x-wingman-open-work"],legacy?undefined:"1");
    assert.deepEqual(await p.locator(".turn .you").allTextContents(),[side]);
    assert.equal(await p.locator(".turn .spin").count(),0);
    assert.ok(await p.locator(".field").evaluate(el=>el.scrollWidth<=el.clientWidth+1));
    if(process.env.PROOF_DIR)await p.screenshot({path:join(process.env.PROOF_DIR,process.env.PHASE+"-live-"+legacy+".png")});
    for(const width of [380,320,820,1280,380]){
      await p.setViewportSize({width,height:640});
      await p.evaluate(()=>new Promise<void>(r=>requestAnimationFrame(()=>requestAnimationFrame(()=>r()))));
      const fit=await p.locator(".field").evaluate(el=>{
        const box=el.querySelector("textarea")!,send=el.querySelector<HTMLButtonElement>(".talkkey")!;
        const controls=[...el.querySelectorAll<HTMLButtonElement>("button")].filter(b=>b.offsetHeight);
        const hit=controls.every(b=>{
          const rect=b.getBoundingClientRect();
          return rect.width>=44 && rect.height>=44 && b.contains(document.elementFromPoint(rect.x+rect.width/2,rect.y+rect.height/2));
        });
        return {width:innerWidth,send:send.innerText.trim(),hit,count:controls.length,
          visible:box.scrollHeight<=box.clientHeight+1,clip:box.scrollHeight-box.clientHeight,
          sendWidth:send.offsetWidth,editorWidth:box.offsetWidth,overflow:el.scrollWidth-el.clientWidth};
      });
      console.log("MAINFIELD",JSON.stringify(fit));
      assert.equal(fit.send,"Send");
      assert.ok(fit.hit&&fit.count===3&&fit.visible&&fit.editorWidth>=84&&fit.overflow<=1,JSON.stringify(fit));
      assert.equal(await box.inputValue(),draft);
    }
    await p.locator(".composer .halt").click();
    const panel=p.locator(".room .task-page");
    await panel.getByRole("button").filter({hasText:garden}).click();
    await panel.getByRole("button",{name:"Cancel task",exact:true}).waitFor();
    assert.equal(f.w.work.state(msg.ref),"running");
    release();assert.equal((await pending).data.ok,true);
    await panel.getByText("Larkspring is the fictional subject.",{exact:true}).waitFor();
    await p.locator(".composer .halt").waitFor({state:"hidden"});
    assert.deepEqual(await p.locator(".turn .you").allTextContents(),[side]);
    assert.equal(await box.inputValue(),draft);
    assert.deepEqual(writes,[]);assert.deepEqual(errors,[]);
    assert.equal(f.w.work.state(msg.ref),"completed");
    assert.equal(f.records.length,2);assert.equal(f.starts(),0);
    console.log("MAINDONE",JSON.stringify({legacy,reads,writes,modelCalls:f.records.length}));
    assert.ok(reads<=3,"at most initial, acknowledgment and finish reads");
    // Reopen with a genuinely unconfirmed ledger state. Keep the warning
    // actionable without turning either the result or its prompt into chat.
    f.w.db.prepare("UPDATE owner_work SET state='uncertain' WHERE ref=?").run(msg.ref);
    await p.reload();
    const warning = p.getByRole("status").filter({hasText:"Outcome unknown."});
    await warning.waitFor();
    assert.equal(await warning.count(),1);
    assert.deepEqual(await p.locator(".turn .you").allTextContents(),[side]);
    assert.equal(await p.locator(".turn .said").filter({hasText:"Larkspring"}).count(),0);
    if(process.env.PROOF_DIR)await p.screenshot({path:join(process.env.PROOF_DIR,process.env.PHASE+"-warning-"+legacy+".png")});
    await p.locator(".composer").getByRole("button",{name:"View tasks"}).click();
    await panel.getByRole("button").filter({hasText:garden}).click();
    await panel.getByText("Outcome unknown",{exact:true}).first().waitFor();
    assert.equal(await panel.getByRole("button",{name:"Restart task"}).count(),0);
    assert.deepEqual(writes,[]);assert.deepEqual(errors,[]);
    assert.equal(f.records.length,2);assert.equal(f.starts(),0);
  });
