import {test} from "node:test";
import assert from "node:assert/strict";
import {local} from "./audit-rig.ts";
const ref="ipad-recovery-1122", post={text:"status",ref}, path="say?json=1", lookup="deliveries/"+ref;
test("ref binds the payload, a retry and restart recover canonical answer outside 100 later turns",async()=>{
 const rig=await local(), {w,request}=rig;
 let calls=0;
 const answer="Answer "+ "long ".repeat(850)+"https://public.example/source";
 (w as any).runLane=async()=>{calls++;return {say:answer,ok:true,tokens:0,model:"none"}};
 try {
   const [a,b]=await Promise.all([request(path,post),request(path,post)]);
   assert.equal(a.status,200);assert.equal(a.data.say,answer);assert.equal(a.data.task,b.data.task);
   assert.equal((await request(path,{...post,text:"different request"})).status,409);
   assert.equal((await request(path,{...post,device:"iPad-X"})).status,409);
   const bytes=Buffer.concat([Buffer.from([255,216]),Buffer.alloc(140),Buffer.from([255,217])]);
   assert.equal((await request(path,{...post,pictures:[bytes.toString("base64")]})).status,409);
   assert.equal(calls,1);
   for(let i=0;i<101;i++) await w.handle("status",{ref:"new-turn-"+i});
   assert.equal(calls,102);
 }finally{await rig.close()}
 const reopened=await local(rig.dataDir);
 try {
   const r=await reopened.request(lookup);
   assert.equal(r.data.row.client_ref,ref);assert.equal(r.data.row.reply,answer);
   assert.equal(r.data.row.id,r.data.task);assert.deepEqual(r.data.row.cards,[]);
   const duplicate=await reopened.request(path,post);
   assert.equal(duplicate.data.duplicate,true);assert.equal(duplicate.data.say,answer);
   assert.equal((await reopened.request(path,{...post,text:"other"})).status,409);
   assert.notEqual((await reopened.request(lookup,undefined,"not-the-owner")).status,200);
   assert.equal(reopened.w.db.prepare("select count(*) n from tasks").get()?.n,102);
 }finally{await reopened.close()}
 const other=await local();
 try {assert.equal((await other.request(lookup)).data.received,false)}finally{await other.close()}
});
test("unresolved reservation after interruption never replays",async()=>{
 const {w,request,close}=await local();
 try{
   let calls=0;
   (w as any).handleOn=async()=>{calls++;throw Error("interrupted before durable task")};
   assert.equal((await request(path,post)).status,500);
   assert.equal((await request(path,post)).status,409);
   assert.equal(calls,1);
   assert.equal((await request(lookup)).data.uncertain,true);
 }finally{await close()}
});
test("SSE retry after reopen receives its own acknowledgement and one result",async()=>{
 const a=await local();
 const stream=(port:number)=>fetch("http://127.0.0.1:"+port+"/v1/say",{method:"POST",headers:{authorization:"Bearer test-local-audit"},body:JSON.stringify(post)}).then(r=>r.text());
 const first=await stream(a.port);
 await a.close();
 const b=await local(a.dataDir);
 try {
   const replay=await stream(b.port);
   for(const body of [first,replay]){
     assert.equal(body.match(/event: ack/g)?.length,1);
     assert.equal(body.match(/event: result/g)?.length,1);
     assert.ok(body.includes(ref));
   }
   assert.match(replay,/"duplicate":true/);
   assert.equal(b.w.db.prepare("select count(*) n from tasks").get()?.n,1);
 }finally{await b.close()}
});
