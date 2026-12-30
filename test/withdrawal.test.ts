import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import * as src from "../src/core/mini.ts";
const app = runInNewContext(readFileSync("ios/Wingman/Local/mini.js", "utf8")+"\n;Mini") as typeof src;
const now = Date.parse("2026-12-29T18:00:00Z"), zone = "America/Los_Angeles";
const tails = ["cancel that","cancel it","scratch that","actually scratch that","forget it","I changed my mind","never mind","no, don't","wait, cancel that","actually stop"];
for (const [label,m] of [["source",src],["iPad JS",app]] as const) {
  test(label+" retraction before planning and despite a confident proposal", () => {
    const errors: string[] = [];
    for(const when of ["","tomorrow","at 4pm"]) for (const tail of tails) for(const sep of [", ",". "," — "," "]) {
      const t = ("Remind me to call Jo "+when).trim()+sep+tail.replace("'","’");
      assert.ok(m.checkIntent(t));
      const raw = JSON.stringify({do:"todo",title:"call Jo",when,list:""});
      const plan = m.judge(raw,Array.from(raw,text=>({text,sure:-0.0001})),{said:[t]},now,zone);
      if (!m.holdCommand(t) || m.first(t,now,zone)?.do==="run" || plan.do==="run") errors.push(t);
    }
    assert.equal(errors.length,0,JSON.stringify(errors.slice(0,2)));
    for (const t of ["Start a timer for ten minutes, cancel that","Schedule lunch at noon, scratch that","Open Maps then Mail. Cancel that!","Remind me to call Jo, wait","Remind me to call Jo, instead call Lee",'Remind me to call Jo, “cancel that”']) {
      assert.ok(m.holdCommand(t),t);
      assert.notEqual(m.first(t,now,zone)?.do,"run",t);
    }
  });
  test(label+" real reminder titles, independent stop and undo",()=>{
    assert.equal(m.holdCommand("That’s too long. Make it shorter. one line is enough"),null);
    for(const title of ["call Jo","cancel that flight","cancel my subscription","stop the timer","forget the old address"]) {
      const q = "Remind me to "+title;
      assert.equal(m.holdCommand(q),null);
      assert.equal(m.checkIntent(q),"");
      const p=m.first(q,now,zone);assert.ok(p?.do==="run" && p.steps[0]?.tool==="add_todo",q);
    }
    for(const t of ["Stop","undo that","Never mind","cancel that"]) assert.equal(m.holdCommand(t),null,t);
  });
}
