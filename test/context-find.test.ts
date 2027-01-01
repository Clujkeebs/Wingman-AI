import {test} from "node:test";
import assert from "node:assert/strict";
import {local} from "./audit-rig.ts";

test("manual search stays with the owner and never calls an encoder or changes use counts",async t=>{
  const f=await local();t.after(()=>f.close());
  const {w,request}=f;
  const saved=await request("context/fact",{consent:true,text:"I like room B in Zürich"});
  assert.equal(saved.status,200);
  const {id,revision}=saved.data;
  const add=w.db.prepare("insert into memory(layer,scope,body,created,updated) values(?,?,?,1,1)");
  add.run("semantic","me","Older note about the green ferry");
  add.run("semantic","outside","Zürich room B is private");
  add.run("procedural","me","Try Zürich room B");
  for(let i=0;i<75;i++){
    add.run("episodic","me","Zürich room B");
    add.run("semantic","me","Zürich hotel pool");
  }
  let calls=0;
  (w.memory as any).embedder={embed:async ()=>{calls++;throw Error("unexpected encoder")}};
  const before=w.db.prepare("select total_changes() as n").get()!.n;
  assert.equal((await request("context?preferences=all")).data.localFind,1);
  assert.equal((await request("context")).data.localFind,undefined);
  const x=await request("context/find",{query:"  zurich   ROOM   b "});
  assert.equal(x.status,200);
  assert.deepEqual(x.data,{facts:[{id,revision,body:"I like room B in Zürich"}],lessons:[],limited:false,restricted:false});
  assert.equal((await request("context/find",{query:"green FERRY"})).data.facts[0].body,"Older note about the green ferry");
  assert.deepEqual((await request("context/find",{query:"Zürich harbor"})).data.facts,[]);
  assert.equal(w.db.prepare("select total_changes() as n").get()!.n,before);
  assert.equal(calls,0);assert.equal(f.starts(),0);
});

test("manually finding a preference supports literal symbols and scripts and preserves edit revisions",async t=>{
  const f=await local();t.after(()=>f.close());
  const {request}=f;
  const find=async (query:string)=>(await request("context/find",{query})).data.facts;
  for (const [needle,body] of [["京都","駅は京都です"],["ПРИВЕТ","Привет мир"],["🔖","Use 🔖 for the folder"],["العربية","اللغة العربية"],["a_b","Folder A_B"],["30%","Share 30%"],["Ｃ＋＋","Examples in C++"]]){
    const saved=await request("context/fact",{text:body,consent:true});
    assert.equal(saved.status,200);
    const {id,revision}=saved.data;
    assert.deepEqual(await find(needle),[{id,revision,body}]);
    const current=await request("context/fact",{id,revision,consent:true,text:"Violet cover only"});
    assert.equal(current.status,200);assert.deepEqual(await find(needle),[]);
    assert.equal((await request("context/forget",{kind:"fact",id,revision})).status,409);
    assert.deepEqual(await find("Violet"),[{id,revision:current.data.revision,body:"Violet cover only"}]);
    assert.equal((await request("context/forget",{kind:"fact",...current.data})).status,200);
    assert.deepEqual(await find("Violet"),[]);
  }
});

test("searching corrections shows only recent lessons, separately from facts with the same id",async t=>{
  const f=await local();t.after(()=>f.close());
  const {w,request}=f;
  const a=await request("context/fact",{consent:true,text:"Take the silver ferry"});
  const {id,revision}=a.data;
  const add=w.db.prepare("insert into tact_runs(id,ts,request,project,kind,summary) values(?,2,'example','local',?,?)");
  add.run(id,'lesson','silver ferry returns at noon');
  add.run(id+1,'research','silver ferry private report');
  const result=(await request("context/find",{query:"silver ferry"})).data;
  assert.deepEqual(result.facts,[{id,revision,body:"Take the silver ferry"}]);
  assert.deepEqual(result.lessons,[{id,body:"silver ferry returns at noon"}]);
  for(let k=2;k<42;k++)add.run(id+k,'lesson','Ordinary lesson');
  assert.deepEqual((await request("context/find",{query:"silver ferry"})).data.lessons,[]);
});

test("malformed and unowned manual queries never reveal a record or turn into a generic request",async t=>{
  const f=await local();t.after(()=>f.close());
  const {w,request}=f;
  await request("context/fact",{consent:true,text:"Take the silver ferry"});
  let calls=0;
  (w.memory as any).embedder={embed:async()=>{calls++;throw Error("unexpected encoder")}};
  const url="http://127.0.0.1:"+f.port+"/v1/context/find";
  const hdr={authorization:"Bearer test-local-audit","content-type":"application/json"};
  for (const raw of ["{",JSON.stringify({}),JSON.stringify({query:"   "}),JSON.stringify({query:123}),JSON.stringify({query:"silver",scope:"me"}),JSON.stringify({query:"x".repeat(301)})]){
    const r=await fetch(url,{method:"POST",headers:hdr,body:raw});
    assert.equal(r.status,400);assert.doesNotMatch(await r.text(),/silver ferry/);
  }
  for(const [suffix,auth] of [["","invalid"],["?token=test-local-audit",""],["?q=wrong","test-local-audit"]]){
    const r=await fetch(url+suffix,{method:"POST",headers:auth?{authorization:"Bearer "+auth}:{},body:JSON.stringify({query:"silver"})});
    assert.ok([401,403].includes(r.status));assert.doesNotMatch(await r.text(),/silver ferry/);
  }
  const blocked=await fetch(url,{method:"POST",headers:hdr,body:JSON.stringify({query:"my password is synthetic"})});
  assert.equal(blocked.status,200);assert.equal(blocked.headers.get("cache-control"),"no-store");
  assert.deepEqual(await blocked.json(),{facts:[],lessons:[],limited:false,restricted:true});
  assert.equal(calls,0);assert.equal(f.starts(),0);
});

test("short or common searches are bounded, exact matches survive and are never silently cut",async t=>{
  const f=await local();t.after(()=>f.close());
  const {w,request}=f;
  const owner=w.core.preference("violet");
  const add=w.db.prepare("insert into memory(layer,scope,body,created,updated) values('semantic','me',?,1,?)");
  for(let i=0;i<85;i++)add.run("violet "+i,Date.now()+i);
  const row=(await request("context/find",{query:"violet"})).data;
  assert.equal(row.limited,true);assert.equal(row.facts.length,60);
  assert.deepEqual(row.facts[0],{...owner,body:"violet"});
  add.run("blue-".repeat(1024),Date.now());
  const long=(await request("context/find",{query:"blue"})).data;
  assert.equal(long.limited,true);assert.deepEqual(long.facts,[]);
});
