import {test} from "node:test";
import assert from "node:assert/strict";
import {randomUUID} from "node:crypto";
import {local} from "./audit-rig.ts";

const now = Date.parse("2026-12-25T15:00:00Z"); // Friday 10 a.m. in New York
async function fixture() {
  const f = await local();
  const binding = (await f.request("ais")).data.replyBinding;
  let models = 0;
  // A fallthrough must fail the test, without allowing any provider activity.
  Object.assign(f.w,{quick:async()=>{models++;return {ok:false,say:"unexpected fallback",tokens:0,model:"none"}}});
  const jobs = () => f.w.db.prepare("select id, schedule, spec, next_at from jobs where kind='remind' order by id").all() as any[];
  const send = (text:string, ref:string, path:string) => f.request(path+"?json=1",{text,ref,tz:"America/New_York",source:path==="say"?"voice":"chat",replyBinding:binding});
  return {...f, jobs, send, models:()=>models};
}
test("typed and voice requests agree on the actual first weekday and never create a second job for a retry",async t=>{
  t.mock.timers.enable({apis:["Date"],now});
  const f=await fixture();
  try {
    for(const [path,text,hour,title] of [
      ["work/say","wake me at 8 on weekdays",8,""],
      ["say","remind me on weekdays at 9 to check inventory",9,"Check inventory"],
      ["work/say","remind me every weekday at 7 to pack lunch",7,"Pack lunch"],
    ] as const){
      const ref=randomUUID(), count=f.jobs().length;
      const r=await f.send(text,ref,path);
      assert.equal(r.status,200);
      assert.equal(r.data.ok,true);
      const after = f.jobs();
      assert.equal(after.length,count+1);
      const j=after.at(-1);
      assert.equal(j.schedule,"weekdays 0"+hour+":00");
      assert.equal(j.next_at,Date.UTC(2026,11,28,hour+5));
      assert.equal(JSON.parse(j.spec).text,title);
      assert.match(r.data.say,new RegExp("Monday at "+hour+" AM"));
      const a=await f.request("deliveries/"+ref);
      assert.equal(a.data.row.reply,r.data.say);
      await f.send(text,ref,path);
      const b=await f.request("deliveries/"+ref);
      assert.equal(b.data.task,a.data.task);
      assert.deepEqual(f.jobs(),after);
    }
    assert.equal(f.models(),0);
    assert.equal(f.starts(),0);
  }finally{await f.close()}
});
test("unsupported restrictions and invalid hours leave no scheduled job, even on replay",async t=>{
  t.mock.timers.enable({apis:["Date"],now});
  const f=await fixture();
  try {
    for(const path of ["say","work/say"]){
      for(const text of ["wake me every weekday at 9 except Fridays","wake me every Friday at 7 and Monday at 8","wake me at 8 on weekends","wake me at 13 pm","wake me at 7 or 8","remind me every weekday at 8 to check stock except Fridays",
        "wake me tomorrow at 7 and again at 9","wake me every weekday at 7 and eight","wake me every day at 7 for two weeks",
        "wake me every month at 7","wake me every weekday at 7 but skip Monday","wake me at 7 weekly"]){
        const ref=randomUUID();
        const r=await f.send(text,ref,path);
        assert.equal(r.status,200);
        assert.equal(r.data.ok,false,text);
        assert.match(r.data.say,/which/i);
        assert.equal(f.jobs().length,0,text);
        await f.send(text,ref,path);
        const receipt=(await f.request("deliveries/"+ref)).data;
        assert.equal(receipt.ok,0);
        assert.equal(receipt.row.reply,r.data.say);
        assert.equal(f.jobs().length,0);
      }
    }
    assert.equal(f.models(),0);
    assert.equal(f.starts(),0);
  }finally{await f.close()}
});


test("reminder content and compound durations are not second schedules",async t=>{
  t.mock.timers.enable({apis:["Date"],now});
  const f=await fixture();
  try {
    for(const title of ["Buy 2 eggs and 3 apples","Skip rope","Check if the door is locked","Read the daily news"]){
      const ref=randomUUID(), n=f.jobs().length;
      const r=await f.send("remind me every day at 8 to "+title.toLowerCase(),ref,"work/say");
      assert.equal(r.data.ok,true,r.data.say);
      const after=f.jobs();
      assert.equal(after.length,n+1);
      assert.equal(JSON.parse(after.at(-1).spec).text,title);
      assert.equal(after.at(-1).schedule,"daily 08:00");
      assert.equal(after.at(-1).next_at,Date.UTC(2026,11,26,13));
    }
    const r=await f.send("wake me in 1 hour and 20 minutes",randomUUID(),"say");
    assert.equal(r.data.ok,true,r.data.say);
    assert.equal(f.jobs().at(-1).next_at,now+80*60000);
    assert.equal(f.models()+f.starts(),0);
  }finally{await f.close()}
});
test("common repeat wording must not collapse to a single alarm",async t=>{
  t.mock.timers.enable({apis:["Date"],now});
  const f=await fixture();
  try {
    for(const [phrase,schedule,day] of [["daily at 8","daily 08:00",26],["each weekday at 8","weekdays 08:00",28],["at 8 on Mondays","weekly mon 08:00",28]] as const){
      const r=await f.send("wake me "+phrase,randomUUID(),"say");
      assert.equal(r.data.ok,true,r.data.say);
      const job=f.jobs().at(-1);
      assert.equal(job.schedule,schedule,phrase);
      assert.equal(job.next_at,Date.UTC(2026,11,day,13));
    }
    assert.equal(f.models()+f.starts(),0);
  }finally{await f.close()}
});
