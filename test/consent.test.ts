import {test} from "node:test";
import assert from "node:assert/strict";
import {local} from "./audit-rig.ts";

test("explicit personal memory, stale edit, no silent sync and deletion",async()=>{
 const {w,request,close}=await local();
 try{
   const path="context/fact",input={text:"I prefer morning flights",consent:true};
   assert.equal((await request(path,{text:input.text})).status,400);
   assert.notEqual((await request(path,input,"invalid")).status,200);
   assert.equal(w.memory.list().length,0);
   const created=await request(path,input);
   assert.equal(created.status,200);
   const {id,revision}=created.data;
   assert.ok(id && revision);
   assert.equal((await request("context")).data.facts[0].revision,revision);
   assert.match(w.aboutMe(),/morning flights/);
   assert.equal(w.db.prepare("select vec from memory where id=?").get(id)?.vec,null);
   const next=await request(path,{id,revision,consent:true,text:"I prefer evening flights"});
   assert.equal(next.status,200);
   assert.equal((await request(path,{id,revision,...input})).status,409);
   assert.doesNotMatch(w.aboutMe(),/morning flights/);
   assert.match(w.aboutMe(),/evening flights/);
   assert.equal((await request("context/forget",{kind:"fact",id,revision})).status,409);
   assert.equal((await request("context/forget",{kind:"fact",id,revision:next.data.revision})).status,200);
   assert.doesNotMatch(w.aboutMe(),/evening flights/);
   assert.equal((await request(path,{id,revision,...input})).status,409);
 }finally{await close()}
});
test("credential-like strings never become confirmed facts or reach the synchronization hook",async()=>{
 const {w,request,close}=await local();
 try{
   let calls=0;
   (w.core as any).send=()=>{calls++;return true};
   for(const text of ["my password is test-placeholder","my login code is 456712","seed phrase: synthetic example","Bearer abcdefghijklmnop","api key: SAMPLE","I use 4000 0000 0000 0002"]){
     assert.equal((await request("context/fact",{text,consent:true})).status,400);
     await assert.rejects(w.core.remember(text,{said:true}),/private/i);
   }
   assert.equal(w.memory.list().length,0);assert.equal(calls,0);
 }finally{await close()}
});

test("owner can still reach and remove preferences beyond the recent facts window",async()=>{
  const {w,request,close}=await local();
  try {
    const first=w.core.preference("I prefer short train rides");
    for(let n=0;n<48;n++) w.core.preference("Preference "+n);
    const path="context?preferences=all";
    assert.notEqual((await request(path,undefined,"invalid")).status,200);
    const {facts}= (await request(path)).data;
    assert.equal(new Set(facts.map((f:any)=>f.id)).size,49);
    assert.equal(facts.length,49);
    assert.equal(facts.find((f:any)=>f.id===first.id).revision,first.revision);
    assert.equal((await request("context/forget",{kind:"fact",...first})).status,200);
    assert.equal((await request(path)).data.facts.length,48);
  } finally {await close()}
});

test("outcomes and memory search do not copy sensitive text into memory or embedding requests",async()=>{
  const {w,close}=await local();
  const calls:string[]=[];
  (w.memory as any).embedder={embed:async (texts:string[])=>{calls.push(...texts); return texts.map(()=>new Float32Array([1,0]));}};
  try {
    await w.learn("The backup code is SAMPLE",true,"done","me");
    await w.learn("set up mail",false,"private key: SAMPLE","me");
    assert.equal(w.memory.list().length,0);
    assert.deepEqual(await w.memory.recall("my secret key is SAMPLE"),[]);
    assert.deepEqual(calls,[]);
    await w.learn("Which seats do I like?",true,"Aisle","me");
    assert.equal(w.memory.list().length,1);
    assert.equal(calls.length,1);
  }finally{await close()}
});
