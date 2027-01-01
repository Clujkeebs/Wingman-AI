import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import type { IncomingMessage } from "node:http";
import { z } from "zod";
import { withdrawal } from "../core/withdrawal.js";
import type { Door } from "./doors.js";
import { deviceFromText, type Wingman } from "./wingman.js";

const fields={ref:z.string().uuid(), proof:z.string().regex(/^\d{13}\.[a-f0-9]{64}$/),confirmed:z.literal(true)};
const command=z.discriminatedUnion("action",[
  z.object({...fields,action:z.literal("cancel")}).strict(),
  z.object({...fields,action:z.literal("stopReply"),task:z.number().int().positive().safe()}).strict(),
  z.object({...fields,action:z.literal("restart"),text:z.string().min(1).max(16000)}).strict(),
]);
type Job=ReturnType<Wingman["work"]["list"]>["jobs"][number];
const ttl=5*60_000;
const conflict={status:409,data:{error:"Refresh this request. Only the unchanged original can restart."}};

/** Narrow companion to the native owner API. No bearer credential, free-form
 * execution, route override, global stop, approval, or replacement capability. */
export function taskControls(w:Wingman){
  const key=randomBytes(32);
  const receipts=new Map<string,{digest:string; expires:number}>();
  function sign(value:unknown){
    return createHmac("sha256",key).update(JSON.stringify(value)).digest("hex");
  }
  function proof(d:Door,j:Job,op:string,expires:number){
    return expires+"."+sign([d.id,d.made,j.ref,j.thread,j.parent,j.created,j.task,j.state,j.reason,op,expires]);
  }
  function stoppable(j:Job){
    return ["running","queued","waiting"].includes(String(j.state)) && j.reason!=="stopping";
  }
  function restart(j:Job){
    if(j.reason!=="resume" || w.paused || w.settings().use)return;
    const route=w.work.restartRoute(String(j.ref));
    return route && route.replyBinding===w.replyBinding()?route:undefined;
  }
  function allowed(req:IncomingMessage,d:Door|null) {
    if(!d || d.person!==0 || d.kind!=="" || req.headers["x-wingman-task-view"]!=="1")return false;
    const site=req.headers["sec-fetch-site"], from=req.headers.origin;
    if(site!==undefined && site!=="same-origin")return false;
    if(req.method==="POST" && !/^application\/json(?:;|$)/i.test(req.headers["content-type"]??""))return false;
    if(!from)return req.method==="GET" && site==="same-origin";
    const host=req.headers.host;
    return !!host && (from==="https://"+host ||
      (/^(?:127\.0\.0\.1|localhost)(?::\d+)?$/.test(host) && from==="http://"+host));
  }
  function replyProof(d:Door,chat:{task:number;ref:string},expires:number){
    return expires+"."+sign(["stopReply",d.id,d.made,chat.ref,chat.task,expires]);
  }
  function view(d:Door,includeReplies=false){
    const expires=Date.now()+ttl;
    const chats=includeReplies ? w.browserReplies(d).map(c=>({...c,stop:replyProof(d,c,expires)})) : undefined;
    return {active:w.work.hasActive(),chats,jobs:w.work.list().jobs.map(j=>({
      ref:j.ref,thread:j.thread,created:j.created,task:j.task,state:j.state,reason:j.reason,
      ...(stoppable(j)?{cancel:proof(d,j,"cancel",expires)}:{}),
      ...(restart(j)?{restart:proof(d,j,"restart",expires)}:{})
    }))};
  }
  function change(d:Door,raw:unknown,device:(v:unknown)=>string|undefined){
    const parsed=command.safeParse(raw);
    if(!parsed.success)return {status:400,data:{error:"Check the task and confirm the action."}};
    const c=parsed.data, now=Date.now(), expires=Number(c.proof.slice(0,13));
    if(expires<=now || expires>now+ttl)return conflict;
    // A lost response can be read back on the same live pairing. No prompts
    // retained. On process loss the old proofs fail, and the ledger survives.
    for(const [token,row] of receipts)if(row.expires<=now)receipts.delete(token);
    const accepted={status:202,data:{ref:c.ref,action:c.action,accepted:true}};
    const digest=sign([d.id,d.made,c]), seen=receipts.get(c.proof);
    if(seen)return seen.digest===digest?accepted:conflict;
    function receipt(){
      if(receipts.size>=256)receipts.delete(receipts.keys().next().value!);
      receipts.set(c.proof,{digest,expires});
      return accepted;
    }
    if(c.action==="stopReply"){
      if(!timingSafeEqual(Buffer.from(c.proof),Buffer.from(replyProof(d,c,expires))))return conflict;
      if(!w.browserReplies(d).some(r=>r.ref===c.ref && r.task===c.task) || !w.interrupt(c.ref))return conflict;
      return receipt();
    }
    const j=w.work.list().jobs.find(row=>row.ref===c.ref);
    if(!j || !timingSafeEqual(Buffer.from(c.proof),Buffer.from(proof(d,j,c.action,expires))))return conflict;
    if(c.action==="cancel"){
      if(!stoppable(j)||!w.work.cancel(c.ref))return conflict;
    } else {
      const route=restart(j);
      if(!route || !c.text.trim() || withdrawal(c.text))return conflict;
      try {
        // submit synchronously checks the complete original fingerprint, owns
        // the queue slot and persists the transition before yielding. Queue
        // admission is not completion. A disconnect must not cancel the work.
        const done=w.work.submit({...route,text:c.text,resume:true},onAccept=>{
          if(w.paused || w.settings().use || route.replyBinding!==w.replyBinding())
            throw new Error("The selected AI changed before restart.");
          return w.handle(c.text,{ref:c.ref,onAccept,source:"chat",replyBinding:route.replyBinding,
            device:deviceFromText(c.text)??device(route.originDevice)});
        });
        void done.catch(()=>w.log("Resumed task needs review. Check its original state."));
      }catch(e){
        if((e as {code?:string}).code==="TURN_CONFLICT")return conflict;
        throw e;
      }
    }
    return receipt();
  }
  return {allowed,view,change};
}
