import {test} from "node:test";
import assert from "node:assert/strict";
import {randomUUID} from "node:crypto";
import {setTimeout as delay} from "node:timers/promises";
import {local} from "./audit-rig.ts";

const line=(delta:object)=>"data: "+JSON.stringify({choices:[{delta}]})+"\n\n";
const tool=(text:string)=>line({tool_calls:[{index:0,id:"sale",function:{name:"show",arguments:JSON.stringify({card:{kind:"text",text}})}}]});
const done="\ndata: [DONE]\n\n";
function latch(){
  let release!:()=>void;
  const ready=new Promise<void>(r=>release=r);
  return {ready,release};
}

for(const location of ["main","task"] as const)
for(const stage of ["late proposal","in approval","allowed"] as const)
test("selected model proposal belongs to the live request / "+location+" / "+stage,{timeout:16000},async t=>{
  const f=await local(),w=f.w;
  const wait=latch(),started=latch(),pending:Promise<unknown>[]=[];
  t.after(async()=>{wait.release();await Promise.allSettled(pending);await f.close()});
  const id=Number(w.db.prepare("insert into ais(preset,name,url,model,key,ok) values('openai','Fixture','https://example.invalid/v1','orchard','',1)").run().lastInsertRowid);
  w.chooseReply(id);
  w.canDo({},"ipad",["texts"],()=>{});
  const a={text:"Write an invitation for the garden tour.",originDevice:"ipad",ref:randomUUID(),replyBinding:w.replyBinding()};
  const b={...a,text:"Draft an introduction for a story club.",ref:randomUUID()};
  const path=location==="main"?"say-bound?json=1":"work/say?json=1";
  const asked:string[]=[],gates:string[]=[],seen:string[]=[];
  const gate=w.gateTool.bind(w);
  w.gateTool=async(name,args,...rest)=>{
    if(name==="mcp__wingman__show"){
      const label=args.card.text;
      gates.push(label);
      if(label==="Garden tour on Saturday."&&stage==="in approval"){started.release();await wait.ready}
    }
    return gate(name,args,...rest);
  };
  const show=w.show.bind(w);
  w.show=(...args)=>{
    const c=args[0] as any;
    if(c.kind==="text")seen.push(c.text);
    return show(...args);
  };
  w.ais.fetcher=async(_url,init)=>{
    const sent=JSON.parse(String(init?.body));
    assert.equal(sent.model,"orchard");
    const last=sent.messages.at(-1);
    if(last.role==="tool")return new Response(line({content:"Your note is ready."})+done);
    assert.ok(sent.tools.some((t:any)=>t.function.name==="show"));
    const garden=String(last.content).includes("garden tour");
    asked.push(garden?"garden":"club");
    if(garden&&stage==="late proposal"){started.release();await wait.ready}
    return new Response(tool(garden?"Garden tour on Saturday.":"The club meets on Tuesday.")+done);
  };
  const first=f.request(path,a);
  pending.push(first);
  if(stage!=="allowed")await started.ready;
  const second=f.request("work/say?json=1",b);
  pending.push(second);
  const independent=await second;
  assert.equal(independent.status,200);assert.equal(independent.data.ok,true);
  const ownCards=(task:number)=>w.shelf.ofTask(task).map(entry=>(entry.card as any).text);
  const club=["The club meets on Tuesday."];
  assert.deepEqual(ownCards(independent.data.task),club);
  if(stage!=="allowed"){
    const stop=await f.request("work/interrupt",{refs:[a.ref]});
    assert.equal(stop.status,200);assert.deepEqual(stop.data.stopped,[a.ref]);
  }
  const result=await first;
  wait.release();await delay(150);
  const task=Number(w.db.prepare("select id from tasks where client_ref=?").get(a.ref)?.id);
  const cards=ownCards(task);
  const counts={garden:asked.filter(x=>x==="garden").length,club:asked.filter(x=>x==="club").length,
    gated:gates.filter(x=>x==="Garden tour on Saturday.").length,
    shown:seen.filter(x=>x==="Garden tour on Saturday.").length,cards:cards.length};
  console.log("LATECARD",JSON.stringify({location,stage,...counts,status:result.status,ok:result.data.ok}));
  assert.equal(result.status,200);assert.equal(result.data.ok,stage==="allowed");
  assert.ok(task>0);assert.notEqual(task,independent.data.task);
  assert.deepEqual(ownCards(independent.data.task),club);
  assert.equal(w.work.state(b.ref),"completed");
  assert.equal(f.starts(),0);
  assert.equal(counts.garden,1);assert.equal(counts.club,1);
  assert.equal(counts.gated,stage==="late proposal"?0:1,"late tool proposal reached the approval gate");
  assert.equal(counts.shown,stage==="allowed"?1:0,"a cancelled request reached the card handler");
  assert.deepEqual(cards,stage==="allowed"?["Garden tour on Saturday."]:[]);
});
