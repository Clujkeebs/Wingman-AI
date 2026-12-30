import { AsyncLocalStorage } from "node:async_hooks";
import { createHash, randomUUID } from "node:crypto";
import { redactPrivate, sensitiveFact } from "../core/redact.js";
import { kvGet, type DB } from "../core/db.js";
import type { Turn } from "../core/context.js";
import type { HandleResult } from "./wingman.js";

type State="queued"|"running"|"waiting"|"completed"|"failed"|"cancelled"|"uncertain";
type Job={ref:string; thread:string; parent:string|null; task:number|null; state:State; reason:string; fingerprint:string; created:number};
type Thread={id:string; title:string; proposed:string; votes:number; pinned:number; manual:number; revision:number; updated:number};
type Input={ref:string; text:string; thread?:string; after?:string; replace?:string; resume?:boolean; replyBinding:string};
type Scope={ref:string; thread:string; history:Turn[]; lastGoal?:string};
type Execute=(accept:(id:number)=>void)=>Promise<HandleResult>;
type Ticket={input:Input; thread:string; execute:Execute; resolve:(r:HandleResult)=>void; reject:(error:unknown)=>void};
const conflict=(message:string):never=>{throw Object.assign(new Error(message),{code:"TURN_CONFLICT"})};
const active=(job:Job)=>["queued","running","waiting"].includes(job.state);
const sensitive=/(?:@|:\/\/|\b(?:password|token|secret|address|account|private|health|patient|medical|bank|passport|ssn|pin|credentials?|key|wallet|confidential)\b|\d{5})/i;
function topic(text:string):string {
  if(sensitiveFact(text)||sensitive.test(text)||text.length>800)return "";
  if(/\b(?:build|create|develop|design|implement|make|ship)\b/i.test(text)&&/\b(?:app|application)\b/i.test(text)){
    const name=/\b(?:app|application)\s+(?:named|called)\s+([A-Z][a-zA-Z]{2,20})(?=[ .,!?:]|$)/.exec(text)?.[1];
    return name && !/^[A-Z]+$/.test(name) ? "Building "+name : "App project";
  }
  if(/\b(?:plan|organize)\b.*\b(?:holiday|trip|vacation)\b/i.test(text))return "Trip planning";
  if(/\b(?:compare|shop for)\b.*\b(?:prices|deals|offers)\b/i.test(text))return "Shopping comparison";
  if(/\b(?:draft|write|rewrite)\b/i.test(text))return "Writing project";
  return "";
}
const safeTitle=(text:string)=>text.length>0&&text.length<=60&&!sensitiveFact(text)&&!sensitive.test(text)&&!/\p{C}/u.test(text);
const stopped=(say:string):HandleResult=>({task:0,lane:"control",say,ok:false,ackMs:0,doneMs:0,tokens:0,model:"none"});

/** One owner DB and one scheduler per Wingman. Never persist prompts in the queue.
 * Only work proven not to have started can be explicitly resumed after loss of the process. */
