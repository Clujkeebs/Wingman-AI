import assert from "node:assert/strict";
import {test} from "node:test";
import {randomUUID} from "node:crypto";
import {local} from "./audit-rig.ts";

const event=(delta:object,finish_reason?:string)=>"data: "+JSON.stringify({choices:[{index:0,delta,finish_reason}]})+"\n\n";
const done="data: [DONE]\n\n";
const note="Club demo on Saturday.";
const tool=event({tool_calls:[{index:0,id:"club",function:{name:"show",arguments:JSON.stringify({card:{kind:"text",text:note}})}}]});
const usage="data: "+JSON.stringify({choices:[],usage:{prompt_tokens:18,completion_tokens:4}})+"\n\n";
const partial=event({content:"The herbs include basil and"});
const complete=partial+event({content:" thyme."},"stop")+usage;
const rest=event({content:"The club note is ready."},"stop")+done;
const cases=[
  ["proposal EOF",tool,false,0],
  ["proposal usage only",tool+usage,false,0],
  ["proposal length limit",tool+event({},"length")+done,false,0],
  ["proposal broken event",tool+'data: {"ch\n\n'+done,false,0],
  ["damaged second call",tool+event({tool_calls:[{index:1,id:"bad",function:{name:"show",arguments:"{"}}]})+done,false,0],
  ["text EOF",partial,false,0],
  ["tool after DONE",complete+done+tool+done,true,0],
  ["text with explicit stop",complete,true,0],
  ["proposal with DONE",tool+done,true,1],
  ["proposal with tool finish",tool+event({},"tool_calls")+usage,true,1],
  ["interrupted summary after action",tool+done,false,1]
] as const;
for(const location of ["main","task"] as const)
test("only a complete reply may add a card or finish the task / "+location,{timeout:30000},async t=>{
  const f=await local(),w=f.w;
  t.after(()=>f.close());
  const id=Number(w.db.prepare("insert into ais(preset,name,url,model,key,ok) values('openai','Example','https://example.invalid/v1','orchard','',1)").run().lastInsertRowid);
  w.chooseReply(id);
  w.canDo({},"ipad",["texts"],()=>{});
  const path=location==="main"?"say-bound?json=1":"work/say?json=1";
  let gates=0;
  const gate=w.gateTool.bind(w);
  w.gateTool=async(name,...rest)=>{if(name==="mcp__wingman__show")gates++;return gate(name,...rest)};
  const mismatches:string[]=[];
  for(const [name,wire,ok,count] of cases){
    const models:string[]=[];
    gates=0;
    w.ais.fetcher=async(_url,init)=>{
      const sent=JSON.parse(String(init?.body));
      models.push(sent.model);
      return new Response(models.length===1?wire:name==="interrupted summary after action"?partial:rest);
    };
    const ref=randomUUID(),input={text:"Write a short invitation for a garden club.",originDevice:"ipad",ref,replyBinding:w.replyBinding()};
    const result=await f.request(path,input);
    const rows=w.db.prepare("SELECT id,ok,reply FROM tasks WHERE client_ref=?").all(ref);
    const cards=rows.flatMap(row=>w.shelf.ofTask(Number(row.id)).map(entry=>(entry.card as any).text));
    const state=w.work.state(ref);
    const observed={location,name,ok:result.data.ok,status:result.status,rows:rows.length,stored:rows[0]?.ok,state,models,gates,cards:cards.length,starts:f.starts()};
    console.log("STREAMRECEIPT",JSON.stringify(observed));
    try {
      assert.equal(result.status,200);
      assert.equal(result.data.ok,ok);
      assert.equal(rows.length,1);
      assert.equal(rows[0]?.ok,Number(ok));
      assert.equal(rows[0]?.reply,result.data.say);
      if(location==="task")assert.equal(state,ok?"completed":"failed");
      if(!ok)assert.match(result.data.say,count?/some steps already ran/i:/incomplete|ended early|cut short/i);
      else assert.equal(result.data.say,count?"The club note is ready.":"The herbs include basil and thyme.");
      assert.deepEqual(models,Array(count+1).fill("orchard"));
      assert.equal(gates,count);
      assert.deepEqual(cards,count?[note]:[]);
      assert.equal(f.starts(),0);
    }catch(e:any){mismatches.push(name+" "+String(e.message).slice(0,190))}
  }
  assert.deepEqual(mismatches,[]);
});
