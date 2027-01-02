// Browser transcript imports are deliberately separate from meeting notes.
// No calendar lookup, summary, assistant context, Notes triggers or shelf copies.
// An earlier server does not recognise these rows and cannot start a summary.
import { createHash, randomUUID } from "node:crypto";
import { mkdirSync, writeFileSync, unlinkSync } from "node:fs";
import { join } from "node:path";
import { kvGet, kvSet } from "../core/db.js";
import { localAsr, type hearFile } from "./transcribe.js";
import type { Wingman } from "./wingman.js";
import type { Line } from "./notes.js";

export const transcriptId=(id:string)=>/^tr-[0-9a-f-]{36}$/.test(id);
type Row={id:string;at:number;secs:number;lines:string;state:"hearing"|"ready"|"held";why:string};
const result=(status:number,data:object)=>({status,data});
const error=(status:number,error:string)=>result(status,{error});
const conflict=()=>error(409,"That reference already belongs to another request.");
export class Transcripts {
  private active="";
  private get db(){return this.w.db}
  private get dir(){return join(this.w.dataDir,"recording-input")}
  check:()=>Promise<void>=async()=>{await localAsr(true)};
  constructor(private w:Wingman, private hear:typeof hearFile){
    this.db.exec("create table if not exists transcript_notes(id text primary key, at integer not null, secs integer not null default 0, lines text not null default '[]', state text not null, why text not null default '', cleanup integer not null default 1)");
    // A process exit invalidates the running session. Do not start a new job.
    this.db.prepare("update transcript_notes set state='held',why=? where state='hearing'")
      .run("The server restarted. Any words saved so far are below. Choose the recording again to start over.");
    for(const r of this.db.prepare("select id from transcript_notes where cleanup=1").all())this.clean(String(r.id));
  }
  get(id:string){
    const r=this.db.prepare("select * from transcript_notes where id=?").get(id) as Row|undefined;
    if(!r)return null;
    return {...this.view(r),lines:JSON.parse(r.lines) as Line[]};
  }
  private view(r:Omit<Row,"lines">){
    return {id:r.id,at:r.at,title:"Recording transcript",secs:r.secs,transcript:true,state:r.state,why:r.why};
  }
  list(){
    return (this.db.prepare("select id,at,secs,state,why from transcript_notes order by at desc limit 60").all() as Omit<Row,"lines">[]).map(r=>this.view(r));
  }
  private clean(id:string){
    if(!transcriptId(id))return false;
    try {unlinkSync(join(this.dir,id))}
    catch(e:any){if(e.code!=="ENOENT")return false}
    this.db.prepare("update transcript_notes set cleanup=0 where id=?").run(id);
    return true;
  }
  private signal(id:string){this.w.emit({type:"notes",id})}
  drop(id:string){
    if(!this.get(id)||!this.clean(id))return false;
    this.db.prepare("delete from transcript_notes where id=?").run(id);
    this.signal(id);
    return true;
  }
  private finish(id:string,state:"held"|"ready",why:string){
    if(!this.clean(id)){
      state="held";why="The server couldn’t remove the recording. Delete this note to try removing it again.";
    }
    if(this.db.prepare("update transcript_notes set state=?,why=? where id=? and state='hearing'").run(state,why,id).changes)this.signal(id);
  }
  receipt(pair:string,ref:string,digest?:string){
    const row=JSON.parse(kvGet(this.db,"delivery:"+ref)||"null");
    if(!row || row.target!=="transcript:"+pair || !transcriptId(row.transcript)){
      return digest?conflict():error(404,"No confirmed recording for this browser.");
    }
    if(digest && row.digest!==digest)return conflict();
    if(!this.db.prepare("select 1 from transcript_notes where id=?").get(row.transcript))return error(410,"Transcript removed.");
    return result(200,{kind:"transcript",ref,id:row.transcript});
  }
  record(pair:string,ref:string,data:Buffer){
    const key="delivery:"+ref;
    const digest=createHash("sha256").update(data).digest("hex");
    if(kvGet(this.db,key))return this.receipt(pair,ref,digest);
    if(this.w.work.owns(ref) || kvGet(this.db,"turn:v1:"+ref) ||
        this.db.prepare("select 1 from tasks where client_ref=?").get(ref))return conflict();
    if(this.active)return error(409,"Another recording is still being transcribed.");
    const id="tr-"+randomUUID(),at=Date.now();
    this.db.exec("begin immediate");
    try{
      this.db.prepare("insert into transcript_notes(id,at,state) values(?,?,'hearing')").run(id,at);
      // No generic result. Only a matching paired browser can read this receipt.
      kvSet(this.db,key,JSON.stringify({target:"transcript:"+pair,transcript:id,at,digest}));
      this.db.exec("commit");
    }catch(e){this.db.exec("rollback");throw e}
    this.active=id;
    void this.process(id,data,this.w.work.stopEpoch).catch(()=>this.w.log("Transcript interrupted. Check Notes after reopening."));
    return this.receipt(pair,ref);
  }
  private async process(id:string,data:Buffer,epoch:number){
    const file=join(this.dir,id);
    const stopped=()=>this.w.work.stopEpoch!==epoch || this.w.paused;
    const lines:Line[]=[];
    try{
      mkdirSync(this.dir,{recursive:true,mode:0o700});
      writeFileSync(file,data,{flag:"wx",mode:0o600});
      this.signal(id);
      let cut=false,total=0;
      for await(const piece of this.hear(file,0,true)){
        if(stopped())break;
        if(!this.db.prepare("select 1 from transcript_notes where id=?").get(id))return;
        for(const l of piece.lines){
          if(!l.text.trim())continue;
          if((total+=l.text.length)>1_500_000){cut=true;break}
          lines.push(l);
        }
        this.db.prepare("update transcript_notes set secs=?,lines=? where id=?")
          .run(Math.max(0,Math.round(piece.until)),JSON.stringify(lines),id);
        this.signal(id);
        if(piece.cut||cut){cut=true;break}
      }
      if(stopped())this.finish(id,"held","Transcription stopped. Only the words saved before Stop are shown.");
      else if(!lines.length)this.finish(id,"held","No speech was recognized. Check the recording.");
      else if(cut)this.finish(id,"held","Only part of the recording was transcribed.");
      else this.finish(id,"ready","");
    }catch{
      this.finish(id,"held",lines.length?"Transcription ended early. Only part of the recording is shown.":"Couldn’t transcribe this recording. Check the file and the server’s speech model.");
    }finally{this.active=""}
  }
}
