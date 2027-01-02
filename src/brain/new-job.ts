// The native New Job sheet. A receipt proves admission only. The owner can read
// it after losing a response without submitting the job or starting a worker.
import { createHash } from "node:crypto";
import { z } from "zod";
import { kvGet, kvSet } from "../core/db.js";
import { withdrawal } from "../core/withdrawal.js";
import type { Wingman } from "./wingman.js";

const reference = z.string().uuid().regex(/^[0-9a-f-]+$/);
const job = z.object({
  ref: reference, goal: z.string().trim().min(1).max(4000),
  device: z.string().regex(/^[a-z0-9][a-z0-9-]{0,23}$/),
  schedule: z.string().regex(/^(daily|weekdays|weekly (sun|mon|tue|wed|thu|fri|sat)) ([01]\d|2[0-3]):[0-5]\d$/).optional(),
  timezone: z.string().min(1).max(100).optional(),
}).strict();
const target = "native-job-v1";
const conflict = {status:409,data:{error:"This job reference was used already. Check the original in Jobs."}};
const invalid = {status:400,data:{error:"Check the task, device, time and time zone."}};
type Ticket = { target: string; digest: string; id: number; kind: "routine" | "once" };

function saved(w: Wingman, ref: string) {
  const raw = kvGet(w.db, "delivery:" + ref);
  if (!raw) return;
  const ticket = JSON.parse(raw) as Ticket | null;
  if (ticket?.target === target && Number.isSafeInteger(ticket.id) && ticket.id > 0 &&
      (ticket.kind === "once" || ticket.kind === "routine") && /^[a-f0-9]{64}$/.test(ticket.digest)) return ticket;
}

export function jobReceipt(w: Wingman, ref: string) {
  if (!reference.safeParse(ref).success) return invalid;
  const ticket = saved(w, ref);
  if (!ticket) return {status:200,data:{ref,state:"unknown"}};
  const {id,kind,digest} = ticket;
  // A cleared numeric ID can be reused. Never return a different job's status.
  const row = kind === "once"
    ? w.db.prepare("select status from queue where id=? and lane='autopilot' and json_extract(task,'$.admission')=?").get(id,digest)
    : w.db.prepare("select active from jobs where id=? and kind='routine' and json_extract(spec,'$.admission')=?").get(id,digest);
  const receipt = {ref,kind,accepted:true};
  if (!row) return {status:200,data:{...receipt,state:"archived"}};
  const state = kind === "routine" ? (row.active ? "scheduled" : "stopped") :
    row.status === "cancelled" ? "stopped" : row.status;
  return {status:200,data:{...receipt,id,state}};
}

export function submitJob(w: Wingman, raw: unknown) {
  const parsed = job.safeParse(raw);
  if (!parsed.success) return invalid;
  const {ref,goal,device,schedule,timezone} = parsed.data;
  if (!!schedule !== !!timezone) return invalid;
  if (timezone) {
    try { new Intl.DateTimeFormat("en-US", {timeZone:timezone}); } catch { return invalid; }
  }
  const held = withdrawal(goal);
  if (held) return {status:409,data:{error:held}};
  const digest = createHash("sha256").update(JSON.stringify([target,ref,goal,device,schedule,timezone])).digest("hex");
  const key = "delivery:" + ref;
  // Synchronous SQLite work only. Re-check under the lock even across processes.
  w.db.exec("begin immediate");
  try {
    if (kvGet(w.db,key) !== undefined) {
      const old = saved(w,ref);
      const replay = old?.digest === digest ? jobReceipt(w,ref) : conflict;
      w.db.exec("commit");
      return replay;
    }
    if (w.work.owns(ref) || kvGet(w.db,"turn:v1:"+ref) || w.db.prepare("select 1 from tasks where client_ref=?").get(ref)) {
      w.db.exec("rollback");
      return conflict;
    }
    if (device !== "ipad" && device !== "iphone" && !w.listDevices().some(d=>d.name===device)) {
      w.db.exec("rollback");
      return invalid;
    }
    let id: number;
    if (schedule && timezone) {
      id = w.jobs.addRoutine(goal,schedule,timezone,device);
      w.db.prepare("update jobs set spec=json_set(spec,'$.admission',?) where id=?").run(digest,id);
      w.audit.log("owner","routine.created",String(id),schedule);
    } else {
      id = w.enqueueAutopilot(goal,undefined,null,device);
      w.db.prepare("update queue set task=json_set(task,'$.admission',?) where id=?").run(digest,id);
    }
    kvSet(w.db,key,JSON.stringify({target,digest,id,kind:schedule?"routine":"once",at:Date.now()}));
    const result = jobReceipt(w,ref);
    w.db.exec("commit");
    return result;
  } catch (error) { w.db.exec("rollback"); throw error; }
}
