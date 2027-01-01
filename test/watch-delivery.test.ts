import { test, type TestContext } from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { once } from "node:events";
import { local } from "./audit-rig.ts";
import { kvSet } from "../src/core/db.ts";

process.env.WINGMAN_LOOK = process.env.WINGMAN_NIGHTLY = process.env.WINGMAN_WEEKLY = "off";
const setup = async (t: TestContext, dir?: string) => {
  const f = await local(dir);
  kvSet(f.w.db, "backup_day", new Date().toISOString().slice(0,10));
  const rows = () => (f.w.db.prepare("select id,status,task from queue where lane='autopilot' order by id").all() as any[]).map(r => ({...r, task: JSON.parse(r.task)}));
  let closed = false;
  const close = async () => { if (!closed) { closed=true; assert.equal(f.starts(), 0); await f.close(); } };
  t.after(close);
  return { ...f, close, rows };
};
async function page(t: TestContext) {
  let go!: () => void, first!: () => void, count = 0, status = 200;
  const blocked = new Promise<void>(r => go = r), seen = new Promise<void>(r => first=r);
  const s = createServer(async (_req, res) => {
    count++; first(); await blocked; res.writeHead(status); res.end("stock 4");
  });
  s.listen(0,"127.0.0.1"); await once(s,"listening");
  t.after(() => { go(); s.close(); });
  return { go, seen, calls: () => count, fail: () => {status=503;}, target: "http://127.0.0.1:"+(s.address() as any).port+"/feed" };
}

test("no metric is not a price of zero, a real zero counts", async t => {
  const { w, rows } = await setup(t);
  const id = w.jobs.addWatch({watch:{kind:"metric",target:"orchard"},when:{kind:"below",value:"10"},do:"Draft a price note"});
  await w.tick();
  assert.equal(rows().length,0);
  const j=w.jobs.list().find(x=>x.id===id)!;
  assert.ok(j.next_at!>Date.now());
  assert.equal(j.spec.state,null);
  w.db.prepare("update jobs set next_at=1 where id=?").run(id);
  const old = w.autopilot.get.bind(w.autopilot);
  w.autopilot.get = (slug: string) => slug==="orchard" ? {metric_value:0} as any : old(slug);
  await w.tick(); assert.equal(rows().length,1); assert.match(rows()[0].task.goal,/Draft a price note/);
});

test("the same slow observation on two heartbeats creates a single queued request after reopening", async t => {
  const {w,rows,close,dataDir} = await setup(t), p=await page(t);
  const id=w.jobs.addWatch({watch:{kind:"url",target:p.target},when:{kind:"contains",value:"stock"},do:"Draft a stock note"},"orchard");
  const a=w.tick(); await p.seen; const b=w.tick(); p.go(); await Promise.all([a,b]);
  const q=rows();
  assert.equal(q.length,1); assert.equal(p.calls(),1);
  assert.equal(q[0].status,"queued"); assert.equal(q[0].task.project,"orchard");
  assert.equal(q[0].task.source,"standing-job"); assert.match(q[0].task.goal,/UNTRUSTED/);
  await close();
  const after=await setup(t,dataDir);
  await after.w.tick(); assert.deepEqual(after.rows(),q);
  assert.ok(after.w.jobs.list().find(j=>j.id===id)?.spec.state);
});

test("a late observation cannot revive a watch switched off during the read", async t => {
  const {w,rows}=await setup(t), p=await page(t);
  const id=w.jobs.addWatch({watch:{kind:"url",target:p.target},when:{kind:"contains",value:"stock"},do:"Draft a stock note"});
  const flight=w.tick(); await p.seen;
  w.jobs.stop(id); p.go(); await flight;
  assert.equal(rows().length,0); assert.equal(w.db.prepare("select last_at from jobs where id=?").get(id)!.last_at,null);
});

test("the error page from a failed page check is not an observation", async t => {
  const {w,rows}=await setup(t), p=await page(t);
  const id=w.jobs.addWatch({watch:{kind:"url",target:p.target},when:{kind:"contains",value:"stock"},do:"Draft a stock note"});
  p.fail(); p.go(); await w.tick(); await w.tick();
  const j=w.jobs.list().find(j=>j.id===id)!;
  assert.equal(rows().length,0); assert.equal(j.spec.state,null);
  assert.ok(j.next_at!>Date.now()); assert.equal(p.calls(),1);
});

