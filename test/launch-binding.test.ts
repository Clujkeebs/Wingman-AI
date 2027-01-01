import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {runInNewContext} from "node:vm";
import {test} from "node:test";
import * as rules from "../src/core/mini.ts";

const bundle = runInNewContext(readFileSync("ios/Wingman/Local/mini.js","utf8")+";Mini") as typeof rules;
const now=Date.UTC(2026,11,28,10);
const open=(what:string)=>({do:"open",what});
for(const [label,m] of [["source",rules],["app",bundle]] as const) {
  function proposal(q:string, apps:string[], previous="Open Calendar") {
    const list=apps.map(open);
    const raw=JSON.stringify(list.length>1?{do:"steps",list}:list[0]);
    return m.judge(raw,[{text:raw,sure:0}],{said:[previous,q]},now,"UTC");
  }
  test(label+" an earlier name cannot authorize a new app launch",()=>{
    for(const text of ["Yes","That one","Open it","Actually stop","Try that again","Open Maps","Open Mail instead"]) {
      assert.notEqual(proposal(text,["Calendar"]).do,"run",text);
    }
    const choice="Maybe open Calendar";
    const first=m.first(choice,now,"UTC");
    assert.equal(first?.do,"say");
    assert.notEqual(proposal(choice,["Calendar"]).do,"run");
    assert.notEqual(proposal("I want to set a reminder, bring up Bluetooth",["Bluetooth"]).do,"run");
    const actual=m.first("Open Maps",now,"UTC");
    assert.equal(actual?.do==="run" && actual.steps[0]?.args.name,"Maps");
    assert.equal(proposal("Open Maps",["Maps"]).do,"run");
  });
  test(label+" an app mentioned in a future reminder or a sentence must not open now",()=>{
    for(const q of ["Remind me tomorrow to search the web and open Calendar","Remind me in ten minutes to open Calendar",
      "When I get home open Calendar","I nearly said open Calendar","Open Calendar at 7 PM",
      "Tell Quinn to open Calendar","The label says open Calendar"]) {
      const first=m.first(q,now,"UTC");
      assert.ok(first?.do!=="run" || first.steps.every(s=>s.tool!=="open"),q);
      assert.notEqual(proposal(q,["Calendar"]).do,"run",q);
    }
    const todo=m.plan(JSON.stringify({do:"todo",title:"open Calendar",when:"tomorrow at 9",list:""}),
      {said:["Remind me to open Calendar tomorrow at 9"]},now,"UTC");
    assert.equal(todo.do,"run");
    if(todo.do==="run") assert.deepEqual(Array.from(todo.steps,x=>x.tool),["add_todo"]);
  });
  test(label+" require all named app destinations, in order, each only once",()=>{
    for(const [q,apps] of [
      ["Open Gmail",["Mail"]],["Open YouTube Music",["YouTube"]],["Open Google Calendar",["Calendar"]],
      ["Open Mail or Calendar",["Mail"]],["Open Chrome or Safari",["Safari"]],
      ["Open Maps and maps",["Maps","maps"]],["Open Chrome then Google Chrome",["Chrome","Google Chrome"]],
      ["Open Maps",["Maps","maps"]],["Open Mail and Calendar",["Mail"]],
      ["Open Mail and Calendar",["Calendar","Mail"]]
    ] as const) assert.notEqual(proposal(q,[...apps]).do,"run",q);
    for(const [q,apps] of [["Open Gmail and Mail",["Gmail","Mail"]],
      ["Open Mail and then open Calendar",["Mail","Calendar"]],["Open Chrome and Safari",["Chrome","Safari"]]] as const) {
      const good=proposal(q,[...apps]);
      assert.equal(good.do,"run",q);
      if(good.do==="run")assert.deepEqual(Array.from(good.steps,s=>s.args.name),[...apps]);
    }
  });
  test(label+" preserve explicit launch variants and opening before a separate task",()=>{
    for(const [q,app] of [["Open the Wi-Fi settings","Wi-Fi settings"],["Please pull up Safari","Safari"],
      ["Open privacy settings","Privacy settings"],["Open the Display settings","Display settings"],
      ["I want to pair my headphones, bring up Bluetooth","Bluetooth"],
      ["Launch Google Chrome","Chrome"],["Ouvre l’appareil photo","appareil photo"],
      ["Öffne mal die Karten app","Karten"],["Abre el calendario","calendario"]] as const) {
      assert.equal(proposal(q,[app]).do,"run",q);
    }
    const entered=m.plan(JSON.stringify({do:"steps",list:[open("Notes"),{do:"todo",title:"Buy stamps",list:"",when:""}]}),
      {said:["Open the notes app and put buy stamps on my list"]},now,"UTC");
    assert.equal(entered.do,"run");
  });
}
