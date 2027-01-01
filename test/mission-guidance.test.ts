import { test } from "node:test";
import assert from "node:assert/strict";
import { chooseMethod, missionSkills, type Method } from "../src/brain/mission-skills.ts";
import { local } from "./audit-rig.ts";

const observe = [
  "Do we still have that pull request?", "Did you debug the parser?",
  "My colleague mentioned test coverage.", "The banner reads ‘build a prototype’.",
  "Share the meeting notes with the team.", "Can you explain the term brainstorm?",
  "Merge the pull request.", "Show me where the word ‘research’ occurs.",
  "Don’t rewrite the receipt.", "Research local rail options and draft a message.",
  "Prepare a test plan then review this patch.", "Implement the queue and compare performance.",
  "Approve this pull request.", "How long did the code review take?",
  "Is “review the patch” the right label for a button?",
];
const direct = [
  ["Review this pull request without changing anything.","review"],
  ["Debug why receipts vanish.","debug"], ["Write unit tests for the page reset.","test"],
  ["Implement paging.","build"], ["Brainstorm some themes for the garden.","ideate"],
  ["Research store hours using official pages.","research"], ["Organize my tasks.","organize"],
  ["Rewrite “summarize this” as a friendly instruction.","draft"],
  ["Compare the rates in 'research' and 'debug'.","compare"], ["Summarize the interview.","summarize"],
] as const;

test("Auto avoids quoted instructions, reports, conflicting methods and unrelated operations",()=>{
  assert.deepEqual(observe.filter(t=>chooseMethod(t)),[]);
});
test("Auto keeps direct requests and ignores method words in quoted source material",()=>{
  assert.deepEqual(direct.filter(([t,method])=>chooseMethod(t)!==method),[]);
  for(const t of [...observe,...direct.map(([t])=>t)]){
    assert.equal(chooseMethod(t,"off"),undefined);
    for(const {id} of missionSkills)assert.equal(chooseMethod(t,id as Method),id);
  }
});
test("the admitted mission, readback and worker guidance agree without changing scope or granting permission",async()=>{
  const {w,request,close,starts}=await local();
  try{
    let signals=0;
    w.tellAgent=()=>{signals++};
    const rows=[];
    const cases:readonly (readonly [string,Method,Method?])[]=[
      ["How long did the code review take?","auto"], ["Approve this pull request.","auto"],
      ["Research the options then implement the best one.","auto"],
      ["Summarize the title “fix the bug”.","auto","summarize"],
      ["Compare the offers.","off"], ["Compare the offers.","draft","draft"],
      ["Please prioritize the backlog.","auto","organize"],
    ];
    for(const [i,[what,method,want]] of cases.entries()){
      const a=w.makeAgent({name:"Guide"+i,role:"Plan a task"});
      const path="agents/"+a.slug+"/goal";
      const ref="34340000-3333-4000-9000-"+String(i).padStart(12,"0");
      const payload={what,method,review:true,rounds:1,ref};
      const before=signals;
      const post=await request(path,payload), repeat=await request(path,payload), read=await request(path);
      for(const r of [post,repeat,read]){
        assert.equal(r.status,200);
        assert.equal(r.data.goal.what,what);
        assert.equal(r.data.goal.ref,ref);
        assert.equal(r.data.goal.review,true);
        assert.equal(r.data.goal.method,w.goals.get(a.id)?.method);
      }
      assert.equal(signals-before,1);
      assert.equal((await request(path,{...payload,method:method==="off"?"auto":"off"})).status,409);
      assert.equal(signals-before,1);
      const prompt=w.goals.line(a);
      assert.ok(prompt.includes(what));
      assert.match(prompt,/review consequential actions/);
      const id=read.data.goal.method;
      const selected=missionSkills.find(s=>s.id===id);
      if(selected){
        assert.ok(prompt.includes("Mission skill ("+selected.title+")"));
        assert.match(prompt,/grants no permission/);
      }else assert.ok(!prompt.includes("Mission skill ("));
      rows.push({i,want:want??"none",got:id??"none",signals:signals-before});
    }
    console.log("GUIDE",JSON.stringify(rows));
    assert.equal(starts(),0);
    assert.deepEqual(rows.filter(x=>x.want!==x.got),[]);
  }finally{await close()}
});
