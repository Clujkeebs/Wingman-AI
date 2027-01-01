import assert from "node:assert/strict";
import {test} from "node:test";
import {openDb, type DB} from "../src/core/db.ts";
import {Memory, type Embedder} from "../src/core/memory.ts";

const encoder:Embedder={name:"fixture",dim:2,async embed(values){return values.map(()=>Float32Array.of(1,0))}};
const bytes=(...xs:number[])=>new Uint8Array(Float32Array.from(xs).buffer);
const put=(db:DB,body:string,vec:Uint8Array|null,ts=1,scope="me",layer="semantic")=>
  Number(db.prepare("insert into memory(layer,scope,body,created,updated,vec) values(?,?,?,0,?,?)")
    .run(layer,scope,body,ts,vec).lastInsertRowid);
const uses=(db:DB)=>db.prepare("select id,uses from memory where uses>0 order by id").all().map(r=>[r.id,r.uses]);

for(const offset of [0,4,1])test("vector slice boundaries, byte offset "+offset,async t=>{
  const db=openDb(":memory:");t.after(()=>db.close());
  const backing=new Uint8Array(24);
  // Neighbouring bytes would change the order if read starting at the wrong position.
  backing.set(bytes(-9,2,7,8,9,10));
  backing.set(bytes(.9,0),offset);
  const view=backing.subarray(offset,offset+8);
  const preserved=backing.slice();
  const hit=put(db,"Aisle seat",bytes(.9,0));
  const short=put(db,"Window seat",bytes(.75));
  const long=put(db,"Bench",bytes(.4,0,3,9));
  put(db,"Foreign",bytes(1,0),1,"different");
  put(db,"Other layer",bytes(1,0),1,"me","episodic");
  // The only adapter here is a driver returning a view into a larger buffer.
  const driver={prepare(sql:string){
    const stmt=db.prepare(sql);
    return {run:stmt.run.bind(stmt),all:(...args:any[])=>stmt.all(...args).map(row=>
      row.id===hit&&row.vec!=null?{...row,vec:view}:row)};
  }};
  const out=await new Memory(driver as unknown as DB,encoder).recall("unrelated",["me"],6,["semantic"]);
  assert.deepEqual(out.map(x=>x.id),[hit,short,long]);
  assert.deepEqual(out.map(x=>x.score),[1/61,1/62,1/63]);
  assert.ok(out.every(x=>!("vec" in x)));
  assert.deepEqual(uses(db),[[hit,1],[short,1],[long,1]]);
  assert.deepEqual(backing,preserved);
});

test("invalid vector widths preserve the whole text-only fallback",async t=>{
  const db=openDb(":memory:");t.after(()=>db.close());
  const id=put(db,"Rail station",null);
  put(db,"Unrelated platform",bytes(1,0));
  put(db,"Damaged row",Uint8Array.of(0,0,128,63,0));
  const out=await new Memory(db,encoder).recall("station");
  assert.deepEqual(out.map(x=>x.id),[id]);
  assert.deepEqual(uses(db),[[id,1]]);
});

test("rank ties and the 2000 vector window preserve the FTS-only tail and 30-vector cut",async t=>{
  const db=openDb(":memory:");t.after(()=>db.close());
  db.exec("begin");
  put(db,"Old outside window",bytes(1,0),1);
  const lexical=put(db,"rareword",bytes(.9,0),2);
  const ids:number[]=[];
  for(let i=0;i<2000;i++)ids.push(put(db,"Station "+i,bytes(.5,0),3+i));
  db.exec("commit");
  const out=await new Memory(db,encoder).recall("rareword",["me"],60);
  assert.deepEqual(out.map(x=>x.id),[lexical,...ids.slice(-30).reverse()]);
  assert.ok(out.every(x=>!("vec" in x)));
  assert.equal(out[0].score,1/61);
  assert.equal(out[1].score,1/61);
  assert.equal(out[30].score,1/90);
  assert.deepEqual(uses(db),[lexical,...ids.slice(-30)].map(id=>[id,1]));
});

test("an empty, zero or non-finite vector cannot lift unrelated text",async t=>{
  const db=openDb(":memory:");t.after(()=>db.close());
  put(db,"short",bytes());
  put(db,"zero",bytes(0,0));
  put(db,"unknown",bytes(NaN,0));
  put(db,"weak",bytes(.04,0));
  const m=new Memory(db,encoder);
  assert.deepEqual(await m.recall("other"),[]);
  assert.deepEqual(uses(db),[]);
});
