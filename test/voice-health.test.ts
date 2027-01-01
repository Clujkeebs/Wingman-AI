import {test,type TestContext} from "node:test";
import assert from "node:assert/strict";
import {randomUUID} from "node:crypto";
import {local} from "./audit-rig.ts";

const sentence="A bird can rest here.";
const prompt="Where do birds rest after flying a long way?";
const words="Birds can rest on a branch.";
const reply=()=>new Response("data: "+JSON.stringify({choices:[{index:0,delta:{content:words},finish_reason:"stop"}]})+"\n\ndata: [DONE]\n\n");
async function setup(t:TestContext) {
  const f=await local(),{w,request}=f;
  t.after(async()=>{await f.close();assert.equal(f.starts(),0)});
  const add=w.db.prepare("insert into ais(preset,name,url,model,key,ok) values('openai','Garden','https://example.invalid/v1',?,'',1)");
  const id=Number(add.run("orchard").lastInsertRowid);
  add.run("never-switch-here");
  w.chooseReply(id);
  const voices=await request("voices");
  assert.equal(voices.status,200);
  const service=voices.data.own.find((s:{ai:number})=>s.ai===id);
  assert.ok(service.voices.some((v:{id:string})=>v.id==="coral"));
  const voice="own:"+service.ai+":coral";
  const speech=async()=>{
    const res=await fetch("http://127.0.0.1:"+f.port+"/v1/speech",{
      method:"POST",headers:{authorization:"Bearer test-local-audit","content-type":"application/json"},
      body:JSON.stringify({text:sentence,voice,exact:true})
    });
    if(res.status===200){
      const wave=Buffer.from(await res.arrayBuffer());
      assert.equal(wave.subarray(0,4).toString(),"RIFF");
      assert.ok(wave.length>44);
    }else{
      assert.equal(res.status,503);
      assert.deepEqual(await res.json(),{error:"The selected voice is unavailable."});
    }
    return res.status;
  };
  return {...f,id,speech};
}

for(const status of [200,400,401,403,404,413,429,500] as const)
test("the selected voice reports its own failure without disabling a working reply model / "+status,{timeout:16000},async t=>{
  const {w,id,speech,request}=await setup(t);
  const before=w.replyView();
  const audio:string[]=[],chat:string[]=[];
  w.ais.fetcher=async (url,options)=>{
    const body=JSON.parse(String(options?.body));
    if(url==="https://example.invalid/v1/audio/speech"){
      audio.push(body.model);
      assert.equal(body.voice,"coral");assert.equal(body.input,sentence);
      if(status===200)return new Response(new Uint8Array(72));
      return Response.json({error:{message:"Synthetic voice-specific failure."}},{status});
    }
    assert.equal(url,"https://example.invalid/v1/chat/completions");
    chat.push(body.model);
    return reply();
  };
  const playback=await speech();
  const seen=(await request("ais")).data;
  const ref=randomUUID();
  const response=await request("say-bound?json=1",{originDevice:"ipad",text:prompt,ref,replyBinding:before.replyBinding});
  const turns=w.db.prepare("select id,ok from tasks where client_ref=?").all(ref);
  console.log("VOICECHECK",JSON.stringify({status,playback,ready:seen.replyReady,same:seen.replyBinding===before.replyBinding,
    result:response.status,ok:response.data.ok,turns:turns.length,audio,chat}));
  assert.equal(playback,status===200?200:503);
  assert.deepEqual(audio,["gpt-4o-mini-tts"]);
  assert.equal(seen.replyChoice,id);assert.equal(seen.replyReady,true);
  assert.equal(seen.replyBinding,before.replyBinding);
  assert.deepEqual(chat,["orchard"]);
  assert.equal(response.status,200);assert.equal(response.data.say,words);
  assert.equal(response.data.ok,true);assert.equal(turns.length,1);assert.equal(turns[0]?.ok,1);
});


