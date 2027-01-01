import {test} from "node:test";
import assert from "node:assert/strict";
import {readFileSync,writeFileSync,mkdirSync} from "node:fs";
import {join} from "node:path";
import {randomUUID} from "node:crypto";
import {local} from "./audit-rig.ts";

for (const when of ["batch","successive","reopen","existing"] as const)
test("each shared file keeps its own bytes across "+when,async()=>{
  let f=await local();
  const setup=()=>{
    Object.defineProperty(f.w,"runQueue",{value:async()=>{}});
    f.w.ais.fetcher=async()=>{throw Error("No network")};
  };
  try{
    setup();
    const a=f.w.agents.create({name:"Orchard",role:"Compare the figures."});
    const home=f.w.workdir("agent-"+a.slug);
    const send=async(files:number[])=>{
      const body={ref:randomUUID(),to:a.slug,say:"Compare the figures.",files};
      const sent=await f.request("share",body);
      assert.equal(sent.status,200);
      assert.equal(sent.data.ok,true);
      const row=f.w.agents.messages(a.id).filter(x=>x.who==="owner").at(-1)!;
      assert.deepEqual(await f.request("share",body),sent);
      const names=/The files, in your folder: (.+)\. What is in them/.exec(row.text)![1]!.split(", ");
      assert.equal(names.length,files.length);
      return names;
    };
    const upload=async(data:string)=>{
      const r=await fetch("http://127.0.0.1:"+f.port+"/v1/share/file",{method:"POST",
        headers:{authorization:"Bearer test-local-audit","x-name":"report.csv"},body:data});
      assert.equal(r.status,200);
      return (await r.json() as {id:number}).id;
    };
    const before="Version A,17",after="Version B,49";
    let names:string[];
    if(when==="batch") names=await send([await upload(before),await upload(after)]);
    else {
      if(when==="existing") {
        mkdirSync(join(home,"from-owner"),{recursive:true});
        writeFileSync(join(home,"from-owner","report.csv"),before);
        names=["from-owner/report.csv"];
      } else names=await send([await upload(before)]);
      if(when==="reopen"){
        const dir=f.dataDir;assert.equal(f.starts(),0);await f.close();
        f=await local(dir);setup();
      }
      names.push(...await send([await upload(after)]));
    }
    const bytes=names.map(n=>readFileSync(join(home,n),"utf8"));
    console.log("DISTINCTFILES",JSON.stringify({when,different:names[0]!==names[1],preserved:bytes[0]===before,newer:bytes[1]===after}));
    assert.equal(names[0],"from-owner/report.csv");
    assert.notEqual(names[0],names[1]);
    assert.deepEqual(bytes,[before,after]);
    assert.equal(f.w.agents.messages(a.id).filter(x=>x.who==="owner").length,when==="batch"||when==="existing"?1:2);
    assert.equal(f.starts(),0);
  }finally{await f.close()}
});

test("filenames that normalize alike keep the right extension and do not reuse a numbered destination",async()=>{
  const f=await local();
  try{
    const dir=f.w.workdir("agent-orchard");
    const dest=join(dir,"from-owner");mkdirSync(dest,{recursive:true});
    writeFileSync(join(dest,"sales_ (2).csv"),"manual edit");
    const input=["sales?.csv","sales*.csv","sales!.csv","sales_.csv"];
    const copies=input.map((name,i)=>{
      const file=f.w.shelf.take(name,Buffer.from("value "+i));
      return f.w.shelf.into(file.id,dir);
    });
    const correct=copies.every((n,i)=>n.endsWith(".csv")&&readFileSync(join(dir,n),"utf8")==="value "+i);
    const manual=readFileSync(join(dest,"sales_ (2).csv"),"utf8")==="manual edit";
    console.log("ALIASED",JSON.stringify({count:new Set(copies).size,correct,manual}));
    assert.equal(new Set(copies).size,4);assert.ok(correct);assert.ok(manual);
    assert.equal(copies[0],"from-owner/sales_.csv");
    assert.equal(f.starts(),0);
  }finally{await f.close()}
});
test("a later image can be copied without changing the earlier task's existing edited version",async()=>{
  const f=await local();
  try{
    const dir=f.w.workdir("agent-orchard");
    const keep=(value:string)=>f.w.shelf.into(f.w.shelf.take("image.jpg",Buffer.from(value)).id,dir);
    const a=keep("first");
    writeFileSync(join(dir,a),"notes saved for the first job");
    const b=keep("second");
    assert.equal(readFileSync(join(dir,a),"utf8"),"notes saved for the first job");
    assert.equal(readFileSync(join(dir,b),"utf8"),"second");
    assert.notEqual(a,b);assert.equal(f.starts(),0);
  }finally{await f.close()}
});
