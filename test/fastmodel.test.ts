import { test, type TestContext } from "node:test";
import assert from "node:assert/strict";
import { fastChat, openrouterChat, FAST_FALLBACK, FAST_MODEL } from "../src/core/models.ts";

/** Each entry answers one request: pieces of text, then how it ends. */
type Script = { parts?: string[]; end?: "close" | "break" | "hang"; status?: number };
function serve(t: TestContext, ...scripts: Script[]) {
  const seen: any[] = [], real = globalThis.fetch;
  t.after(() => { globalThis.fetch = real; });
  globalThis.fetch = (async (_u: any, init: any) => {
    seen.push(JSON.parse(init.body));
    const s = scripts.shift()!, enc = new TextEncoder();
    if (s.status) return new Response("no", { status: s.status });
    return new Response(new ReadableStream({ start(c) {
      init.signal.addEventListener("abort", () => { try { c.error(init.signal.reason); } catch { /* closed */ } });
      for (const p of s.parts ?? []) c.enqueue(enc.encode(`data: ${JSON.stringify({ choices: [{ delta: { content: p } }] })}\n`));
      if (s.end === "break") setTimeout(() => c.error(new Error("reset")), 10); else if (s.end !== "hang") c.close();
    } }));
  }) as any;
  return seen;
}
const msg = [{ role: "user" as const, content: "x" }];

test("fast model: the second model is asked only when the first said nothing", async t => {
  const seen = serve(t, { status: 500 }, { parts: ["home\n"] }, { parts: ["tap 1\n"], end: "break" }, { parts: [] }, { parts: ["home\n"] });
  const used: string[] = [], onUse = (o: any) => used.push(o.model);
  assert.equal((await fastChat(msg, { onUse })).text, "home\n");
  assert.deepEqual(seen.map(s => s.model), [FAST_MODEL(), FAST_FALLBACK()]);
  assert.deepEqual(seen.map(s => s.reasoning), [{ effort: "minimal" }, { effort: "none" }]);
  const cut = await fastChat(msg, { onUse });
  assert.equal(cut.cut, true); assert.equal(cut.text, "tap 1\n"); assert.equal(seen.length, 3); assert.ok(cut.input > 0);
  await fastChat(msg, { onUse }); assert.equal(seen.length, 5); assert.equal(used.length, 4);
});

test("fast model: a silent model gives way, a long one is cut, a caller's signal does not switch the limits off", async t => {
  const caller = new AbortController();
  const seen = serve(t, { end: "hang" }, { parts: ["home\n"] }, { parts: ["wait 1\n"], end: "hang" });
  assert.equal((await fastChat(msg, { firstMs: 30, signal: caller.signal })).text, "home\n"); assert.equal(seen.length, 2);
  assert.equal((await fastChat(msg, { totalMs: 40, signal: caller.signal })).cut, true); assert.equal(seen.length, 3);
});

test("fast model: ending early is an answer, a cancel is not", async t => {
  const seen = serve(t, { parts: ["home\n"], end: "hang" }, { parts: ["home\n"], end: "hang" });
  const stop = new AbortController(), out = await fastChat(msg, { stop: stop.signal, onDelta: () => stop.abort() });
  assert.deepEqual([out.stopped, out.text], [true, "home\n"]);
  const cancel = new AbortController();
  await assert.rejects(fastChat(msg, { signal: cancel.signal, onDelta: () => cancel.abort() })); assert.equal(seen.length, 2);
});

test("other callers still get an error for a broken reply, never half an answer", async t => {
  serve(t, { parts: ["The answer is"], end: "break" });
  await assert.rejects(openrouterChat(msg), /reset/);
});

function hold(){
  let release!:()=>void;
  const waiting=new Promise<void>(r=>release=r);
  return {release,waiting};
}
function feed(delta:object){return "data: "+JSON.stringify({choices:[{delta}]})+"\n\n"}
const fixture=(fetcher:typeof fetch)=>({url:"https://example.invalid/v1",headers:{},name:"Local fixture",preset:"openai",fetcher});
const next=()=>new Promise<void>(r=>setImmediate(r));
test("a pre-cancelled request does not start any route, including fallback",async()=>{
  let calls=0;
  const at=fixture(async()=>{calls++;return new Response(feed({content:"Not requested."}))});
  const c=new AbortController();c.abort();
  const result=await fastChat(msg,{signal:c.signal,at}).then(()=>"answered",e=>e.name);
  console.log("PRESTOP",JSON.stringify({calls,result}));
  assert.equal(calls,0);assert.equal(result,"AbortError");
});