const control=()=>{let open!:()=>void;const wait=new Promise<void>(r=>open=r);return {wait,open}};
for(const change of ["failed chat","earlier chat restored","newer success","newer failure","removed","switched away and back"] as const)
test("a late voice error respects chat evidence / "+change,{timeout:16000},async t=>{
  const {w,id,speech,request}=await setup(t);
  const started=control(),released=control(),calls:string[]=[];
  let chat=200;
  w.ais.fetcher=async(url,options)=>{
    if(url==="https://example.invalid/v1/audio/speech"){
      started.open();await released.wait;
      return Response.json({error:{message:"Synthetic audio unavailable."}},{status:404});
    }
    assert.equal(url,"https://example.invalid/v1/chat/completions");
    calls.push(JSON.parse(String(options?.body)).model);
    return chat===200?reply():Response.json({error:{message:"Synthetic text failure."}},{status:chat});
  };
  const check=async(status:number)=>{
    chat=status;
    const r=await request("ais/"+id+"/test",{});
    assert.equal(r.status,status===200?200:400);
  };
  const read=async()=>{
    const v=(await request("ais")).data;
    const row=v.list.find((a:{id:number})=>a.id===id);
    return {choice:v.replyChoice,route:v.replyBinding,available:v.replyReady,
      model:row?.model,edit:row?.editRevision,ok:row?.ok,why:row?.why};
  };
  if(change==="earlier chat restored"||change==="failed chat")await check(401);
  const from=(await read()).route;
  const pending=speech();
  await started.wait;
  try{
    if(change==="removed")w.removeConnection(id);
    if(change==="newer failure")await check(403);
    if(change==="newer success"||change==="earlier chat restored")await check(200);
    if(change==="switched away and back"){
      for(const model of ["grove","orchard"])
        assert.equal((await request("ais/"+id,{model})).status,200);
    }
    const before=await read();
    if(change==="failed chat"||change==="newer failure"){
      assert.equal(before.ok,false);
      assert.match(before.why,/key/i);
    }else if(change!=="removed")assert.equal(before.ok,true);
    const count=calls.length;
    released.open();assert.equal(await pending,503);
    const after=await read();
    console.log("LATEAUDIO",JSON.stringify({change,before:before.ok,after:after.ok,
      changed:before.route!==after.route,edit:before.edit!==after.edit,reason:before.why!==after.why,
      checks:count,unexpected:calls.length-count}));
    assert.equal(calls.length,count);
    assert.deepEqual(after,before);
    if(change==="newer failure"||change==="removed"){
      const ref=randomUUID();
      const rejected=await request("say-bound?json=1",{originDevice:"ipad",text:prompt,ref,replyBinding:from});
      assert.equal(rejected.status,409);
      assert.equal(calls.length,count);
      assert.equal(w.db.prepare("select id from tasks where client_ref=?").all(ref).length,0);
    }
  }finally{released.open();await pending}
});
test("successful speech cannot reconnect a rejected reply credential",{timeout:16000},async t=>{
  const {w,id,speech,request}=await setup(t);
  w.ais.fetcher=async url=>url==="https://example.invalid/v1/audio/speech"
    ?new Response(new Uint8Array(72)):Response.json({error:{message:"Rejected"}},{status:403});
  assert.equal((await request("ais/"+id+"/test",{})).status,400);
  const before=await request("ais");
  assert.equal(before.data.replyReady,false);
  assert.equal(await speech(),200);
  const after=await request("ais");
  assert.deepEqual(after.data,before.data);
});
test("an unavailable voice-only service still reports its own failure",{timeout:16000},async t=>{
  const {w,id}=await setup(t);
  const voice=Number(w.db.prepare("insert into ais(preset,name,url,model,key,ok) values('elevenlabs','Lake','https://example.invalid/v1','eleven_flash_v2_5','',1)").run().lastInsertRowid);
  const prev=w.replyBinding();
  w.ais.fetcher=async url=>{
    assert.equal(url,"https://example.invalid/v1/text-to-speech/reed?output_format=pcm_24000");
    return Response.json({error:{message:"Voice error"}},{status:401});
  };
  await assert.rejects(w.ais.speak(w.ais.get(voice)!,"reed",sentence),/key/i);
  assert.equal(w.ais.get(voice)!.ok,0);
  assert.equal(w.ais.get(id)!.ok,1);
  assert.equal(w.replyBinding(),prev);
});