export class WorkBoard {
  private readonly scope=new AsyncLocalStorage<Scope>();
  private readonly pending=new Map<string,Ticket>();
  private readonly busy=new Set<string>();
  private readonly live=new Map<string,Promise<HandleResult>>();
  private readonly cancelled=new Set<string>();
  private draining=false;
  get current(){return this.scope.getStore()}
  constructor(private db:DB,private interrupt:(ref:string)=>boolean, private stopChild:(id:number)=>boolean) {
    db.exec('CREATE TABLE IF NOT EXISTS work_threads(id TEXT PRIMARY KEY,title TEXT NOT NULL,proposed TEXT NOT NULL DEFAULT \'\',votes INTEGER NOT NULL DEFAULT 0,pinned INTEGER NOT NULL DEFAULT 0,manual INTEGER NOT NULL DEFAULT 0,revision INTEGER NOT NULL DEFAULT 1,updated INTEGER NOT NULL);'+
      'CREATE TABLE IF NOT EXISTS owner_work(ref TEXT PRIMARY KEY,thread TEXT NOT NULL,parent TEXT,task INTEGER UNIQUE,state TEXT NOT NULL,reason TEXT NOT NULL,fingerprint TEXT NOT NULL,created INTEGER NOT NULL);'+
      'CREATE INDEX IF NOT EXISTS work_by_thread ON owner_work(thread,created);CREATE INDEX IF NOT EXISTS work_by_state ON owner_work(state,created);');
    // A running side effect can survive process loss. Quarantine only jobs this ledger owns
    // before the legacy worker sweep has any chance to re-enqueue them.
    db.exec("SAVEPOINT work_recovery");
    try {
      const lost=db.prepare("SELECT q.id,w.ref FROM queue q JOIN owner_work w ON w.task=json_extract(q.task,'$.parentTask') WHERE q.status='running' AND json_valid(q.task)").all();
      for(const r of lost) {
        db.prepare("UPDATE queue SET status='failed',result='Interrupted. Verify the original outcome.' WHERE id=? AND status='running'").run(r.id);
        this.mark(String(r.ref),"uncertain","Interrupted during execution");
      }
      db.exec("RELEASE work_recovery");
    } catch(error){db.exec("ROLLBACK TO work_recovery; RELEASE work_recovery");throw error}
    for(const j of db.prepare("SELECT * FROM owner_work WHERE state IN ('running','queued','waiting')").all() as unknown as Job[]){
      if(["device","worker"].includes(j.reason)){this.mark(j.ref,"waiting",j.reason);continue}
      if(j.state==="queued"||j.reason==="dependency"||j.reason==="resume"){
        this.mark(j.ref,"waiting","resume"); continue;
      }
      const row=this.result(j);
      const children=j.task?this.children(j.task):[]; const device=children.length;
      this.mark(j.ref,device?"waiting":row && j.reason!=="stopping" ? row.ok?"completed":"failed":"uncertain",device?(children.some(r=>r.needs_device)?"device":"worker"):"Check original");
    }
  }
  owns(ref:string){return !!this.job(ref)}
  hasApproval(){return !!this.db.prepare("SELECT 1 FROM owner_work WHERE reason='approval' LIMIT 1").get()}
  isManagedTask(task:number|undefined){
    return task!=null && !!this.db.prepare("SELECT 1 FROM owner_work WHERE task=?").get(task);
  }
  state(ref:string){return this.job(ref)?.state}
  queued(task:number){
    return !!this.current && this.children(task).some(r=>r.status==="queued"||r.status==="running");
  }
  private children(task:number){
    return this.db.prepare("SELECT id,status,needs_device,result FROM queue WHERE json_valid(task) AND json_extract(task,'$.parentTask')=?").all(task);
  }
  // A request accepted for later device work has not completed.
  reconcile(advance=true){
    let changed=false;
    for(const j of this.db.prepare("SELECT ref,task FROM owner_work WHERE reason IN ('device','worker')").all()){
      const rows=this.children(Number(j.task));
      const running=rows.some(r=>r.status==="running");
      if(running||rows.some(r=>r.status==="queued")){
        const device=rows.some(r=>r.needs_device&&r.status==="queued");
        this.mark(String(j.ref),running?"running":"waiting",device?"device":"worker");
        continue;
      }
      const state:State=!rows.length?"uncertain":rows.every(r=>r.status==="done")?"completed":rows.some(r=>r.status==="cancelled")?"cancelled":"failed";
      const receipt=rows.map(r=>typeof r.result==="string"&&!sensitiveFact(r.result)?redactPrivate(r.result,false).slice(0,1200):"").filter(Boolean).join("\n");
      const summary=state==="completed"?receipt||"The linked worker finished. Check its result.":state==="cancelled"?"Cancelled. Check for earlier effects.":"Outcome not confirmed. Review the original task.";
      this.db.prepare("UPDATE tasks SET ok=?,reply=? WHERE id=? AND client_ref=?").run(Number(state==="completed"),summary,j.task,j.ref);
      this.mark(String(j.ref),state);changed=true;
    }
    if(advance && (changed || this.pending.size))this.pump();
  }
  private job(ref:string){return this.db.prepare("SELECT * FROM owner_work WHERE ref=?").get(ref) as unknown as Job|undefined}
  private thread(id:string){return this.db.prepare("SELECT * FROM work_threads WHERE id=?").get(id) as unknown as Thread|undefined}
  private mark(ref:string,state:State,reason=""){
    this.db.prepare("UPDATE owner_work SET state=?,reason=? WHERE ref=?").run(state,reason,ref);
  }
  private result(j:Job){
    return this.db.prepare("SELECT id AS task,reply AS say,lane,model,ok,ack_ms AS ackMs,done_ms AS doneMs FROM tasks WHERE id=? AND client_ref=? AND done_ms IS NOT NULL").get(j.task,j.ref);
  }
  threadOf(ref:string){return this.job(ref)?.thread}
  history(id:string){
    if(!this.thread(id))return null;
    const turns=this.db.prepare("SELECT j.ref AS id,t.text,CASE WHEN t.done_ms IS NOT NULL AND j.state IN ('completed','failed') THEN t.reply END AS reply FROM owner_work j JOIN tasks t ON t.id=j.task AND t.client_ref=j.ref WHERE j.thread=? ORDER BY j.created DESC,j.rowid DESC LIMIT 100").all(id);
    return {turns};
  }
  list(){
    this.reconcile(false);
    const threads=this.db.prepare("SELECT id,title,pinned,manual,revision,updated FROM work_threads ORDER BY pinned DESC,updated DESC,rowid DESC LIMIT 200").all();
    const jobs=this.db.prepare("SELECT ref,thread,parent,task,state,reason,created FROM owner_work ORDER BY state IN ('queued','running','waiting','uncertain') DESC,created DESC,rowid DESC LIMIT 100").all();
    return {version:1,threads,jobs};
  }
  rename(id:string,revision:number,title?:string,pinned?:boolean){
    const t=this.thread(id);
    if(!t || t.revision!==revision)return conflict("Refresh this conversation first.");
    if(title!==undefined&&!safeTitle(title.trim()))return conflict("Use a short title without private information.");
    this.db.prepare("UPDATE work_threads SET title=?,manual=?,pinned=?,revision=revision+1,proposed='',votes=0 WHERE id=?")
      .run(title?.trim()??t.title,title===undefined?t.manual:1,pinned===undefined?t.pinned:Number(pinned),id);
    return this.list();
  }
  private updateTitle(id:string,text:string) {
    const t=this.thread(id)!;
    if(t.manual||t.pinned)return;
    const hint=topic(text);
    if(!hint)return;
    const generic=t.title==="Conversation";
    const same=t.proposed===hint;
    const votes=same?t.votes+1:1;
    const next=generic||votes>=2?hint:t.title;
    this.db.prepare("UPDATE work_threads SET title=?,proposed=?,votes=?,revision=revision+1 WHERE id=?")
      .run(next,hint,votes,id);
  }
  ask(ref:string,open:boolean){
    const j=this.job(ref);
    if(j&&j.reason!=="stopping"&&(open?j.state==="running":j.reason==="approval"))
      this.mark(ref,open?"waiting":"running",open?"approval":"");
  }
  cancelAll(){
    // Drop queued work first. Freeing a slot must never start a job during Stop All.
    const old=this.draining;
    this.draining=true;
    try{
      for(const ref of [...this.pending.keys()])this.cancel(ref);
      for(const row of this.db.prepare("SELECT ref FROM owner_work WHERE state IN ('running','waiting')").all())
        this.cancel(String(row.ref));
    }finally{this.draining=old}
  }
  cancel(ref:string){
    const j=this.job(ref);
    if(!j||!active(j))return false;
    if(["device","worker"].includes(j.reason)&&j.task){
      const rows=this.children(j.task);
      const results=rows.map(r=>this.stopChild(Number(r.id)));
      this.reconcile();return results.some(Boolean);
    }
    if(this.pending.has(ref)||j.reason==="resume"){
      const t=this.pending.get(ref);
      this.pending.delete(ref);
      this.mark(ref,"cancelled","not started");
      t?.resolve(stopped("Cancelled before starting."));
      this.pump();return true;
    }
    if(j.reason==="stopping")return true;
    if(!this.interrupt(ref))return false;
    this.cancelled.add(ref);this.mark(ref,"running","stopping");return true;
  }
  submit(input:Input,execute:Execute):Promise<HandleResult>{
    const {ref,text,after,replace}=input;
    this.reconcile();
    if(/^(?:yes|no|approve|decline|okay|go ahead|do it|cancel|stop|stop everything)[.!?]*$/i.test(text.trim()))
      return conflict("Use the matching approval or stop control.");
    const {resume,...rest}=input;
    const fingerprint=createHash("sha256").update(JSON.stringify(Object.entries(rest).sort(([a],[b])=>a.localeCompare(b)))).digest("hex");
    const existing=this.job(ref);
    if(existing){
      if(existing.fingerprint!==fingerprint)return conflict("This reference belongs to another request.");
      const live=this.live.get(ref);
      if(live)return live.then(r=>({...r,duplicate:true}));
      const result=this.result(existing);
      if(result&&["completed","failed"].includes(existing.state))return Promise.resolve({...result,ok:!!result.ok,duplicate:true} as unknown as HandleResult);
      if(!resume||existing.reason!=="resume")return conflict("Review the original task. Nothing restarted.");
    }else if(resume)return conflict("No queued task to resume.");
    if(this.live.size>=24||kvGet(this.db,"turn:v1:"+ref)||kvGet(this.db,"delivery:"+ref)||this.db.prepare("SELECT id FROM tasks WHERE client_ref=?").get(ref))
      return conflict("Check the original task or wait for an open slot.");
    if(after&&replace)return conflict("Choose either a dependency or a replacement.");
    const target=after||replace;
    const parent=target?this.job(target):undefined;
    if(target&&(!parent||after&&replace||parent.thread!==input.thread))return conflict("Select a task in this conversation.");
    if(replace&&(!parent||!active(parent)||existing||["device","worker","stopping"].includes(parent.reason)))return conflict("That task is no longer replaceable.");
    const thread=existing?.thread??input.thread??randomUUID();
    if(input.thread&&!this.thread(thread))return conflict("Unknown conversation.");
    if(!existing){
      const now=Date.now();
      this.db.exec("SAVEPOINT save_work");
      try{
        this.db.prepare("INSERT INTO work_threads(id,title,updated) VALUES (?,'Conversation',?) ON CONFLICT(id) DO UPDATE SET updated=excluded.updated").run(thread,now);
        this.db.prepare("INSERT INTO owner_work(ref,thread,parent,state,reason,fingerprint,created) VALUES (?,?,?,'queued','',?,?)")
          .run(ref,thread,target??null,fingerprint,now);
        this.db.exec("RELEASE save_work");
      }catch(e){this.db.exec("ROLLBACK TO save_work; RELEASE save_work");throw e}
    }
    if(replace&&!this.cancel(replace)){this.mark(ref,"failed","target changed");return conflict("Could not stop the selected task.")}
    this.mark(ref,"queued");
    const promise=new Promise<HandleResult>((resolve,reject)=>this.pending.set(ref,{input,thread,execute,resolve,reject}));
    this.live.set(ref,promise);
    const drop=()=>this.live.delete(ref);
    promise.then(drop,drop);
    this.pump();
    return promise;
  }
  private pump(){
    if(this.draining)return;
    this.draining=true;
    try{
      for(const [ref,t] of this.pending){
        const {after,replace}=t.input;
        const p=after||replace?this.job((after||replace)!):undefined;
        if(p&&active(p)){this.mark(ref,"waiting","dependency");continue}
        if(p&&(after?p.state!=="completed":p.state!=="cancelled")){
          this.pending.delete(ref);this.mark(ref,"failed","dependency");
          t.resolve(stopped("The prerequisite did not finish safely. Nothing started."));continue;
        }
        if(this.busy.size>=2||this.busy.has(t.thread))continue;
        if(this.db.prepare("SELECT 1 FROM owner_work WHERE thread=? AND reason IN ('device','worker')").get(t.thread))continue;
        if(this.db.prepare("SELECT 1 FROM owner_work WHERE thread=? AND state='uncertain'").get(t.thread)){
          this.pending.delete(ref);this.mark(ref,"failed","Check previous outcome");
          t.resolve(stopped("Review the interrupted request and start a separate conversation."));continue;
        }
        this.pending.delete(ref);this.busy.add(t.thread);
        this.mark(ref,"running");
        void this.run(ref,t);
      }
    } finally{this.draining=false}
  }
  private async run(ref:string,t:Ticket){
    try{
      const history:Turn[]=[];
      const rows=this.db.prepare("SELECT t.ts,t.text,t.reply FROM owner_work j JOIN tasks t ON j.task=t.id AND t.client_ref=j.ref WHERE j.thread=? AND j.state='completed' AND t.ok=1 AND t.lane IN ('quick','local') ORDER BY t.id DESC LIMIT 4").all(t.thread);
      for(const r of rows.reverse())if(!sensitiveFact(String(r.text))&&!sensitiveFact(String(r.reply)))history.push({role:"user",text:String(r.text),ts:Number(r.ts)},{role:"assistant",text:String(r.reply).slice(0,1200),ts:Number(r.ts)});
      const result=await this.scope.run({ref,thread:t.thread,history},()=>t.execute(id=>{
        this.db.prepare("UPDATE owner_work SET task=? WHERE ref=?").run(id,ref);
        // Title records intent at admission, independently of whether the job later succeeds.
        this.updateTitle(t.thread,t.input.text);
      }));
      const cancelled=this.cancelled.delete(ref);
      const row=this.result(this.job(ref)!);
      const children=row?this.children(result.task):[];
      const waiting=children.some(r=>r.status==="queued"||r.status==="running");
      const device=children.some(r=>r.needs_device);
      const failedChild=children.some(r=>r.status!=="done");
      const state:State=waiting?"waiting":cancelled?(result.ok?"uncertain":"cancelled"):!row?"uncertain":result.ok&&!failedChild?"completed":"failed";
      this.mark(ref,state,waiting?(device?"device":"worker"):state==="uncertain"?"Check original":"");

      t.resolve(waiting?{...result,workState:"waiting",ok:false,say:device?"Waiting for your device. Check Tasks for progress.":"The server accepted the task. Check Tasks for progress."}:failedChild?{...result,ok:false,say:"A linked task did not finish. Check the original."}:cancelled||state==="uncertain"?{...result,ok:false,say:state==="uncertain"?"Outcome uncertain. Check the original.":"Stopped."}:result);
    }catch(e){
      this.cancelled.delete(ref);
      this.mark(ref,this.job(ref)?.task?"uncertain":"failed","Check original");t.reject(e);
    }finally{this.busy.delete(t.thread);queueMicrotask(()=>this.pump())}
  }
}