for (const phase of ["headers","body","same chunk","enough"] as const)
test("delivery stops before a late model fragment / "+phase,{timeout:6000},async t=>{
  let calls=0,closed=0;
  const start=hold(),late=hold(),cancel=new AbortController(),stop=new AbortController();
  const tokens:string[]=[];
  t.after(()=>{late.release();cancel.abort()});
  const at=fixture(async()=>{
    calls++;
    if(phase==="headers"){start.release();await late.waiting}
    return new Response(new ReadableStream<Uint8Array>({
      start(c){
        const offer=(s:string)=>c.enqueue(new TextEncoder().encode(s));
        const old=feed({content:"Late."})+feed({tool_calls:[{index:0,id:"later",function:{name:"show",arguments:"{}"}}]});
        if(phase==="headers"){if(!closed)offer(old)}
        else if(phase==="body")offer(feed({content:"First."}));
        else offer(feed({content:"First."})+old);
        void late.waiting.then(()=>{if(!closed){if(phase==="body")offer(old);c.close()}});
      },
      cancel(){closed++}
    }));
  });
  let observed="pending";
  const task=fastChat(msg,{at,signal:cancel.signal,stop:stop.signal,onDelta:text=>{
    tokens.push(text);start.release();
    if(phase==="same chunk")cancel.abort();
    if(phase==="enough")stop.abort();
  }}).then(out=>{observed=out.stopped?"stopped":"returned";return {text:out.text,tools:out.calls?.length??0}},e=>{observed=e.name;return null});
  await start.waiting;
  if(phase==="headers"||phase==="body")cancel.abort();
  await next();await next();
  const initial=observed;
  late.release();
  const output=await task;await next();
  console.log("STREAMSTOP",JSON.stringify({phase,calls,initial,observed,tokens,closed,output}));
  assert.equal(calls,1);
  assert.deepEqual(tokens,phase==="headers"?[]:["First."]);
  assert.equal(initial,phase==="enough"?"stopped":"AbortError");
  assert.equal(observed,initial);
  assert.deepEqual(output,phase==="enough"?{text:"First.",tools:0}:null);
  if(phase==="body")assert.equal(closed,1,"release the response reader");
});

for (const phase of ["first","total","http error"] as const)
test("the model deadline binds even if the transport ignores abort / "+phase,{timeout:6000},async t=>{
  const late=hold(),err=new TextEncoder(),tokens:string[]=[];
  let calls=0,closed=0;
  t.after(()=>late.release());
  const at=fixture(async()=>{
    calls++;
    if(phase==="first")await late.waiting;
    return new Response(new ReadableStream<Uint8Array>({
      start(c){
        if(phase==="total")c.enqueue(err.encode(feed({content:"First."})));
        void late.waiting.then(()=>{if(!closed){c.enqueue(err.encode(feed({content:"Late."})));c.close()}});
      },
      cancel(){closed++}
    }),{status:phase==="http error"?503:200});
  });
  let outcome="pending",partial:string|undefined;
  const task=openrouterChat(msg,{at,firstMs:phase==="first"?60:undefined,totalMs:phase==="first"?3000:80,onDelta:s=>tokens.push(s)})
    .then(()=>outcome="answered",e=>{outcome=/took too long/.test(e.message)?"timeout":"other";partial=e.partial?.text});
  await new Promise(r=>setTimeout(r,175));
  const before=outcome;
  late.release();await task;await next();
  console.log("DEADLINE",JSON.stringify({phase,before,outcome,calls,closed,tokens,partial}));
  assert.equal(before,"timeout");assert.equal(outcome,"timeout");
  assert.equal(calls,1);assert.deepEqual(tokens,phase==="total"?["First."]:[]);
  assert.equal(partial,phase==="total"?"First.":undefined);
  if(phase==="total")assert.equal(closed,1);
});
