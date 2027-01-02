import {test,type TestContext} from "node:test";
import assert from "node:assert/strict";
import {existsSync,mkdtempSync,mkdirSync,readdirSync,readFileSync,utimesSync,writeFileSync} from "node:fs";
import {join} from "node:path";
import {tmpdir} from "node:os";
import {AgentUploads} from "../src/brain/agent-uploads.ts";

const ttl=15*60_000;
const draft={text:"Make a label",ref:"sample-flowers",to:"Orchard",model:"Spruce"};
const files=[{name:"flowers.txt",size:3}];
function setup(t:TestContext){
  const now=Date.now();
  t.mock.timers.enable({apis:["Date","setTimeout"],now});
  const base=mkdtempSync(join(tmpdir(),"wingman-prepared-only-"));
  const root=join(base,"pending-chat-files"),home=join(base,"garden");
  mkdirSync(home,{mode:0o700});
  return {base,root,home,now};
}
test("live parts expire, including a previously started slot; completed files remain",t=>{
  const {base,home,root}=setup(t),pending=new AgentUploads(base);
  const id=pending.begin(draft,files),slot=pending.part(id,0,draft.to,draft.model)!;
  const accepted=pending.begin({...draft,ref:"another"},files);
  assert.ok(pending.part(accepted,0,draft.to,draft.model)?.put(Buffer.from("one")));
  const names=pending.handoff(accepted,{...draft,ref:"another"},home)!;
  t.mock.timers.tick(ttl-1);
  assert.equal(readdirSync(root).length,1);
  t.mock.timers.tick(1);
  assert.equal(slot.put(Buffer.from("two")),false);
  assert.equal(pending.part(id,0,draft.to,draft.model),undefined);
  assert.deepEqual(readdirSync(root),[]);
  pending.close();
  assert.equal(readFileSync(join(home,names[0]!),"utf8"),"one");
});
test("after an abrupt restart orphaned stages expire without requiring a new upload",t=>{
  const {base,root,now}=setup(t);
  mkdirSync(root);
  const expired=join(root,"a".repeat(32)),fresh=join(root,"b".repeat(32));
  for(const dir of [expired,fresh]){
    mkdirSync(dir);writeFileSync(join(dir,"1-flowers.txt"),"old");
  }
  const retain=join(root,"c".repeat(32));mkdirSync(retain);writeFileSync(join(retain,"keep"),"kept");
  for(const path of [expired,retain])utimesSync(path,(now-2*ttl)/1000,(now-2*ttl)/1000);
  utimesSync(fresh,(now-0.5*ttl)/1000,(now-0.5*ttl)/1000);
  const pending=new AgentUploads(base);
  assert.equal(pending.part("b".repeat(32),0,draft.to,draft.model),undefined);
  assert.equal(existsSync(expired),false);
  assert.equal(existsSync(fresh),true);
  t.mock.timers.tick(ttl+1000);
  assert.equal(existsSync(fresh),false);
  assert.equal(readFileSync(join(retain,"keep"),"utf8"),"kept");
  pending.close();
});
test("clean close revokes outstanding uploads and removes only staged data",t=>{
  const {base,root,home}=setup(t),pending=new AgentUploads(base);
  const id=pending.begin(draft,files);
  assert.ok(pending.part(id,0,draft.to,draft.model)?.put(Buffer.from("one")));
  pending.close();assert.equal(pending.handoff(id,draft,home),undefined);
  assert.deepEqual(readdirSync(root),[]);assert.deepEqual(readdirSync(home),[]);
});
