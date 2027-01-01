import assert from "node:assert/strict";
import {test} from "node:test";
import {openrouterChat} from "../src/core/models.ts";

const data=(obj:unknown)=>"data: "+JSON.stringify(obj)+"\r\n\r\n";
const event=(delta:object,finish_reason?:string)=>data({choices:[{index:0,delta,finish_reason}]});
const end="data: [DONE]\n\n";
const usage=data({choices:[],usage:{prompt_tokens:13,completion_tokens:6}});
const call={index:0,id:"c1",type:"function",function:{name:"show",arguments:JSON.stringify({card:{kind:"text",text:"A small café."}})}};
const tool=event({tool_calls:[call]}), text=event({content:"A small café."});
const bytes=(s:string)=>new TextEncoder().encode(s);
const msg=[{role:"user" as const,content:"Describe this place."}];
function ask(wire:string|Uint8Array,{stop,open=false,parts=false}:{stop?:AbortController;open?:boolean;parts?:boolean}={}){
 let releases=0,calls=0;
 const tokens:string[]=[];
 const body=typeof wire==="string"?bytes(wire):wire;
 const fetcher:typeof fetch=async()=>{
   calls++;
   return new Response(new ReadableStream<Uint8Array>({
     start(out){
       if(parts)for(const b of body)out.enqueue(new Uint8Array([b]));
       else out.enqueue(body);
       if(!open)out.close();
     },
     cancel(){releases++}
   }));
 };
 const done=openrouterChat(msg,{at:{name:"Offline",url:"https://example.invalid/v1",headers:{},preset:"openai",fetcher},
   tools:[{name:"show",description:"Make a local card",schema:{type:"object"}}],totalMs:1200,stop:stop?.signal,
   onDelta(t){tokens.push(t);stop?.abort()}
 });
 return {done,tokens,calls:()=>calls,releases:()=>releases};
}

for(const [label,wire] of [
 ["abrupt EOF",tool],["usage without finish",tool+usage],
 ["incomplete content",text],["incomplete event",tool+"data: {\"choices\":"],
 ["damaged JSON",tool+"data: {oops}\n\n"+end],
 ["invalid UTF-8 inside a tool argument",Buffer.from(tool.replace("é","Õ")+end).map(b=>b===0x95?0xff:b)],
 ["truncated characters",Buffer.concat([bytes(tool),new Uint8Array([0xe2,0x82])])],
 ["length limit",tool+event({},"length")+end],["filtered",tool+event({},"content_filter")+end],
 ["unsupported finish",tool+event({},"error")+end],
 ["tool after stop reason",event({content:"A draft."},"stop")+tool+end],
 ["tools announced without a call",event({content:"It is done."},"tool_calls")+end],
 ["tool index gap",event({tool_calls:[{...call,index:1}]})+end],
 ["another choice",tool+data({choices:[{index:1,delta:{content:"Other"}}]})+end],
 ["changed call id",tool+event({tool_calls:[{index:0,id:"c2",function:{}}]})+end],
 ["reused call id",tool+event({tool_calls:[{...call,index:1}]})+end],
 ["damaged batch",tool+event({tool_calls:[{...call,index:1,id:"c2",function:{name:"show",arguments:'{"card":'}}]})+end],
 ["partial plus reset signal",text+tool+data({error:{message:"incomplete"}})],
] as const)test("stream cannot propose work from "+label,async()=>{
  const request=ask(wire);
  const out=await request.done.then(x=>({returned:true,n:x.calls?.length??0}),error=>({returned:false,n:error.partial?.calls?.length??0}));
  console.log("FRAME",JSON.stringify({label,...out,fetches:request.calls()}));
  assert.equal(request.calls(),1);
  assert.deepEqual(out,{returned:false,n:0});
});

test("DONE closes a reply before a late tool, including on a transport that stays open",async()=>{
  const a=ask(text+end+tool+end,{open:true});
  const reply=await a.done;
  assert.equal(reply.text,"A small café.");
  assert.deepEqual(a.tokens,["A small café."]);
  assert.equal(reply.calls,undefined);
  assert.equal(a.releases(),1);
});
test("a caller with enough text never gets an earlier partial proposal",async()=>{
  const a=ask(tool+text+end,{stop:new AbortController()});
  const reply=await a.done;
  assert.equal(reply.stopped,true);
  assert.equal(reply.text,"A small café.");
  assert.equal(reply.calls,undefined);
});
test("ordinary deltas, comments, final usage and split bytes are accepted",async()=>{
  for(const finish of [end,event({},"stop")+usage, event({},"stop")+usage+end,end.trim()]){
    const r=ask(": thinking\r\n\r\n"+text+finish,{parts:true});
    const x=await r.done;
    assert.equal(x.text,"A small café.");
    assert.deepEqual(r.tokens,[x.text]);
    assert.equal(x.output,finish.includes("usage")?6:0);
    assert.equal(x.calls,undefined);
  }
});
test("ordered calls can be split or whole with a compatible stop or DONE",async()=>{
  const a=event({tool_calls:[{index:0,id:"c1",function:{name:"show",arguments:'{"a":'}}]});
  const b=event({tool_calls:[{index:0,function:{arguments:"1}"}}]});
  const c=event({tool_calls:[{id:"c2",function:{name:"show",arguments:{b:2}}}]});
  for(const finish of [end,event({},"tool_calls")+usage,event({},"stop")+end]){
    const r=ask(a+b+c+finish,{parts:true});
    const x=await r.done;
    assert.deepEqual(x.calls,[{id:"c1",name:"show",args:'{"a":1}'},{id:"c2",name:"show",args:'{"b":2}'}]);
    assert.equal(x.input,finish.includes("usage")?13:0);
  }
});

test("an invalid stream is different from a silent, unavailable fast model",async()=>{
  const {fastChat}=await import("../src/core/models.ts");
  const models:string[]=[];
  const fetcher:typeof fetch=async(_url,init)=>{
    models.push(JSON.parse(String(init?.body)).model);
    return new Response(models.length===1?tool:text+end);
  };
  const result=await fastChat(msg,{model:"initial",at:{name:"Offline",url:"https://example.invalid/v1",headers:{},preset:"openai",fetcher}}).then(x=>x.text,e=>String(e.message));
  console.log("MALFORMED",JSON.stringify({models,result}));
  assert.deepEqual(models,["initial"]);
  assert.match(result,/incomplete/i);
});
test("empty selected-service responses cannot certify an answer",async()=>{
  for(const chunk of ["",": idle\n\n",usage,usage+end,end,event({role:"assistant"})+end])
    await assert.rejects(ask(chunk).done,/incomplete/i);
});
test("multi-line event data and final usage may share an HTTP chunk",async()=>{
  const r=ask('data: {"choices": [\r\ndata: {"index":0,"delta":{"content":"A café."},"finish_reason":"stop"}]}\r\n\r\n'+usage+end);
  const x=await r.done;
  assert.equal(x.text,"A café.");assert.equal(x.input,13);
});
