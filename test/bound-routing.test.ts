import {test} from "node:test";
import assert from "node:assert/strict";
import {randomUUID} from "node:crypto";
import {local} from "./audit-rig.ts";
import {kvGet,kvSet} from "../src/core/db.ts";

test("bound chat cannot use a stale binding, missing reservation, stream, or early-ack bypass",async()=>{
  const {w,request,close,starts}=await local();
  try {
    const ais=(await request("ais")).data, path="say-bound?json=1";
    const body={ref:randomUUID(),text:"status",replyBinding:ais.replyBinding,source:"voice"};
    assert.equal(ais.boundWrites,1);
    const count=()=>w.db.prepare("select count(*) n from tasks").get()!.n;
    for(const invalid of [{replyBinding:"0".repeat(64)},{replyBinding:undefined},{ref:undefined},{ack:true},{requireCodex:true},{test:true},{text:""}]){
      assert.ok([400,409].includes((await request(path,{...body,...invalid})).status));
    }
    assert.equal((await request("say-bound",body)).status,405);
    assert.equal((await request(path,body,"wrong")).status,401);
    assert.equal(count(),0);
    assert.equal(kvGet(w.db,"turn:v1:"+body.ref),undefined);
    const out=await request(path,body);
    assert.equal(out.status,200);
    assert.ok(out.data.say);
    assert.equal((await request(path,body)).data.task,out.data.task);
    assert.equal((await request(path,{...body,text:"status?"})).status,409);
    assert.equal((await request("say?json=1",{ref:body.ref,text:"status"})).status,409);
    assert.equal(count(),1);
    assert.equal(starts(),0);
  } finally {await close()}
});

test("an interrupted bound reservation stays uncertain across reopen and endpoint changes",async()=>{
  const h=await local(), path="say-bound?json=1";
  const b={text:"status",ref:randomUUID(),replyBinding:(await h.request("ais")).data.replyBinding};
  try {
    (h.w as any).handleOn=async()=>{throw Error("interrupted before first row")};
    assert.equal((await h.request(path,b)).status,500);
    assert.ok(kvGet(h.w.db,"turn:v1:"+b.ref));
  }finally{await h.close()}
  const next=await local(h.dataDir);
  try {
    for (const p of [path,"say?json=1","work/say?json=1"]) assert.equal((await next.request(p,b)).status,409);
    assert.equal((await next.request("deliveries/"+b.ref)).data.uncertain,true);
    assert.equal(next.w.db.prepare("select count(*) n from tasks").get()!.n,0);
    assert.equal(next.starts(),0);
  }finally{await next.close()}
});

test("direct voice, typed answers and status are isolated and require the expected decision shape",async()=>{
  const {w,request,close,starts}=await local();
  try{
    const a=w.agents.create({name:"Scout",role:"Draft"}), path="agents/"+a.slug, key="agent:options:"+a.id;
    w.agents.set(a.id,{status:"waiting"});
    const q={id:"rev01",q:"Which color?",options:["Red","Blue"]};
    kvSet(w.db,key,JSON.stringify(q));
    w.agentWorkerEligible=()=>false;
    const status={text:"Any updates on this?",direct:true,ref:randomUUID()};
    const choice={text:"Blue",question:q.id,direct:true,ref:randomUUID()};
    const count=()=>w.db.prepare("select count(*) n from queue").get()!.n;
    assert.equal((await request(path)).data.boundDecisions,1);
    for(const [p,b] of [["status",choice],["status",{...status,text:"Stop"}],["decide",{...choice,direct:false}],["decide",{...choice,question:undefined,intent:"answer"}],["decide",{...choice,ref:undefined}]] as const)
      assert.equal((await request(path+"/"+p,b)).status,400);
    assert.equal(w.agents.messages(a.id,40).length,0);
    const r=await request(path+"/status",status);
    assert.equal(r.data.kind,"status");assert.equal(r.data.ref,status.ref);
    assert.equal(r.data.state,"blocked");assert.deepEqual(await request(path+"/status",status),r);
    assert.equal((await request(path+"/decide",{...choice,ref:status.ref})).status,409);
    assert.equal((await request(path+"/decide",{...choice,question:"old",ref:randomUUID()})).status,409);
    for(const b of [choice,{...choice,intent:"answer",ref:randomUUID()}]){
      const no=await request(path+"/decide",b);
      assert.equal(no.data.reason,"worker");assert.deepEqual(await request(path+"/decide",b),no);
      assert.equal((await request(path+"/deliveries/"+b.ref)).data.kind,"blocked");
    }
    assert.equal(count(),0);assert.deepEqual((await request(path)).data.asks,q);
    assert.equal(w.agents.messages(a.id,40).length,2);
    w.agentWorkerEligible=()=>true;
    const send={...choice,ref:randomUUID()};
    const [first,repeat]=await Promise.all([request(path+"/decide",send),request(path+"/decide",send)]);
    assert.equal(first.data.kind,"answer");assert.equal(first.data.ref,send.ref);
    assert.deepEqual(repeat,first);assert.equal(count(),1);assert.equal(starts(),0);
  }finally{await close()}
});

