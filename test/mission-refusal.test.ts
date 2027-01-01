import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import * as rules from "../src/core/mini.ts";
import { missionKey } from "../src/brain/goals.ts";
import { local } from "./audit-rig.ts";

const bundle = runInNewContext(readFileSync("ios/Wingman/Local/mini.js", "utf8")+"\n;Mini") as typeof rules;
const withdrawn = [
  "I changed my mind. Skip the test plan.", "I didn't want a rewrite.",
  "  I've changed my mind — please skip the draft! ", "Never mind, drop that request.",
  "I no longer need a checklist", "I DON’T want a summary.", "I did not want a test plan",
  "Actually, I changed my mind. Don't build it.", "I changed my mind, skip it",
  "I'm not asking for a code review.", "I don’t need this report anymore.",
];
const controls = [
  "Remind me to skip the meeting", "Open Maps", "Cancel that flight", "Stop", "Undo that",
  "Never mind", "Summarize the note “I changed my mind. Skip the test plan.”",
  "I don't want a rewrite, just summarize this.", "I changed my mind. Draft a reply instead.",
  "I changed my mind. Skip the intro and summarize the rest.", "Skip the test plan and write a brief.",
  "Don't include fees in the quote", "I need a checklist", "I didn't want a rewrite yesterday. Now I do.",
  "What's the difference between a test plan and a checklist?", "I don't need a break",
  "I changed my mind. Cancel that flight.", "Remind me that I don't want a summary",
];
for (const [label,m] of [["source",rules],["bundled",bundle]] as const) {
  test(label+" explicit rejection of a work product blocks planning and a proposed tool", () => {
    const raw=JSON.stringify({do:"todo",title:"Write a report",when:"",list:""});
    const now=Date.UTC(2026,11,29,18);
    const misses=withdrawn.filter(t=>!m.checkIntent(t)||!m.holdCommand(t)||
      m.first(t,now,"UTC")?.do==="run" ||
      m.judge(raw,Array.from(raw,text=>({text,sure:-0.0001})),{said:[t]},now,"UTC").do==="run");
    assert.deepEqual(misses,[]);
  });
  test(label+" work-product refusal does not consume a correction, quote, title, stop or undo",()=>{
    assert.deepEqual(controls.filter(t=>m.checkIntent(t)),[]);
    assert.equal(m.agentIntent("Stop"),"stop");
  });
}

test("refused missions create no marker, handoff or queue entry, corrected submission starts once",async()=>{
  const {w,request,close,starts}=await local();
  try {
    let signals=0;
    w.tellAgent=()=>{signals++};
    const existing=w.makeAgent({name:"Keep",role:"Work through a brief"});
    w.goals.start(existing,"Draft an overview",{now:false});
    const retained=w.goals.get(existing.id);
    const rows=[];
    for(const [i,what] of withdrawn.entries()){
      const a=w.makeAgent({name:"Sample"+i,role:"Investigate a draft"});
      const url="agents/"+a.slug+"/goal";
      const ref="43210000-2222-4000-8100-"+String(i).padStart(12,"0");
      const payload={what,review:true,ref,method:i===1?"draft":i===2?"off":"auto",rounds:1};
      const count=signals;
      const first=await request(url,payload);
      const second=await request(url,payload);
      const read=await request(url);
      const used=!!w.db.prepare("select v from kv where k=?").get(missionKey(a.id,ref));
      rows.push({i,first:first.status,second:second.status,used,exists:!!read.data.goal,signal:signals-count});
      if(!used && first.status===400){
        assert.match(first.data.error,/held this request/i);
        const corrected={...payload,what:"Prepare a test plan"};
        for(let k=0;k<2;k++)assert.equal((await request(url,corrected)).data.goal.ref,ref);
        assert.equal((await request(url,payload)).status,409);
        assert.equal(signals-count,1);
        assert.equal((await request(url)).data.goal.what,corrected.what);
      }
    }
    console.log("MISSIONHOLD",JSON.stringify(rows));
    assert.deepEqual(w.goals.get(existing.id),retained);
    assert.equal(starts(),0);
    assert.equal(w.db.prepare("select count(*) n from queue").get()!.n,0);
    assert.deepEqual(rows.filter(r=>r.first!==400||r.second!==400||r.used||r.exists||r.signal),[]);
  } finally {await close()}
});

test("the same refusals cannot enter ordinary chat, agents or a connected device queue",async()=>{
  const {w,port,close,starts}=await local();
  try {
    const a=w.agents.create({name:"Proof",role:"Investigate"});
    let calls=0;
    w.handle=async()=>{calls++;throw Error("No dispatch in this fixture")};
    w.tellAgent=()=>{calls++};
    w.askChatGPT=async()=>{calls++;throw Error("No provider access")};
    w.hands.openApp=async()=>{calls++;throw Error("No app access")};
    const response=[];
    for (const [i,text] of withdrawn.slice(0,2).entries()) {
      for(const path of ["say?json=1","say","agents/"+a.slug+"/say","codex/ask"]) {
        const p=await fetch("http://127.0.0.1:"+port+"/v1/"+path,{method:"POST",
          headers:{authorization:"Bearer test-local-audit","content-type":"application/json"},
          body:JSON.stringify({text,ref:"refused-work-"+i,direct:true})});
        await p.text();
        response.push(p.status);
      }
      const parent=w.db.prepare("insert into tasks(ts,lane,text,origin) values(?,?,?,?)").run(Date.now(),"direct",text,"owner").lastInsertRowid;
      w.db.prepare("insert into queue(ts,lane,task,needs_device) values(?,?,?,1)").run(Date.now(),"direct",JSON.stringify({parentTask:Number(parent),steps:[],back:"example.app"}));
    }
    await (w as any).drainConnected("ipad");
    console.log("ROUTEHOLD",JSON.stringify({response,calls,workers:starts()}));
    assert.deepEqual(response,Array(8).fill(409));
    assert.equal(w.db.prepare("select count(*) n from queue where status='cancelled'").get()!.n,2);
    assert.equal(calls,0);
    assert.equal(starts(),0);
  } finally {await close()}
});