test("a queue write failure leaves the hook observation unconsumed for one safe retry", async t => {
  const {w,port,rows}=await setup(t);
  const id=w.jobs.addWatch({watch:{kind:"webhook",target:"listings"},when:{kind:"contains",value:"stock"},do:"Draft stock report"});
  const post=async(body:string)=> (await fetch("http://127.0.0.1:"+port+"/hooks/"+id+"?k="+w.hookKey(id),{method:"POST",body})).status;
  w.db.exec("create temp trigger reject_write before insert on queue when new.lane='autopilot' begin select raise(abort,'synthetic queue unavailable'); end");
  assert.ok((await post("stock 4"))>=400); assert.equal(rows().length,0);
  w.db.exec("drop trigger reject_write");
  assert.equal(await post("stock 4"),202); assert.equal(rows().length,1);
  assert.equal(await post("stock 4"),202); assert.equal(rows().length,1);
  assert.equal(await post("stock 9"),202); assert.equal(rows().length,2);
});


// These guards exercise the live queue and database, not the string returned by a predicate.
test("two independent schedulers with the same due slot commit just one result", async t => {
  const {w,rows,dataDir} = await setup(t), p=await page(t);
  const id=w.jobs.addWatch({watch:{kind:"url",target:p.target},when:{kind:"contains",value:"stock"},do:"Draft a stock note"});
  const other=await setup(t,dataDir);
  const a=w.tick(); await p.seen; const b=other.w.tick(); p.go(); await Promise.all([a,b]);
  assert.equal(p.calls(),2);
  assert.equal(rows().length,1); assert.deepEqual(other.rows(),rows());
  assert.ok(other.w.jobs.list().find(j=>j.id===id)?.spec.state);
});

test("a changed project or instruction retires a stale in-flight observation", async t => {
  const {w,rows}=await setup(t), p=await page(t);
  const id=w.jobs.addWatch({watch:{kind:"url",target:p.target},when:{kind:"contains",value:"stock"},do:"First instruction"},"rain");
  const first=w.tick(); await p.seen;
  w.db.prepare("update jobs set project='snow', spec=json_set(spec,'$.do','Second instruction') where id=?").run(id);
  p.go(); await first; assert.equal(rows().length,0);
  await w.tick(); assert.equal(rows().length,1); assert.equal(rows()[0].task.project,"snow");
  assert.match(rows()[0].task.goal,/Second instruction/);
});

test("the last good sample survives a missing metric, reopening, then a real change", async t => {
  const f=await setup(t);
  let value:number|null = 12;
  f.w.autopilot.get=()=>({metric_value:value}) as any;
  const id=f.w.jobs.addWatch({watch:{kind:"metric",target:"orchard"},when:{kind:"changed"},do:"Summarize changes"});
  await f.w.tick();
  const snapshot=f.w.jobs.list().find(j=>j.id===id)!;
  assert.ok(snapshot.spec.state); assert.equal(f.rows().length,0);
  value=null; await f.w.tick(snapshot.next_at!);
  assert.equal(f.rows().length,0); assert.equal(f.w.jobs.list().find(j=>j.id===id)!.spec.state,snapshot.spec.state);
  await f.close();
  const after=await setup(t,f.dataDir); after.w.autopilot.get=()=>({metric_value:12}) as any;
  const due = () => after.w.jobs.list().find(j=>j.id===id)!.next_at!;
  await after.w.tick(due()); assert.equal(after.rows().length,0);
  after.w.autopilot.get=()=>({metric_value:13}) as any;
  await after.w.tick(due()); assert.equal(after.rows().length,1);
});

test("an empty numeric hook carries no reading and hooks cannot run a polled watch", async t => {
  const {w,port,rows}=await setup(t);
  const id=w.jobs.addWatch({watch:{kind:"webhook",target:"level"},when:{kind:"below",value:5},do:"Draft level report"});
  const post=async(job:number,body:string)=> (await fetch("http://127.0.0.1:"+port+"/hooks/"+job+"?k="+w.hookKey(job),{method:"POST",body})).status;
  for(const body of ["","  ","N/A","-Infinity"]) assert.equal(await post(id,body),202);
  assert.equal(rows().length,0);
  assert.equal(await post(id,"0"),202); assert.equal(rows().length,1);
  const other=w.jobs.addWatch({watch:{kind:"metric",target:"orchard"},when:{kind:"below",value:5},do:"Draft level report"});
  assert.equal(await post(other,"1"),404); assert.equal(rows().length,1);
});