import {openDb} from "../src/core/db.ts";
import {join} from "node:path";
import {quarantineForRollback,requireWritableService} from "../src/brain/rollback.ts";
import {Wingman} from "../src/brain/wingman.ts";

test("offline hold preserves interrupted receipts, prevents queue replay, and refuses a worker boot",async()=>{
 const h=await local();
 const ref=randomUUID();
 try {
   const b={ref,text:"status",replyBinding:(await h.request("ais")).data.replyBinding};
   (h.w as any).handleOn=async()=>{throw Error("interruption")};
   assert.equal((await h.request("say-bound?json=1",b)).status,500);
   h.w.db.exec(`INSERT INTO queue(ts,lane,task,status,checkpoint,result) VALUES
     (1,'agent','{}','running','step1','pending'),(2,'agent','{}','queued',null,null),(3,'agent','{}','done',null,'checked');
     INSERT INTO owner_work(ref,thread,state,reason,fingerprint,created) VALUES ('held','thread','waiting','approval','fingerprint',1);
   `);
 }finally{await h.close()}
 const path=join(h.dataDir,"test.db"),db=openDb(path);
 const prior=kvGet(db,"turn:v1:"+ref);
 try {
   assert.ok(prior);
   assert.deepEqual({...quarantineForRollback(db)},{queue:2,work:1});
 }finally{db.close()}
 const again=openDb(path);
 try {
   assert.throws(()=>new Wingman({db:again,dataDir:h.dataDir}),/Rollback hold/);
   assert.throws(()=>quarantineForRollback(again),/Rollback hold/);
   assert.equal(kvGet(again,"turn:v1:"+ref),prior);
   again.exec("update queue set status='queued' where status='running'");
   assert.deepEqual(again.prepare("select status from queue order by id").all().map(r=>r.status),["held","held","done"]);
   assert.equal(again.prepare("select checkpoint from queue where id=1").get()?.checkpoint,"step1");
   assert.equal(again.prepare("select previous from rollback_work_v1").get()?.previous,"waiting");
   assert.equal(again.prepare("select state from owner_work").get()?.state,"uncertain");
   assert.throws(()=>again.exec("update queue set status='queued' where id=1"),/Rollback hold/);
   assert.throws(()=>again.exec("insert into queue(ts,lane,task) values(1,'agent','{}')"),/Rollback hold/);
   assert.throws(()=>again.prepare("insert into tasks(ts,lane,text,client_ref) values(1,'control','status',?)").run(ref),/Rollback hold/);
 }finally{again.close()}
});
test("failure partway through rollback is atomic",()=>{
 const db=openDb(":memory:");
 try {
   db.exec("create table owner_work(ref text,task int,thread text,fingerprint text,state text,reason text); insert into queue(ts,lane,task,status) values (1,'agent','{}','running'); create trigger rollback_no_work_v1 before insert on owner_work begin select 1; end;");
   assert.throws(()=>quarantineForRollback(db),/already exists/);
   requireWritableService(db);
   assert.equal(db.prepare("select status from queue").get()?.status,"running");
   assert.equal(db.prepare("select name from sqlite_master where name='rollback_queue_v1'").get(),undefined);
 }finally{db.close()}
});

test("fresh shortcut and advice paths fail closed before old-server dispatch",async()=>{
 const {w,request,close,starts}=await local();
 try{
   const command={text:"status",source:"shortcut",ref:randomUUID(),ack:true};
   const path="shortcut/say?json=1";
   assert.equal((await request(path,{...command,ref:undefined})).status,400);
   const r=await request(path,command);
   assert.equal(r.data.ack,true);
   assert.equal((await request(path,command)).data.id,r.data.id);
   assert.equal((await request(path,{...command,text:"status?"})).status,409);
   const s=await request(path,{text:"status",ref:randomUUID(),source:"shortcut"});
   assert.equal(s.status,200);assert.ok(s.data.say);
   assert.equal((await request("codex/ask-once",{text:"Hello"})).status,400);
   assert.equal((await request("codex/ask-once",{text:"Hello",ref:command.ref})).status,409);
   assert.equal((await request("work/stop-all?json=1",{text:"status",ref:randomUUID()})).status,400);
   assert.equal(w.paused,false);
   const stop=await request("work/stop-all?json=1",{text:"stop everything",ref:randomUUID()});
   assert.equal(stop.data.ok,true);assert.equal(w.paused,true);
   assert.equal(starts(),0);
 }finally{await close()}
});
