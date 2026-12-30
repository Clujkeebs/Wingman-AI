import { test } from "node:test";
import assert from "node:assert/strict";
import { local } from "./audit-rig.ts";
test("withdrawn requests never reach a handler, worker or durable queue",async()=>{
  const {w,request,close,starts}=await local();
  try {
    const a=w.agents.create({name:"Drafts",role:"Summarize"});
    let calls=0;
    w.handle=async()=>{calls++;throw Error("should not run")};
    for(const path of ["say?json=1","say","agents/"+a.slug+"/say","codex/ask"]) {
      const p=await request(path,{text:"Remind me to call Jo, cancel that",ref:"withdraw-01",direct:true});
      assert.equal(p.status,409,path);
    }
    assert.equal(calls,0);
    assert.throws(()=>w.goals.start(a,"Prepare the report, scratch that"));
    assert.equal(w.agents.messages(a.id,10).length,0);
    assert.equal(w.db.prepare("select count(*) n from queue").get()!.n,0);
    assert.equal(starts(),0);
  }finally{await close()}
});

test("reconnect checks the saved owner utterance before opening an app, even for a steps-only queue",async()=>{
  const {w,close}=await local();
  try {
    const text="Open Notes. Actually cancel that";
    const parent=w.db.prepare("insert into tasks(ts,lane,text,origin) values(?,?,?,?)").run(Date.now(),"direct",text,"owner").lastInsertRowid;
    const enqueue=w.db.prepare("insert into queue(ts,lane,task,needs_device) values(?,?,?,1)");
    const id=enqueue.run(Date.now(),"direct",JSON.stringify({parentTask:Number(parent),steps:[],back:"example.app"})).lastInsertRowid;
    const id2=enqueue.run(Date.now(),"screen",JSON.stringify({goal:text,back:"example.app"})).lastInsertRowid;
    let opens=0;
    w.hands.openApp=async()=>{opens++;throw Error("synthetic app boundary")};
    await (w as any).drainConnected("ipad");
    assert.equal(opens,0);
    for(const key of [id,id2])assert.equal(w.db.prepare("select status from queue where id=?").get(key)!.status,"cancelled");
  } finally {await close()}
});

test("an old background job rechecks withdrawal before any Tact or worker request",async()=>{
  const {w,close,starts}=await local();
  try {
    let calls=0;
    (w.tact as any).start=async()=>{calls++;throw Error("synthetic boundary")};
    const id=w.db.prepare("insert into queue(ts,lane,task,status) values(?,'autopilot',?,'running')")
      .run(Date.now(),JSON.stringify({goal:"Prepare a report, scratch that",source:"chat"})).lastInsertRowid;
    const row=()=>w.db.prepare("select * from queue where id=?").get(id)!;
    await (w as any).runQueued(row(),new AbortController().signal);
    assert.equal(calls,0);
    assert.equal(starts(),0);
    assert.equal(row().status,"cancelled");
  } finally {await close()}
});

test("agent recovery filters withdrawn owner messages individually after restoring a checkpoint",async()=>{
  const {w,close,starts}=await local();
  try {
    const a=w.agents.create({name:"Drafts",role:"Summarize"});
    const first=w.agents.say(a.id,"owner","Email this, never mind");
    w.agents.read(first);
    const other=w.agents.say(a.id,"owner","Draft a summary");
    const id=w.db.prepare("insert into queue(ts,lane,task,status,checkpoint) values(?,'agent',?,'running',?)")
      .run(Date.now(),JSON.stringify({agent:a.id,why:"message"}),JSON.stringify([first])).lastInsertRowid;
    const row=()=>w.db.prepare("select * from queue where id=?").get(id)!;
    (w as any).smallProvider=()=>null;
    await (w as any).runQueued(row(),new AbortController().signal);
    assert.equal(starts(),0);
    assert.equal(row().status,"queued");
    assert.deepEqual(w.agents.unread(a.id),[other]);
    assert.equal(w.agents.take(a.id),"Draft a summary");
    assert.equal(w.agents.messages(a.id,50).filter(m=>m.who==="owner").length,2);
  } finally {await close()}
});
