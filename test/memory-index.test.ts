import {DatabaseSync} from "node:sqlite";
import {test} from "node:test";
import assert from "node:assert/strict";
import {join} from "node:path";
import {tmpdir} from "node:os";
import {mkdtempSync} from "node:fs";
import {openDb, type DB} from "../src/core/db.ts";
import {Memory} from "../src/core/memory.ts";
import {local} from "./audit-rig.ts";

const path=()=>join(mkdtempSync(join(tmpdir(),"wm-recall-")),"recall.db");
const number=(db:DB,sql:string)=>Number(Object.values(db.prepare(sql).get()!)[0]);
const hits=(db:DB,q:string)=>db.prepare("select rowid from memory_fts where memory_fts match ? order by rowid").all(q).map(r=>Number(r.rowid));
const intact=(db:DB)=>db.exec("insert into memory_fts(memory_fts,rank)values('integrity-check',1)");
const old="CREATE TRIGGER memory_au after update on memory begin insert into memory_fts(memory_fts, rowid, body, tags) values('delete', old.id, old.body, old.tags); insert into memory_fts(rowid, body, tags) values (new.id, new.body, new.tags); end";
function legacy(file:string,custom=false){
  const db=openDb(file);
  db.exec("drop trigger memory_au;"+(custom?old.replace("after update","after update of tags,body,id"):old)+";");
  db.exec("insert into memory(layer,body,tags,created,updated,key) values ('semantic','My rail seat','window',1,1,'fixture')");
  db.close();
}

test("memory search: using a saved preference changes only its counter",async t=>{
  const f=await local();t.after(()=>f.close());
  const {request,w}=f,{db}=w;
  const q="memory?q="+encodeURIComponent("quiet compartment");
  const initial=await request("context/fact",{consent:true,text:"Find a quiet compartment for a long train ride."});
  assert.equal(initial.status,200);
  const {id,revision}=initial.data;
  const privateId=await w.memory.add("semantic","quiet compartment",{scope:"another-project"});
  const before=number(db,"select total_changes()");
  for(let i=0;i<4;i++){
    const page=await request(q);
    assert.equal(page.status,200);assert.deepEqual(page.data.map((r:any)=>[r.id,r.key]),[[id,revision]]);
  }
  const delta=number(db,"select total_changes()")-before;
  assert.equal(number(db,"select uses from memory where id="+id),4);
  assert.equal(number(db,"select uses from memory where id="+privateId),0);
  const edit=await request("context/fact",{consent:true,id,revision,text:"Get a table seat instead."});
  assert.equal(edit.status,200);assert.notEqual(edit.data.revision,revision);
  assert.deepEqual((await request(q)).data,[]);
  assert.equal((await request("memory?q=table")).data[0].id,id);
  assert.equal((await request("context/forget",{kind:"fact",id,revision})).status,409);
  assert.equal((await request("context/forget",{kind:"fact",id,revision:edit.data.revision})).status,200);
  assert.deepEqual((await request("memory?q=table")).data,[]);
  assert.equal(f.starts(),0);intact(db);
  assert.equal(delta,4,"four usage increments should not delete and reinsert text into the index");
});

test("recall upgrades the shipped index trigger once and preserves its rows",async t=>{
  const file=path();legacy(file);const db=openDb(file);
  const schema=number(db,"pragma schema_version");
  const original=db.prepare("select * from memory").get()!;
  assert.equal(original.body,"My rail seat");assert.equal(original.key,"fixture");
  assert.deepEqual(hits(db,"window"),[1]);
  const memory=new Memory(db);
  const start=number(db,"select total_changes()");
  assert.equal((await memory.recall("rail"))[0].id,1);
  const changes=number(db,"select total_changes()")-start;
  db.close();
  const second=openDb(file);t.after(()=>second.close());
  assert.equal(number(second,"pragma schema_version"),schema);
  assert.deepEqual({...second.prepare("select * from memory").get()},{...original,uses:1});
  second.exec("update memory set body='Choose an aisle',tags='flexticket' where id=1");
  assert.deepEqual(hits(second,"rail OR window"),[]);
  assert.deepEqual(hits(second,"aisle AND flexticket"),[1]);
  intact(second);
  assert.equal(changes,1,"existing databases must also avoid reindexing a counter update");
});

test("memory index keeps tag, text and row identity edits including null and rowid aliases",t=>{
  const db=openDb(":memory:");t.after(()=>db.close());
  db.exec("insert into memory(layer,body,created,updated) values('semantic','Green ticket',0,0)");
  db.exec("update memory set tags='orchid';update memory set rowid=81");
  assert.deepEqual(hits(db,"orchid AND green"),[81]);intact(db);
  db.exec("update memory set tags=null");
  assert.deepEqual(hits(db,"orchid"),[]);
  db.exec("update memory set tags='flint';update memory set body='Blue ticket'");
  assert.deepEqual(hits(db,"green"),[]);
  assert.deepEqual(hits(db,"blue AND flint"),[81]);
  db.exec("begin;update memory set body='Violet';rollback");
  assert.deepEqual(hits(db,"blue"),[81]);assert.deepEqual(hits(db,"violet"),[]);
  intact(db);
  const before=number(db,"select total_changes()");
  db.exec("update memory set body=body, tags=tags, id=id, updated=1, uses=uses+1");
  const delta=number(db,"select total_changes()")-before;
  db.exec("delete from memory");assert.deepEqual(hits(db,"flint OR blue"),[]);intact(db);
  assert.equal(delta,1);
});
test("opening a custom memory index leaves a different trigger and unrelated data intact",t=>{
  const file=path();legacy(file,true);
  const db=openDb(file);t.after(()=>db.close());
  assert.equal(db.prepare("select sql from sqlite_schema where name='memory_au'").get()!.sql,old.replace("after update","after update of tags,body,id"));
  assert.deepEqual(hits(db,"rail"),[1]);intact(db);
});
test("a busy writer can keep the old trigger until a later open",t=>{
  const file=path();legacy(file);
  const lock=new DatabaseSync(file);
  lock.exec("begin immediate");
  let opened:DB|undefined;
  try{
    opened=openDb(file);
    assert.equal(number(opened,"pragma busy_timeout"),3000);
    assert.equal(opened.prepare("select sql from sqlite_schema where name='memory_au'").get()!.sql,old);
    assert.deepEqual(hits(opened,"rail"),[1]);
  }finally{
    opened?.close();lock.exec("rollback");lock.close();
  }
  const db=openDb(file);t.after(()=>db.close());
  assert.equal(number(db,"pragma busy_timeout"),3000);
  const before=number(db,"select total_changes()");
  db.exec("update memory set uses=uses+1");
  assert.equal(number(db,"select total_changes()")-before,1);
  intact(db);
});
