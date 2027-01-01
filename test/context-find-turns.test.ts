import {test} from "node:test";
import assert from "node:assert/strict";
import {setImmediate as nextTurn} from "node:timers/promises";
import {findContext} from "../src/brain/find-context.ts";
import {local} from "./audit-rig.ts";

async function profile(){
  const f=await local();
  const {db}=f.w;
  const insert=db.prepare("insert into memory(layer,scope,body,created,updated) values('semantic','me',?,1,1)");
  db.exec("begin");
  for(let i=0;i<1024;i++)insert.run("Ordinary trip "+i);
  db.exec("commit");
  return f;
}

test("a large manual search gives already scheduled model settings work a turn before finishing",async t=>{
  const f=await profile();t.after(()=>f.close());
  const before=f.w.settings();
  let settings:ReturnType<typeof f.w.settings>|undefined;
  const pending=nextTurn().then(()=>{settings=f.w.settings()});
  const result=await findContext(f.w.db,"ordinary trip");
  const inTime=settings;
  await pending;
  assert.ok(inTime);
  assert.equal(inTime.provider,before.provider);
  assert.equal(inTime.active,before.active);
  assert.equal(inTime.connected,before.connected);
  assert.equal(result?.limited,true);assert.equal(result?.facts.length,60);
  assert.equal(f.starts(),0);
});

test("a forgotten, moved or edited preference cannot return from a manual lookup still scanning older records",async t=>{
  const f=await profile();t.after(()=>f.close());
  const {db,core}=f.w;
  const keep=core.preference("Purple ferry stays");
  const drop=core.preference("Purple ferry removed");
  const edit=core.preference("Purple ferry edited");
  const move=core.preference("Purple ferry moved");
  const rotate=core.preference("Purple ferry rotated");
  const search=findContext(db,"purple ferry");
  db.prepare("delete from memory where id=?").run(drop.id);
  db.prepare("update memory set body='New title' where id=?").run(edit.id);
  db.prepare("update memory set scope='separate' where id=?").run(move.id);
  db.prepare("update memory set key='personal:replacement' where id=?").run(rotate.id);
  const hit=await search;
  assert.deepEqual(hit?.facts,[{...keep,body:"Purple ferry stays"}]);
  assert.equal(hit?.limited,true);
  assert.equal(f.starts(),0);
});

test("a reused fact id and a removed lesson are not prior results for the next viewer",async t=>{
  const f=await profile();t.after(()=>f.close());
  const {db}=f.w;
  const row=db.prepare("insert into memory(layer,scope,body,created,updated) values('semantic','me','magpie',1,1)").run();
  const lesson=db.prepare("insert into tact_runs(ts,request,project,kind,summary) values(1,'test','local','lesson','magpie')").run();
  const search=findContext(db,"magpie");
  db.prepare("delete from memory where id=?").run(row.lastInsertRowid);
  db.prepare("insert into memory(id,layer,scope,body,created,updated) values(?,'semantic','me','other topic',2,2)").run(row.lastInsertRowid);
  db.prepare("delete from tact_runs where id=?").run(lesson.lastInsertRowid);
  const r=await search;
  assert.deepEqual(r?.facts,[]);
  assert.deepEqual(r?.lessons,[]);
});

test("concurrent manual lookups stay isolated even around a page boundary",async t=>{
  const f=await profile();t.after(()=>f.close());
  const {db}=f.w;
  const add=db.prepare("insert into memory(layer,scope,body,created,updated) values('semantic','me',?,1,1)");
  for(let i=0;i<256;i++)add.run(i%64===0?"north":"south");
  const [a,b]=await Promise.all([findContext(db,"north"),findContext(db,"south")]);
  assert.ok(a&&b);
  assert.deepEqual(a.facts.map(row=>row.id),[1217,1153,1089,1025]);
  assert.equal(b.facts.length,60);assert.equal(new Set(b.facts.map(row=>row.id)).size,60);
  assert(b.facts.every(row=>row.body==="south"));assert.equal(b.limited,true);
  assert.equal(f.starts(),0);
});

test("a disconnected viewer leaves no partial response or retained cursor",async t=>{
  const f=await profile();t.after(()=>f.close());
  const {db}=f.w;
  let left=false;
  const search=findContext(db,"ordinary",()=>left);
  left=true;
  // A separate commit has to be possible without waiting for the scan.
  db.exec("begin immediate; update memory set body='Edited' where id=1; commit");
  assert.equal(await search,null);
  assert.equal(db.prepare("select sum(uses) n from memory").get()?.n,0);
  const again=await findContext(db,"Edited");
  assert.deepEqual(again?.facts,[{id:1,body:"Edited"}]);
});
